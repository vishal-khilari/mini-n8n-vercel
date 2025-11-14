// lib/httpCall.js
const fetch = globalThis.fetch || require('node-fetch');

async function httpCall({ method='POST', url, headers = {}, body = null }, ctx = {}) {
  if (!url) throw new Error('httpCall requires url');
  const opts = { method, headers: { ...headers } };

  if (body != null) {
    // If body is object, send JSON
    if (typeof body === 'object') {
      opts.body = JSON.stringify(body);
      opts.headers['Content-Type'] = opts.headers['Content-Type'] || 'application/json';
    } else {
      opts.body = String(body);
    }
  }

  const resp = await fetch(url, opts);
  const text = await resp.text();
  try {
    const json = JSON.parse(text);
    return { status: resp.status, body: json };
  } catch (e) {
    return { status: resp.status, body: text };
  }
}

module.exports = { httpCall };
