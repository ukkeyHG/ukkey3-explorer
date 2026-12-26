#!/usr/bin/env node
'use strict';

/**
 * ukkey3-explorer Multi-Coin Orchestrator
 *
 * Reads all enabled coin configs in ./coins/*.json (similar to ukkey3-nomp/pool_configs/*.json),
 * or falls back to ./settings.json in classic single-coin mode.
 *
 * Examples:
 *   npm run coins                        # List configured coins (without credentials)
 *   npm start                            # Prestart & start all enabled coins
 *   npm start -- kotax                   # Start only coins/kotax.json
 *   npm run sync-blocks                  # Sync blocks for all enabled coins
 *   npm run sync-blocks -- kotax         # Sync blocks only for kotax
 *   npm run delete-database -- kotax     # Reset ONLY kotax's MongoDB (coin name required!)
 */

const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const jsonminify = require('jsonminify');

const ROOT_DIR = path.resolve(__dirname, '..');
const COINS_DIR = path.join(ROOT_DIR, 'coins');

function readJsonSafe(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const cleaned = jsonminify(raw).replace(/,\]/g, ']').replace(/,\}/g, '}');
  return JSON.parse(cleaned);
}

function discoverCoins() {
  const entries = [];
  let multiMode = false;

  if (fs.existsSync(COINS_DIR)) {
    const files = fs
      .readdirSync(COINS_DIR)
      .filter((f) => f.endsWith('.json'))
      .sort();

    if (files.length > 0) {
      multiMode = true;
      for (const file of files) {
        const key = path.basename(file, '.json');
        const fullPath = path.join(COINS_DIR, file);
        const cfg = readJsonSafe(fullPath);
        entries.push({
          key,
          filePath: fullPath,
          relPath: `./coins/${file}`,
          enabled: cfg.enabled !== false,
          name: (cfg.coin && cfg.coin.name) || key,
          symbol: (cfg.coin && cfg.coin.symbol) || key.toUpperCase(),
          port: cfg.webserver && cfg.webserver.port,
          database: cfg.dbsettings && cfg.dbsettings.database,
        });
      }
    }
  }

  if (!multiMode) {
    const fallback = path.join(ROOT_DIR, 'settings.json');
    if (fs.existsSync(fallback)) {
      const cfg = readJsonSafe(fallback);
      entries.push({
        key: 'default',
        filePath: fallback,
        relPath: './settings.json',
        enabled: cfg.enabled !== false,
        name: (cfg.coin && cfg.coin.name) || 'Explorer',
        symbol: (cfg.coin && cfg.coin.symbol) || 'COIN',
        port: cfg.webserver && cfg.webserver.port,
        database: cfg.dbsettings && cfg.dbsettings.database,
      });
    }
  }

  return { multiMode, entries };
}

function validateEnabledCoins(enabledCoins) {
  const seenPorts = new Map();
  const seenDbs = new Map();

  for (const c of enabledCoins) {
    if (!c.port || typeof c.port !== 'number') {
      console.error(`[ERROR] Coin "${c.key}" (${c.relPath}) is missing a valid numeric webserver.port.`);
      process.exit(1);
    }
    if (seenPorts.has(c.port)) {
      console.error(
        `[ERROR] Port conflict (${c.port}) between "${seenPorts.get(c.port)}" and "${c.key}". Each coin must use a unique webserver.port.`
      );
      process.exit(1);
    }
    seenPorts.set(c.port, c.key);

    if (c.database) {
      if (seenDbs.has(c.database)) {
        console.error(
          `[ERROR] MongoDB database conflict ("${c.database}") between "${seenDbs.get(c.database)}" and "${c.key}". Each coin must use its own database.`
        );
        process.exit(1);
      }
      seenDbs.set(c.database, c.key);
    }
  }
}

function buildCoinEnv(coin, extraEnv = {}) {
  return {
    ...process.env,
    EIQUIDUS_SETTINGS: coin.filePath,
    EIQUIDUS_COIN: coin.key === 'default' ? '' : coin.key,
    ...extraEnv,
  };
}

