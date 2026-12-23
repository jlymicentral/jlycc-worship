'use strict';

const { URL } = require('node:url');

/**
 * Read-only connector adapter for app.jlycc.org.
 *
 * IMPORTANT: The live app.jlycc.org HTTP API shape is currently UNKNOWN.
 * This module defines the adapter interface + an in-memory fake source for
 * development and testing. Live HTTP calls are NOT wired yet.
 * Never hardcode credentials or tokens in source.
 */

const ALLOWED_CONNECTOR_HOSTS = new Set(['app.jlycc.org']);

/**
 * Validate a connector base URL before saving or making HTTP calls.
 * Accepts empty string to clear, or https:// on an allowlisted host only.
 */
function validateConnectorBaseUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { ok: true, value: '' };
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Connector base URL must be a valid URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Connector base URL must use https:.' };
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_CONNECTOR_HOSTS.has(hostname)) {
    return { ok: false, error: `Connector host "${hostname}" is not allowlisted.` };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Connector base URL must not contain credentials.' };
  }
  return { ok: true, value: parsed.toString().replace(/\/+$/, '') };
}

function normalizeConnectorItem(raw, idx) {
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type || '').toLowerCase();
  if (type === 'song') {
    const title = String(raw.title || '').trim();
    if (!title) return null;
    return {
      id: String(raw.id || `jlycc-song-${idx + 1}`),
      type: 'song',
      title,
      author: String(raw.author || '').trim(),
      notes: String(raw.notes || '').trim(),
      lyrics: typeof raw.lyrics === 'string' ? raw.lyrics : '',
    };
  }
  if (type === 'scripture') {
    const reference = String(raw.reference || raw.ref || '').trim();
    if (!reference) return null;
    return {
      id: String(raw.id || `jlycc-scripture-${idx + 1}`),
      type: 'scripture',
      title: String(raw.title || reference).trim(),
      reference,
      notes: String(raw.notes || '').trim(),
    };
  }
  return null;
}

/**
 * In-memory fake source implementing the read-only connector adapter interface.
 * `fixtures` maps ISO date string (YYYY-MM-DD) -> { title, items[] }.
 */
function createFakeJlyccSource(fixtures = {}) {
  const defaultDate = Object.keys(fixtures)[0] || new Date().toISOString().slice(0, 10);
  const store = { ...fixtures };

  return {
    name: 'fake-in-memory',
    async fetchServiceSchedule(date) {
      const key = String(date || '').trim() || defaultDate;
      const entry = store[key];
      if (!entry) {
        return { ok: false, error: `No fake schedule found for date ${key}.`, date: key, items: [] };
      }
      const items = (Array.isArray(entry.items) ? entry.items : [])
        .map((item, idx) => normalizeConnectorItem(item, idx))
        .filter(Boolean);
      return {
        ok: true,
        source: 'fake-in-memory',
        date: key,
        title: String(entry.title || `Sunday Service ${key}`),
        items,
      };
    },
  };
}

/**
 * Create a read-only JLYCC App connector.
 * Accepts an explicit `source` adapter implementing `fetchServiceSchedule(date)`.
 * When no `source` is provided, live HTTP is intentionally NOT wired because the
 * real app.jlycc.org API schema is unknown.
 */
function createJlyccConnector({ baseUrl = '', token = '', source = null } = {}) {
  const cleanBaseUrl = String(baseUrl || '').trim().replace(/\/+$/, '');
  const hasToken = Boolean(String(token || '').trim());

  return {
    isConfigured() {
      return Boolean(source || (cleanBaseUrl && hasToken));
    },
    isLiveWired() {
      return Boolean(source && source.name !== 'fake-in-memory');
    },
    async fetchServiceSchedule(date) {
      const targetDate = String(date || '').trim() || new Date().toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        return { ok: false, error: 'date must be formatted as YYYY-MM-DD.' };
      }

      if (source && typeof source.fetchServiceSchedule === 'function') {
        const res = await source.fetchServiceSchedule(targetDate);
        if (!res || !res.ok) {
          return {
            ok: false,
            error: (res && res.error) || `Failed to fetch schedule for ${targetDate}.`,
            date: targetDate,
            items: [],
          };
        }
        return {
          ok: true,
          source: res.source || source.name || 'custom-adapter',
          date: targetDate,
          title: String(res.title || `Sunday Service ${targetDate}`),
          items: (Array.isArray(res.items) ? res.items : [])
            .map((item, idx) => normalizeConnectorItem(item, idx))
            .filter(Boolean),
        };
      }

      if (!cleanBaseUrl) {
        return {
          ok: false,
          error: 'app.jlycc.org connector base URL is not configured (Options -> Connector).',
        };
      }

      // shortcut: live app.jlycc.org HTTP schema is unknown; replace this stub once the real read-only endpoint spec is documented.
      return {
        ok: false,
        notWired: true,
        error:
          'Live app.jlycc.org API shape is unknown and not yet wired. Supply a source adapter implementing fetchServiceSchedule(date).',
      };
    },
  };
}

module.exports = {
  ALLOWED_CONNECTOR_HOSTS,
  validateConnectorBaseUrl,
  createJlyccConnector,
  createFakeJlyccSource,
  normalizeConnectorItem,
};
