'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const https = require('node:https');
const { execFile } = require('node:child_process');

const WHISPER_MODELS_DIRNAME = 'whisper-models';
const MAX_AUDIO_CHUNK_BYTES = 10 * 1024 * 1024; // 10 MB safety cap per chunk
const MODEL_ID_RE = /^[a-z0-9._-]+$/;

// Official ggml-org whisper.cpp model catalog (NOT bundled; user must click Download).
// SHA256 values verified against Hugging Face LFS pointers at ggerganov/whisper.cpp.
const WHISPER_MODELS = [
  {
    id: 'tiny',
    label: 'Tiny (multilingual, fastest)',
    filename: 'ggml-tiny.bin',
    sizeBytes: 77_691_713,
    sizeLabel: '74 MB',
    sha256: 'be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin',
  },
  {
    id: 'base',
    label: 'Base (multilingual, balanced)',
    filename: 'ggml-base.bin',
    sizeBytes: 147_951_465,
    sizeLabel: '141 MB',
    sha256: '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin',
  },
  {
    id: 'small',
    label: 'Small (multilingual, accurate)',
    filename: 'ggml-small.bin',
    sizeBytes: 487_601_967,
    sizeLabel: '465 MB',
    sha256: '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin',
  },
];

function getWhisperModelInfo(modelId = 'base') {
  return WHISPER_MODELS.find((m) => m.id === modelId) || WHISPER_MODELS[1];
}

function getWhisperModelsDir(userDataDir) {
  return path.join(String(userDataDir || os.tmpdir()), WHISPER_MODELS_DIRNAME);
}

function getWhisperModelPath(userDataDir, modelId = 'base') {
  const info = getWhisperModelInfo(modelId);
  if (!MODEL_ID_RE.test(info.filename)) throw new Error('Invalid model filename.');
  return path.join(getWhisperModelsDir(userDataDir), info.filename);
}

function findWhisperBinary(customPath = '') {
  const candidates = [];
  if (customPath && typeof customPath === 'string') candidates.push(customPath.trim());
  const names = process.platform === 'win32'
    ? ['whisper-cli.exe', 'whisper.exe', 'main.exe']
    : ['whisper-cli', 'whisper', 'whisper-cpp'];
  const pathDirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    for (const name of names) {
      candidates.push(path.join(dir, name));
    }
  }
  for (const p of candidates) {
    try {
      if (p && fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    } catch {
      // ignore inaccessible candidates
    }
  }
  return '';
}

function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function validateModelUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url || ''));
  } catch {
    return { ok: false, error: 'Invalid model URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Model downloads must use HTTPS.' };
  }
  return { ok: true, url: parsed.href };
}

/**
 * Download a whisper.cpp model over HTTPS (explicit user action only) and verify SHA256.
 */
async function downloadWhisperModel(userDataDir, modelId = 'base', { onProgress = null, requestImpl = null } = {}) {
  const info = getWhisperModelInfo(modelId);
  const urlCheck = validateModelUrl(info.url);
  if (!urlCheck.ok) return urlCheck;

  const dir = getWhisperModelsDir(userDataDir);
  fs.mkdirSync(dir, { recursive: true });
  const destPath = getWhisperModelPath(userDataDir, info.id);
  const tmpPath = `${destPath}.download`;

  const fetchStream = (targetUrl, redirectsLeft = 5) => new Promise((resolve, reject) => {
    const check = validateModelUrl(targetUrl);
    if (!check.ok) {
      reject(new Error(check.error));
      return;
    }
    const doGet = requestImpl || https.get;
    const req = doGet(check.url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers && res.headers.location) {
        res.resume();
        if (redirectsLeft <= 0) {
          reject(new Error('Too many redirects during model download.'));
          return;
        }
        const nextUrl = new URL(res.headers.location, check.url).href;
        fetchStream(nextUrl, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`Model download failed (HTTP ${res.statusCode}).`));
        return;
      }
      const total = Number(res.headers && res.headers['content-length']) || info.sizeBytes || 0;
      let received = 0;
      const hash = crypto.createHash('sha256');
      const out = fs.createWriteStream(tmpPath, { mode: 0o600 });

      res.on('data', (chunk) => {
        received += chunk.length;
        hash.update(chunk);
        if (typeof onProgress === 'function') {
          onProgress({ received, total, percent: total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0 });
        }
      });

      res.pipe(out);
      out.on('finish', () => {
        out.close(() => resolve({ sha256: hash.digest('hex'), received }));
      });
      out.on('error', reject);
      res.on('error', reject);
    });
    if (req && typeof req.on === 'function') req.on('error', reject);
  });

  try {
    const { sha256 } = await fetchStream(urlCheck.url);
    if (info.sha256 && sha256.toLowerCase() !== info.sha256.toLowerCase()) {
      try { fs.unlinkSync(tmpPath); } catch {}
      return { ok: false, error: `SHA256 mismatch for ${info.filename}. Download deleted.` };
    }
    fs.renameSync(tmpPath, destPath);
    return { ok: true, modelId: info.id, path: destPath, sha256, sizeLabel: info.sizeLabel };
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch {}
    return { ok: false, error: err && err.message ? err.message : 'Model download failed.' };
  }
}

