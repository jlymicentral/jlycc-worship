'use strict';

const {
  DEFAULT_REGION,
  DEFAULT_MODEL,
  readJsonFileSafe,
  validateAiConfig,
  validateServiceAccountJson,
  exchangeAccessToken,
  callVertexGenerateContent,
} = require('../src/main/ai');

async function main() {
  const keyPath = process.argv[2];
  if (!keyPath) {
    console.error('Usage: npm run ai:smoke -- <path-to-service-account.json> [region] [model]');
    process.exit(1);
  }
  const cfg = validateAiConfig({
    region: process.argv[3] || DEFAULT_REGION,
    model: process.argv[4] || DEFAULT_MODEL,
  });
  if (!cfg.ok) {
    console.error(`Invalid config: ${cfg.error}`);
    process.exit(1);
  }

  const raw = readJsonFileSafe(keyPath);
  const check = validateServiceAccountJson(raw);
  if (!check.ok) {
    console.error(`Invalid JSON: ${check.error}`);
    process.exit(1);
  }
  const sa = check.value;

  const { accessToken } = await exchangeAccessToken(sa);
  const out = await callVertexGenerateContent({
    sa,
    accessToken,
    region: cfg.region,
    model: cfg.model,
    prompt: 'Reply with OK.',
    temperature: 0,
    maxOutputTokens: 16,
  });

  console.log(`STATUS: ${out.status} ${(out.text || '').replace(/\s+/g, ' ').slice(0, 80)}`);
}

main().catch((err) => {
  console.error(`STATUS: ERROR ${String(err.message || err).slice(0, 80)}`);
  process.exit(1);
});
