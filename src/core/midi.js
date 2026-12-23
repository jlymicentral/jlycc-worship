'use strict';

/**
 * Pure MIDI mapping and resolution helpers.
 * Actions: next, prev, nextItem, prevItem, clear, logo, black, alert(n), timer(n).
 */

const MIDI_ACTION_RE = /^(?:next|prev|nextItem|prevItem|clear|logo|black|alert\([1-9]\d?\)|timer\([1-9]\d?\))$/;

const MIDI_ACTIONS = [
  { id: 'prev', label: 'Previous Slide' },
  { id: 'next', label: 'Next Slide' },
  { id: 'prevItem', label: 'Previous Item' },
  { id: 'nextItem', label: 'Next Item' },
  { id: 'clear', label: 'Toggle Clear' },
  { id: 'logo', label: 'Toggle Logo' },
  { id: 'black', label: 'Toggle Black' },
  { id: 'alert(1)', label: 'Alert Preset 1' },
  { id: 'timer(1)', label: 'Timer Preset 1 (5 min)' },
];

// Default Note-On mappings starting at C3 (MIDI note 48), channel 1 (0-indexed: 0).
const DEFAULT_MIDI_MAP = {
  channel: 0, // 0..15, or null for omni (any channel)
  mappings: {
    prev: { type: 'noteon', number: 48, channel: 0 }, // C3
    next: { type: 'noteon', number: 50, channel: 0 }, // D3
    prevItem: { type: 'noteon', number: 52, channel: 0 }, // E3
    nextItem: { type: 'noteon', number: 53, channel: 0 }, // F3
    clear: { type: 'noteon', number: 55, channel: 0 }, // G3
    logo: { type: 'noteon', number: 57, channel: 0 }, // A3
    black: { type: 'noteon', number: 59, channel: 0 }, // B3
    'alert(1)': { type: 'noteon', number: 60, channel: 0 }, // C4
    'timer(1)': { type: 'noteon', number: 62, channel: 0 }, // D4
  },
  alertPresets: {
    '1': 'Please silence your phones.',
  },
  timerPresets: {
    '1': { minutes: 5, label: 'Service starts in' },
  },
};

function cloneDefaultMidiMap() {
  return JSON.parse(JSON.stringify(DEFAULT_MIDI_MAP));
}

function isValidMidiAction(action) {
  return typeof action === 'string' && MIDI_ACTION_RE.test(action);
}

/**
 * Parse raw MIDI bytes (Uint8Array / number[] / Buffer) into a normalized message object.
 * Supports Note On (0x90, velocity > 0) and Control Change (0xB0, value > 0).
 */
function parseMidiBytes(data) {
  if (!data || typeof data.length !== 'number' || data.length < 3) return null;
  const status = data[0];
  const d1 = data[1];
  const d2 = data[2];
  const msgType = status & 0xf0;
  const channel = status & 0x0f;

  if (msgType === 0x90 && d2 > 0) {
    return { type: 'noteon', channel, number: d1, value: d2 };
  }
  if (msgType === 0xb0 && d2 > 0) {
    return { type: 'cc', channel, number: d1, value: d2 };
  }
  return null;
}

/**
 * Resolve a MIDI message against a MIDI map.
 * `message` may be raw MIDI bytes ([status, data1, data2]) or a parsed { type, channel, number, value }.
 * Pure function: returns action string (e.g. "next", "alert(1)") or null.
 */
function resolveMidi(map, message) {
  if (!map || typeof map !== 'object' || !map.mappings || typeof map.mappings !== 'object') {
    return null;
  }

  let msg = null;
  if (message && typeof message.length === 'number') {
    msg = parseMidiBytes(message);
  } else if (message && typeof message === 'object' && typeof message.type === 'string') {
    const type = message.type.toLowerCase();
    if (type !== 'noteon' && type !== 'cc') return null;
    if (typeof message.value === 'number' && message.value <= 0) return null;
    const number = Number(message.number);
    if (!Number.isInteger(number) || number < 0 || number > 127) return null;
    const channel = message.channel === null || message.channel === undefined ? null : Number(message.channel);
    msg = { type, channel, number, value: message.value ?? 127 };
  }

  if (!msg) return null;

  const globalChannel =
    map.channel === null || map.channel === undefined ? null : Number(map.channel);

  for (const [action, binding] of Object.entries(map.mappings)) {
    if (!isValidMidiAction(action) || !binding || typeof binding !== 'object') continue;
    const bType = String(binding.type || 'noteon').toLowerCase();
    const bNum = Number(binding.number);
    if (bType !== msg.type || !Number.isInteger(bNum) || bNum !== msg.number) continue;

    const bChan =
      binding.channel === null || binding.channel === undefined
        ? globalChannel
        : Number(binding.channel);

    if (bChan !== null && msg.channel !== null && bChan !== msg.channel) continue;
    return action;
  }

  return null;
}

