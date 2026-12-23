'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const crypto = require('node:crypto');
const { WebSocketServer } = require('ws');
const { validateWsMessage } = require('../core/validate');

const REMOTE_HTML_PATH = path.join(__dirname, '..', 'remote', 'index.html');
const REMOTE_LINK_JS_PATH = path.join(__dirname, '..', 'core', 'remote-link.js');
const TAILSCALE_WARNING = 'Tailscale not detected - remote reachable from this PC only';
const OFFLINE_WARNING = 'Offline / local network mode (hotspot/Bluetooth) — use only on a trusted network';
const NO_PRIVATE_IP_WARNING = 'No private local network IP detected - remote reachable from this PC only';

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseIpv4Octets(ip) {
  if (typeof ip !== 'string') return null;
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums;
}

/**
 * Returns true if `ip` is an IPv4 address in the Tailscale CGNAT range (100.64.0.0/10).
 */
function isTailscaleIp(ip) {
  const nums = parseIpv4Octets(ip);
  if (!nums) return false;
  return nums[0] === 100 && nums[1] >= 64 && nums[1] <= 127;
}

/**
 * Returns true if `ip` is an RFC1918 private IPv4 address (10/8, 172.16/12, 192.168/16).
 * Rejects 0.0.0.0, loopback, link-local, Tailscale CGNAT, and public IPs.
 */
function isPrivateIpv4(ip) {
  const nums = parseIpv4Octets(ip);
  if (!nums) return false;
  if (nums[0] === 10) return true;
  if (nums[0] === 172 && nums[1] >= 16 && nums[1] <= 31) return true;
  if (nums[0] === 192 && nums[1] === 168) return true;
  return false;
}

/**
 * Selects the WS/HTTP bind address for the phone remote server.
 * Priority: Tailscale (100.64.0.0/10) -> selected private IPv4 (when allowLocal/allowLan is ON)
 * -> loopback (127.0.0.1) with warning. Never binds to 0.0.0.0.
 */
function selectWsBindAddress({
  interfaces = os.networkInterfaces(),
  allowLan = false,
  allowLocal = false,
  preferredInterface = '',
} = {}) {
  let tailscaleIp = '';
  let tailscaleInterface = '';
  const privateInterfaces = [];

  for (const [name, entries] of Object.entries(interfaces || {})) {
    if (!Array.isArray(entries)) continue;
    for (const net of entries) {
      const isV4 = net && (net.family === 'IPv4' || net.family === 4);
      if (!isV4 || net.internal || !net.address) continue;
      const addr = String(net.address).trim();
      if (isTailscaleIp(addr)) {
        if (!tailscaleIp) {
          tailscaleIp = addr;
          tailscaleInterface = name;
        }
      } else if (isPrivateIpv4(addr)) {
        privateInterfaces.push({ name, address: addr });
      }
    }
  }

  const lanIps = privateInterfaces.map((i) => i.address);

  if (tailscaleIp) {
    return {
      host: tailscaleIp,
      tailscaleIp,
      selectedInterface: tailscaleInterface,
      privateInterfaces,
      lanIps,
      mode: 'tailscale',
      warning: '',
    };
  }

  const localEnabled = Boolean(allowLocal || allowLan);
  if (localEnabled && privateInterfaces.length > 0) {
    const preferred = String(preferredInterface || '').trim();
    const chosen = (preferred && privateInterfaces.find((i) => i.name === preferred)) || privateInterfaces[0];
    return {
      host: chosen.address,
      tailscaleIp: '',
      selectedInterface: chosen.name,
      privateInterfaces,
      lanIps,
      mode: 'offline',
      warning: OFFLINE_WARNING,
    };
  }

  return {
    host: '127.0.0.1',
    tailscaleIp: '',
    selectedInterface: '',
    privateInterfaces,
    lanIps,
    mode: 'loopback',
    warning: localEnabled ? NO_PRIVATE_IP_WARNING : TAILSCALE_WARNING,
  };
}

function loadRemoteHtml() {
  try {
    const html = fs.readFileSync(REMOTE_HTML_PATH, 'utf8');
    const linkJs = fs.readFileSync(REMOTE_LINK_JS_PATH, 'utf8');
    return html.replace('/*__REMOTE_LINK__*/', linkJs);
  } catch {
    return '<!doctype html><html><body><h1>My Worship Remote</h1><p>Remote page not found.</p></body></html>';
  }
}

const DEFAULT_MAX_FAILED_ATTEMPTS = 5;
const DEFAULT_MAX_GLOBAL_FAILED_ATTEMPTS = 20;
const DEFAULT_THROTTLE_WINDOW_MS = 60_000;
const DEFAULT_CLEANUP_INTERVAL_MS = 60_000;

/**
 * WebSocket + static phone remote HTTP server for My Worship over Tailscale.
 * Disabled by default in settings; binds to Tailscale (100.64.0.0/10) when present,
 * else loopback unless allowLan is explicitly opted in. Rejects non-allowlisted browser
 * Origins (native clients send no Origin; same-origin phone page is allowed), throttles
 * failed pairing attempts per IP and globally, and requires a valid pairing code.
 */
