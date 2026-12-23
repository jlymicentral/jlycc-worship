'use strict';

const DEFAULT_MAX_RECENT = 8;

/**
 * Push a file path to the front of a recent-files list, deduplicating
 * and capping length at `max`. Pure helper reused by main process & tests.
 */
function pushRecentFile(list, filePath, max = DEFAULT_MAX_RECENT) {
  const fp = typeof filePath === 'string' ? filePath.trim() : '';
  const safeMax = Math.max(1, Number(max) || DEFAULT_MAX_RECENT);
  const current = Array.isArray(list) ? list.filter((p) => typeof p === 'string' && p.trim()) : [];
  if (!fp) return current.slice(0, safeMax);
  return [fp, ...current.filter((p) => p !== fp)].slice(0, safeMax);
}

module.exports = { DEFAULT_MAX_RECENT, pushRecentFile };