function selectTargetCoins(discovered, coinArg, requireExplicitInMulti = false) {
  const { multiMode, entries } = discovered;

  if (entries.length === 0) {
    console.error('[ERROR] No coin configs found in ./coins/*.json (and no ./settings.json fallback).');
    console.error('Copy a template first, e.g.: cp coins/examples/kotax.json coins/kotax.json');
    process.exit(1);
  }

  if (coinArg) {
    const match = entries.find((c) => c.key === coinArg || c.symbol.toLowerCase() === coinArg.toLowerCase());
    if (!match) {
      console.error(`[ERROR] Unknown coin "${coinArg}". Available: ${entries.map((c) => c.key).join(', ')}`);
      process.exit(1);
    }
    validateEnabledCoins([match]);
    return [match];
  }

  if (requireExplicitInMulti && multiMode) {
    console.error('[ERROR] This command requires an explicit coin name in multi-coin mode for safety.');
    console.error(`Available coins: ${entries.map((c) => c.key).join(', ')}`);
    console.error('Example: npm run delete-database -- kotax');
    process.exit(1);
  }

  const enabled = entries.filter((c) => c.enabled);
  if (enabled.length === 0) {
    console.error('[ERROR] All configured coins have "enabled": false.');
    process.exit(1);
  }

  validateEnabledCoins(enabled);
  return enabled;
}

function runSyncCommand(coin, scriptArgs, extraEnv = {}) {
  const res = spawnSync(process.execPath, scriptArgs, {
    cwd: ROOT_DIR,
    env: buildCoinEnv(coin, extraEnv),
    stdio: 'inherit',
  });
  return res.status === null ? 1 : res.status;
}

function compileCssOnce(firstCoin) {
  console.log(`[ukkey3-explorer] Compiling theme & Dark Cyber CSS using ${firstCoin.relPath}...`);
  const code = runSyncCommand(firstCoin, ['./scripts/compile_css.js']);
  if (code !== 0) {
    console.error('[ERROR] CSS compilation failed.');
    process.exit(code);
  }
}

function prestartCoins(targets) {
  compileCssOnce(targets[0]);
  for (const coin of targets) {
    console.log(`[ukkey3-explorer] Prestart DB initialization for ${coin.key} (${coin.symbol}, db: ${coin.database})...`);
    const code = runSyncCommand(coin, ['./scripts/prestart.js'], { EIQUIDUS_SKIP_CSS: '1' });
    if (code !== 0) {
      console.error(`[ERROR] Prestart failed for ${coin.key} (exit code ${code}).`);
      process.exit(code);
    }
  }
}

