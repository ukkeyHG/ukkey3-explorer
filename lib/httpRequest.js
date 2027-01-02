'use strict';

/**
 * Minimal zero-dependency replacement for `postman-request` using Node.js native fetch().
 * Supports the callback style: request(urlOrOptions, (error, response, body) => {})
 */
function httpRequest(urlOrOptions, cb) {
  const opts = typeof urlOrOptions === 'string'
    ? { uri: urlOrOptions }
    : (urlOrOptions || {});

  const url = opts.uri || opts.url;
  const fetchOpts = {
    method: opts.method || 'GET',
    headers: opts.headers ? { ...opts.headers } : {},
  };

  if (opts.body !== undefined) {
    if (opts.json && typeof opts.body === 'object') {
      fetchOpts.body = JSON.stringify(opts.body);
      if (!fetchOpts.headers['content-type'] && !fetchOpts.headers['Content-Type']) {
        fetchOpts.headers['Content-Type'] = 'application/json';
      }
    } else {
      fetchOpts.body = opts.body;
    }
  }

  if (typeof opts.timeout === 'number' && opts.timeout > 0 && typeof AbortSignal !== 'undefined' && AbortSignal.timeout) {
    fetchOpts.signal = AbortSignal.timeout(opts.timeout);
  }

  fetch(url, fetchOpts)
    .then(async (res) => {
      const rawText = await res.text();
      let body = rawText;
      if (opts.json) {
        try {
          body = JSON.parse(rawText);
        } catch (_) {
          // Match postman-request behavior: return raw text if response is not JSON
          body = rawText;
        }
      }
      const headers = {};
      res.headers.forEach((v, k) => {
        headers[k] = v;
      });
      cb(null, { statusCode: res.status, headers }, body);
    })
    .catch((err) => {
      cb(err, undefined, undefined);
    });
}

module.exports = httpRequest;