function getWhisperStatus({ userDataDir = '', modelId = 'base', binaryPath = '' } = {}) {
  const info = getWhisperModelInfo(modelId);
  const bin = findWhisperBinary(binaryPath);
  const modelPath = userDataDir ? getWhisperModelPath(userDataDir, info.id) : '';
  const modelPresent = Boolean(modelPath && fs.existsSync(modelPath));
  return {
    available: Boolean(bin && modelPresent),
    binaryPath: bin,
    binaryPresent: Boolean(bin),
    modelId: info.id,
    modelLabel: info.label,
    modelPath,
    modelPresent,
    sizeLabel: info.sizeLabel,
    sha256: info.sha256,
    models: WHISPER_MODELS.map((m) => ({
      id: m.id,
      label: m.label,
      sizeLabel: m.sizeLabel,
      present: Boolean(userDataDir && fs.existsSync(getWhisperModelPath(userDataDir, m.id))),
    })),
    message: !bin
      ? 'Offline whisper.cpp binary not found on PATH. Install whisper-cli or use Google Cloud STT.'
      : !modelPresent
        ? `Model "${info.id}" (${info.sizeLabel}) is not downloaded. Click Download in Settings > Listen.`
        : 'Ready (offline, audio stays on this PC).',
  };
}

/**
 * Create a whisper.cpp offline STT engine.
 * Contract: sttEngine.start(stream, onText) -> Promise<{ ok, error? }>
 * Never persists audio; temp chunk is written only for the duration of execFile and unlinked immediately.
 */
