'use strict';

const http = require('node:http');
const { URL } = require('node:url');

const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const DEFAULT_RATE_LIMIT = 120; // requests per minute per client key

const SCOPE_GRANTS = {
  read: new Set(['read']),
  live: new Set(['read', 'live']),
  write: new Set(['read', 'live', 'write']),
};

function hasScope(tokenScope, requiredScope) {
  const granted = SCOPE_GRANTS[tokenScope];
  return Boolean(granted && granted.has(requiredScope));
}

function buildOpenApiSpec(port = 8790) {
  const bearer = [{ bearerAuth: [] }];
  const op = (summary, scope, extra = {}) => ({
    summary,
    security: bearer,
    'x-required-scope': scope,
    responses: {
      '200': { description: 'OK' },
      '400': { description: 'Bad Request' },
      '401': { description: 'Unauthorized' },
      '403': { description: 'Forbidden' },
      '429': { description: 'Too Many Requests' },
    },
    ...extra,
  });

  return {
    openapi: '3.0.3',
    info: {
      title: 'JLY Worship Local API',
      version: '1.5.0',
      description: 'Local REST API for AI-controlled setup and live worship presentation.',
    },
    servers: [{ url: `http://127.0.0.1:${port}` }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer' },
      },
    },
    paths: {
      '/openapi.json': { get: op('Get OpenAPI specification', 'read') },
      '/state': { get: op('Get current presentation state', 'read') },
      '/songs': {
        get: op('List or search songs', 'read'),
        post: op('Create song', 'write'),
      },
      '/songs/import': { post: op('Batch import songs from lyrics text or JSON array', 'write') },
      '/songs/{id}': {
        get: op('Get song by ID', 'read'),
        put: op('Update song by ID', 'write'),
        delete: op('Delete song by ID', 'write'),
      },
      '/scripture': { get: op('Lookup scripture reference (e.g. ?ref=John 3:16&bible=kjv)', 'read') },
      '/schedule': {
        get: op('Get current schedule', 'read'),
        put: op('Replace current schedule', 'write'),
      },
      '/schedule/items': { post: op('Append schedule item (song|scripture|media|presentation)', 'write') },
      '/schedule/items/{index}': { delete: op('Remove schedule item by index', 'write') },
      '/schedule/reorder': { post: op('Reorder schedule item', 'write') },
      '/schedule/save': { post: op('Save current schedule to .jlyw file', 'write') },
      '/schedule/open': { post: op('Open schedule from .jlyw file', 'write') },
      '/themes': {
        get: op('List themes', 'read'),
        post: op('Create theme', 'write'),
      },
      '/themes/{id}': {
        put: op('Update theme by ID', 'write'),
        delete: op('Delete theme by ID', 'write'),
      },
      '/live/next': { post: op('Advance to next slide', 'live') },
      '/live/prev': { post: op('Go to previous slide', 'live') },
      '/live/nextItem': { post: op('Go to next schedule item', 'live') },
      '/live/prevItem': { post: op('Go to previous schedule item', 'live') },
      '/live/clear': { post: op('Toggle clear text overlay', 'live') },
      '/live/logo': { post: op('Toggle logo overlay', 'live') },
      '/live/black': { post: op('Toggle black screen', 'live') },
      '/live/goto': { post: op('Go live to specific itemIndex and slideIndex', 'live') },
      '/alert': { post: op('Show or clear alert banner (empty text clears)', 'live') },
      '/timer': { post: op('Start or clear countdown timer (0 minutes clears)', 'live') },
      '/settings': {
        get: op('Get app settings (secrets masked)', 'read'),
        put: op('Update app settings', 'write'),
      },
      '/settings/displays': { get: op('List output displays', 'read') },
      '/settings/output-display': { put: op('Set output monitor displayId', 'write') },
      '/midi/map': {
        get: op('Get MIDI action map', 'read'),
        put: op('Replace MIDI action map', 'write'),
      },
      '/setup/bootstrap': { post: op('Idempotent setup: theme, MIDI map, display, optional songs folder', 'write') },
      '/connectors/jlycc/pull': { post: op('Pull service schedule from read-only app.jlycc.org connector', 'write') },
    },
  };
}

