const express = require('express');
const onode = require('../lib/node');
const settings = require('../lib/settings');

/**
 * Minimal non-custodial wallet API routes for KotaX Core (KTXC).
 * - GET  /api/utxos/:address
 * - GET  /api/txs/:address
 * - POST /api/broadcast
 *
 * Security controls:
 * - CORS allowlist (configurable via settings.wallet_api.allowed_origins)
 * - Per-IP sliding-window rate limits
 * - Strict address / hex validation
 * - Body size limit for raw tx broadcasts
 */

const DEFAULT_ALLOWED_ORIGINS = [
  'https://wallet.ukkey3.space',
  'https://kotaxd.ukkey3.space',
  'https://explorer.ukkey3.space',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

const ADDRESS_REGEX = /^[1-9A-HJ-NP-Za-km-z]{26,36}$/;
const HEX_REGEX = /^[0-9a-fA-F]+$/;
const MAX_RAW_TX_HEX_LENGTH = 200_000; // ~100 KB raw tx

function getAllowedOrigins() {
  const configured = settings.wallet_api && settings.wallet_api.allowed_origins;
  if (Array.isArray(configured) && configured.length > 0) {
    return configured;
  }
  return DEFAULT_ALLOWED_ORIGINS;
}

function isLoopbackIp(ip) {
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function getClientIp(req) {
  const directIp = (req.socket && req.socket.remoteAddress) || req.ip || 'unknown';
  const trustProxy = !(settings.wallet_api && settings.wallet_api.trust_proxy === false);

  // Only trust proxy headers when the direct connection comes from a local reverse proxy (e.g. Nginx)
  if (trustProxy && isLoopbackIp(directIp)) {
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.trim()) {
      return realIp.trim();
    }
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      const parts = forwarded.split(',').map((s) => s.trim()).filter(Boolean);
      if (parts.length > 0) {
        // Use the last hop added by Nginx when X-Real-IP is not set
        return parts[parts.length - 1];
      }
    }
  }

  return directIp;
}

function createRateLimiter({ maxRequests, windowMs }) {
  const hits = new Map();

  // Periodic cleanup to avoid unbounded memory growth
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [ip, timestamps] of hits.entries()) {
      const recent = timestamps.filter((t) => now - t < windowMs);
      if (recent.length === 0) hits.delete(ip);
      else hits.set(ip, recent);
    }
  }, Math.max(windowMs, 60_000));
  if (cleanup.unref) cleanup.unref();

  return (req, res, next) => {
    const ip = getClientIp(req);
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
    if (recent.length >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please slow down.' });
    }
    recent.push(now);
    hits.set(ip, recent);
    return next();
  };
}

function walletCors(req, res, next) {
  const origin = req.headers.origin;
  const allowed = getAllowedOrigins();
  if (origin && allowed.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') {
    if (origin && !allowed.includes(origin)) {
      return res.status(403).json({ error: 'Origin not allowed' });
    }
    return res.sendStatus(204);
  }
  return next();
}

