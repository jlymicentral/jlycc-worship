'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  MAX_SA_JSON_BYTES,
  REQUIRED_TOKEN_URI,
  CLOUD_SCOPE,
  validateAiConfig,
  validateServiceAccountJson,
  buildJwtAssertion,
  createAiClient,
} = require('../src/main/ai');
const { parseModelJson, runSkill, applySkillPreview } = require('../src/main/ai-skills');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'myworship-ai-'));
}

function makeTestRsaPair() {
  return crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
}

function makeValidSa(privateKey) {
  return {
    type: 'service_account',
    project_id: 'jlycc-worship-test',
    client_email: 'worship-bot@jlycc-worship-test.iam.gserviceaccount.com',
    private_key: privateKey,
    token_uri: REQUIRED_TOKEN_URI,
  };
}

function makeFakeSafeStorage(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (str) => Buffer.from(str, 'utf8').map((b) => b ^ 0x5a),
    decryptString: (buf) => Buffer.from(buf).map((b) => b ^ 0x5a).toString('utf8'),
  };
}

test('validateServiceAccountJson accepts good key and rejects bad variants', () => {
  const { privateKey } = makeTestRsaPair();
  const good = makeValidSa(privateKey);

  const okRes = validateServiceAccountJson(JSON.stringify(good));
  assert.equal(okRes.ok, true);
  assert.equal(okRes.value.project_id, 'jlycc-worship-test');

  const wrongType = validateServiceAccountJson({ ...good, type: 'authorized_user' });
  assert.equal(wrongType.ok, false);
  assert.match(wrongType.error, /service_account/i);

  const missingKey = validateServiceAccountJson({ ...good, private_key: '' });
  assert.equal(missingKey.ok, false);
  assert.match(missingKey.error, /private_key/i);

  const badTokenUri = validateServiceAccountJson({ ...good, token_uri: 'https://evil.example/token' });
  assert.equal(badTokenUri.ok, false);
  assert.match(badTokenUri.error, /token_uri/i);

  const oversize = validateServiceAccountJson('x'.repeat(MAX_SA_JSON_BYTES + 1));
  assert.equal(oversize.ok, false);
  assert.match(oversize.error, /20 KB/i);

  const badProject = validateServiceAccountJson({ ...good, project_id: 'BAD PROJECT!' });
  assert.equal(badProject.ok, false);
  assert.match(badProject.error, /project_id/i);

  const fakePem = validateServiceAccountJson({
    ...good,
    private_key: '-----BEGIN PRIVATE KEY-----\nNOT_REAL_KEY\n-----END PRIVATE KEY-----\n',
  });
  assert.equal(fakePem.ok, false);
  assert.match(fakePem.error, /private_key/i);

  assert.equal(validateAiConfig({ region: 'us-central1', model: 'gemini..evil' }).ok, false);
});

test('buildJwtAssertion creates verifiable RS256 JWT with expected claims', () => {
  const { privateKey, publicKey } = makeTestRsaPair();
  const sa = makeValidSa(privateKey);
  const nowSec = 1700000000;

  const jwt = buildJwtAssertion(sa, nowSec);
  const parts = jwt.split('.');
  assert.equal(parts.length, 3);

  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  assert.deepEqual(header, { alg: 'RS256', typ: 'JWT' });
  assert.equal(claims.iss, sa.client_email);
  assert.equal(claims.scope, CLOUD_SCOPE);
  assert.equal(claims.aud, REQUIRED_TOKEN_URI);
  assert.equal(claims.iat, nowSec);
  assert.equal(claims.exp, nowSec + 3600);

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const sig = Buffer.from(parts[2], 'base64url');
  assert.equal(verifier.verify(publicKey, sig), true);
});