function createRateLimiter({ maxPerMinute = DEFAULT_RATE_LIMIT, windowMs = 60_000 } = {}) {
  const buckets = new Map();
  return function check(key) {
    const now = Date.now();
    const cutoff = now - windowMs;
    let timestamps = buckets.get(key);
    if (!timestamps) {
      timestamps = [];
      buckets.set(key, timestamps);
    }
    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift();
    }
    if (timestamps.length >= maxPerMinute) {
      const retryAfterSec = Math.max(1, Math.ceil((timestamps[0] + windowMs - now) / 1000));
      return { allowed: false, retryAfterSec };
    }
    timestamps.push(now);
    return { allowed: true, retryAfterSec: 0 };
  };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    let total = 0;
    const chunks = [];

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        const err = new Error('Request body exceeds 2 MB limit.');
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      if (contentType && !contentType.includes('application/json')) {
        const err = new Error('Content-Type must be application/json.');
        err.statusCode = 415;
        reject(err);
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('JSON body must be an object.');
          err.statusCode = 400;
          reject(err);
          return;
        }
        resolve(parsed);
      } catch {
        const err = new Error('Invalid JSON body.');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', reject);
  });
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

/**
 * Local REST API server built on node:http (zero external dependencies).
 * Binds 127.0.0.1 by default unless allowLan is true.
 */
