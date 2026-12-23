'use strict';

const SCHEDULE_FORMAT = 'jlyw';
const SCHEDULE_VERSION = 1;
const VALID_ITEM_TYPES = new Set(['song', 'scripture', 'media', 'presentation']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeSlide(slide) {
  if (!isPlainObject(slide)) return null;
  const text = typeof slide.text === 'string' ? slide.text : '';
  const label = typeof slide.label === 'string' ? slide.label : '';
  const mediaPath = typeof slide.mediaPath === 'string' ? slide.mediaPath : '';
  const mediaType = slide.mediaType === 'video' || slide.mediaType === 'image' ? slide.mediaType : '';
  return { label, text, mediaPath, mediaType };
}

function normalizeScheduleItem(item, index) {
  if (!isPlainObject(item)) {
    throw new Error(`Schedule item ${index} must be an object.`);
  }
  const type = String(item.type || '');
  if (!VALID_ITEM_TYPES.has(type)) {
    throw new Error(`Invalid schedule item type "${type}" at index ${index}.`);
  }
  const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `item-${index + 1}`;
  const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim() : 'Untitled';
  const refId = typeof item.refId === 'string' ? item.refId : '';
  const subtitle = typeof item.subtitle === 'string' ? item.subtitle : '';
  const slides = Array.isArray(item.slides)
    ? item.slides.map(normalizeSlide).filter(Boolean)
    : [];

  return { id, type, refId, title, subtitle, slides };
}

function serializeSchedule(schedule) {
  if (!isPlainObject(schedule)) {
    throw new Error('Schedule must be an object.');
  }
  const items = Array.isArray(schedule.items)
    ? schedule.items.map((item, idx) => normalizeScheduleItem(item, idx))
    : [];

  const payload = {
    format: SCHEDULE_FORMAT,
    version: SCHEDULE_VERSION,
    title: typeof schedule.title === 'string' && schedule.title.trim() ? schedule.title.trim() : 'Sunday Service',
    updatedAt: new Date().toISOString(),
    items,
  };

  return JSON.stringify(payload, null, 2);
}

function parseSchedule(jsonString) {
  if (typeof jsonString !== 'string' || !jsonString.trim()) {
    throw new Error('Schedule file is empty.');
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch (err) {
    throw new Error(`Invalid JSON in schedule file: ${err.message}`);
  }

  if (!isPlainObject(parsed)) {
    throw new Error('Schedule file root must be a JSON object.');
  }
  if (parsed.format !== SCHEDULE_FORMAT) {
    throw new Error(`Unsupported schedule format: "${parsed.format}". Expected "${SCHEDULE_FORMAT}".`);
  }
  if (parsed.version !== SCHEDULE_VERSION) {
    throw new Error(`Unsupported schedule version: ${parsed.version}. Expected ${SCHEDULE_VERSION}.`);
  }
  if (!Array.isArray(parsed.items)) {
    throw new Error('Schedule items must be an array.');
  }

  return {
    format: SCHEDULE_FORMAT,
    version: SCHEDULE_VERSION,
    title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : 'Sunday Service',
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    items: parsed.items.map((item, idx) => normalizeScheduleItem(item, idx)),
  };
}

module.exports = {
  SCHEDULE_FORMAT,
  SCHEDULE_VERSION,
  VALID_ITEM_TYPES,
  serializeSchedule,
  parseSchedule,
  normalizeScheduleItem,
};
