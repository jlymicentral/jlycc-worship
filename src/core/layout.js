'use strict';

const DEFAULT_PANEL_LAYOUT = {
  scheduleWidth: 220,
  previewRatio: 0.56,
  resourceHeight: 235,
  previewOutputHeight: 148,
  liveOutputHeight: 148,
  resourceCollapsed: false,
};

const LAYOUT_LIMITS = {
  scheduleMin: 140,
  scheduleMax: 520,
  previewMin: 220,
  liveMin: 180,
  resourceMin: 120,
  resourceMaxRatio: 0.68,
  workspaceMin: 180,
  outputMin: 92,
  outputMaxRatio: 0.72,
  slidesMin: 68,
  previewRatioMin: 0.25,
  previewRatioMax: 0.78,
};

const ALLOWED_SCHEDULE_VIEW_MODES = new Set(['large', 'medium', 'small', 'summary']);
const ALLOWED_SLIDE_VIEW_MODES = new Set(['large', 'medium', 'small', 'ledger']);

const DEFAULT_VIEW_MODES = {
  schedule: 'large',
  preview: 'medium',
  previewShowText: true,
  live: 'medium',
  liveShowText: true,
};

const LAYOUT_PRESETS = {
  split: { ...DEFAULT_PANEL_LAYOUT },
  combined: {
    scheduleWidth: 220,
    previewRatio: 0.0,
    resourceHeight: 235,
    previewOutputHeight: 148,
    liveOutputHeight: 172,
    resourceCollapsed: false,
  },
  'live-resource': {
    scheduleWidth: 210,
    previewRatio: 0.44,
    resourceHeight: 260,
    previewOutputHeight: 132,
    liveOutputHeight: 168,
    resourceCollapsed: false,
  },
};

function clampNumber(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  if (n < min) return min;
  if (n > max) return max;
  return Math.round(n * 1000) / 1000;
}

/**
 * Clamp panel layout dimensions to current window dimensions so splitters
 * never push panels off-screen or create negative heights/widths.
 */
function clampPanelLayout(raw = {}, viewport = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const vw = Math.max(640, Number(viewport.width) || 1280);
  const vh = Math.max(480, Number(viewport.height) || 800);
  const toolbarAndTabs = 96; // approx top toolbar + resource tabs bar
  const usableH = Math.max(300, vh - toolbarAndTabs);

  const resourceCollapsed = Boolean(src.resourceCollapsed);
  const resourceMax = Math.max(LAYOUT_LIMITS.resourceMin, Math.round(usableH * LAYOUT_LIMITS.resourceMaxRatio));
  const resourceHeight = Math.round(
    clampNumber(src.resourceHeight, LAYOUT_LIMITS.resourceMin, resourceMax, DEFAULT_PANEL_LAYOUT.resourceHeight)
  );

  const workspaceH = resourceCollapsed ? usableH : Math.max(LAYOUT_LIMITS.workspaceMin, usableH - resourceHeight);
  const outputMax = Math.max(LAYOUT_LIMITS.outputMin, Math.round(workspaceH * LAYOUT_LIMITS.outputMaxRatio));

  const previewOutputHeight = Math.round(
    clampNumber(src.previewOutputHeight, LAYOUT_LIMITS.outputMin, Math.min(outputMax, workspaceH - LAYOUT_LIMITS.slidesMin), DEFAULT_PANEL_LAYOUT.previewOutputHeight)
  );
  const liveOutputHeight = Math.round(
    clampNumber(src.liveOutputHeight, LAYOUT_LIMITS.outputMin, Math.min(outputMax, workspaceH - LAYOUT_LIMITS.slidesMin), DEFAULT_PANEL_LAYOUT.liveOutputHeight)
  );

  const scheduleMax = Math.min(LAYOUT_LIMITS.scheduleMax, Math.max(LAYOUT_LIMITS.scheduleMin, vw - LAYOUT_LIMITS.previewMin - LAYOUT_LIMITS.liveMin));
  const scheduleWidth = Math.round(
    clampNumber(src.scheduleWidth, LAYOUT_LIMITS.scheduleMin, scheduleMax, DEFAULT_PANEL_LAYOUT.scheduleWidth)
  );

  const rawRatio = Number(src.previewRatio);
  const previewRatio = Number.isFinite(rawRatio) && rawRatio === 0
    ? 0
    : clampNumber(rawRatio, LAYOUT_LIMITS.previewRatioMin, LAYOUT_LIMITS.previewRatioMax, DEFAULT_PANEL_LAYOUT.previewRatio);

  return {
    scheduleWidth,
    previewRatio,
    resourceHeight,
    previewOutputHeight,
    liveOutputHeight,
    resourceCollapsed,
  };
}

function getPresetLayout(layoutMode = 'split') {
  const base = LAYOUT_PRESETS[layoutMode] || LAYOUT_PRESETS.split;
  return { ...base };
}

function normalizeViewModes(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    schedule: ALLOWED_SCHEDULE_VIEW_MODES.has(src.schedule) ? src.schedule : DEFAULT_VIEW_MODES.schedule,
    preview: ALLOWED_SLIDE_VIEW_MODES.has(src.preview) ? src.preview : DEFAULT_VIEW_MODES.preview,
    previewShowText: typeof src.previewShowText === 'boolean' ? src.previewShowText : DEFAULT_VIEW_MODES.previewShowText,
    live: ALLOWED_SLIDE_VIEW_MODES.has(src.live) ? src.live : DEFAULT_VIEW_MODES.live,
    liveShowText: typeof src.liveShowText === 'boolean' ? src.liveShowText : DEFAULT_VIEW_MODES.liveShowText,
  };
}

/**
 * Migrate persisted settings to dark-only mode.
 * Any saved "light" or unknown themeMode is silently migrated to "dark".
 */
function migrateDarkOnlySettings(settings = {}) {
  const src = settings && typeof settings === 'object' ? settings : {};
  return {
    ...src,
    themeMode: 'dark',
  };
}

module.exports = {
  DEFAULT_PANEL_LAYOUT,
  LAYOUT_LIMITS,
  DEFAULT_VIEW_MODES,
  LAYOUT_PRESETS,
  ALLOWED_SCHEDULE_VIEW_MODES,
  ALLOWED_SLIDE_VIEW_MODES,
  clampPanelLayout,
  getPresetLayout,
  normalizeViewModes,
  migrateDarkOnlySettings,
};