function createWalletRouter() {
  const router = express.Router();
  const client = new onode.Client(settings.wallet);

  const readLimiter = createRateLimiter({ maxRequests: 60, windowMs: 60_000 });
  const broadcastLimiter = createRateLimiter({ maxRequests: 10, windowMs: 60_000 });

  function rpcCall(method, params) {
    return new Promise((resolve, reject) => {
      client.cmd([{ method, params }], (err, response) => {
        if (err) return reject(err);
        return resolve(response);
      });
    });
  }

  router.use('/utxos', walletCors);
  router.use('/txs', walletCors);
  router.use('/broadcast', walletCors);

  // GET /api/utxos/:address
  router.get('/utxos/:address', readLimiter, async (req, res) => {
    const address = String(req.params.address || '').trim();
    if (!ADDRESS_REGEX.test(address)) {
      return res.status(400).json({ error: 'Invalid address format' });
    }

    try {
      const validation = await rpcCall('validateaddress', [address]);
      if (!validation || validation.isvalid !== true) {
        return res.status(400).json({ error: 'Invalid address for this network' });
      }

      const [blockCount, rawUtxos] = await Promise.all([
        rpcCall('getblockcount', []),
        rpcCall('getaddressutxos', [{ addresses: [address] }]),
      ]);

      const height = Number(blockCount) || 0;
      const COINBASE_MATURITY = 101;
      const utxos = Array.isArray(rawUtxos)
        ? await Promise.all(
            rawUtxos.map(async (u) => {
              const confirmations = u.height > 0 ? Math.max(0, height - u.height + 1) : 0;
              let coinbase = typeof u.coinbase === 'boolean' ? u.coinbase : null;

              // Only inspect coinbase flag for UTXOs below maturity to minimize RPC load
              if (coinbase === null && confirmations < COINBASE_MATURITY) {
                try {
                  const txout = await rpcCall('gettxout', [u.txid, u.outputIndex, true]);
                  if (txout && typeof txout.coinbase === 'boolean') {
                    coinbase = txout.coinbase;
                  }
                } catch {
                  // Keep coinbase as null if lookup fails (wallet falls back safely)
                }
              }

              return {
                txid: u.txid,
                vout: u.outputIndex,
                satoshis: u.satoshis,
                height: u.height,
                confirmations,
                coinbase,
                script: u.script,
              };
            })
          )
        : [];

      const balanceSat = utxos.reduce((sum, u) => sum + Number(u.satoshis || 0), 0);
      return res.json({
        address,
        blockHeight: height,
        balanceSat,
        utxos,
      });
    } catch (err) {
      console.error('[wallet-api] /api/utxos error:', err && err.message ? err.message : err);
      return res.status(502).json({ error: 'Failed to fetch UTXOs from node' });
    }
  });

  // GET /api/txs/:address (optional recent txids)
  router.get('/txs/:address', readLimiter, async (req, res) => {
    const address = String(req.params.address || '').trim();
    if (!ADDRESS_REGEX.test(address)) {
      return res.status(400).json({ error: 'Invalid address format' });
    }

    try {
      const validation = await rpcCall('validateaddress', [address]);
      if (!validation || validation.isvalid !== true) {
        return res.status(400).json({ error: 'Invalid address for this network' });
      }
      const txids = await rpcCall('getaddresstxids', [{ addresses: [address] }]);
      const recent = Array.isArray(txids) ? txids.slice(-50).reverse() : [];
      return res.json({ address, txids: recent });
    } catch (err) {
      console.error('[wallet-api] /api/txs error:', err && err.message ? err.message : err);
      return res.status(502).json({ error: 'Failed to fetch transactions from node' });
    }
  });

  // POST /api/broadcast  body: { hex: "<signed raw tx hex>" }
  router.post(
    '/broadcast',
    broadcastLimiter,
    express.json({ limit: '220kb' }),
    async (req, res) => {
      const rawHex = req.body && typeof req.body.hex === 'string' ? req.body.hex.trim() : '';
      if (!rawHex) {
        return res.status(400).json({ error: 'Missing transaction hex' });
      }
      if (rawHex.length > MAX_RAW_TX_HEX_LENGTH || rawHex.length % 2 !== 0 || !HEX_REGEX.test(rawHex)) {
        return res.status(400).json({ error: 'Invalid raw transaction hex' });
      }

      try {
        const txid = await rpcCall('sendrawtransaction', [rawHex]);
        return res.json({ txid });
      } catch (err) {
        const msg = err && err.message ? String(err.message) : 'Broadcast failed';
        console.error('[wallet-api] /api/broadcast error:', msg);
        return res.status(400).json({ error: 'Transaction rejected by node', detail: msg });
      }
    }
  );

  return router;
}

module.exports = createWalletRouter;