function createWhisperSttEngine({
  userDataDir = '',
  modelId = 'base',
  language = 'both',
  binaryPath = '',
  execFileImpl = execFile,
} = {}) {
  let running = false;
  let onTextCb = null;
  let currentLang = language;
  let currentModelId = modelId;

  function langFlag() {
    if (currentLang === 'en') return 'en';
    if (currentLang === 'tl') return 'tl';
    return 'auto';
  }

  function transcribeChunk(audioBuffer) {
    return new Promise((resolve) => {
      if (!Buffer.isBuffer(audioBuffer) || audioBuffer.length === 0) {
        resolve({ ok: false, error: 'Empty audio chunk.' });
        return;
      }
      if (audioBuffer.length > MAX_AUDIO_CHUNK_BYTES) {
        resolve({ ok: false, error: 'Audio chunk too large.' });
        return;
      }
      const st = getWhisperStatus({ userDataDir, modelId: currentModelId, binaryPath });
      if (!st.available) {
        resolve({ ok: false, error: st.message });
        return;
      }

      const tmpWav = path.join(os.tmpdir(), `jlyw-listen-${crypto.randomUUID()}.wav`);
      try {
        fs.writeFileSync(tmpWav, audioBuffer, { mode: 0o600 });
      } catch (err) {
        resolve({ ok: false, error: 'Failed to buffer audio chunk.' });
        return;
      }

      const args = ['-m', st.modelPath, '-f', tmpWav, '-l', langFlag(), '--no-timestamps', '-nt'];
      execFileImpl(st.binaryPath, args, { timeout: 25000, maxBuffer: 512 * 1024 }, (err, stdout) => {
        // Always delete temporary audio immediately.
        try { fs.unlinkSync(tmpWav); } catch {}
        if (err) {
          resolve({ ok: false, error: err.message || 'whisper.cpp transcription failed.' });
          return;
        }
        const text = String(stdout || '').replace(/\s+/g, ' ').trim();
        if (text && running && typeof onTextCb === 'function') {
          onTextCb(text);
        }
        resolve({ ok: true, text });
      });
    });
  }

  return {
    id: 'whisper',
    name: 'Offline (whisper.cpp)',
    status() {
      return {
        running,
        ...getWhisperStatus({ userDataDir, modelId: currentModelId, binaryPath }),
      };
    },
    configure({ modelId: m, language: l } = {}) {
      if (m) currentModelId = m;
      if (l) currentLang = l;
    },
    async start(stream, onText) {
      const st = getWhisperStatus({ userDataDir, modelId: currentModelId, binaryPath });
      if (!st.available) {
        return { ok: false, error: st.message };
      }
      running = true;
      onTextCb = typeof onText === 'function' ? onText : null;
      if (stream && typeof stream.on === 'function') {
        stream.on('data', (chunk) => {
          if (running) transcribeChunk(chunk);
        });
      }
      return { ok: true, engine: 'whisper' };
    },
    transcribeChunk,
    stop() {
      running = false;
      onTextCb = null;
      return { ok: true };
    },
  };
}

/**
 * Create a Google Cloud Speech-to-Text engine reusing "My AI" service-account token.
 * Requires explicit opt-in toggle with cost warning.
 */
function createGoogleSttEngine({
  aiClient = null,
  language = 'both',
  fetchImpl = (...args) => globalThis.fetch(...args),
} = {}) {
  let running = false;
  let onTextCb = null;
  let currentLang = language;

  function languageCodes() {
    if (currentLang === 'en') return { primary: 'en-US', alt: ['fil-PH'] };
    if (currentLang === 'tl') return { primary: 'fil-PH', alt: ['en-US'] };
    return { primary: 'en-PH', alt: ['fil-PH', 'en-US'] };
  }

  function isAvailable() {
    return Boolean(aiClient && typeof aiClient.getStatus === 'function' && aiClient.getStatus().connected);
  }

  async function transcribeChunk(audioBuffer, { encoding = 'LINEAR16', sampleRateHertz = 16000 } = {}) {
    if (!Buffer.isBuffer(audioBuffer) || audioBuffer.length === 0) {
      return { ok: false, error: 'Empty audio chunk.' };
    }
    if (audioBuffer.length > MAX_AUDIO_CHUNK_BYTES) {
      return { ok: false, error: 'Audio chunk too large.' };
    }
    if (!isAvailable()) {
      return { ok: false, error: 'Google Cloud STT requires "My AI" service account connected in Settings.' };
    }

    try {
      const accessToken = await aiClient.getAccessToken();
      const { primary, alt } = languageCodes();
      const res = await fetchImpl('https://speech.googleapis.com/v1/speech:recognize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          config: {
            encoding,
            sampleRateHertz,
            languageCode: primary,
            alternativeLanguageCodes: alt,
            model: 'latest_short',
          },
          audio: {
            content: audioBuffer.toString('base64'),
          },
        }),
      });
      if (!res.ok) {
        return { ok: false, error: `Google STT request failed (HTTP ${res.status}).` };
      }
      const data = await res.json();
      const text = (data && Array.isArray(data.results) ? data.results : [])
        .map((r) => (r.alternatives && r.alternatives[0] ? r.alternatives[0].transcript : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (text && running && typeof onTextCb === 'function') {
        onTextCb(text);
      }
      return { ok: true, text };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Google STT error.' };
    }
  }

  return {
    id: 'google',
    name: 'Google Cloud STT (online, billed)',
    status() {
      const available = isAvailable();
      return {
        running,
        available,
        message: available
          ? 'Ready (cloud audio sent to Google Speech-to-Text; billed to your Google Cloud project).'
          : 'Not connected. Connect your Google Cloud service account under My AI first.',
      };
    },
    configure({ language: l } = {}) {
      if (l) currentLang = l;
    },
    async start(stream, onText) {
      if (!isAvailable()) {
        return { ok: false, error: 'Google Cloud STT requires "My AI" service account connected in Settings.' };
      }
      running = true;
      onTextCb = typeof onText === 'function' ? onText : null;
      if (stream && typeof stream.on === 'function') {
        stream.on('data', (chunk) => {
          if (running) transcribeChunk(chunk);
        });
      }
      return { ok: true, engine: 'google' };
    },
    transcribeChunk,
    stop() {
      running = false;
      onTextCb = null;
      return { ok: true };
    },
  };
}