function createApiServer({
  host = '127.0.0.1',
  port = 8790,
  store,
  commands,
  rateLimitPerMinute = DEFAULT_RATE_LIMIT,
  onSettingsChanged = () => {},
}) {
  let server = null;
  let actualPort = port;
  const checkRate = createRateLimiter({ maxPerMinute: rateLimitPerMinute });

  function extractBearer(req) {
    const header = String(req.headers.authorization || '');
    const m = header.match(/^Bearer\s+(.+)$/i);
    return m ? m[1].trim() : '';
  }

  function matchRoute(method, pathname) {
    // Exact routes
    const liveCmds = ['next', 'prev', 'nextItem', 'prevItem', 'clear', 'logo', 'black'];
    if (method === 'GET' && pathname === '/openapi.json') {
      return { scope: 'read', handler: async () => ({ status: 200, body: buildOpenApiSpec(actualPort) }) };
    }
    if (method === 'GET' && pathname === '/state') {
      return { scope: 'read', handler: async () => ({ status: 200, body: { ok: true, state: commands.getState() } }) };
    }
    if (method === 'GET' && pathname === '/songs') {
      return {
        scope: 'read',
        handler: async ({ url }) => ({
          status: 200,
          body: { ok: true, songs: commands.listSongs(url.searchParams.get('q') || '') },
        }),
      };
    }
    if (method === 'POST' && pathname === '/songs') {
      return {
        scope: 'write',
        handler: async ({ body }) => ({ status: 201, body: { ok: true, song: commands.saveSong(body) } }),
      };
    }
    if (method === 'POST' && pathname === '/songs/import') {
      return {
        scope: 'write',
        handler: async ({ body }) => ({ status: 201, body: commands.importSongs(body) }),
      };
    }
    if (method === 'GET' && pathname === '/scripture') {
      return {
        scope: 'read',
        handler: async ({ url }) => {
          const ref = url.searchParams.get('ref') || '';
          const bibleId = url.searchParams.get('bible') || 'kjv';
          const res = commands.lookupScripture({ bibleId, reference: ref });
          return { status: res.ok ? 200 : 400, body: res };
        },
      };
    }
    if (method === 'GET' && pathname === '/schedule') {
      return {
        scope: 'read',
        handler: async () => ({ status: 200, body: { ok: true, schedule: commands.getSchedule() } }),
      };
    }
    if (method === 'PUT' && pathname === '/schedule') {
      return {
        scope: 'write',
        handler: async ({ body }) => ({ status: 200, body: { ok: true, schedule: commands.setSchedule(body) } }),
      };
    }
    if (method === 'POST' && pathname === '/schedule/items') {
      return {
        scope: 'write',
        handler: async ({ body }) => ({ status: 201, body: commands.addScheduleItem(body) }),
      };
    }
    if (method === 'POST' && pathname === '/schedule/reorder') {
      return {
        scope: 'write',
        handler: async ({ body }) => ({ status: 200, body: commands.reorderSchedule(body) }),
      };
    }
    if (method === 'POST' && pathname === '/schedule/save') {
      return {
        scope: 'write',
        handler: async ({ body }) => ({ status: 200, body: commands.saveScheduleToPath(body.filePath) }),
      };
    }
    if (method === 'POST' && pathname === '/schedule/open') {
      return {
        scope: 'write',
        handler: async ({ body }) => ({ status: 200, body: commands.openScheduleFromPath(body.filePath) }),
      };
    }
    if (method === 'GET' && pathname === '/themes') {
      return {
        scope: 'read',
        handler: async () => ({ status: 200, body: { ok: true, themes: commands.listThemes() } }),
      };
    }
    if (method === 'POST' && pathname === '/themes') {
      return {
        scope: 'write',
        handler: async ({ body }) => ({ status: 201, body: { ok: true, theme: commands.saveTheme(body) } }),
      };
    }
    for (const cmd of liveCmds) {
      if (method === 'POST' && pathname === `/live/${cmd}`) {
        return {
          scope: 'live',
          handler: async () => ({ status: 200, body: commands.liveCommand(cmd) }),
        };
      }
    }
    if (method === 'POST' && pathname === '/live/goto') {
      return {
        scope: 'live',
        handler: async ({ body }) => ({ status: 200, body: commands.goLive(body) }),
      };
    }
    if (method === 'POST' && pathname === '/alert') {
      return {
        scope: 'live',
        handler: async ({ body }) => ({ status: 200, body: commands.setAlert(body) }),
      };
    }
    if (method === 'POST' && pathname === '/timer') {
      return {
        scope: 'live',
        handler: async ({ body }) => ({ status: 200, body: commands.startTimer(body) }),
      };
    }
    if (method === 'GET' && pathname === '/settings') {
      return {
        scope: 'read',
        handler: async () => ({ status: 200, body: { ok: true, settings: commands.getSettings() } }),
      };
    }
    if (method === 'PUT' && pathname === '/settings') {
      return {
        scope: 'write',
        handler: async ({ body }) => {
          const updated = commands.updateSettings(body);
          onSettingsChanged(updated);
          return { status: 200, body: { ok: true, settings: commands.getSettings() } };
        },
      };
    }
    if (method === 'GET' && pathname === '/settings/displays') {
      return {
        scope: 'read',
        handler: async () => ({ status: 200, body: { ok: true, displays: commands.getDisplays() } }),
      };
    }
    if (method === 'PUT' && pathname === '/settings/output-display') {
      return {
        scope: 'write',
        handler: async ({ body }) => ({ status: 200, body: commands.setOutputDisplay(body.displayId) }),
      };
    }
    if (method === 'GET' && pathname === '/midi/map') {
      return {
        scope: 'read',
        handler: async () => ({ status: 200, body: { ok: true, midiMap: commands.getMidiMap() } }),
      };
    }
    if (method === 'PUT' && pathname === '/midi/map') {
      return {
        scope: 'write',
        handler: async ({ body }) => {
          const res = commands.setMidiMap(body);
          onSettingsChanged(store.getSettings());
          return { status: 200, body: res };
        },
      };
    }
    if (method === 'POST' && pathname === '/setup/bootstrap') {
      return {
        scope: 'write',
        handler: async ({ body }) => {
          const res = commands.bootstrap(body);
          onSettingsChanged(store.getSettings());
          return { status: 200, body: res };
        },
      };
    }
    if (method === 'POST' && pathname === '/connectors/jlycc/pull') {
      return {
        scope: 'write',
        handler: async ({ body }) => {
          const res = await commands.pullJlycc(body);
          return { status: res.ok ? 200 : res.notWired ? 501 : 400, body: res };
        },
      };
    }

    // Parameterized routes
    let m;
    if ((m = pathname.match(/^\/songs\/([^/]+)$/))) {
      const id = decodeURIComponent(m[1]);
      if (method === 'GET') {
        return {
          scope: 'read',
          handler: async () => {
            const song = commands.getSong(id);
            return song ? { status: 200, body: { ok: true, song } } : { status: 404, body: { ok: false, error: 'Song not found.' } };
          },
        };
      }
      if (method === 'PUT') {
        return {
          scope: 'write',
          handler: async ({ body }) => ({ status: 200, body: { ok: true, song: commands.saveSong({ ...body, id }) } }),
        };
      }
      if (method === 'DELETE') {
        return {
          scope: 'write',
          handler: async () => ({ status: 200, body: commands.deleteSong(id) }),
        };
      }
    }
    if ((m = pathname.match(/^\/schedule\/items\/(\d+)$/))) {
      const idx = Number(m[1]);
      if (method === 'DELETE') {
        return {
          scope: 'write',
          handler: async () => ({ status: 200, body: commands.removeScheduleItem(idx) }),
        };
      }
    }
    if ((m = pathname.match(/^\/themes\/([^/]+)$/))) {
      const id = decodeURIComponent(m[1]);
      if (method === 'PUT') {
        return {
          scope: 'write',
          handler: async ({ body }) => ({ status: 200, body: { ok: true, theme: commands.saveTheme({ ...body, id }) } }),
        };
      }
      if (method === 'DELETE') {
        return {
          scope: 'write',
          handler: async () => ({ status: 200, body: commands.deleteTheme(id) }),
        };
      }
    }

    return null;
  }

  async function handleRequest(req, res) {
    const method = String(req.method || 'GET').toUpperCase();
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    } catch {
      sendJson(res, 400, { ok: false, error: 'Invalid request URL.' });
      return;
    }
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    // Rate limit by client IP before auth work
    const clientKey = req.socket?.remoteAddress || 'unknown';
    const rate = checkRate(clientKey);
    if (!rate.allowed) {
      sendJson(
        res,
        429,
        { ok: false, error: 'Rate limit exceeded. Try again later.' },
        { 'Retry-After': String(rate.retryAfterSec) }
      );
      return;
    }

    // Auth (Bearer token hashed in SQLite, constant-time compare)
    const rawToken = extractBearer(req);
    const tokenInfo = rawToken ? store.verifyToken(rawToken) : null;
    if (!tokenInfo) {
      sendJson(res, 401, { ok: false, error: 'Missing or invalid Bearer token.' });
      return;
    }

    const route = matchRoute(method, pathname);
    if (!route) {
      sendJson(res, 404, { ok: false, error: `Route not found: ${method} ${pathname}` });
      return;
    }

    if (!hasScope(tokenInfo.scope, route.scope)) {
      if (method !== 'GET') {
        store.logAudit({
          tokenId: tokenInfo.id,
          tokenName: tokenInfo.name,
          scope: tokenInfo.scope,
          method,
          path: pathname,
          status: 403,
          summary: `Denied (requires ${route.scope})`,
        });
      }
      sendJson(res, 403, { ok: false, error: `Token scope "${tokenInfo.scope}" lacks required scope "${route.scope}".` });
      return;
    }

    let body = {};
    if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
      try {
        body = await readJsonBody(req);
      } catch (err) {
        const status = err.statusCode || 400;
        store.logAudit({
          tokenId: tokenInfo.id,
          tokenName: tokenInfo.name,
          scope: tokenInfo.scope,
          method,
          path: pathname,
          status,
          summary: err.message,
        });
        sendJson(res, status, { ok: false, error: err.message });
        return;
      }
    }

    try {
      const result = await route.handler({ url, body, token: tokenInfo });
      if (method !== 'GET') {
        store.logAudit({
          tokenId: tokenInfo.id,
          tokenName: tokenInfo.name,
          scope: tokenInfo.scope,
          method,
          path: pathname,
          status: result.status,
          summary: result.body && result.body.error ? result.body.error : 'ok',
        });
      }
      sendJson(res, result.status, result.body);
    } catch (err) {
      const status = err.statusCode || 400;
      if (method !== 'GET') {
        store.logAudit({
          tokenId: tokenInfo.id,
          tokenName: tokenInfo.name,
          scope: tokenInfo.scope,
          method,
          path: pathname,
          status,
          summary: err.message || 'error',
        });
      }
      sendJson(res, status, { ok: false, error: err.message || 'Request failed.' });
    }
  }

  function start() {
    return new Promise((resolve, reject) => {
      server = http.createServer((req, res) => {
        handleRequest(req, res).catch((err) => {
          if (!res.headersSent) {
            sendJson(res, 500, { ok: false, error: err.message || 'Internal server error.' });
          }
        });
      });
      server.once('error', reject);
      server.listen(port, host, () => {
        const addr = server.address();
        actualPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve({ host, port: actualPort });
      });
    });
  }

  function stop() {
    if (!server) return Promise.resolve();
    return new Promise((resolve) => {
      server.close(() => {
        server = null;
        resolve();
      });
    });
  }

  return {
    start,
    stop,
    getPort: () => actualPort,
    getHost: () => host,
  };
}

module.exports = { createApiServer, buildOpenApiSpec, hasScope };
