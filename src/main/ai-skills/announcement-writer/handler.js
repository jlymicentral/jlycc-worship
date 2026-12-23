'use strict';

const MAX_ALERT_CHARS = 80;

function buildPrompt(input) {
  const text = typeof input === 'string' ? input : (input && input.text) || '';
  if (!text.trim()) return '';
  return `Shorten this into one clear church alert overlay (max ${MAX_ALERT_CHARS} characters):\n\n${text.trim()}`;
}

function validate(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'announcement-writer output must be an object.' };
  }
  const alertText = typeof data.alertText === 'string' ? data.alertText.trim() : '';
  if (!alertText) {
    return { ok: false, error: 'announcement-writer output missing alertText.' };
  }
  if (alertText.length > MAX_ALERT_CHARS) {
    return { ok: false, error: `alertText exceeds ${MAX_ALERT_CHARS} characters (${alertText.length}).` };
  }
  return { ok: true, preview: { alertText } };
}

function apply(preview, commands) {
  commands.setAlert({ text: preview.alertText });
  return { ok: true, applied: 'alert', alertText: preview.alertText };
}

module.exports = { MAX_ALERT_CHARS, buildPrompt, validate, apply };