function createWsControlServer({
  host = '127.0.0.1',
  port = 8780,
  getPairingCode,
  presentationState,
  commands = null,
  allowedOrigins = [],
  maxFailedAttempts = DEFAULT_MAX_FAILED_ATTEMPTS,
  maxGlobalFailedAttempts = DEFAULT_MAX_GLOBAL_FAILED_ATTEMPTS,
  throttleWindowMs = DEFAULT_THROTTLE_WINDOW_MS,
  cleanupIntervalMs = DEFAULT_CLEANUP_INTERVAL_MS,
  onLockout = null,
  remoteHtml = null,
}) {
  let httpServer = null;
  let wss = null;
  let actualPort = port;
  let lockedOut = false;
  const authedClients = new Set();
  const originAllowlist = new Set(
    Array.from(allowedOrigins || [])
      .map((o) => String(o || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const failedAttemptsByIp = new Map();
  const globalFailedAttempts = [];

  function pruneList(list, cutoff) {
    while (list.length > 0 && list[0] <= cutoff) {
      list.shift();
    }
    return list;
  }

  function pruneFailed(ip, now) {
    const cutoff = now - throttleWindowMs;
    const list = failedAttemptsByIp.get(ip);
    if (!list) return [];
    pruneList(list, cutoff);
    if (list.length === 0) {
      failedAttemptsByIp.delete(ip);
      return [];
    }
    return list;
  }

  function pruneAllFailed() {
    const now = Date.now();
    const cutoff = now - throttleWindowMs;
    for (const ip of Array.from(failedAttemptsByIp.keys())) {
      pruneFailed(ip, now);
    }
    pruneList(globalFailedAttempts, cutoff);
  }

  const cleanupTimer = setInterval(pruneAllFailed, cleanupIntervalMs);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  function isIpThrottled(ip) {
    return pruneFailed(ip, Date.now()).length >= maxFailedAttempts;
  }

  function triggerLockout() {
    if (lockedOut) return;
    lockedOut = true;
    // Keep already-paired authed sockets connected and their current pairing
    // code valid; only block new pairing attempts until the operator re-enables
    // pairing in the UI (which rotates the code).
    if (typeof onLockout === 'function') {
      try {
        onLockout();
      } catch {
        // ignore callback errors
      }
    }
  }

  function recordFailedAttempt(ip) {
    const now = Date.now();
    const cutoff = now - throttleWindowMs;
    const list = pruneFailed(ip, now);
    list.push(now);
    failedAttemptsByIp.set(ip, list);

    pruneList(globalFailedAttempts, cutoff);
    globalFailedAttempts.push(now);
    if (globalFailedAttempts.length >= maxGlobalFailedAttempts) {
      triggerLockout();
    }
    return { ipCount: list.length, globalCount: globalFailedAttempts.length, lockedOut };
  }

  function isOriginAllowed(origin, reqHost) {
    // Native Android/desktop clients do not send an Origin header.
    if (origin === undefined || origin === null || origin === '') return true;
    const normalized = String(origin).trim().toLowerCase();
    if (originAllowlist.has(normalized)) return true;
    // Allow same-origin requests from the built-in phone web remote served on this port.
    if (reqHost && normalized === `http://${String(reqHost).trim().toLowerCase()}`) {
      return true;
    }
    return false;
  }

  function sendJson(ws, payload) {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  function broadcastState(snapshot) {
    const msg = JSON.stringify({ type: 'state', state: snapshot });
    for (const ws of authedClients) {
      if (ws.readyState === ws.OPEN) {
        ws.send(msg);
      }
    }
  }

  const unsubscribe = presentationState.onChange((snapshot) => {
    broadcastState(snapshot);
  });

  function handleHttpRequest(req, res) {
    const urlPath = (req.url || '/').split('?')[0];
    if (req.method === 'GET' && (urlPath === '/' || urlPath === '/index.html' || urlPath === '/remote')) {
      const html = remoteHtml !== null ? remoteHtml : loadRemoteHtml();
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(html, 'utf8'),
      });
      res.end(html);
      return;
    }
    if (req.method === 'GET' && urlPath === '/health') {
      const body = JSON.stringify({ ok: true, service: 'my-worship-remote' });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      });
      res.end(body);
      return;
    }
    res.writeHead(404, {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end('Not found');
  }

  function start() {
    return new Promise((resolve, reject) => {
      try {
        httpServer = http.createServer(handleHttpRequest);
        wss = new WebSocketServer({
          server: httpServer,
          verifyClient({ req }, done) {
            if (lockedOut) {
              done(false, 429, 'Pairing locked; re-enable in UI');
              return;
            }
            const origin = req.headers.origin;
            if (!isOriginAllowed(origin, req.headers.host)) {
              done(false, 403, 'Origin not allowed');
              return;
            }
            const ip = req.socket?.remoteAddress || 'unknown';
            if (isIpThrottled(ip)) {
              done(false, 429, 'Too many failed attempts');
              return;
            }
            done(true);
          },
        });
      } catch (err) {
        reject(err);
        return;
      }

      httpServer.once('error', reject);
      httpServer.listen(port, host, () => {
        const addr = httpServer.address();
        actualPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve({ host, port: actualPort });
      });

      wss.on('connection', (ws, req) => {
        const clientIp = req?.socket?.remoteAddress || 'unknown';

        ws.on('close', () => {
          authedClients.delete(ws);
        });

        ws.on('message', (data) => {
          const parsed = validateWsMessage(data.toString('utf8'));
          if (!parsed.ok) {
            sendJson(ws, { ok: false, error: parsed.error });
            return;
          }

          const { cmd, code, itemIndex, slideIndex, markId, videoId } = parsed.value;
          const expectedCode = String(getPairingCode() || '');

          if (!authedClients.has(ws)) {
            if (lockedOut) {
              sendJson(ws, { ok: false, cmd, error: 'Pairing locked; re-enable in UI.' });
              ws.close(1008, 'Pairing locked');
              return;
            }
            if (isIpThrottled(clientIp)) {
              sendJson(ws, { ok: false, cmd, error: 'Too many failed attempts.' });
              ws.close(1008, 'Too many failed attempts');
              return;
            }
            if (!code || !expectedCode || !safeEqual(code, expectedCode)) {
              const { ipCount, lockedOut: justLocked } = recordFailedAttempt(clientIp);
              if (justLocked) {
                sendJson(ws, { ok: false, cmd, error: 'Pairing locked; re-enable in UI.' });
                ws.close(1008, 'Pairing locked');
              } else if (ipCount >= maxFailedAttempts) {
                sendJson(ws, { ok: false, cmd, error: 'Too many failed attempts.' });
                ws.close(1008, 'Too many failed attempts');
              } else {
                sendJson(ws, { ok: false, cmd, error: 'Invalid pairing code.' });
              }
              return;
            }
            failedAttemptsByIp.delete(clientIp);
            authedClients.add(ws);
          }

          if (cmd === 'auth') {
            sendJson(ws, { ok: true, cmd: 'auth', state: presentationState.getSnapshot() });
            return;
          }

          if (cmd === 'getState') {
            sendJson(ws, { ok: true, cmd: 'getState', state: presentationState.getSnapshot() });
            return;
          }

          let handled = false;
          if (cmd === 'goLive' && itemIndex !== undefined) {
            if (commands) {
              try {
                handled = Boolean(commands.goLive({ itemIndex, slideIndex: slideIndex || 0 }).ok);
              } catch {
                handled = false;
              }
            } else {
              const items = presentationState.getSnapshot().schedule.items;
              if (itemIndex >= 0 && itemIndex < items.length) {
                presentationState.goLive(itemIndex, slideIndex || 0);
                handled = true;
              }
            }
          } else if (cmd === 'jumpToMark') {
            if (commands && typeof commands.jumpToMark === 'function') {
              try {
                handled = Boolean(commands.jumpToMark({ videoId: videoId || '', id: markId, target: 'live' }).ok);
              } catch {
                handled = false;
              }
            }
          } else {
            handled = commands
              ? commands.liveCommand(cmd).ok
              : presentationState.handleCommand(cmd);
          }

          if (!handled) {
            sendJson(ws, { ok: false, cmd, error: `Unsupported command: ${cmd}` });
            return;
          }

          sendJson(ws, { ok: true, cmd, state: presentationState.getSnapshot() });
        });
      });
    });
  }

  function stop() {
    clearInterval(cleanupTimer);
    unsubscribe();
    for (const ws of authedClients) {
      try {
        ws.close(1001, 'Server stopping');
      } catch {
        // ignore
      }
    }
    authedClients.clear();
    return new Promise((resolve) => {
      const closeHttp = () => {
        if (!httpServer) {
          resolve();
          return;
        }
        httpServer.close(() => {
          httpServer = null;
          resolve();
        });
      };
      if (!wss) {
        closeHttp();
        return;
      }
      wss.close(() => {
        wss = null;
        closeHttp();
      });
    });
  }

  return {
    start,
    stop,
    getHost: () => host,
    getPort: () => actualPort,
    getConnectedCount: () => authedClients.size,
    isLockedOut: () => lockedOut,
    unlock: () => {
      lockedOut = false;
      globalFailedAttempts.length = 0;
      failedAttemptsByIp.clear();
    },
    getFailedIpCount: () => failedAttemptsByIp.size,
  };
}

module.exports = {
  createWsControlServer,
  selectWsBindAddress,
  isTailscaleIp,
  isPrivateIpv4,
  TAILSCALE_WARNING,
  OFFLINE_WARNING,
  NO_PRIVATE_IP_WARNING,
};