function pipePrefixed(stream, prefix, target) {
  if (!stream) return;
  let buf = '';
  stream.on('data', (chunk) => {
    buf += chunk.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const line of lines) {
      target.write(`${prefix} ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buf.length > 0) {
      target.write(`${prefix} ${buf}\n`);
    }
  });
}

function startCoins(targets) {
  if (process.env.EIQUIDUS_SKIP_PRESTART !== '1') {
    prestartCoins(targets);
  } else {
    compileCssOnce(targets[0]);
  }

  const workersPerCoin = Math.max(1, parseInt(process.env.EIQUIDUS_WORKERS || '1', 10) || 1);
  const children = new Map();
  let shuttingDown = false;

  function launchCoin(coin) {
    const args =
      workersPerCoin > 1
        ? ['--stack-size=10000', './bin/cluster', String(workersPerCoin)]
        : ['--stack-size=10000', './bin/instance'];
    const prefix = `[${coin.key}:${coin.port}]`;

    console.log(`[ukkey3-explorer] Starting ${coin.name} (${coin.symbol}) on port ${coin.port} (db: ${coin.database}, workers: ${workersPerCoin})...`);
    const child = spawn(process.execPath, args, {
      cwd: ROOT_DIR,
      env: buildCoinEnv(coin),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    children.set(coin.key, child);
    pipePrefixed(child.stdout, prefix, process.stdout);
    pipePrefixed(child.stderr, prefix, process.stderr);

    child.on('exit', (code, signal) => {
      children.delete(coin.key);
      if (shuttingDown) {
        console.log(`${prefix} Stopped.`);
        if (children.size === 0) process.exit(0);
        return;
      }
      console.error(`${prefix} Exited unexpectedly (code=${code}, signal=${signal}). Restarting in 3s...`);
      setTimeout(() => {
        if (!shuttingDown) launchCoin(coin);
      }, 3000);
    });
  }

  for (const coin of targets) {
    launchCoin(coin);
  }

  function shutdown(sig) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[ukkey3-explorer] Received ${sig}, shutting down all coin explorers...`);
    if (children.size === 0) process.exit(0);
    for (const [key, child] of children.entries()) {
      try {
        child.kill('SIGINT');
      } catch (e) {
        console.error(`[${key}] Failed to signal child: ${e.message}`);
      }
    }
    setTimeout(() => {
      console.error('[ukkey3-explorer] Force exiting after shutdown timeout.');
      process.exit(1);
    }, 10000).unref();
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

function main() {
  const [, , cmd, ...rest] = process.argv;
  const discovered = discoverCoins();

  switch (cmd) {
    case 'list': {
      console.log(`Mode: ${discovered.multiMode ? 'multi-coin (./coins/*.json)' : 'single-coin (./settings.json)'}`);
      if (discovered.entries.length === 0) {
        console.log('No coin configs found.');
        return;
      }
      for (const c of discovered.entries) {
        console.log(
          `- ${c.key.padEnd(12)} | ${c.enabled ? 'ENABLED ' : 'DISABLED'} | ${c.symbol.padEnd(6)} | port: ${String(c.port || '-').padEnd(5)} | db: ${c.database || '-'}`
        );
      }
      validateEnabledCoins(discovered.entries.filter((c) => c.enabled));
      return;
    }

    case 'prestart': {
      const targets = selectTargetCoins(discovered, rest[0], false);
      prestartCoins(targets);
      return;
    }

    case 'start': {
      const targets = selectTargetCoins(discovered, rest[0], false);
      startCoins(targets);
      return;
    }

    case 'stop': {
      const targets = selectTargetCoins(discovered, rest[0], false);
      for (const coin of targets) {
        console.log(`[ukkey3-explorer] Stopping ${coin.key} (port ${coin.port})...`);
        runSyncCommand(coin, ['./scripts/stop_explorer.js']);
      }
      return;
    }

    case 'sync': {
      const mode = rest[0];
      let syncArgs;
      let coinArg;

      if (mode === 'index') {
        const submode = rest[1] || 'update';
        syncArgs = ['./scripts/sync.js', 'index', submode];
        coinArg = rest[2];
      } else {
        syncArgs = ['./scripts/sync.js', mode];
        coinArg = rest[1];
      }

      const isHeavyReindex = mode === 'index' && rest[1] && rest[1].startsWith('reindex');
      const targets = selectTargetCoins(discovered, coinArg, isHeavyReindex);
      let hadError = false;

      for (const coin of targets) {
        console.log(`[ukkey3-explorer] Running sync (${syncArgs.slice(1).join(' ')}) for ${coin.key}...`);
        const code = runSyncCommand(coin, syncArgs);
        if (code !== 0) {
          console.error(`[ukkey3-explorer] Sync (${syncArgs.slice(1).join(' ')}) exited with code ${code} for ${coin.key}`);
          hadError = true;
        }
      }
      process.exit(hadError ? 1 : 0);
    }

    case 'delete-database': {
      const targets = selectTargetCoins(discovered, rest[0], true);
      const coin = targets[0];
      console.log(`[ukkey3-explorer] Targeting ONLY coin "${coin.key}" (MongoDB database: ${coin.database})`);
      process.exit(runSyncCommand(coin, ['./scripts/delete_database.js']));
    }

    case 'create-backup': {
      const coinArg = discovered.multiMode ? rest[0] : undefined;
      const extraArgs = discovered.multiMode ? rest.slice(1) : rest;
      const targets = selectTargetCoins(discovered, coinArg, true);
      const coin = targets[0];
      process.exit(runSyncCommand(coin, ['./scripts/create_backup.js', ...extraArgs]));
    }

    case 'restore-backup': {
      const coinArg = discovered.multiMode ? rest[0] : undefined;
      const extraArgs = discovered.multiMode ? rest.slice(1) : rest;
      const targets = selectTargetCoins(discovered, coinArg, true);
      const coin = targets[0];
      process.exit(runSyncCommand(coin, ['./scripts/restore_backup.js', ...extraArgs]));
    }

    default: {
      console.error('Usage: node ./scripts/multi.js <list|start|prestart|stop|sync|delete-database|create-backup|restore-backup> [args...]');
      process.exit(1);
    }
  }
}

main();
