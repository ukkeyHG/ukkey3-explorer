#!/usr/bin/env node
'use strict';

/**
 * ukkey3 Dark Cyber Config Upgrader for eIquidus v1.103.0
 *
 * Safely upgrades an existing coin config JSON (e.g. a legacy settings.json copied
 * into ./coins/ukkey.json) to the Dark Cyber theme & chart color palette without
 * ever printing or modifying credentials (dbsettings, wallet), webserver, coin
 * identity, api_cmds, or genesis_block.
 *
 * Usage:
 *   node ./scripts/apply_dark_cyber_theme.js ./coins/ukkey.json
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const jsonminify = require('jsonminify');

const ROOT_DIR = path.resolve(__dirname, '..');
const EXOR_URL_PATTERN = /(team-exor|exorofficial|exor\.io|discord\.gg\/dSuGm3y|coingecko\.com\/en\/coins\/exor)/i;
const EXOR_DUMMY_ADDRESSES = new Set([
  'EXorBurnAddressXXXXXXXXXXXXXW7cDZQ',
  'EJ6yc47cAZMGWHFccc9gfGbDLYuyNhP6wL',
]);

const UKKEY3_DEFAULT_SOCIAL_LINKS = [
  {
    enabled: true,
    tooltip_text: 'Explorer Portal',
    url: 'http://explorer.ukkey3.space/',
    fontawesome_class: 'fa-solid fa-compass',
    image_path: '',
  },
  {
    enabled: true,
    tooltip_text: 'ukkey3 Pool',
    url: 'https://pool.ukkey3.space/',
    fontawesome_class: 'fa-solid fa-bolt',
    image_path: '',
  },
];

function ensureObject(parent, key) {
  if (!parent[key] || typeof parent[key] !== 'object' || Array.isArray(parent[key])) {
    parent[key] = {};
  }
  return parent[key];
}

function updateSocialLinks(pageFooter) {
  const current = Array.isArray(pageFooter.social_links) ? pageFooter.social_links : [];
  const filtered = current.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const url = typeof item.url === 'string' ? item.url : '';
    return !EXOR_URL_PATTERN.test(url);
  });

  const hasPortal = filtered.some(
    (item) => typeof item.url === 'string' && /explorer\.ukkey3\.space\/?$/i.test(item.url)
  );
  const hasPool = filtered.some(
    (item) => typeof item.url === 'string' && /pool\.ukkey3\.space\/?$/i.test(item.url)
  );

  const additions = [];
  if (!hasPortal) additions.push(UKKEY3_DEFAULT_SOCIAL_LINKS[0]);
  if (!hasPool) additions.push(UKKEY3_DEFAULT_SOCIAL_LINKS[1]);

  pageFooter.social_links = [...additions, ...filtered];
}

function applyDarkCyberVisualSettings(cfg) {
  if (typeof cfg.enabled === 'undefined') {
    cfg.enabled = true;
  }

  const shared = ensureObject(cfg, 'shared_pages');
  shared.theme = 'darkly';
  shared.table_header_bgcolor = '';

  const pageHeader = ensureObject(shared, 'page_header');
  pageHeader.bgcolor = 'dark';

  const networkCharts = ensureObject(pageHeader, 'network_charts');

  const nethashChart = ensureObject(networkCharts, 'nethash_chart');
  nethashChart.bgcolor = '#0b1222';
  nethashChart.line_color = '#4fb3c8';
  nethashChart.fill_color = 'rgba(79, 179, 200, 0.16)';
  nethashChart.crosshair_color = '#8b9bb0';
  const nethashTitle = ensureObject(nethashChart, 'chart_title');
  nethashTitle.color = '#cdd6e2';
  const nethashBlockLine = ensureObject(nethashChart, 'block_line');
  nethashBlockLine.block_line_color = 'rgba(78, 168, 133, 0.24)';

  const diffChart = ensureObject(networkCharts, 'difficulty_chart');
  diffChart.bgcolor = '#0b1222';
  diffChart.pow_line_color = '#cfa355';
  diffChart.pow_fill_color = 'rgba(207, 163, 85, 0.16)';
  diffChart.pos_line_color = '#8f80c9';
  diffChart.pos_fill_color = 'rgba(143, 128, 201, 0.16)';
  diffChart.crosshair_color = '#8b9bb0';
  const diffTitle = ensureObject(diffChart, 'chart_title');
  diffTitle.color = '#cdd6e2';
  const diffBlockLine = ensureObject(diffChart, 'block_line');
  diffBlockLine.block_line_color = 'rgba(78, 168, 133, 0.24)';

  const pageFooter = ensureObject(shared, 'page_footer');
  pageFooter.bgcolor = 'dark';
  updateSocialLinks(pageFooter);

  const richlist = ensureObject(cfg, 'richlist_page');
  const wealthDist = ensureObject(richlist, 'wealth_distribution');
  wealthDist.colors = ['#4fb3c8', '#cfa355', '#8f80c9', '#4ea885', '#64748b', '#c76f7e'];

  if (richlist.burned_coins && Array.isArray(richlist.burned_coins.addresses)) {
    richlist.burned_coins.addresses = richlist.burned_coins.addresses.filter(
      (addr) => !EXOR_DUMMY_ADDRESSES.has(addr)
    );
  }

  if (cfg.labels && typeof cfg.labels === 'object' && !Array.isArray(cfg.labels)) {
    for (const dummyAddr of EXOR_DUMMY_ADDRESSES) {
      if (Object.prototype.hasOwnProperty.call(cfg.labels, dummyAddr)) {
        const entry = cfg.labels[dummyAddr];
        if (!entry || entry.enabled === false) {
          delete cfg.labels[dummyAddr];
        }
      }
    }
  }
}

function main() {
  const targetArg = process.argv[2];
  if (!targetArg) {
    console.error('Usage: node ./scripts/apply_dark_cyber_theme.js <path-to-coin-config.json>');
    console.error('Example: node ./scripts/apply_dark_cyber_theme.js ./coins/ukkey.json');
    process.exit(1);
  }

  const targetPath = path.resolve(targetArg);
  if (!fs.existsSync(targetPath)) {
    console.error(`[ERROR] Config file not found: ${targetPath}`);
    process.exit(1);
  }

  const backupPath = `${targetPath}.bak_darkcyber`;
  if (!fs.existsSync(backupPath)) {
    fs.copyFileSync(targetPath, backupPath);
    console.log(`[BACKUP] Created: ${backupPath}`);
  } else {
    console.log(`[BACKUP] Existing backup preserved: ${backupPath}`);
  }

  const raw = fs.readFileSync(targetPath, 'utf8');
  const cfg = JSON.parse(jsonminify(raw).replace(/,\]/g, ']').replace(/,\}/g, '}'));
  applyDarkCyberVisualSettings(cfg);
  fs.writeFileSync(targetPath, `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');
  console.log(`[SETTINGS] Applied Dark Cyber visual & chart settings to: ${targetPath}`);

  execFileSync(process.execPath, ['./scripts/compile_css.js'], {
    cwd: ROOT_DIR,
    env: { ...process.env, EIQUIDUS_SETTINGS: targetPath },
    stdio: 'inherit',
  });
  console.log('[DONE] CSS compiled and ready.');
}

main();
