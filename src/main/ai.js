'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_REGION = 'us-central1';
const DEFAULT_MODEL = 'gemini-2.5-flash';
const MAX_SA_JSON_BYTES = 20 * 1024;
const REQUIRED_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const CLOUD_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const TOKEN_EXPIRY_BUFFER_MS = 60 * 1000;
const ENCRYPTED_FILENAME = 'ai-service-account.enc';

const O_NOFOLLOW = fs.constants.O_NOFOLLOW || 0;
const REGION_RE = /^[a-z0-9-]{2,40}$/;
const MODEL_RE = /^[a-zA-Z0-9._-]{2,80}$/;

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function maskEmail(email) {
  const raw = String(email || '').trim();
  const at = raw.indexOf('@');
  if (at <= 0) return '';
  const local = raw.slice(0, at);
  const domain = raw.slice(at + 1);
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}***@${domain}`;
}

function validateAiConfig({ region = DEFAULT_REGION, model = DEFAULT_MODEL } = {}) {
  const cleanRegion = String(region || DEFAULT_REGION).trim() || DEFAULT_REGION;
  const cleanModel = String(model || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  if (!REGION_RE.test(cleanRegion)) {
    return { ok: false, error: `Invalid region "${cleanRegion}".` };
  }
  if (!MODEL_RE.test(cleanModel)) {
    return { ok: false, error: `Invalid model "${cleanModel}".` };
  }
  return { ok: true, region: cleanRegion, model: cleanModel };
}

function validateServiceAccountJson(input) {
  let obj;
  if (typeof input === 'string') {
    const byteLen = Buffer.byteLength(input, 'utf8');
    if (byteLen === 0) {
      return { ok: false, error: 'Service-account JSON is empty.' };
    }
    if (byteLen > MAX_SA_JSON_BYTES) {
      return { ok: false, error: `Service-account JSON exceeds ${MAX_SA_JSON_BYTES / 1024} KB limit.` };
    }
    try {
      obj = JSON.parse(input);
    } catch {
      return { ok: false, error: 'Invalid JSON syntax.' };
    }
  } else if (input && typeof input === 'object' && !Array.isArray(input)) {
    const byteLen = Buffer.byteLength(JSON.stringify(input), 'utf8');
    if (byteLen > MAX_SA_JSON_BYTES) {
      return { ok: false, error: `Service-account JSON exceeds ${MAX_SA_JSON_BYTES / 1024} KB limit.` };
    }
    obj = input;
  } else {
    return { ok: false, error: 'Service-account JSON must be an object or JSON string.' };
  }

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, error: 'Service-account JSON must be an object.' };
  }
  if (obj.type !== 'service_account') {
    return { ok: false, error: 'JSON type must be "service_account".' };
  }
  if (typeof obj.project_id !== 'string' || !obj.project_id.trim()) {
    return { ok: false, error: 'Missing required field: project_id.' };
  }
  if (typeof obj.client_email !== 'string' || !obj.client_email.includes('@')) {
    return { ok: false, error: 'Missing or invalid field: client_email.' };
  }
  if (
    typeof obj.private_key !== 'string' ||
    !obj.private_key.includes('BEGIN PRIVATE KEY') ||
    !obj.private_key.includes('END PRIVATE KEY')
  ) {
    return { ok: false, error: 'Missing or invalid field: private_key (PEM PRIVATE KEY expected).' };
  }
  if (obj.token_uri !== REQUIRED_TOKEN_URI) {
    return { ok: false, error: `token_uri must be "${REQUIRED_TOKEN_URI}".` };
  }

  return {
    ok: true,
    value: {
      type: 'service_account',
      project_id: obj.project_id.trim(),
      client_email: obj.client_email.trim(),
      private_key: obj.private_key,
      token_uri: REQUIRED_TOKEN_URI,
    },
  };
}

function buildJwtAssertion(sa, nowSec = Math.floor(Date.now() / 1000)) {
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = {
    iss: sa.client_email,
    scope: CLOUD_SCOPE,
    aud: sa.token_uri,
    iat: nowSec,
    exp: nowSec + 3600,
  };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedClaims = base64UrlEncode(JSON.stringify(claims));
  const signingInput = `${encodedHeader}.${encodedClaims}`;

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(sa.private_key);

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

function buildVertexEndpoint({ region = DEFAULT_REGION, projectId, model = DEFAULT_MODEL }) {
  return `https://${region}-aiplatform.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(region)}/publishers/google/models/${encodeURIComponent(model)}:generateContent`;
}

