'use strict';

const crypto = require('node:crypto');
const { WebSocketServer } = require('ws');
const { validateWsMessage } = require('../core/validate');

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const DEFAULT_MAX_FAILED_ATTEMPTS = 5;
const DEFAULT_MAX_GLOBAL_FAILED_ATTEMPTS = 20;
const DEFAULT_THROTTLE_WINDOW_MS = 60_000;
const DEFAULT_CLEANUP_INTERVAL_MS = 60_000;

/**
 * Local LAN WebSocket control server for Phase 2 Android remote.
 * Disabled by default in settings; when enabled, rejects non-allowlisted browser
 * Origins (native clients send no Origin), throttles failed pairing attempts per IP
 * and globally (locking pairing on global cap), and requires a valid pairing code
 * on every unauthenticated client.
 */
function createWsControlServer({
  host = '0.0.0.0',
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
}) {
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

  function isOriginAllowed(origin) {
    // Native Android/desktop clients do not send an Origin header.
    if (origin === undefined || origin === null || origin === '') return true;
    return originAllowlist.has(String(origin).trim().toLowerCase());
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

  function start() {
    return new Promise((resolve, reject) => {
      try {
        wss = new WebSocketServer({
          host,
          port,
          verifyClient({ req }, done) {
            if (lockedOut) {
              done(false, 429, 'Pairing locked; re-enable in UI');
              return;
            }
            const origin = req.headers.origin;
            if (!isOriginAllowed(origin)) {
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

      wss.once('error', reject);
      wss.once('listening', () => {
        const addr = wss.address();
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

          const { cmd, code } = parsed.value;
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

          const handled = commands
            ? commands.liveCommand(cmd).ok
            : presentationState.handleCommand(cmd);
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
    authedClients.clear();
    if (!wss) return Promise.resolve();
    return new Promise((resolve) => {
      wss.close(() => {
        wss = null;
        resolve();
      });
    });
  }

  return {
    start,
    stop,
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

module.exports = { createWsControlServer };