function validateMidiMap(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'MIDI map must be an object.' };
  }
  const channel =
    input.channel === null || input.channel === undefined
      ? null
      : Number(input.channel);
  if (channel !== null && (!Number.isInteger(channel) || channel < 0 || channel > 15)) {
    return { ok: false, error: 'MIDI channel must be 0-15 or null.' };
  }

  if (!input.mappings || typeof input.mappings !== 'object' || Array.isArray(input.mappings)) {
    return { ok: false, error: 'MIDI map must include a mappings object.' };
  }

  const mappings = {};
  for (const [action, binding] of Object.entries(input.mappings)) {
    if (!isValidMidiAction(action)) {
      return { ok: false, error: `Invalid MIDI action: "${action}".` };
    }
    if (binding === null) continue; // unbound
    if (typeof binding !== 'object' || Array.isArray(binding)) {
      return { ok: false, error: `Binding for "${action}" must be an object or null.` };
    }
    const type = String(binding.type || 'noteon').toLowerCase();
    if (type !== 'noteon' && type !== 'cc') {
      return { ok: false, error: `Invalid MIDI binding type "${type}" for "${action}".` };
    }
    const number = Number(binding.number);
    if (!Number.isInteger(number) || number < 0 || number > 127) {
      return { ok: false, error: `MIDI note/CC number for "${action}" must be 0-127.` };
    }
    const bChannel =
      binding.channel === null || binding.channel === undefined
        ? null
        : Number(binding.channel);
    if (bChannel !== null && (!Number.isInteger(bChannel) || bChannel < 0 || bChannel > 15)) {
      return { ok: false, error: `MIDI channel for "${action}" must be 0-15 or null.` };
    }
    mappings[action] = { type, number, channel: bChannel };
  }

  const alertPresets = {};
  if (input.alertPresets && typeof input.alertPresets === 'object' && !Array.isArray(input.alertPresets)) {
    for (const [k, v] of Object.entries(input.alertPresets)) {
      if (/^[1-9]\d?$/.test(k) && typeof v === 'string') {
        alertPresets[k] = v.trim().slice(0, 300);
      }
    }
  } else {
    Object.assign(alertPresets, DEFAULT_MIDI_MAP.alertPresets);
  }

  const timerPresets = {};
  if (input.timerPresets && typeof input.timerPresets === 'object' && !Array.isArray(input.timerPresets)) {
    for (const [k, v] of Object.entries(input.timerPresets)) {
      if (/^[1-9]\d?$/.test(k) && v && typeof v === 'object') {
        const minutes = Math.max(0, Math.min(240, Number(v.minutes) || 0));
        const label = typeof v.label === 'string' ? v.label.trim().slice(0, 80) : '';
        timerPresets[k] = { minutes, label };
      }
    }
  } else {
    Object.assign(timerPresets, DEFAULT_MIDI_MAP.timerPresets);
  }

  return { ok: true, value: { channel, mappings, alertPresets, timerPresets } };
}

function formatMidiBinding(binding) {
  if (!binding) return 'Unbound';
  const ch = binding.channel === null || binding.channel === undefined ? 'Omni' : `Ch ${binding.channel + 1}`;
  if (binding.type === 'cc') return `CC ${binding.number} (${ch})`;
  const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const octave = Math.floor(binding.number / 12) - 1;
  return `${notes[binding.number % 12]}${octave} / #${binding.number} (${ch})`;
}

module.exports = {
  MIDI_ACTIONS,
  DEFAULT_MIDI_MAP,
  cloneDefaultMidiMap,
  isValidMidiAction,
  parseMidiBytes,
  resolveMidi,
  validateMidiMap,
  formatMidiBinding,
};