function readJsonFileSafe(filePath) {
  const resolved = path.resolve(String(filePath || ''));
  if (!resolved) throw new Error('File path is required.');
  let fd;
  try {
    fd = fs.openSync(resolved, fs.constants.O_RDONLY | O_NOFOLLOW);
  } catch (err) {
    if (err && err.code === 'ELOOP') throw new Error('Symlinks are not allowed.');
    if (err && err.code === 'ENOENT') throw new Error('File not found.');
    throw new Error('Could not open JSON file.');
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new Error('Selected path is not a regular file.');
    if (stat.size > MAX_SA_JSON_BYTES) {
      throw new Error(`Service-account JSON exceeds ${MAX_SA_JSON_BYTES / 1024} KB limit.`);
    }
    return fs.readFileSync(fd, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function writeBufferNoFollow(filePath, buf) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let fd;
  try {
    fd = fs.openSync(filePath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | O_NOFOLLOW, 0o600);
  } catch (err) {
    if (err && err.code === 'ELOOP') throw new Error('Symlinks are not allowed.');
    throw err;
  }
  try {
    let offset = 0;
    while (offset < buf.length) {
      offset += fs.writeSync(fd, buf, offset, buf.length - offset);
    }
  } finally {
    fs.closeSync(fd);
  }
}

function extractCandidateText(data) {
  const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p) => (p && typeof p.text === 'string' ? p.text : ''))
    .join('')
    .trim();
}

