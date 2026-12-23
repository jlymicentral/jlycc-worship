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

/**
 * Local LAN WebSocket control server for Phase 2 Android remote.
 * Binds 0.0.0.0 (LAN) and requires a valid pairing code on every unauthenticated client.
 */
function createWsControlServer({ host = '0.0.0.0', port = 8780, getPairingCode, presentationState, commands = null }) {
  let wss = null;
  let actualPort = port;
  const authedClients = new Set();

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
        wss = new WebSocketServer({ host, port });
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

      wss.on('connection', (ws) => {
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
            if (!code || !expectedCode || !safeEqual(code, expectedCode)) {
              sendJson(ws, { ok: false, cmd, error: 'Invalid pairing code.' });
              return;
            }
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
  };
}

module.exports = { createWsControlServer };