/**
 * Fake STT engine for unit tests and dry runs (never touches mic or network).
 */
function createFakeSttEngine() {
  let running = false;
  let onTextCb = null;
  let chunks = 0;

  return {
    id: 'fake',
    name: 'Fake STT (test)',
    status() {
      return { running, available: true, chunks, message: 'Fake test engine ready.' };
    },
    async start(stream, onText) {
      running = true;
      onTextCb = typeof onText === 'function' ? onText : null;
      if (stream && typeof stream.on === 'function') {
        stream.on('data', (item) => {
          if (!running) return;
          chunks += 1;
          const text = typeof item === 'string' ? item : String(item || '');
          if (text && onTextCb) onTextCb(text);
        });
      }
      return { ok: true, engine: 'fake' };
    },
    emit(text) {
      if (running && onTextCb && text) onTextCb(String(text));
    },
    async transcribeChunk(buf) {
      chunks += 1;
      const text = Buffer.isBuffer(buf) ? buf.toString('utf8').trim() : String(buf || '').trim();
      if (running && onTextCb && text) onTextCb(text);
      return { ok: true, text };
    },
    stop() {
      running = false;
      onTextCb = null;
      return { ok: true };
    },
  };
}

/**
 * Simple CPU guard: triggers pause callback if sustained high CPU occurs while live output is running.
 */
function createCpuGuard({ highThreshold = 0.85, consecutiveHits = 3, onHighCpu = null } = {}) {
  let hits = 0;
  let lastCpu = process.cpuUsage();
  let lastTime = Date.now();

  function sample({ isLiveOutputRunning = false, cpuUsage = null, nowMs = Date.now() } = {}) {
    if (!isLiveOutputRunning) {
      hits = 0;
      lastCpu = cpuUsage || process.cpuUsage();
      lastTime = nowMs;
      return { ratio: 0, tripped: false };
    }
    const curCpu = cpuUsage || process.cpuUsage();
    const dtMs = Math.max(1, nowMs - lastTime);
    const dUserUs = curCpu.user - lastCpu.user;
    const dSysUs = curCpu.system - lastCpu.system;
    lastCpu = curCpu;
    lastTime = nowMs;

    const cpus = Math.max(1, os.cpus().length);
    const ratio = Math.max(0, (dUserUs + dSysUs) / (dtMs * 1000 * cpus));
    if (ratio >= highThreshold) {
      hits += 1;
    } else {
      hits = 0;
    }
    const tripped = hits >= consecutiveHits;
    if (tripped && typeof onHighCpu === 'function') {
      hits = 0;
      onHighCpu({ ratio });
    }
    return { ratio, tripped };
  }

  return { sample, reset() { hits = 0; } };
}

module.exports = {
  WHISPER_MODELS,
  getWhisperModelInfo,
  getWhisperModelsDir,
  getWhisperModelPath,
  findWhisperBinary,
  computeFileSha256,
  validateModelUrl,
  downloadWhisperModel,
  getWhisperStatus,
  createWhisperSttEngine,
  createGoogleSttEngine,
  createFakeSttEngine,
  createCpuGuard,
};