function createAiClient({
  userDataDir = null,
  safeStorage = null,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
} = {}) {
  const credPath = userDataDir ? path.join(userDataDir, ENCRYPTED_FILENAME) : null;
  let state = null; // { sa, region, model }
  let tokenCache = null; // { accessToken, expiresAtMs }

  function canEncrypt() {
    return Boolean(
      safeStorage &&
      typeof safeStorage.isEncryptionAvailable === 'function' &&
      safeStorage.isEncryptionAvailable() &&
      typeof safeStorage.encryptString === 'function' &&
      typeof safeStorage.decryptString === 'function'
    );
  }

  function loadSaved() {
    if (!credPath || !fs.existsSync(credPath) || !canEncrypt()) return;
    try {
      const fd = fs.openSync(credPath, fs.constants.O_RDONLY | O_NOFOLLOW);
      let raw;
      try {
        raw = fs.readFileSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      const decrypted = safeStorage.decryptString(raw);
      const parsed = JSON.parse(decrypted);
      const check = validateServiceAccountJson(parsed.sa);
      const cfg = validateAiConfig({ region: parsed.region, model: parsed.model });
      if (check.ok && cfg.ok) {
        state = { sa: check.value, region: cfg.region, model: cfg.model };
      }
    } catch {
      state = null;
    }
  }

  loadSaved();

  function getStatus() {
    if (!state) {
      return {
        connected: false,
        project_id: '',
        client_email_masked: '',
        region: DEFAULT_REGION,
        model: DEFAULT_MODEL,
      };
    }
    return {
      connected: true,
      project_id: state.sa.project_id,
      client_email_masked: maskEmail(state.sa.client_email),
      region: state.region,
      model: state.model,
    };
  }

  function connect(input) {
    let rawJson = '';
    let region = DEFAULT_REGION;
    let model = DEFAULT_MODEL;

    if (typeof input === 'string') {
      rawJson = input;
    } else if (input && typeof input === 'object') {
      region = input.region || DEFAULT_REGION;
      model = input.model || DEFAULT_MODEL;
      if (typeof input.jsonText === 'string' && input.jsonText.trim()) {
        rawJson = input.jsonText;
      } else if (typeof input.filePath === 'string' && input.filePath.trim()) {
        try {
          rawJson = readJsonFileSafe(input.filePath);
        } catch (err) {
          return { ok: false, error: err.message || 'Failed to read JSON file.' };
        }
      } else {
        return { ok: false, error: 'Provide a service-account JSON file or jsonText.' };
      }
    } else {
      return { ok: false, error: 'Invalid connect payload.' };
    }

    const saCheck = validateServiceAccountJson(rawJson);
    if (!saCheck.ok) return saCheck;

    const cfgCheck = validateAiConfig({ region, model });
    if (!cfgCheck.ok) return cfgCheck;

    if (!canEncrypt()) {
      return {
        ok: false,
        error: 'Secure OS keychain encryption (safeStorage) is unavailable. Refusing to store credentials in plaintext.',
      };
    }

    const payload = JSON.stringify({
      sa: saCheck.value,
      region: cfgCheck.region,
      model: cfgCheck.model,
    });
    const encrypted = safeStorage.encryptString(payload);

    if (credPath) {
      writeBufferNoFollow(credPath, Buffer.from(encrypted));
    }

    state = { sa: saCheck.value, region: cfgCheck.region, model: cfgCheck.model };
    tokenCache = null;

    return { ok: true, ...getStatus() };
  }

  function disconnect() {
    state = null;
    tokenCache = null;
    if (credPath && fs.existsSync(credPath)) {
      try {
        fs.unlinkSync(credPath);
      } catch {
        // best effort cleanup
      }
    }
    return { ok: true, ...getStatus() };
  }

  async function getAccessToken() {
    if (!state) throw new Error('AI is not connected.');
    const nowMs = now();
    if (tokenCache && nowMs < tokenCache.expiresAtMs - TOKEN_EXPIRY_BUFFER_MS) {
      return tokenCache.accessToken;
    }

    const assertion = buildJwtAssertion(state.sa, Math.floor(nowMs / 1000));
    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString();

    const res = await fetchImpl(state.sa.token_uri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Token exchange failed (HTTP ${res.status})${errText ? `: ${errText.slice(0, 160)}` : ''}`);
    }

    const data = await res.json();
    if (!data || typeof data.access_token !== 'string' || !data.access_token) {
      throw new Error('Token exchange response missing access_token.');
    }
    const expiresInSec = Number(data.expires_in) > 0 ? Number(data.expires_in) : 3600;
    tokenCache = {
      accessToken: data.access_token,
      expiresAtMs: nowMs + expiresInSec * 1000,
    };
    return tokenCache.accessToken;
  }

  async function generateContent({
    prompt,
    systemInstruction = '',
    temperature = 0.2,
    maxOutputTokens = 2048,
    responseMimeType = '',
  } = {}) {
    if (!state) throw new Error('AI is not connected. Add a Google Cloud service-account JSON in Settings.');
    const token = await getAccessToken();
    const url = buildVertexEndpoint({
      region: state.region,
      projectId: state.sa.project_id,
      model: state.model,
    });

    const reqBody = {
      contents: [{ role: 'user', parts: [{ text: String(prompt || '') }] }],
      generationConfig: {
        temperature,
        maxOutputTokens,
      },
    };
    if (systemInstruction) {
      reqBody.systemInstruction = { parts: [{ text: String(systemInstruction) }] };
    }
    if (responseMimeType) {
      reqBody.generationConfig.responseMimeType = responseMimeType;
    }

    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(reqBody),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Vertex AI request failed (HTTP ${res.status})${errText ? `: ${errText.slice(0, 160)}` : ''}`);
    }

    const data = await res.json();
    return {
      ok: true,
      status: res.status,
      text: extractCandidateText(data),
    };
  }

  async function testConnection() {
    if (!state) return { ok: false, error: 'AI is not connected.' };
    try {
      const out = await generateContent({
        prompt: 'Reply with OK.',
        temperature: 0,
        maxOutputTokens: 16,
      });
      return {
        ok: true,
        project_id: state.sa.project_id,
        region: state.region,
        model: state.model,
        preview: (out.text || '').slice(0, 80),
      };
    } catch (err) {
      return { ok: false, error: err.message || 'AI connection test failed.' };
    }
  }

  return {
    getStatus,
    connect,
    disconnect,
    getAccessToken,
    generateContent,
    testConnection,
  };
}

module.exports = {
  DEFAULT_REGION,
  DEFAULT_MODEL,
  MAX_SA_JSON_BYTES,
  REQUIRED_TOKEN_URI,
  CLOUD_SCOPE,
  maskEmail,
  validateAiConfig,
  validateServiceAccountJson,
  buildJwtAssertion,
  buildVertexEndpoint,
  createAiClient,
};
