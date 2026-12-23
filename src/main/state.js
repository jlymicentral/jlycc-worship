'use strict';

const EventEmitter = require('node:events');

/**
 * Central presentation state machine for My Worship.
 * Keeps schedule, preview, live, overlay flags, alert, and countdown in one place.
 */
function createPresentationState(initialSchedule = null) {
  const emitter = new EventEmitter();

  const MAX_LIVE_HISTORY = 50;

  const state = {
    schedule: initialSchedule || {
      format: 'jlyw',
      version: 1,
      title: 'Sunday Service',
      items: [],
      filePath: '',
    },
    previewItemIndex: -1,
    previewSlideIndex: 0,
    liveItemIndex: -1,
    liveSlideIndex: 0,
    liveHistory: [],
    black: false,
    clear: false,
    logo: false,
    alertText: '',
    countdown: {
      active: false,
      label: '',
      endTimeMs: 0,
    },
  };

  function pushLiveHistory() {
    if (state.liveItemIndex < 0) return;
    const item = getItemAt(state.liveItemIndex);
    const itemId = item && item.id ? item.id : null;
    const prev = state.liveHistory[state.liveHistory.length - 1];
    if (prev && prev.itemIndex === state.liveItemIndex && prev.slideIndex === state.liveSlideIndex && prev.itemId === itemId) {
      return;
    }
    state.liveHistory.push({ itemId, itemIndex: state.liveItemIndex, slideIndex: state.liveSlideIndex });
    if (state.liveHistory.length > MAX_LIVE_HISTORY) {
      state.liveHistory.shift();
    }
  }

  function getItemAt(idx) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= state.schedule.items.length) return null;
    return state.schedule.items[idx];
  }

  function getSlide(item, slideIdx) {
    if (!item || !Array.isArray(item.slides) || item.slides.length === 0) return null;
    const clamped = Math.max(0, Math.min(slideIdx, item.slides.length - 1));
    return item.slides[clamped];
  }

  function getSnapshot() {
    const previewItem = getItemAt(state.previewItemIndex);
    const liveItem = getItemAt(state.liveItemIndex);
    return {
      schedule: {
        title: state.schedule.title,
        filePath: state.schedule.filePath || '',
        items: state.schedule.items,
      },
      previewItemIndex: state.previewItemIndex,
      previewSlideIndex: state.previewSlideIndex,
      previewItem,
      previewSlide: getSlide(previewItem, state.previewSlideIndex),
      liveItemIndex: state.liveItemIndex,
      liveSlideIndex: state.liveSlideIndex,
      liveItem,
      liveSlide: getSlide(liveItem, state.liveSlideIndex),
      canGoBack: state.liveHistory.length > 0,
      liveHistoryDepth: state.liveHistory.length,
      black: state.black,
      clear: state.clear,
      logo: state.logo,
      alertText: state.alertText,
      countdown: { ...state.countdown },
    };
  }

  function emitChange() {
    emitter.emit('change', getSnapshot());
  }

  return {
    onChange(fn) {
      emitter.on('change', fn);
      return () => emitter.off('change', fn);
    },
    getSnapshot,

    setSchedule(schedule, filePath = '') {
      state.schedule = {
        format: 'jlyw',
        version: 1,
        title: schedule.title || 'Sunday Service',
        items: Array.isArray(schedule.items) ? schedule.items : [],
        filePath: filePath || '',
      };
      state.previewItemIndex = state.schedule.items.length > 0 ? 0 : -1;
      state.previewSlideIndex = 0;
      state.liveItemIndex = -1;
      state.liveSlideIndex = 0;
      state.liveHistory = [];
      emitChange();
    },

    setScheduleMeta({ title, filePath }) {
      if (typeof title === 'string' && title.trim()) state.schedule.title = title.trim();
      if (typeof filePath === 'string') state.schedule.filePath = filePath;
      emitChange();
    },

    addScheduleItem(item) {
      state.schedule.items.push(item);
      if (state.previewItemIndex === -1) {
        state.previewItemIndex = 0;
        state.previewSlideIndex = 0;
      }
      emitChange();
    },

    removeScheduleItem(index) {
      if (index < 0 || index >= state.schedule.items.length) return;
      const [removed] = state.schedule.items.splice(index, 1);
      const removedId = removed && removed.id ? removed.id : null;
      if (state.schedule.items.length === 0) {
        state.previewItemIndex = -1;
        state.liveItemIndex = -1;
        state.previewSlideIndex = 0;
        state.liveSlideIndex = 0;
        state.liveHistory = [];
      } else {
        if (state.previewItemIndex >= state.schedule.items.length) {
          state.previewItemIndex = state.schedule.items.length - 1;
          state.previewSlideIndex = 0;
        }
        if (state.liveItemIndex === index) {
          state.liveItemIndex = -1;
          state.liveSlideIndex = 0;
        } else if (state.liveItemIndex > index) {
          state.liveItemIndex -= 1;
        }
        state.liveHistory = state.liveHistory
          .filter((entry) => (removedId && entry.itemId ? entry.itemId !== removedId : entry.itemIndex !== index))
          .map((entry) => ({
            ...entry,
            itemIndex: entry.itemIndex > index ? entry.itemIndex - 1 : entry.itemIndex,
          }));
      }
      emitChange();
    },

    moveScheduleItem(fromIndex, toIndex) {
      const len = state.schedule.items.length;
      if (fromIndex < 0 || fromIndex >= len || toIndex < 0 || toIndex >= len || fromIndex === toIndex) return;
      const [moved] = state.schedule.items.splice(fromIndex, 1);
      state.schedule.items.splice(toIndex, 0, moved);

      const remap = (idx) => {
        if (idx === fromIndex) return toIndex;
        if (fromIndex < toIndex && idx > fromIndex && idx <= toIndex) return idx - 1;
        if (toIndex < fromIndex && idx >= toIndex && idx < fromIndex) return idx + 1;
        return idx;
      };
      state.previewItemIndex = remap(state.previewItemIndex);
      state.liveItemIndex = remap(state.liveItemIndex);
      state.liveHistory = state.liveHistory.map((entry) => ({
        ...entry,
        itemIndex: remap(entry.itemIndex),
      }));
      emitChange();
    },

    selectPreviewItem(index, slideIndex = 0) {
      const item = getItemAt(index);
      if (!item) return;
      state.previewItemIndex = index;
      const maxSlide = Math.max(0, (item.slides || []).length - 1);
      state.previewSlideIndex = Math.max(0, Math.min(slideIndex, maxSlide));
      emitChange();
    },

    selectPreviewSlide(slideIndex) {
      const item = getItemAt(state.previewItemIndex);
      if (!item) return;
      const maxSlide = Math.max(0, (item.slides || []).length - 1);
      state.previewSlideIndex = Math.max(0, Math.min(slideIndex, maxSlide));
      emitChange();
    },

    goLive(itemIndex = state.previewItemIndex, slideIndex = state.previewSlideIndex) {
      const item = getItemAt(itemIndex);
      if (!item) return;
      const maxSlide = Math.max(0, (item.slides || []).length - 1);
      const targetSlide = Math.max(0, Math.min(slideIndex, maxSlide));
      if (state.liveItemIndex !== itemIndex || state.liveSlideIndex !== targetSlide) {
        pushLiveHistory();
      }
      state.liveItemIndex = itemIndex;
      state.liveSlideIndex = targetSlide;
      state.black = false;
      state.clear = false;
      state.logo = false;
      emitChange();
    },

    goBack() {
      while (state.liveHistory.length > 0) {
        const entry = state.liveHistory.pop();
        let resolvedIndex = entry.itemIndex;
        if (entry.itemId) {
          resolvedIndex = state.schedule.items.findIndex((it) => it && it.id === entry.itemId);
        }
        const item = getItemAt(resolvedIndex);
        if (!item) continue;
        const maxSlide = Math.max(0, (item.slides || []).length - 1);
        state.liveItemIndex = resolvedIndex;
        state.liveSlideIndex = Math.max(0, Math.min(entry.slideIndex, maxSlide));
        state.black = false;
        state.clear = false;
        state.logo = false;
        emitChange();
        return true;
      }
      return false;
    },

    setLiveSlide(slideIndex) {
      const item = getItemAt(state.liveItemIndex);
      if (!item) return;
      const maxSlide = Math.max(0, (item.slides || []).length - 1);
      const targetSlide = Math.max(0, Math.min(slideIndex, maxSlide));
      if (state.liveSlideIndex !== targetSlide) {
        pushLiveHistory();
      }
      state.liveSlideIndex = targetSlide;
      state.black = false;
      state.clear = false;
      state.logo = false;
      emitChange();
    },

    nextSlide() {
      const item = getItemAt(state.liveItemIndex);
      if (!item) {
        if (state.previewItemIndex >= 0) this.goLive(state.previewItemIndex, state.previewSlideIndex);
        return;
      }
      if (state.liveSlideIndex + 1 < item.slides.length) {
        pushLiveHistory();
        state.liveSlideIndex += 1;
        state.black = false;
        state.clear = false;
        state.logo = false;
        emitChange();
      } else if (state.liveItemIndex + 1 < state.schedule.items.length) {
        this.goLive(state.liveItemIndex + 1, 0);
      }
    },

    prevSlide() {
      const item = getItemAt(state.liveItemIndex);
      if (!item) return;
      if (state.liveSlideIndex > 0) {
        pushLiveHistory();
        state.liveSlideIndex -= 1;
        state.black = false;
        state.clear = false;
        state.logo = false;
        emitChange();
      } else if (state.liveItemIndex > 0) {
        const prev = getItemAt(state.liveItemIndex - 1);
        const lastIdx = prev && prev.slides.length > 0 ? prev.slides.length - 1 : 0;
        this.goLive(state.liveItemIndex - 1, lastIdx);
      }
    },

    nextItem() {
      if (state.schedule.items.length === 0) return;
      const target = state.liveItemIndex + 1 < state.schedule.items.length ? state.liveItemIndex + 1 : 0;
      this.goLive(target, 0);
      state.previewItemIndex = target;
      state.previewSlideIndex = 0;
      emitChange();
    },

    prevItem() {
      if (state.schedule.items.length === 0) return;
      const target = state.liveItemIndex > 0 ? state.liveItemIndex - 1 : 0;
      this.goLive(target, 0);
      state.previewItemIndex = target;
      state.previewSlideIndex = 0;
      emitChange();
    },

    toggleBlack() {
      state.black = !state.black;
      if (state.black) {
        state.logo = false;
        state.clear = false;
      }
      emitChange();
    },

    toggleClear() {
      state.clear = !state.clear;
      if (state.clear) {
        state.black = false;
        state.logo = false;
      }
      emitChange();
    },

    toggleLogo() {
      state.logo = !state.logo;
      if (state.logo) {
        state.black = false;
        state.clear = false;
      }
      emitChange();
    },

    setAlert(text) {
      state.alertText = String(text || '').trim().slice(0, 300);
      emitChange();
    },

    clearAlert() {
      state.alertText = '';
      emitChange();
    },

    startCountdown({ minutes, label = '' }) {
      const ms = Math.max(0, Number(minutes) || 0) * 60 * 1000;
      if (ms <= 0) {
        state.countdown = { active: false, label: '', endTimeMs: 0 };
      } else {
        state.countdown = {
          active: true,
          label: String(label || '').trim().slice(0, 80),
          endTimeMs: Date.now() + ms,
        };
      }
      emitChange();
    },

    clearCountdown() {
      state.countdown = { active: false, label: '', endTimeMs: 0 };
      emitChange();
    },

    handleCommand(cmd) {
      switch (cmd) {
        case 'goLive':
          this.goLive();
          return true;
        case 'next':
          this.nextSlide();
          return true;
        case 'prev':
          this.prevSlide();
          return true;
        case 'back':
        case 'goBack':
          this.goBack();
          return true;
        case 'nextItem':
          this.nextItem();
          return true;
        case 'prevItem':
          this.prevItem();
          return true;
        case 'clear':
          this.toggleClear();
          return true;
        case 'logo':
          this.toggleLogo();
          return true;
        case 'black':
          this.toggleBlack();
          return true;
        case 'getState':
          return true;
        default:
          return false;
      }
    },
  };
}

module.exports = { createPresentationState };