test('aiClient caches token, refreshes near expiry, hides private_key, and refuses plaintext', async () => {
  const dir = makeTempDir();
  try {
    const { privateKey } = makeTestRsaPair();
    const sa = makeValidSa(privateKey);

    // Refuse when safeStorage is unavailable
    const noEncClient = createAiClient({
      userDataDir: dir,
      safeStorage: makeFakeSafeStorage(false),
    });
    const refused = noEncClient.connect({ jsonText: JSON.stringify(sa) });
    assert.equal(refused.ok, false);
    assert.match(refused.error, /safeStorage|plaintext/i);
    assert.equal(noEncClient.getStatus().connected, false);

    // Mocked fetch + advancing clock
    let clockMs = 1_000_000;
    let tokenCalls = 0;
    const fetchImpl = async (url) => {
      if (url === REQUIRED_TOKEN_URI) {
        tokenCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({ access_token: `tok-${tokenCalls}`, expires_in: 3600 }),
          text: async () => '',
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'OK' }] } }],
        }),
        text: async () => '',
      };
    };

    const client = createAiClient({
      userDataDir: dir,
      safeStorage: makeFakeSafeStorage(true),
      fetchImpl,
      now: () => clockMs,
    });

    const connected = client.connect({ jsonText: JSON.stringify(sa), region: 'us-central1', model: 'gemini-2.5-flash' });
    assert.equal(connected.ok, true);

    const status = client.getStatus();
    assert.deepEqual(Object.keys(status).sort(), ['client_email_masked', 'connected', 'model', 'project_id', 'region']);
    assert.equal(status.connected, true);
    assert.equal(status.project_id, 'jlycc-worship-test');
    assert.equal('private_key' in status, false);
    assert.equal(JSON.stringify(status).includes('BEGIN PRIVATE KEY'), false);

    // Encrypted file on disk must not contain plaintext private key
    const encBytes = fs.readFileSync(path.join(dir, 'ai-service-account.enc'));
    assert.equal(encBytes.toString('utf8').includes('BEGIN PRIVATE KEY'), false);

    // Token cache hit within window
    assert.equal(await client.getAccessToken(), 'tok-1');
    clockMs += 3000 * 1000; // 3000s elapsed, 600s remaining > 60s buffer
    assert.equal(await client.getAccessToken(), 'tok-1');
    assert.equal(tokenCalls, 1);

    // Refresh when <60s remaining
    clockMs += 550 * 1000; // 3550s elapsed, 50s remaining < 60s buffer
    assert.equal(await client.getAccessToken(), 'tok-2');
    assert.equal(tokenCalls, 2);

    // Test connection works with mocked Vertex response
    const tested = await client.testConnection();
    assert.equal(tested.ok, true);
    assert.equal(tested.preview, 'OK');

    // Disconnect clears state and file
    const disc = client.disconnect();
    assert.equal(disc.ok, true);
    assert.equal(disc.connected, false);
    assert.equal(fs.existsSync(path.join(dir, 'ai-service-account.enc')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('skill handlers reject malformed JSON and scripture-finder drops missing local refs', async () => {
  assert.equal(parseModelJson('not json').ok, false);
  assert.equal(parseModelJson('[]').ok, false);
  assert.equal(parseModelJson('```json\n{"ok":true}\n```').ok, true);

  const mockAi = {
    getStatus: () => ({ connected: true }),
    generateContent: async () => ({
      ok: true,
      text: JSON.stringify({
        references: [
          { reference: 'John 3:16', reason: 'God loved the world' },
          { reference: 'Hezekiah 9:9', reason: 'Fake book' },
        ],
      }),
    }),
  };

  const mockCommands = {
    lookupScripture: ({ reference }) => {
      if (reference === 'John 3:16') {
        return {
          ok: true,
          bible: { id: 'kjv' },
          reference: 'John 3:16',
          verses: [{ verse: 16, text: 'For God so loved the world...' }],
        };
      }
      return { ok: false, error: 'Book not found' };
    },
  };

  const res = await runSkill({
    skillId: 'scripture-finder',
    input: { text: 'Gods love', bibleId: 'kjv' },
    aiClient: mockAi,
    commands: mockCommands,
  });
  assert.equal(res.ok, true);
  assert.equal(res.preview.references.length, 1);
  assert.equal(res.preview.references[0].reference, 'John 3:16');
  assert.equal(res.preview.droppedCount, 1);
  assert.equal('dropped' in res.preview, false);

  // Fail-closed when lookupScripture is missing
  const noLookupRes = await runSkill({
    skillId: 'scripture-finder',
    input: { text: 'hope' },
    aiClient: mockAi,
    commands: {},
  });
  assert.equal(noLookupRes.ok, false);
  assert.match(noLookupRes.error, /unavailable|verify/i);

  // Oversized input rejected before calling model
  const hugeInputRes = await runSkill({
    skillId: 'announcement-writer',
    input: { text: 'x'.repeat(16001) },
    aiClient: mockAi,
    commands: mockCommands,
  });
  assert.equal(hugeInputRes.ok, false);
  assert.match(hugeInputRes.error, /limit/i);

  // Malformed announcement (>80 chars) rejected
  const badAlertAi = {
    getStatus: () => ({ connected: true }),
    generateContent: async () => ({
      ok: true,
      text: JSON.stringify({ alertText: 'A'.repeat(81) }),
    }),
  };
  const badAlert = await runSkill({
    skillId: 'announcement-writer',
    input: { text: 'long message' },
    aiClient: badAlertAi,
    commands: mockCommands,
  });
  assert.equal(badAlert.ok, false);
  assert.match(badAlert.error, /80/);
});

test('song-slides, lyric-translate, and service-planner handlers validate and apply', async () => {
  const savedSongs = [];
  const addedItems = [];
  const mockCommands = {
    saveSong: (song) => {
      savedSongs.push(song);
      return { id: 'song-1', ...song };
    },
    listSongs: () => [{ id: 's1', title: 'Amazing Grace' }],
    lookupScripture: ({ reference }) =>
      reference === 'Psalm 23:1'
        ? { ok: true, bible: { id: 'kjv' }, reference: 'Psalm 23:1', verses: [{ verse: 1, text: 'The Lord is my shepherd.' }] }
        : { ok: false },
    addScheduleItem: (item) => {
      addedItems.push(item);
      return { ok: true };
    },
  };

  // song-slides
  const slideAi = {
    getStatus: () => ({ connected: true }),
    generateContent: async () => ({
      ok: true,
      text: JSON.stringify({
        title: 'Test Song',
        author: 'Author',
        sections: [{ label: 'Verse 1', slides: ['Line 1\nLine 2'] }],
      }),
    }),
  };
  const slideRun = await runSkill({ skillId: 'song-slides', input: { text: 'Line 1\nLine 2' }, aiClient: slideAi, commands: mockCommands });
  assert.equal(slideRun.ok, true);
  const slideApply = applySkillPreview({ skillId: 'song-slides', preview: slideRun.preview, commands: mockCommands });
  assert.equal(slideApply.ok, true);
  assert.equal(savedSongs.length, 1);

  // lyric-translate
  const trAi = {
    getStatus: () => ({ connected: true }),
    generateContent: async () => ({
      ok: true,
      text: JSON.stringify({
        title: 'Amazing Grace (TL)',
        sourceLang: 'English',
        targetLang: 'Tagalog',
        pairs: [{ label: 'Verse 1', source: 'Amazing grace', translated: 'Kamangha-manghang biyaya' }],
      }),
    }),
  };
  const trRun = await runSkill({ skillId: 'lyric-translate', input: { text: 'Amazing grace', targetLang: 'Tagalog' }, aiClient: trAi, commands: mockCommands });
  assert.equal(trRun.ok, true);
  const trApply = applySkillPreview({ skillId: 'lyric-translate', preview: trRun.preview, commands: mockCommands });
  assert.equal(trApply.ok, true);
  assert.equal(savedSongs.length, 2);

  // service-planner
  const planAi = {
    getStatus: () => ({ connected: true }),
    generateContent: async () => ({
      ok: true,
      text: JSON.stringify({
        title: 'Sunday Worship',
        items: [
          { type: 'song', title: 'Amazing Grace' },
          { type: 'scripture', reference: 'Psalm 23:1' },
          { type: 'scripture', reference: 'Fake 1:1' },
        ],
      }),
    }),
  };
  const planRun = await runSkill({ skillId: 'service-planner', input: { text: 'Gratitude, 60 min' }, aiClient: planAi, commands: mockCommands });
  assert.equal(planRun.ok, true);
  assert.equal(planRun.preview.items.length, 2);
  assert.equal(planRun.preview.droppedCount, 1);
  assert.equal('dropped' in planRun.preview, false);
  const planApply = applySkillPreview({ skillId: 'service-planner', preview: planRun.preview, commands: mockCommands });
  assert.equal(planApply.ok, true);
  assert.equal(addedItems.length, 2);

  // service-planner fails closed without lookupScripture
  const planFailClosed = await runSkill({
    skillId: 'service-planner',
    input: { text: 'Gratitude' },
    aiClient: planAi,
    commands: { listSongs: () => [] },
  });
  assert.equal(planFailClosed.ok, false);
});
