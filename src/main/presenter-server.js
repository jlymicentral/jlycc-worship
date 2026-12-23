'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const { WebSocketServer } = require('ws');
const {
  escapeHtml,
  formatRemaining,
  isShareExpired,
  isItemInScope,
  derivePresenterState,
  validatePresenterAction,
  projectItemForPresenter,
  createBadTokenLimiter,
  createActionLimiter,
} = require('../core/presenter-share');

const MAX_BODY_BYTES = 16 * 1024;
const EXPIRED_MSG = 'This link has expired, ask the operator for a new one';

function buildSecurityHeaders(nonce) {
  const csp = [
    "default-src 'none'",
    nonce ? `script-src 'nonce-${nonce}'` : "script-src 'none'",
    "style-src 'unsafe-inline'",
    "connect-src 'self' ws: wss:",
    "img-src 'self' data:",
    "font-src 'none'",
    "media-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body, 'utf8'),
    ...buildSecurityHeaders(''),
    ...extraHeaders,
  });
  res.end(body);
}

function sendHtml(res, status, html, nonce = '') {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(html, 'utf8'),
    ...buildSecurityHeaders(nonce),
  });
  res.end(html);
}

function renderExpiredPage() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Link Expired — My Worship</title>
  <style>
    body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
      background:#0f172a; color:#f8fafc; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; padding:24px; }
    .card { max-width:440px; width:100%; background:#1e293b; border:1px solid #334155;
      border-radius:12px; padding:28px; text-align:center; }
    h1 { margin:0 0 12px; font-size:22px; color:#f87171; }
    p { margin:0; color:#cbd5e1; line-height:1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Link Expired</h1>
    <p>${escapeHtml(EXPIRED_MSG)}</p>
  </div>
</body>
</html>`;
}

function renderNotFoundPage() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Not Found — My Worship</title>
  <style>
    body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
      background:#0f172a; color:#f8fafc; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; padding:24px; }
    .card { max-width:420px; width:100%; background:#1e293b; border:1px solid #334155;
      border-radius:12px; padding:28px; text-align:center; }
    h1 { margin:0 0 12px; font-size:20px; }
    p { margin:0; color:#94a3b8; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Not Found</h1>
    <p>Invalid presenter link.</p>
  </div>
</body>
</html>`;
}

function renderPresenterHtml(initialPayload, token, nonce) {
  const safeLabel = escapeHtml(initialPayload.label);
  const safeState = escapeHtml(initialPayload.presenterState);
  const safeRemaining = escapeHtml(initialPayload.remainingText);
  // Escape JSON safely for inline script (prevent </script> breakout and HTML injection)
  const bootstrapJson = JSON.stringify({
    label: initialPayload.label,
    presenterState: initialPayload.presenterState,
    remainingText: initialPayload.remainingText,
    requireRequest: initialPayload.requireRequest,
    requestPending: initialPayload.requestPending,
    items: initialPayload.items,
    activeSlideIndex: initialPayload.activeSlideIndex,
    lastActivity: initialPayload.lastActivity,
  })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  const safeBasePath = `/p/${encodeURIComponent(token)}`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${safeLabel} — Presenter</title>
  <style>
    :root { --bg:#0f172a; --panel:#1e293b; --border:#334155; --text:#f8fafc; --muted:#94a3b8; --accent:#3b82f6; --ok:#22c55e; --warn:#f59e0b; --err:#ef4444; }
    * { box-sizing:border-box; }
    body { margin:0; background:var(--bg); color:var(--text); font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }
    header { position:sticky; top:0; z-index:10; background:#0b1220; border-bottom:1px solid var(--border); padding:12px 16px; display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; }
    .title-wrap { min-width:0; }
    h1 { margin:0; font-size:17px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .meta { font-size:12px; color:var(--muted); margin-top:2px; }
    .badge { display:inline-block; padding:3px 9px; border-radius:999px; font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.04em; }
    .badge-preview { background:#334155; color:#e2e8f0; }
    .badge-unlocked { background:#14532d; color:#86efac; }
    .badge-locked { background:#78350f; color:#fde68a; }
    .controls { background:var(--panel); border-bottom:1px solid var(--border); padding:12px 16px; display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:center; }
    button { border:1px solid var(--border); background:#334155; color:var(--text); border-radius:8px; padding:10px 18px; font-size:15px; font-weight:600; cursor:pointer; }
    button.primary { background:var(--accent); border-color:var(--accent); }
    button:disabled { opacity:0.45; cursor:not-allowed; }
    .activity { font-size:12px; color:var(--muted); text-align:center; padding:6px 16px; border-bottom:1px solid var(--border); background:#111827; min-height:28px; }
    main { max-width:960px; margin:0 auto; padding:16px; }
    .item { background:var(--panel); border:1px solid var(--border); border-radius:10px; margin-bottom:16px; overflow:hidden; }
    .item-head { padding:10px 14px; background:#0f172a; border-bottom:1px solid var(--border); display:flex; justify-content:space-between; align-items:center; gap:8px; }
    .item-title { font-weight:700; font-size:15px; }
    .slides { display:grid; grid-template-columns:repeat(auto-fill, minmax(180px, 1fr)); gap:10px; padding:12px; }
    .slide { border:1px solid var(--border); background:#0b1220; border-radius:8px; padding:10px; min-height:92px; display:flex; flex-direction:column; justify-content:space-between; cursor:default; text-align:left; }
    .slide.clickable { cursor:pointer; }
    .slide.clickable:hover { border-color:var(--accent); }
    .slide.live { border:2px solid var(--ok); background:#0d231a; }
    .slide-lbl { font-size:11px; color:var(--muted); margin-bottom:4px; }
    .slide-txt { font-size:13px; line-height:1.35; white-space:pre-wrap; word-break:break-word; color:#e2e8f0; }
    .empty { text-align:center; color:var(--muted); padding:32px; }
    .notice { background:#1e293b; border:1px solid #475569; border-radius:8px; padding:10px 14px; margin-bottom:12px; font-size:13px; color:#e2e8f0; }
  </style>
</head>
<body>
  <header>
    <div class="title-wrap">
      <h1 id="p-label">${safeLabel}</h1>
      <div class="meta" id="p-meta">${safeRemaining}</div>
    </div>
    <span class="badge badge-${safeState}" id="p-badge">${safeState}</span>
  </header>
  <div class="controls" id="p-controls"></div>
  <div class="activity" id="p-activity">Ready</div>
  <main id="p-main"></main>
  <script nonce="${escapeHtml(nonce)}">
    (function () {
      const BASE = ${JSON.stringify(safeBasePath)};
      let state = ${bootstrapJson};
      const elBadge = document.getElementById('p-badge');
      const elMeta = document.getElementById('p-meta');
      const elControls = document.getElementById('p-controls');
      const elActivity = document.getElementById('p-activity');
      const elMain = document.getElementById('p-main');

      function setBadge(st) {
        elBadge.textContent = st;
        elBadge.className = 'badge badge-' + (st === 'unlocked' ? 'unlocked' : st === 'locked' ? 'locked' : 'preview');
      }

      function showNotice(text) {
        elActivity.textContent = text;
      }

      async function postJson(subPath, body) {
        try {
          const res = await fetch(BASE + subPath, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body || {}),
          });
          const data = await res.json().catch(() => ({}));
          if (res.status === 410) {
            document.body.innerHTML = '<div style="padding:40px;text-align:center;color:#f87171;">This link has expired, ask the operator for a new one</div>';
            return;
          }
          if (!res.ok) {
            showNotice(data.error || 'Action denied.');
            return;
          }
          if (data.state) {
            state = data.state;
            render();
          }
        } catch {
          showNotice('Connection error.');
        }
      }

      function renderControls() {
        elControls.innerHTML = '';
        if (state.presenterState === 'unlocked') {
          const prev = document.createElement('button');
          prev.textContent = '◀ Prev';
          prev.addEventListener('click', () => postJson('/action', { action: 'prev' }));
          const next = document.createElement('button');
          next.className = 'primary';
          next.textContent = 'Next ▶';
          next.addEventListener('click', () => postJson('/action', { action: 'next' }));
          elControls.appendChild(prev);
          elControls.appendChild(next);
        } else if (state.requireRequest) {
          const ask = document.createElement('button');
          ask.className = 'primary';
          ask.disabled = Boolean(state.requestPending);
          ask.textContent = state.requestPending ? 'Waiting for operator approval…' : 'Ask for control';
          ask.addEventListener('click', () => postJson('/request', {}));
          elControls.appendChild(ask);
        } else {
          const info = document.createElement('span');
          info.style.color = '#94a3b8';
          info.style.fontSize = '13px';
          info.textContent = state.presenterState === 'locked'
            ? 'Controls locked by operator.'
            : 'Preview mode (read-only until operator goes live or hands over control).';
          elControls.appendChild(info);
        }
      }

      function renderItems() {
        elMain.innerHTML = '';
        const items = Array.isArray(state.items) ? state.items : [];
        if (items.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'empty';
          empty.textContent = 'No shared slides in this link yet.';
          elMain.appendChild(empty);
          return;
        }
        items.forEach((item) => {
          const card = document.createElement('section');
          card.className = 'item';
          const head = document.createElement('div');
          head.className = 'item-head';
          const title = document.createElement('div');
          title.className = 'item-title';
          title.textContent = item.title;
          const status = document.createElement('span');
          status.className = 'meta';
          status.textContent = item.isLive ? 'LIVE' : item.type;
          head.appendChild(title);
          head.appendChild(status);
          card.appendChild(head);

          const grid = document.createElement('div');
          grid.className = 'slides';
          const canJump = state.presenterState === 'unlocked' && item.isLive;
          (item.slides || []).forEach((slide) => {
            const tile = document.createElement('button');
            tile.type = 'button';
            tile.className = 'slide' + (canJump ? ' clickable' : '') + (item.isLive && slide.index === item.liveSlideIndex ? ' live' : '');
            tile.disabled = !canJump;
            const lbl = document.createElement('div');
            lbl.className = 'slide-lbl';
            lbl.textContent = 'Slide ' + (slide.index + 1) + (slide.label ? ' — ' + slide.label : '');
            const txt = document.createElement('div');
            txt.className = 'slide-txt';
            txt.textContent = slide.text || (slide.hasBackground ? '(Background slide)' : '(Empty slide)');
            tile.appendChild(lbl);
            tile.appendChild(txt);
            if (canJump) {
              tile.addEventListener('click', () => postJson('/action', { action: 'jump', itemId: item.id, slideIndex: slide.index }));
            }
            grid.appendChild(tile);
          });
          card.appendChild(grid);
          elMain.appendChild(card);
        });
      }

      function render() {
        elMeta.textContent = state.remainingText || '';
        setBadge(state.presenterState || 'preview');
        renderControls();
        renderItems();
        if (state.lastActivity) {
          showNotice(state.lastActivity.who + ': ' + state.lastActivity.what);
        }
      }

      async function refresh() {
        try {
          const res = await fetch(BASE + '/state', { cache: 'no-store' });
          if (res.status === 410) {
            document.body.innerHTML = '<div style="padding:40px;text-align:center;color:#f87171;">This link has expired, ask the operator for a new one</div>';
            return;
          }
          if (!res.ok) return;
          const data = await res.json();
          if (data && data.state) {
            state = data.state;
            render();
          }
        } catch {}
      }

      render();
      setInterval(refresh, 3000);
    }());
  </script>
</body>
</html>`;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        const err = new Error('Request body too large.');
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('JSON body must be an object.');
          err.statusCode = 400;
          return reject(err);
        }
        resolve(parsed);
      } catch {
        const err = new Error('Invalid JSON.');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

/**
 * Dedicated, strictly isolated HTTP + WebSocket listener for presenter share links.
 * NEVER serves operator remote, API, or MCP routes.
 * NEVER logs raw presenter tokens.
 */
function createPresenterServer({
  host = '127.0.0.1',
  port = 8785,
  store,
  presentationState,
  now = () => Date.now(),
  onActivity = () => {},
  onRequestControl = () => {},
  badTokenMaxAttempts = 10,
  badTokenWindowMs = 60_000,
  badTokenLockoutMs = 5 * 60_000,
  actionMaxPerMin = 60,
}) {
  let httpServer = null;
  let wss = null;
  let actualPort = port;
  const wasUnlockedByShareId = new Map();
  const wsClientsByShareId = new Map();
  const badTokenLimiter = createBadTokenLimiter({
    maxAttempts: badTokenMaxAttempts,
    windowMs: badTokenWindowMs,
    lockoutMs: badTokenLockoutMs,
    now,
  });
  const checkActionRate = createActionLimiter({
    maxPerWindow: actionMaxPerMin,
    windowMs: 60_000,
    now,
  });

  function getCollectionsById() {
    const map = new Map();
    if (store && typeof store.listCollections === 'function') {
      for (const col of store.listCollections()) {
        map.set(col.id, col);
      }
    }
    return map;
  }

  function buildScopedPayload(share) {
    const nowMs = now();
    const snap = presentationState.getSnapshot();
    const collectionsById = getCollectionsById();
    const liveItem = snap.liveItem || null;
    const prevUnlocked = Boolean(wasUnlockedByShareId.get(share.id));
    const presenterState = derivePresenterState(share, {
      liveItem,
      collectionsById,
      nowMs,
      wasUnlocked: prevUnlocked,
    });
    if (presenterState === 'unlocked') {
      wasUnlockedByShareId.set(share.id, true);
    }

    const scheduleItems = (snap.schedule && Array.isArray(snap.schedule.items)) ? snap.schedule.items : [];
    const scopedItems = scheduleItems
      .filter((it) => isItemInScope(it, share.scope, collectionsById))
      .map((it) => projectItemForPresenter(it, liveItem ? liveItem.id : '', snap.liveSlideIndex));

    const lastActivity = Array.isArray(share.activity) && share.activity.length > 0
      ? share.activity[0]
      : null;

    return {
      label: share.label,
      presenterState,
      remainingText: formatRemaining(Date.parse(share.expiresAt), nowMs),
      requireRequest: Boolean(share.requireRequest),
      requestPending: Boolean(share.requestPending),
      items: scopedItems,
      activeSlideIndex: liveItem && isItemInScope(liveItem, share.scope, collectionsById) ? snap.liveSlideIndex : -1,
      lastActivity,
    };
  }

  function broadcastShareUpdate(shareId) {
    const clients = wsClientsByShareId.get(shareId);
    if (!clients || clients.size === 0) return;
    const share = store.getPresenterShareById(shareId);
    if (!share || isShareExpired(share, now())) {
      const msg = JSON.stringify({ type: 'expired', error: EXPIRED_MSG });
      for (const ws of clients) {
        try { ws.send(msg); ws.close(1008, 'Expired'); } catch {}
      }
      wsClientsByShareId.delete(shareId);
      return;
    }
    const payload = JSON.stringify({ type: 'state', state: buildScopedPayload(share) });
    for (const ws of clients) {
      if (ws.readyState === ws.OPEN) ws.send(payload);
    }
  }

  function broadcastAll() {
    for (const shareId of Array.from(wsClientsByShareId.keys())) {
      broadcastShareUpdate(shareId);
    }
  }

  function executeValidatedAction(share, validated) {
    const nowMs = now();
    if (validated.action === 'next') {
      presentationState.nextSlide();
    } else if (validated.action === 'prev') {
      presentationState.prevSlide();
    } else if (validated.action === 'jump') {
      presentationState.setLiveSlide(validated.slideIndex);
    }
    const what = validated.action === 'jump'
      ? `jumped to slide ${validated.slideIndex + 1}`
      : validated.action === 'next' ? 'next slide' : 'previous slide';
    const updated = store.updatePresenterShare(share.id, {
      lastSeenAt: new Date(nowMs).toISOString(),
      activityEntry: { who: share.label, what },
    }, { nowMs });
    try { onActivity(updated, what); } catch {}
    return updated;
  }

  const unsubState = presentationState.onChange(() => {
    broadcastAll();
  });

  function parsePresenterPath(pathname) {
    const m = pathname.match(/^\/p\/([A-Za-z0-9_-]{1,128})(?:\/(state|action|request|ws))?\/?$/);
    if (!m) return null;
    return { token: m[1], sub: m[2] || 'page' };
  }

  async function handleRequest(req, res) {
    const method = String(req.method || 'GET').toUpperCase();
    const ip = req.socket?.remoteAddress || 'unknown';
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    } catch {
      sendJson(res, 400, { ok: false, error: 'Bad request.' });
      return;
    }
    const pathname = url.pathname;

    if (method === 'GET' && pathname === '/health') {
      sendJson(res, 200, { ok: true, service: 'my-worship-presenter' });
      return;
    }

    const parsed = parsePresenterPath(pathname);
    if (!parsed) {
      // Strictly separated router: block all non-/p/ operator/API/MCP routes.
      sendJson(res, 403, { ok: false, error: 'Forbidden on presenter port.' });
      return;
    }

    const lock = badTokenLimiter.isLocked(ip);
    if (lock.locked) {
      sendJson(res, 429, { ok: false, error: 'Too many invalid attempts. Try again later.' }, {
        'Retry-After': String(lock.retryAfterSec),
      });
      return;
    }

    const share = store.findPresenterShareByToken(parsed.token);
    if (!share) {
      const fail = badTokenLimiter.recordFailure(ip);
      if (fail.locked) {
        sendJson(res, 429, { ok: false, error: 'Too many invalid attempts. Locked out.' }, {
          'Retry-After': String(fail.retryAfterSec),
        });
        return;
      }
      if (parsed.sub === 'page' && method === 'GET') {
        sendHtml(res, 404, renderNotFoundPage());
      } else {
        sendJson(res, 404, { ok: false, error: 'Invalid presenter link.' });
      }
      return;
    }
    badTokenLimiter.recordSuccess(ip);

    const nowMs = now();
    if (isShareExpired(share, nowMs)) {
      if (!share.revokedAt) {
        store.revokePresenterShare(share.id, { nowMs, reason: 'expired' });
      }
      if (parsed.sub === 'page' && method === 'GET') {
        sendHtml(res, 410, renderExpiredPage());
      } else {
        sendJson(res, 410, { ok: false, error: EXPIRED_MSG });
      }
      return;
    }

    // Record lastSeenAt
    const touched = store.updatePresenterShare(share.id, {
      lastSeenAt: new Date(nowMs).toISOString(),
    }, { nowMs }) || share;

    if (parsed.sub === 'page' && method === 'GET') {
      const nonce = crypto.randomBytes(12).toString('base64');
      const payload = buildScopedPayload(touched);
      sendHtml(res, 200, renderPresenterHtml(payload, parsed.token, nonce), nonce);
      return;
    }

    if (parsed.sub === 'state' && method === 'GET') {
      sendJson(res, 200, { ok: true, state: buildScopedPayload(touched) });
      return;
    }

    if (parsed.sub === 'request' && method === 'POST') {
      const rate = checkActionRate(`${touched.id}:req`);
      if (!rate.allowed) {
        sendJson(res, 429, { ok: false, error: 'Rate limit exceeded.' }, {
          'Retry-After': String(rate.retryAfterSec),
        });
        return;
      }
      if (!touched.requireRequest) {
        sendJson(res, 400, { ok: false, error: 'Requests are not enabled for this link.' });
        return;
      }
      const updated = store.updatePresenterShare(touched.id, {
        requestPending: true,
        activityEntry: { who: touched.label, what: 'requested slide control' },
      }, { nowMs });
      try { onRequestControl(updated); } catch {}
      broadcastShareUpdate(touched.id);
      sendJson(res, 200, { ok: true, state: buildScopedPayload(updated) });
      return;
    }

    if (parsed.sub === 'action' && method === 'POST') {
      const rate = checkActionRate(touched.id);
      if (!rate.allowed) {
        sendJson(res, 429, { ok: false, error: 'Rate limit exceeded.' }, {
          'Retry-After': String(rate.retryAfterSec),
        });
        return;
      }
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
        return;
      }
      const snap = presentationState.getSnapshot();
      const collectionsById = getCollectionsById();
      const presenterState = derivePresenterState(touched, {
        liveItem: snap.liveItem || null,
        collectionsById,
        nowMs,
        wasUnlocked: Boolean(wasUnlockedByShareId.get(touched.id)),
      });
      const validated = validatePresenterAction(body, {
        share: touched,
        presenterState,
        liveItem: snap.liveItem || null,
        collectionsById,
        nowMs,
      });
      if (!validated.ok) {
        sendJson(res, validated.status, { ok: false, error: validated.error });
        return;
      }
      const updated = executeValidatedAction(touched, validated);
      sendJson(res, 200, { ok: true, state: buildScopedPayload(updated) });
      return;
    }

    sendJson(res, 403, { ok: false, error: 'Forbidden.' });
  }

  function start() {
    return new Promise((resolve, reject) => {
      httpServer = http.createServer((req, res) => {
        handleRequest(req, res).catch(() => {
          if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'Internal server error.' });
        });
      });

      wss = new WebSocketServer({
        server: httpServer,
        verifyClient({ req }, done) {
          const ip = req.socket?.remoteAddress || 'unknown';
          if (badTokenLimiter.isLocked(ip).locked) {
            done(false, 429, 'Locked out');
            return;
          }
          const pathname = String(req.url || '').split('?')[0];
          const parsed = parsePresenterPath(pathname);
          if (!parsed || parsed.sub !== 'ws') {
            done(false, 403, 'Forbidden');
            return;
          }
          const share = store.findPresenterShareByToken(parsed.token);
          if (!share) {
            badTokenLimiter.recordFailure(ip);
            done(false, 404, 'Not found');
            return;
          }
          if (isShareExpired(share, now())) {
            done(false, 410, 'Expired');
            return;
          }
          req._presenterShareId = share.id;
          done(true);
        },
      });

      wss.on('connection', (ws, req) => {
        const shareId = req._presenterShareId;
        if (!shareId) {
          ws.close(1008, 'Unauthorized');
          return;
        }
        if (!wsClientsByShareId.has(shareId)) wsClientsByShareId.set(shareId, new Set());
        wsClientsByShareId.get(shareId).add(ws);

        const initialShare = store.getPresenterShareById(shareId);
        if (initialShare) {
          ws.send(JSON.stringify({ type: 'state', state: buildScopedPayload(initialShare) }));
        }

        ws.on('close', () => {
          const set = wsClientsByShareId.get(shareId);
          if (set) {
            set.delete(ws);
            if (set.size === 0) wsClientsByShareId.delete(shareId);
          }
        });

        ws.on('message', (data) => {
          const rate = checkActionRate(shareId);
          if (!rate.allowed) {
            ws.send(JSON.stringify({ ok: false, status: 429, error: 'Rate limit exceeded.' }));
            return;
          }
          const share = store.getPresenterShareById(shareId);
          const nowMs = now();
          if (!share || isShareExpired(share, nowMs)) {
            ws.send(JSON.stringify({ ok: false, status: 410, error: EXPIRED_MSG }));
            ws.close(1008, 'Expired');
            return;
          }
          let msg;
          try {
            msg = JSON.parse(data.toString('utf8'));
          } catch {
            ws.send(JSON.stringify({ ok: false, status: 400, error: 'Invalid JSON.' }));
            return;
          }
          const snap = presentationState.getSnapshot();
          const collectionsById = getCollectionsById();
          const presenterState = derivePresenterState(share, {
            liveItem: snap.liveItem || null,
            collectionsById,
            nowMs,
            wasUnlocked: Boolean(wasUnlockedByShareId.get(shareId)),
          });
          const validated = validatePresenterAction(msg, {
            share,
            presenterState,
            liveItem: snap.liveItem || null,
            collectionsById,
            nowMs,
          });
          if (!validated.ok) {
            ws.send(JSON.stringify({ ok: false, status: validated.status, error: validated.error }));
            return;
          }
          const updated = executeValidatedAction(share, validated);
          ws.send(JSON.stringify({ ok: true, state: buildScopedPayload(updated) }));
        });
      });

      httpServer.once('error', reject);
      httpServer.listen(port, host, () => {
        const addr = httpServer.address();
        actualPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve({ host, port: actualPort });
      });
    });
  }

  function stop() {
    unsubState();
    for (const set of wsClientsByShareId.values()) {
      for (const ws of set) {
        try { ws.close(1001, 'Server stopping'); } catch {}
      }
    }
    wsClientsByShareId.clear();
    return new Promise((resolve) => {
      const closeHttp = () => {
        if (!httpServer) return resolve();
        httpServer.close(() => { httpServer = null; resolve(); });
      };
      if (!wss) return closeHttp();
      wss.close(() => { wss = null; closeHttp(); });
    });
  }

  return {
    start,
    stop,
    getHost: () => host,
    getPort: () => actualPort,
    broadcastShareUpdate,
    broadcastAll,
    markUnlocked: (shareId) => wasUnlockedByShareId.set(shareId, true),
    clearUnlocked: (shareId) => wasUnlockedByShareId.delete(shareId),
  };
}

module.exports = {
  createPresenterServer,
  buildSecurityHeaders,
  renderExpiredPage,
  renderPresenterHtml,
  EXPIRED_MSG,
};
