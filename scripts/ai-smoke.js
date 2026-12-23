'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  DEFAULT_REGION,
  DEFAULT_MODEL,
  validateServiceAccountJson,
  buildJwtAssertion,
  buildVertexEndpoint,
} = require('../src/main/ai');

async function main() {
  const keyPath = process.argv[2];
  if (!keyPath) {
    console.error('Usage: npm run ai:smoke -- <path-to-service-account.json> [region] [model]');
    process.exit(1);
  }
  const region = process.argv[3] || DEFAULT_REGION;
  const model = process.argv[4] || DEFAULT_MODEL;

  const raw = fs.readFileSync(path.resolve(keyPath), 'utf8');
  const check = validateServiceAccountJson(raw);
  if (!check.ok) {
    console.error(`Invalid JSON: ${check.error}`);
    process.exit(1);
  }
  const sa = check.value;

  const assertion = buildJwtAssertion(sa);
  const tokRes = await fetch(sa.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  if (!tokRes.ok) {
    console.log(`STATUS: ${tokRes.status} (token exchange failed)`);
    process.exit(1);
  }
  const tokData = await tokRes.json();

  const endpoint = buildVertexEndpoint({ region, projectId: sa.project_id, model });
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokData.access_token}`,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: 'Reply with OK.' }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 16 },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.log(`STATUS: ${res.status} ${errText.replace(/\s+/g, ' ').slice(0, 80)}`);
    process.exit(1);
  }

  const data = await res.json();
  const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
  const text = Array.isArray(parts) ? parts.map((p) => p.text || '').join('').trim() : '';
  console.log(`STATUS: ${res.status} ${text.replace(/\s+/g, ' ').slice(0, 80)}`);
}

main().catch((err) => {
  console.error(`STATUS: ERROR ${String(err.message || err).slice(0, 80)}`);
  process.exit(1);
});
