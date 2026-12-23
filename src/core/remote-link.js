(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.RemoteLink = api;
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_PORT = 8780;

  function buildPairingLink(opts) {
    const ip = String((opts && opts.ip) || '').trim();
    if (!ip) return '';
    const rawPort = opts && opts.port !== undefined && opts.port !== '' ? Number(opts.port) : DEFAULT_PORT;
    const port = Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535 ? rawPort : DEFAULT_PORT;
    const code = String((opts && opts.code) || '').trim();
    const host = ip.includes(':') && !ip.startsWith('[') ? '[' + ip + ']' : ip;
    const base = 'http://' + host + ':' + port + '/';
    return code ? base + '#code=' + encodeURIComponent(code) : base;
  }

  function decodeHashCode(hashStr) {
    const h = String(hashStr || '');
    const m = h.match(/(?:^#|&)code=([^&]*)/);
    if (!m) return '';
    try {
      return decodeURIComponent(m[1].replace(/\+/g, '%20')).trim();
    } catch {
      return '';
    }
  }

  function parsePairingLink(raw) {
    const text = String(raw || '').trim();
    if (!text) return null;

    if (text.startsWith('#')) {
      const code = decodeHashCode(text);
      return code ? { ip: '', port: '', code } : null;
    }

    let urlStr = text;
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(urlStr)) {
      urlStr = 'http://' + urlStr;
    }

    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

    const ip = String(parsed.hostname || '').trim().replace(/^\[|\]$/g, '');
    if (!ip) return null;

    const port = parsed.port ? String(parsed.port) : String(DEFAULT_PORT);
    const code = decodeHashCode(parsed.hash);
    return { ip, port, code };
  }

  return {
    DEFAULT_PORT,
    buildPairingLink,
    parsePairingLink,
  };
}));
