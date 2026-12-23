'use strict';

const http = require('node:http');
const { URL } = require('node:url');

const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB
const DEFAULT_RATE_LIMIT = 120; // requests per minute per client key
const AUDIT_401_COALESCE_MS = 60_000;

const SCOPE_GRANTS = {
  read: new Set(['read']),
  live: new Set(['read', 'live']),
  write: new Set(['read', 'live', 'write']),
};

function hasScope(tokenScope, requiredScope) {
  const granted = SCOPE_GRANTS[tokenScope];
  return Boolean(granted && granted.has(requiredScope));
}

function compileRoutePattern(openApiPath) {
  const paramNames = [];
  const regexStr = openApiPath
    .split('/')
    .map((seg) => {
      const m = seg.match(/^\{([a-zA-Z0-9_]+)\}$/);
      if (m) {
        paramNames.push(m[1]);
        return '([^/]+)';
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return { regex: new RegExp(`^${regexStr}$`), paramNames };
}

/**
 * Single route table driving both request matching and OpenAPI generation.
 */
function buildRouteTable(deps = {}) {
  const {
    commands = null,
    store = null,
    getActualPort = () => 8790,
    onSettingsChanged = () => {},
  } = deps;

  const liveCmds = ['next', 'prev', 'nextItem', 'prevItem', 'clear', 'logo', 'black'];
  const liveSummaries = {
    next: 'Advance to next slide',
    prev: 'Go to previous slide',
    nextItem: 'Go to next schedule item',
    prevItem: 'Go to previous schedule item',
    clear: 'Toggle clear text overlay',
    logo: 'Toggle logo overlay',
    black: 'Toggle black screen',
  };

  const rawRoutes = [
    {
      method: 'GET',
      path: '/openapi.json',
      scope: 'read',
      summary: 'Get OpenAPI specification',
      handler: async () => ({ status: 200, body: buildOpenApiSpec(getActualPort()) }),
    },
    {
      method: 'GET',
      path: '/state',
      scope: 'read',
      summary: 'Get current presentation state',
      handler: async () => ({ status: 200, body: { ok: true, state: commands.getState() } }),
    },
    {
      method: 'GET',
      path: '/songs',
      scope: 'read',
      summary: 'List or search songs',
      handler: async ({ url }) => ({
        status: 200,
        body: { ok: true, songs: commands.listSongs(url.searchParams.get('q') || '') },
      }),
    },
    {
      method: 'POST',
      path: '/songs',
      scope: 'write',
      summary: 'Create song',
      handler: async ({ body }) => ({ status: 201, body: { ok: true, song: commands.saveSong(body) } }),
    },
    {
      method: 'POST',
      path: '/songs/import',
      scope: 'write',
      summary: 'Batch import songs from lyrics text or JSON array',
      handler: async ({ body }) => ({ status: 201, body: commands.importSongs(body) }),
    },
    {
      method: 'GET',
      path: '/songs/{id}',
      scope: 'read',
      summary: 'Get song by ID',
      handler: async ({ params }) => {
        const song = commands.getSong(params.id);
        return song
          ? { status: 200, body: { ok: true, song } }
          : { status: 404, body: { ok: false, error: 'Song not found.' } };
      },
    },
    {
      method: 'PUT',
      path: '/songs/{id}',
      scope: 'write',
      summary: 'Update song by ID',
      handler: async ({ params, body }) => ({
        status: 200,
        body: { ok: true, song: commands.saveSong({ ...body, id: params.id }) },
      }),
    },
    {
      method: 'DELETE',
      path: '/songs/{id}',
      scope: 'write',
      summary: 'Delete song by ID',
      handler: async ({ params }) => ({ status: 200, body: commands.deleteSong(params.id) }),
    },
    {
      method: 'GET',
      path: '/scripture',
      scope: 'read',
      summary: 'Lookup scripture reference (e.g. ?ref=John 3:16&bible=kjv)',
      handler: async ({ url }) => {
        const ref = url.searchParams.get('ref') || '';
        const bibleId = url.searchParams.get('bible') || 'kjv';
        const res = commands.lookupScripture({ bibleId, reference: ref });
        return { status: res.ok ? 200 : 400, body: res };
      },
    },
    {
      method: 'GET',
      path: '/schedule',
      scope: 'read',
      summary: 'Get current schedule',
      handler: async () => ({ status: 200, body: { ok: true, schedule: commands.getSchedule() } }),
    },
    {
      method: 'PUT',
      path: '/schedule',
      scope: 'write',
      summary: 'Replace current schedule',
      handler: async ({ body }) => ({ status: 200, body: { ok: true, schedule: commands.setSchedule(body) } }),
    },
    {
      method: 'POST',
      path: '/schedule/items',
      scope: 'write',
      summary: 'Append schedule item (song|scripture|media|presentation)',
      handler: async ({ body }) => ({ status: 201, body: commands.addScheduleItem(body) }),
    },
    {
      method: 'DELETE',
      path: '/schedule/items/{index}',
      scope: 'write',
      summary: 'Remove schedule item by index',
      handler: async ({ params }) => {
        if (!/^\d+$/.test(params.index)) {
          const err = new Error('Schedule item index must be a non-negative integer.');
          err.statusCode = 400;
          throw err;
        }
        return { status: 200, body: commands.removeScheduleItem(Number(params.index)) };
      },
    },
    {
      method: 'POST',
      path: '/schedule/reorder',
      scope: 'write',
      summary: 'Reorder schedule item',
      handler: async ({ body }) => ({ status: 200, body: commands.reorderSchedule(body) }),
    },
    {
      method: 'POST',
      path: '/schedule/save',
      scope: 'write',
      summary: 'Save current schedule to .jlyw file inside schedules directory',
      handler: async ({ body }) => ({ status: 200, body: commands.saveScheduleToPath(body.filePath) }),
    },
    {
      method: 'POST',
      path: '/schedule/open',
      scope: 'write',
      summary: 'Open schedule from .jlyw file inside schedules directory',
      handler: async ({ body }) => ({ status: 200, body: commands.openScheduleFromPath(body.filePath) }),
    },
    {
      method: 'GET',
      path: '/themes',
      scope: 'read',
      summary: 'List themes',
      handler: async () => ({ status: 200, body: { ok: true, themes: commands.listThemes() } }),
    },
    {
      method: 'POST',
      path: '/themes',
      scope: 'write',
      summary: 'Create theme',
      handler: async ({ body }) => ({ status: 201, body: { ok: true, theme: commands.saveTheme(body) } }),
    },
    {
      method: 'PUT',
      path: '/themes/{id}',
      scope: 'write',
      summary: 'Update theme by ID',
      handler: async ({ params, body }) => ({
        status: 200,
        body: { ok: true, theme: commands.saveTheme({ ...body, id: params.id }) },
      }),
    },
    {
      method: 'DELETE',
      path: '/themes/{id}',
      scope: 'write',
      summary: 'Delete theme by ID',
      handler: async ({ params }) => ({ status: 200, body: commands.deleteTheme(params.id) }),
    },
    ...liveCmds.map((cmd) => ({
      method: 'POST',
      path: `/live/${cmd}`,
      scope: 'live',
      summary: liveSummaries[cmd],
      handler: async () => ({ status: 200, body: commands.liveCommand(cmd) }),
    })),
    {
      method: 'POST',
      path: '/live/goto',
      scope: 'live',
      summary: 'Go live to specific itemIndex and slideIndex',
      handler: async ({ body }) => ({ status: 200, body: commands.goLive(body) }),
    },
    {
      method: 'POST',
      path: '/alert',
      scope: 'live',
      summary: 'Show or clear alert banner (empty text clears)',
      handler: async ({ body }) => ({ status: 200, body: commands.setAlert(body) }),
    },
    {
      method: 'POST',
      path: '/timer',
      scope: 'live',
      summary: 'Start or clear countdown timer (0 minutes clears)',
      handler: async ({ body }) => ({ status: 200, body: commands.startTimer(body) }),
    },
    {
      method: 'GET',
      path: '/marks',
      scope: 'read',
      summary: 'List video marks and loop settings (?videoId=...)',
      handler: async ({ url }) => ({
        status: 200,
        body: commands.listMarks(url.searchParams.get('videoId') || ''),
      }),
    },
    {
      method: 'POST',
      path: '/marks',
      scope: 'write',
      summary: 'Add a video mark at time with optional name',
      handler: async ({ body }) => ({ status: 201, body: commands.addMark(body) }),
    },
    {
      method: 'PUT',
      path: '/marks/loop',
      scope: 'write',
      summary: 'Set video loop start/end/on/startOffset',
      handler: async ({ body }) => ({ status: 200, body: commands.setLoop(body) }),
    },
    {
      method: 'POST',
      path: '/marks/jump',
      scope: 'live',
      summary: 'Jump video playback to a mark id',
      handler: async ({ body }) => ({ status: 200, body: commands.jumpToMark(body) }),
    },
    {
      method: 'DELETE',
      path: '/marks/{id}',
      scope: 'write',
      summary: 'Delete a video mark by ID (?videoId=...)',
      handler: async ({ params, url }) => ({
        status: 200,
        body: commands.deleteMark({ videoId: url.searchParams.get('videoId') || '', id: params.id }),
      }),
    },
    {
      method: 'GET',
      path: '/settings',
      scope: 'read',
      summary: 'Get app settings (secrets masked)',
      handler: async () => ({ status: 200, body: { ok: true, settings: commands.getSettings() } }),
    },
    {
      method: 'PUT',
      path: '/settings',
      scope: 'write',
      summary: 'Update safe app settings (security-sensitive keys are UI-only)',
      handler: async ({ body }) => {
        const updated = commands.updateSettings(body, { allowSensitive: false });
        onSettingsChanged(updated);
        return { status: 200, body: { ok: true, settings: commands.getSettings() } };
      },
    },
    {
      method: 'GET',
      path: '/settings/displays',
      scope: 'read',
      summary: 'List output displays',
      handler: async () => ({ status: 200, body: { ok: true, displays: commands.getDisplays() } }),
    },
    {
      method: 'PUT',
      path: '/settings/output-display',
      scope: 'write',
      summary: 'Set output monitor displayId',
      handler: async ({ body }) => ({ status: 200, body: commands.setOutputDisplay(body.displayId) }),
    },
    {
      method: 'GET',
      path: '/midi/map',
      scope: 'read',
      summary: 'Get MIDI action map',
      handler: async () => ({ status: 200, body: { ok: true, midiMap: commands.getMidiMap() } }),
    },
    {
      method: 'PUT',
      path: '/midi/map',
      scope: 'write',
      summary: 'Replace MIDI action map',
      handler: async ({ body }) => {
        const res = commands.setMidiMap(body);
        onSettingsChanged(store.getSettings());
        return { status: 200, body: res };
      },
    },
    {
      method: 'POST',
      path: '/setup/bootstrap',
      scope: 'write',
      summary: 'Idempotent setup: theme, MIDI map, display, optional approved songs folder',
      handler: async ({ body }) => {
        const res = commands.bootstrap(body);
        onSettingsChanged(store.getSettings());
        return { status: 200, body: res };
      },
    },
    {
      method: 'POST',
      path: '/connectors/jlycc/pull',
      scope: 'write',
      summary: 'Pull service schedule from read-only app.jlycc.org connector',
      handler: async ({ body }) => {
        const res = await commands.pullJlycc(body);
        return { status: res.ok ? 200 : res.notWired ? 501 : 400, body: res };
      },
    },
    {
      method: 'GET',
      path: '/shares',
      scope: 'read',
      summary: 'List presenter share links (operator only; token hashes never exposed)',
      handler: async () => ({ status: 200, body: { ok: true, shares: commands.listShares() } }),
    },
    {
      method: 'POST',
      path: '/shares',
      scope: 'write',
      summary: 'Create a presenter share link for selected collections or schedule items',
      handler: async ({ body }) => {
        const res = commands.createShare(body);
        return { status: 201, body: res };
      },
    },
    {
      method: 'DELETE',
      path: '/shares/{id}',
      scope: 'write',
      summary: 'Revoke a presenter share link immediately',
      handler: async ({ params }) => ({ status: 200, body: commands.revokeShare(params.id) }),
    },
    {
      method: 'POST',
      path: '/shares/{id}/handover',
      scope: 'live',
      summary: 'Hand over or take back live control for a presenter share link',
      handler: async ({ params, body }) => ({
        status: 200,
        body: commands.handoverShare({ id: params.id, active: body && body.active !== undefined ? Boolean(body.active) : true }),
      }),
    },
  ];

  return rawRoutes.map((r) => ({ ...r, ...compileRoutePattern(r.path) }));
}

function buildOpenApiSpec(port = 8790) {
  const bearer = [{ bearerAuth: [] }];
  const paths = {};
  for (const route of buildRouteTable()) {
    const methodKey = route.method.toLowerCase();
    if (!paths[route.path]) paths[route.path] = {};
    paths[route.path][methodKey] = {
      summary: route.summary,
      security: bearer,
      'x-required-scope': route.scope,
      responses: {
        '200': { description: 'OK' },
        '400': { description: 'Bad Request' },
        '401': { description: 'Unauthorized' },
        '403': { description: 'Forbidden' },
        '421': { description: 'Misdirected Request' },
        '429': { description: 'Too Many Requests' },
      },
    };
  }

  return {
    openapi: '3.0.3',
    info: {
      title: 'My Worship Local API',
      version: '1.5.0',
      description: 'Local REST API for AI-controlled setup and live worship presentation.',
    },
    servers: [{ url: `http://127.0.0.1:${port}` }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer' },
      },
    },
    paths,
  };
}

function createRateLimiter({ maxPerMinute = DEFAULT_RATE_LIMIT, windowMs = 60_000 } = {}) {
  const buckets = new Map();

  function pruneBucket(key, cutoff) {
    const timestamps = buckets.get(key);
    if (!timestamps) return null;
    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift();
    }
    if (timestamps.length === 0) {
      buckets.delete(key);
      return null;
    }
    return timestamps;
  }

  return function check(key) {
    const now = Date.now();
    const cutoff = now - windowMs;
    if (buckets.size > 100) {
      for (const k of buckets.keys()) {
        pruneBucket(k, cutoff);
      }
    }
    let timestamps = pruneBucket(key, cutoff);
    if (!timestamps) {
      timestamps = [];
      buckets.set(key, timestamps);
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
  allowLan = false,
  store,
  commands,
  rateLimitPerMinute = DEFAULT_RATE_LIMIT,
  onSettingsChanged = () => {},
}) {
  let server = null;
  let actualPort = port;
  const isLoopbackOnly = !allowLan && (host === '127.0.0.1' || host === 'localhost');
  const checkRate = createRateLimiter({ maxPerMinute: rateLimitPerMinute });
  const recent401ByIp = new Map();
  const routes = buildRouteTable({
    commands,
    store,
    getActualPort: () => actualPort,
    onSettingsChanged,
  });

  function extractBearer(req) {
    const header = String(req.headers.authorization || '');
    const m = header.match(/^Bearer\s+(.+)$/i);
    return m ? m[1].trim() : '';
  }

  function isValidLoopbackHost(hostHeader) {
    if (!hostHeader) return false;
    const h = String(hostHeader).trim().toLowerCase();
    return (
      h === '127.0.0.1' ||
      h === 'localhost' ||
      h === `127.0.0.1:${actualPort}` ||
      h === `localhost:${actualPort}`
    );
  }

  function matchRoute(method, pathname) {
    for (const route of routes) {
      if (route.method !== method) continue;
      const m = pathname.match(route.regex);
      if (!m) continue;
      const params = {};
      for (let i = 0; i < route.paramNames.length; i += 1) {
        try {
          params[route.paramNames[i]] = decodeURIComponent(m[i + 1]);
        } catch {
          const err = new Error('Malformed URL encoding.');
          err.statusCode = 400;
          throw err;
        }
      }
      return { scope: route.scope, handler: route.handler, params };
    }
    return null;
  }

  async function handleRequest(req, res) {
    const method = String(req.method || 'GET').toUpperCase();

    // DNS rebinding guard when bound to loopback only
    if (isLoopbackOnly && !isValidLoopbackHost(req.headers.host)) {
      sendJson(res, 421, { ok: false, error: 'Misdirected Request: invalid Host header.' });
      return;
    }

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
      const now = Date.now();
      if (recent401ByIp.size > 100) {
        const cutoff = now - AUDIT_401_COALESCE_MS;
        for (const [ip, ts] of recent401ByIp.entries()) {
          if (ts <= cutoff) recent401ByIp.delete(ip);
        }
      }
      const lastLogged = recent401ByIp.get(clientKey) || 0;
      if (now - lastLogged >= AUDIT_401_COALESCE_MS) {
        recent401ByIp.set(clientKey, now);
        store.logAudit({
          tokenId: '',
          tokenName: '',
          scope: '',
          method,
          path: pathname,
          status: 401,
          summary: `Unauthorized from ${clientKey}`,
        });
      }
      sendJson(res, 401, { ok: false, error: 'Missing or invalid Bearer token.' });
      return;
    }

    let route;
    try {
      route = matchRoute(method, pathname);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: err.message || 'Invalid request path.' });
      return;
    }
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
      const result = await route.handler({ url, body, params: route.params, token: tokenInfo });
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

module.exports = { createApiServer, buildOpenApiSpec, buildRouteTable, hasScope };
