'use strict';

(() => {
  const $ = (id) => document.getElementById(id);

  const appState = {
    state: null,
    settings: {},
    themes: [],
    songs: [],
    collections: [],
    activeCollectionId: 'all',
    activeTab: 'songs',
    songSort: { key: 'title', dir: 'asc' },
    selectedSongId: '',
    selectedScheduleIndices: new Set(),
    scheduleClipboard: [],
    previewViewMode: 'medium', // 'large' | 'medium' | 'small' | 'ledger'
    liveViewMode: 'medium',
    expandedScheduleIndices: new Set(),
    media: [],
    mediaFilter: 'all',
    mediaSort: 'newest',
    mediaCollectionView: '',
    selectedMediaId: '',
    panelLayout: {
      scheduleWidth: 220,
      previewRatio: 0.56,
      resourceHeight: 235,
      previewOutputHeight: 148,
      liveOutputHeight: 148,
      resourceCollapsed: false,
    },
    viewModes: {
      schedule: 'large',
      preview: 'medium',
      previewShowText: true,
      live: 'medium',
      liveShowText: true,
    },
    presentations: [],
    selectedPresId: '',
    activeThemeCategory: 'song',
    selectedThemeId: '',
    bibles: [],
    bibleBooks: [],
    selectedBook: 'Genesis',
    selectedChapter: 1,
    scriptureVerses: [],
    selectedVerseIdx: -1,
    displays: [],
    wsInfo: { running: false, port: 8780, ips: [], code: '' },
    apiInfo: {},
    midiActions: [],
    lastScripture: null,
    dragIndex: -1,
    dragPayload: null,
    presTimer: null,
    presElapsed: 0,
    presPlaying: false,
    presAutoAdvance: true,
  };

  let toastTimer = null;

  function toast(message, kind = 'info') {
    const el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.className = `toast${kind === 'error' ? ' error' : ''}`;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  // Dark-only UI (EW dark charcoal palette)
  function applyLayout(layoutMode) {
    const valid = ['split', 'combined', 'live-resource'];
    document.body.setAttribute('data-layout', valid.includes(layoutMode) ? layoutMode : 'split');
    applyPanelLayout();
  }

  function clampPanelLayoutClient(raw) {
    const vw = Math.max(640, window.innerWidth || 1280);
    const vh = Math.max(480, window.innerHeight || 800);
    const usableH = Math.max(300, vh - 96);
    const src = raw && typeof raw === 'object' ? raw : {};
    const resourceCollapsed = Boolean(src.resourceCollapsed);
    const resMax = Math.max(120, Math.round(usableH * 0.68));
    const resourceHeight = Math.min(resMax, Math.max(120, Math.round(Number(src.resourceHeight) || 235)));
    const wsH = resourceCollapsed ? usableH : Math.max(180, usableH - resourceHeight);
    const outMax = Math.max(92, Math.min(Math.round(wsH * 0.72), wsH - 68));
    const previewOutputHeight = Math.min(outMax, Math.max(92, Math.round(Number(src.previewOutputHeight) || 148)));
    const liveOutputHeight = Math.min(outMax, Math.max(92, Math.round(Number(src.liveOutputHeight) || 148)));
    const schedMax = Math.min(520, Math.max(140, vw - 220 - 180));
    const scheduleWidth = Math.min(schedMax, Math.max(140, Math.round(Number(src.scheduleWidth) || 220)));
    const r = Number(src.previewRatio);
    const previewRatio = Number.isFinite(r) ? Math.min(0.78, Math.max(0.25, r)) : 0.56;
    return { scheduleWidth, previewRatio, resourceHeight, previewOutputHeight, liveOutputHeight, resourceCollapsed };
  }

  function applyPanelLayout() {
    const pl = clampPanelLayoutClient(appState.panelLayout);
    appState.panelLayout = pl;
    const pSched = $('panel-schedule');
    const pPrev = $('panel-preview');
    const pLive = $('panel-live');
    const pRes = $('resource-bin');
    const prevOut = $('preview-output-strip');
    const liveOut = $('live-output-strip');
    const collapseBtn = $('btn-bin-collapse');

    if (pSched) pSched.style.flex = `0 0 ${pl.scheduleWidth}px`;
    if (pPrev) pPrev.style.flex = `${pl.previewRatio} 1 0%`;
    if (pLive) pLive.style.flex = `${1 - pl.previewRatio} 1 0%`;
    if (prevOut) prevOut.style.flex = `0 0 ${pl.previewOutputHeight}px`;
    if (liveOut) liveOut.style.flex = `0 0 ${pl.liveOutputHeight}px`;
    if (pRes) {
      pRes.classList.toggle('collapsed', Boolean(pl.resourceCollapsed));
      if (!pl.resourceCollapsed) pRes.style.flex = `0 0 ${pl.resourceHeight}px`;
    }
    if (collapseBtn) collapseBtn.textContent = pl.resourceCollapsed ? '▴' : '▾';
  }

  function persistPanelLayout() {
    window.jly.updateSettings({ panelLayout: { ...appState.panelLayout } });
  }

  function applyViewModes() {
    const vm = appState.viewModes || {};
    const sl = $('schedule-list');
    if (sl) sl.className = `schedule-list vm-${vm.schedule || 'large'}`;
    document.querySelectorAll('#schedule-view-menu [data-sv]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-sv') === (vm.schedule || 'large'));
    });
    const pvTxt = $('pv-show-text');
    if (pvTxt) pvTxt.textContent = `${vm.previewShowText !== false ? '✓ ' : '  '}Show Text with Icon`;
    document.querySelectorAll('#preview-view-menu [data-pv]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-pv') === (vm.preview || 'medium'));
    });
    const lvTxt = $('lv-show-text');
    if (lvTxt) lvTxt.textContent = `${vm.liveShowText !== false ? '✓ ' : '  '}Show Text with Icon`;
    document.querySelectorAll('#live-view-menu [data-lv]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-lv') === (vm.live || 'medium'));
    });
  }

  function persistViewModes() {
    window.jly.updateSettings({ viewModes: { ...appState.viewModes } });
  }

  function resetPanelLayout() {
    appState.panelLayout = {
      scheduleWidth: 220,
      previewRatio: 0.56,
      resourceHeight: 235,
      previewOutputHeight: 148,
      liveOutputHeight: 148,
      resourceCollapsed: false,
    };
    applyPanelLayout();
    persistPanelLayout();
  }

  function applyAccentColor(hex) {
    if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) {
      document.documentElement.style.setProperty('--accent', hex);
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sectionColorClass(label, itemType = '') {
    if (itemType === 'scripture') return 'sec-scripture';
    const l = String(label || '').toLowerCase();
    if (/pre[\s-]*chorus/.test(l)) return 'sec-prechorus';
    if (/chorus|koro|refrain/.test(l)) return 'sec-chorus';
    if (/verse|talata|\bv\s*\d/.test(l)) return 'sec-verse';
    if (/bridge|tulay/.test(l)) return 'sec-bridge';
    if (/intro/.test(l)) return 'sec-intro';
    if (/outro|ending|tag|coda/.test(l)) return 'sec-outro';
    return '';
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  }

  function formatBadgeTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function updateRemoteIndicator() {
    const btn = $('btn-ws-open');
    if (btn) btn.classList.toggle('remote-on', Boolean(appState.wsInfo && appState.wsInfo.running));
  }

  // --- Popovers & Context Menu ---
  function closeMenus() {
    ['schedule-gear-menu', 'schedule-view-menu', 'preview-view-menu', 'live-view-menu', 'alerts-popover', 'context-menu'].forEach((id) => {
      const el = $(id);
      if (el) el.classList.add('hidden');
    });
  }

  function updateScheduleGearMenuState() {
    const hasSel = appState.selectedScheduleIndices.size > 0;
    const menu = $('schedule-gear-menu');
    if (!menu) return;
    menu.querySelectorAll('.needs-sel').forEach((btn) => {
      btn.disabled = !hasSel;
      btn.classList.toggle('disabled-item', !hasSel);
    });
    const autoBtn = $('sm-auto-expand');
    if (autoBtn) {
      const on = appState.settings.autoExpandOnDrag !== false;
      autoBtn.textContent = `${on ? '✓ ' : '  '}Auto-Expand Items When Dragging`;
    }
  }

  function showContextMenu(x, y, items) {
    closeMenus();
    const menu = $('context-menu');
    if (!menu) return;
    menu.innerHTML = '';
    items.forEach((it) => {
      if (it.sep) {
        const d = document.createElement('div');
        d.className = 'dd-sep';
        menu.appendChild(d);
        return;
      }
      const btn = document.createElement('button');
      btn.textContent = it.label;
      if (it.disabled) btn.disabled = true;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeMenus();
        if (it.onClick) it.onClick();
      });
      menu.appendChild(btn);
    });
    menu.classList.remove('hidden');
    const maxX = Math.max(8, window.innerWidth - 190);
    const maxY = Math.max(8, window.innerHeight - Math.max(100, items.length * 28));
    menu.style.left = `${Math.min(x, maxX)}px`;
    menu.style.top = `${Math.min(y, maxY)}px`;
  }

  function renderAlertHistory() {
    const box = $('alert-history');
    if (!box) return;
    const hist = Array.isArray(appState.settings.alertHistory) ? appState.settings.alertHistory : [];
    box.innerHTML = '';
    if (hist.length === 0) {
      box.innerHTML = '<div class="muted" style="font-size:10.5px;">No recent alerts.</div>';
      return;
    }
    hist.forEach((txt) => {
      const btn = document.createElement('button');
      btn.className = 'alert-history-item';
      btn.textContent = txt;
      btn.title = txt;
      btn.addEventListener('click', () => {
        $('alert-input').value = txt;
        window.jly.setAlert(txt);
        toast('Alert updated');
      });
      box.appendChild(btn);
    });
  }

  // --- Stage Rendering ---
  function applyStageTheme(stageEl, textEl, theme) {
    if (!theme) {
      stageEl.style.backgroundColor = '#000000';
      stageEl.style.backgroundImage = 'none';
      textEl.style.color = '#ffffff';
      textEl.style.textAlign = 'center';
      textEl.style.textShadow = '0 2px 8px rgba(0,0,0,0.8)';
      return;
    }
    stageEl.style.backgroundColor = theme.bgColor || '#000000';
    if (theme.bgImageUrl) stageEl.style.backgroundImage = `url("${theme.bgImageUrl}")`;
    else if (theme.bgGradient) stageEl.style.backgroundImage = theme.bgGradient;
    else stageEl.style.backgroundImage = 'none';
    textEl.style.color = theme.fontColor || '#ffffff';
    textEl.style.fontFamily = theme.fontFamily || 'inherit';
    textEl.style.textAlign = theme.align || 'center';
    textEl.style.textShadow = theme.textShadow ? '0 2px 8px rgba(0,0,0,0.85)' : 'none';
    textEl.style.fontSize = `${Math.max(5, Math.min(8, Math.round((theme.fontSize || 54) * 0.11)))}px`;
  }

  function renderStage(prefix, slide, theme, flags = {}) {
    const stageEl = $(`${prefix}-stage`);
    const textEl = $(`${prefix}-text`);
    const imgEl = $(`${prefix}-img`);
    const vidEl = $(`${prefix}-video`);
    const flagEl = prefix === 'live' ? $('live-flag') : null;

    applyStageTheme(stageEl, textEl, theme);
    if (slide && slide.bgColor) {
      stageEl.style.backgroundColor = slide.bgColor;
      stageEl.style.backgroundImage = 'none';
    }

    imgEl.style.display = 'none';
    vidEl.pause();
    vidEl.style.display = 'none';

    if (flagEl) {
      if (flags.black) {
        flagEl.textContent = 'BLACK';
        flagEl.style.display = 'block';
        stageEl.style.backgroundColor = '#000';
        stageEl.style.backgroundImage = 'none';
        textEl.textContent = '';
        return;
      }
      if (flags.logo) {
        flagEl.textContent = 'LOGO';
        flagEl.style.display = 'block';
        if (appState.state && appState.state.logoUrl) {
          imgEl.src = appState.state.logoUrl;
          imgEl.style.display = 'block';
          textEl.textContent = '';
        } else {
          textEl.textContent = 'My Worship';
        }
        return;
      }
      if (flags.clear) {
        flagEl.textContent = 'CLEAR';
        flagEl.style.display = 'block';
        textEl.textContent = '';
        return;
      }
      flagEl.style.display = 'none';
    }

    if (!slide) {
      textEl.textContent = '';
      return;
    }

    if (slide.mediaUrl && slide.mediaType === 'video') {
      if (vidEl.getAttribute('src') !== slide.mediaUrl) vidEl.src = slide.mediaUrl;
      vidEl.style.display = 'block';
      vidEl.play().catch(() => {});
    } else if (slide.mediaUrl && slide.mediaType === 'image') {
      imgEl.src = slide.mediaUrl;
      imgEl.style.display = 'block';
    }
    textEl.textContent = slide.text || '';
  }

  // --- Video Marks + Loop Panels (Preview & Live Output) ---
  const vmState = {
    preview: { videoId: '', data: null, seekTimer: null },
    live: { videoId: '', data: null, seekTimer: null },
    ctxMenu: null,
  };

  function closeVmCtxMenu() {
    if (vmState.ctxMenu && vmState.ctxMenu.parentNode) {
      vmState.ctxMenu.parentNode.removeChild(vmState.ctxMenu);
    }
    vmState.ctxMenu = null;
  }

  function getActiveVmTarget() {
    const st = appState.state;
    if (st && st.liveSlide && st.liveSlide.mediaType === 'video') return 'live';
    if (st && st.previewSlide && st.previewSlide.mediaType === 'video') return 'preview';
    return null;
  }

  function getVmDuration(prefix) {
    const vid = $(`${prefix}-video`);
    if (vid && Number.isFinite(vid.duration) && vid.duration > 0) return vid.duration;
    const d = vmState[prefix].data && Number(vmState[prefix].data.duration);
    return Number.isFinite(d) && d > 0 ? d : 0;
  }

  function getVmCurrentTime(prefix) {
    const vid = $(`${prefix}-video`);
    return vid && Number.isFinite(vid.currentTime) ? vid.currentTime : 0;
  }

  function seekVideoPanel(prefix, time, syncOutput = true) {
    const vid = $(`${prefix}-video`);
    const dur = getVmDuration(prefix);
    const clamped = Math.max(0, dur > 0 ? Math.min(dur, Number(time) || 0) : (Number(time) || 0));
    if (vid) {
      try { vid.currentTime = clamped; } catch {}
    }
    const seekEl = $(`${prefix}-vm-seek`);
    if (seekEl) seekEl.value = String(clamped);
    const timeEl = $(`${prefix}-vm-time`);
    if (timeEl) timeEl.textContent = `${formatTime(clamped)} / ${formatTime(dur)}`;
    if (prefix === 'live' && syncOutput && window.jly && typeof window.jly.seekOutputVideo === 'function') {
      window.jly.seekOutputVideo({ videoId: vmState.live.videoId, time: clamped });
    }
  }

  function openMarkContextMenu(e, prefix, mark) {
    e.preventDefault();
    e.stopPropagation();
    closeVmCtxMenu();
    const menu = document.createElement('div');
    menu.className = 'vm-ctx-menu';
    menu.style.left = `${Math.min(window.innerWidth - 165, e.clientX)}px`;
    menu.style.top = `${Math.min(window.innerHeight - 130, e.clientY)}px`;

    const videoId = vmState[prefix].videoId;
    const duration = getVmDuration(prefix);
    const items = [
      {
        label: 'Loop from here',
        action: async () => {
          const res = await window.jly.setLoop({ videoId, startId: mark.id, loopOn: true, duration });
          if (res && res.ok) toast(`Loop start: ${mark.name} (${formatTime(mark.time)})`);
          else if (res && res.error) toast(res.error, 'error');
        },
      },
      {
        label: 'Loop to here',
        action: async () => {
          const res = await window.jly.setLoop({ videoId, endId: mark.id, loopOn: true, duration });
          if (res && res.ok) toast(`Loop end: ${mark.name} (${formatTime(mark.time)})`);
          else if (res && res.error) toast(res.error, 'error');
        },
      },
      {
        label: 'Rename',
        action: () => startInlineMarkRename(prefix, mark),
      },
      {
        label: 'Delete',
        danger: true,
        action: async () => {
          const res = await window.jly.deleteMark({ videoId, id: mark.id });
          if (res && !res.ok && res.error) toast(res.error, 'error');
        },
      },
    ];
    items.forEach((it) => {
      const btn = document.createElement('button');
      if (it.danger) btn.className = 'danger';
      btn.textContent = it.label;
      btn.addEventListener('click', () => {
        closeVmCtxMenu();
        it.action();
      });
      menu.appendChild(btn);
    });
    document.body.appendChild(menu);
    vmState.ctxMenu = menu;
  }

  function startInlineMarkRename(prefix, mark) {
    const chip = document.querySelector(`#${prefix}-vm-list .vm-chip[data-mark-id="${CSS.escape(mark.id)}"]`);
    if (!chip) return;
    chip.innerHTML = '';
    const input = document.createElement('input');
    input.className = 'vm-inline-rename';
    input.type = 'text';
    input.maxLength = 40;
    input.value = mark.name || '';
    const commit = async () => {
      const nextName = input.value.trim().slice(0, 40);
      if (nextName && nextName !== mark.name) {
        const res = await window.jly.updateMark({
          videoId: vmState[prefix].videoId,
          id: mark.id,
          name: nextName,
          duration: getVmDuration(prefix),
        });
        if (res && !res.ok && res.error) toast(res.error, 'error');
      } else {
        renderVideoMarksPanel(prefix, appState.state && appState.state[`${prefix}Slide`], vmState[prefix].data);
      }
    };
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
      else if (ev.key === 'Escape') {
        renderVideoMarksPanel(prefix, appState.state && appState.state[`${prefix}Slide`], vmState[prefix].data);
      }
    });
    input.addEventListener('blur', commit);
    chip.appendChild(input);
    input.focus();
    input.select();
  }

  function renderVideoMarksPanel(prefix, slide, marksData) {
    const panel = $(`${prefix}-video-marks`);
    if (!panel) return;
    const isVideo = Boolean(slide && slide.mediaType === 'video' && slide.mediaPath);
    panel.classList.toggle('hidden', !isVideo);
    if (!isVideo) {
      vmState[prefix].videoId = '';
      vmState[prefix].data = null;
      return;
    }

    vmState[prefix].videoId = slide.mediaPath;
    const data = marksData || { marks: [], loopStart: null, loopEnd: null, loopOn: false, startOffset: null, duration: 0 };
    vmState[prefix].data = data;

    const vid = $(`${prefix}-video`);
    const dur = getVmDuration(prefix);
    const cur = getVmCurrentTime(prefix);
    const seekEl = $(`${prefix}-vm-seek`);
    const timeEl = $(`${prefix}-vm-time`);
    if (seekEl) {
      seekEl.max = String(dur > 0 ? dur : 100);
      seekEl.value = String(dur > 0 ? Math.min(dur, cur) : cur);
    }
    if (timeEl) timeEl.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;

    const loopBtn = $(`${prefix}-vm-loop-toggle`);
    if (loopBtn) loopBtn.classList.toggle('active', Boolean(data.loopOn));

    const playBtn = $(`${prefix}-vm-play`);
    if (playBtn && vid) playBtn.textContent = vid.paused ? '▶' : '❚❚';

    const markersBox = $(`${prefix}-vm-markers`);
    const loopBand = $(`${prefix}-vm-loop-band`);
    if (loopBand) {
      if (data.loopOn && dur > 0 && (data.loopStart !== null || data.loopEnd !== null)) {
        const s = data.loopStart !== null ? Math.max(0, Math.min(dur, data.loopStart)) : 0;
        const e = data.loopEnd !== null ? Math.max(s, Math.min(dur, data.loopEnd)) : dur;
        const leftPct = (s / dur) * 100;
        const widthPct = Math.max(0, ((e - s) / dur) * 100);
        loopBand.style.left = `${leftPct * 0.72}%`;
        loopBand.style.width = `${widthPct * 0.72}%`;
        loopBand.classList.remove('hidden');
      } else {
        loopBand.classList.add('hidden');
      }
    }

    const marks = Array.isArray(data.marks) ? data.marks : [];
    if (markersBox) {
      markersBox.innerHTML = '';
      if (dur > 0) {
        marks.forEach((m) => {
          const pin = document.createElement('button');
          pin.type = 'button';
          pin.className = 'vm-pin';
          if (data.loopStart !== null && Math.abs(m.time - data.loopStart) < 0.05) pin.classList.add('is-loop-start');
          if (data.loopEnd !== null && Math.abs(m.time - data.loopEnd) < 0.05) pin.classList.add('is-loop-end');
          pin.style.left = `${Math.max(0, Math.min(100, (m.time / dur) * 100))}%`;
          pin.title = `${m.name} (${formatTime(m.time)}) — click jump, drag move, right-click menu`;
          pin.addEventListener('click', (ev) => {
            ev.stopPropagation();
            seekVideoPanel(prefix, m.time, true);
          });
          pin.addEventListener('contextmenu', (ev) => openMarkContextMenu(ev, prefix, m));
          pin.addEventListener('mousedown', (ev) => {
            if (ev.button !== 0) return;
            const rect = markersBox.getBoundingClientRect();
            const startX = ev.clientX;
            let moved = false;
            const onMove = (mv) => {
              if (Math.abs(mv.clientX - startX) < 3) return;
              moved = true;
              const pct = Math.max(0, Math.min(1, (mv.clientX - rect.left) / Math.max(1, rect.width)));
              pin.style.left = `${pct * 100}%`;
            };
            const onUp = async (up) => {
              window.removeEventListener('mousemove', onMove);
              window.removeEventListener('mouseup', onUp);
              if (!moved) return;
              const pct = Math.max(0, Math.min(1, (up.clientX - rect.left) / Math.max(1, rect.width)));
              const newTime = pct * dur;
              await window.jly.updateMark({ videoId: vmState[prefix].videoId, id: m.id, time: newTime, duration: dur });
            };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
          });
          markersBox.appendChild(pin);
        });
      }
    }

    const listBox = $(`${prefix}-vm-list`);
    if (listBox) {
      listBox.innerHTML = '';
      marks.forEach((m, idx) => {
        const chip = document.createElement('span');
        chip.className = 'vm-chip';
        chip.dataset.markId = m.id;
        chip.draggable = true;
        chip.innerHTML = `<span class="vm-chip-name">${escapeHtml(m.name || `Mark ${idx + 1}`)}</span><span class="vm-chip-time">${formatTime(m.time)}</span><span class="vm-chip-del" title="Delete mark">×</span>`;
        chip.addEventListener('click', (ev) => {
          if (ev.target && ev.target.classList.contains('vm-chip-del')) {
            ev.stopPropagation();
            window.jly.deleteMark({ videoId: vmState[prefix].videoId, id: m.id });
            return;
          }
          seekVideoPanel(prefix, m.time, true);
        });
        chip.addEventListener('dblclick', (ev) => {
          ev.stopPropagation();
          startInlineMarkRename(prefix, m);
        });
        chip.addEventListener('contextmenu', (ev) => openMarkContextMenu(ev, prefix, m));
        chip.addEventListener('dragstart', (ev) => {
          ev.dataTransfer.setData('text/plain', m.id);
        });
        chip.addEventListener('dragover', (ev) => ev.preventDefault());
        chip.addEventListener('drop', async (ev) => {
          ev.preventDefault();
          const draggedId = ev.dataTransfer.getData('text/plain');
          if (!draggedId || draggedId === m.id) return;
          const targetTime = idx === 0 ? Math.max(0, m.time - 0.1) : m.time + 0.05;
          await window.jly.updateMark({
            videoId: vmState[prefix].videoId,
            id: draggedId,
            time: targetTime,
            duration: dur,
          });
        });
        listBox.appendChild(chip);
      });
    }
  }

  function wireVideoMarksPanel(prefix) {
    const vid = $(`${prefix}-video`);
    const seekEl = $(`${prefix}-vm-seek`);
    const playBtn = $(`${prefix}-vm-play`);
    const addBtn = $(`${prefix}-vm-add`);
    const inBtn = $(`${prefix}-vm-loop-start`);
    const outBtn = $(`${prefix}-vm-loop-end`);
    const loopBtn = $(`${prefix}-vm-loop-toggle`);
    const offBtn = $(`${prefix}-vm-start-offset`);
    const optBtn = $(`${prefix}-vm-optimize`);

    if (vid) {
      vid.addEventListener('loadedmetadata', () => {
        renderVideoMarksPanel(prefix, appState.state && appState.state[`${prefix}Slide`], vmState[prefix].data);
      });
      vid.addEventListener('timeupdate', () => {
        const dur = getVmDuration(prefix);
        const cur = getVmCurrentTime(prefix);
        if (seekEl && dur > 0) {
          seekEl.max = String(dur);
          seekEl.value = String(Math.min(dur, cur));
        }
        const timeEl = $(`${prefix}-vm-time`);
        if (timeEl) timeEl.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
        const d = vmState[prefix].data;
        if (prefix === 'preview' && d && d.loopOn && dur > 0) {
          const s = d.loopStart !== null && d.loopStart !== undefined ? Math.max(0, Math.min(dur, d.loopStart)) : 0;
          const e = d.loopEnd !== null && d.loopEnd !== undefined ? Math.max(s, Math.min(dur, d.loopEnd)) : dur;
          if (e > s && cur >= Math.max(s, e - 0.08)) {
            vid.currentTime = s;
          }
        }
      });
      vid.addEventListener('play', () => { if (playBtn) playBtn.textContent = '❚❚'; });
      vid.addEventListener('pause', () => { if (playBtn) playBtn.textContent = '▶'; });
    }
    if (seekEl) {
      seekEl.addEventListener('input', () => {
        seekVideoPanel(prefix, Number(seekEl.value), true);
      });
    }
    if (playBtn && vid) {
      playBtn.addEventListener('click', () => {
        if (vid.paused) vid.play().catch(() => {});
        else vid.pause();
      });
    }
    if (addBtn) {
      addBtn.addEventListener('click', async () => {
        const videoId = vmState[prefix].videoId;
        if (!videoId) return;
        const t = getVmCurrentTime(prefix);
        const dur = getVmDuration(prefix);
        const count = (vmState[prefix].data && Array.isArray(vmState[prefix].data.marks)) ? vmState[prefix].data.marks.length : 0;
        const res = await window.jly.addMark({ videoId, time: t, name: `Mark ${count + 1}`, duration: dur });
        if (res && !res.ok && res.error) toast(res.error, 'error');
      });
    }
    if (inBtn) {
      inBtn.addEventListener('click', async () => {
        const videoId = vmState[prefix].videoId;
        if (!videoId) return;
        const res = await window.jly.setLoop({ videoId, startTime: getVmCurrentTime(prefix), duration: getVmDuration(prefix) });
        if (res && res.ok) toast('Loop start set');
        else if (res && res.error) toast(res.error, 'error');
      });
    }
    if (outBtn) {
      outBtn.addEventListener('click', async () => {
        const videoId = vmState[prefix].videoId;
        if (!videoId) return;
        const res = await window.jly.setLoop({ videoId, endTime: getVmCurrentTime(prefix), duration: getVmDuration(prefix) });
        if (res && res.ok) toast('Loop end set');
        else if (res && res.error) toast(res.error, 'error');
      });
    }
    if (loopBtn) {
      loopBtn.addEventListener('click', async () => {
        const videoId = vmState[prefix].videoId;
        if (!videoId) return;
        const curOn = Boolean(vmState[prefix].data && vmState[prefix].data.loopOn);
        const res = await window.jly.setLoop({ videoId, loopOn: !curOn, duration: getVmDuration(prefix) });
        if (res && res.ok) toast(`Loop ${!curOn ? 'ON' : 'OFF'}`);
        else if (res && res.error) toast(res.error, 'error');
      });
    }
    if (offBtn) {
      offBtn.addEventListener('click', async () => {
        const videoId = vmState[prefix].videoId;
        if (!videoId) return;
        const start = vmState[prefix].data && vmState[prefix].data.loopStart !== null
          ? vmState[prefix].data.loopStart
          : getVmCurrentTime(prefix);
        const res = await window.jly.setLoop({ videoId, startOffset: start, duration: getVmDuration(prefix) });
        if (res && res.ok) toast(`Start offset: ${formatTime(start)}`);
        else if (res && res.error) toast(res.error, 'error');
      });
    }
    if (optBtn) {
      optBtn.addEventListener('click', async () => {
        const videoId = vmState[prefix].videoId;
        if (!videoId) return;
        toast('Optimizing video for seamless loop (keyframe every 12 frames)...');
        const res = await window.jly.optimizeVideoForLoop(videoId);
        if (res && res.ok) {
          toast('Loop-optimized copy added to Media library.');
          const media = await window.jly.listMedia();
          if (Array.isArray(media)) { appState.media = media; renderMedia(); }
        } else {
          toast((res && res.error) || 'Optimize failed', 'error');
        }
      });
    }
  }

  // --- Presentation Timeline Playback ---
  function stopPresTimer() {
    if (appState.presTimer) {
      clearInterval(appState.presTimer);
      appState.presTimer = null;
    }
    appState.presPlaying = false;
    const playBtn = $('btn-pres-play');
    if (playBtn) playBtn.textContent = '▶';
  }

  function updatePresTimelineUi() {
    const st = appState.state;
    const stdNav = $('preview-std-nav');
    const presNav = $('preview-pres-nav');
    if (!stdNav || !presNav) return;
    const isPres = Boolean(st && st.previewItem && st.previewItem.type === 'presentation');
    stdNav.classList.toggle('hidden', isPres);
    presNav.classList.toggle('hidden', !isPres);
    if (!isPres) {
      stopPresTimer();
      return;
    }
    const slide = st.previewSlide;
    const dur = Math.max(1, Number((slide && slide.durationSec) || 5));
    const seek = $('pres-seek');
    if (seek) {
      seek.max = String(dur);
      seek.value = String(Math.min(dur, appState.presElapsed));
    }
    const lbl = $('pres-time-label');
    if (lbl) lbl.textContent = `${formatTime(appState.presElapsed)} / ${formatTime(dur)}`;
    const autoBtn = $('btn-pres-auto');
    if (autoBtn) autoBtn.classList.toggle('active', appState.presAutoAdvance);
  }

  function togglePresPlay() {
    const st = appState.state;
    if (!st || !st.previewItem || st.previewItem.type !== 'presentation') return;
    if (appState.presPlaying) {
      stopPresTimer();
      return;
    }
    appState.presPlaying = true;
    const playBtn = $('btn-pres-play');
    if (playBtn) playBtn.textContent = '❚❚';
    appState.presTimer = setInterval(() => {
      const cur = appState.state;
      if (!cur || !cur.previewItem || cur.previewItem.type !== 'presentation') {
        stopPresTimer();
        return;
      }
      const dur = Math.max(1, Number((cur.previewSlide && cur.previewSlide.durationSec) || 5));
      appState.presElapsed += 0.1;
      if (appState.presElapsed >= dur) {
        appState.presElapsed = 0;
        const slides = cur.previewItem.slides || [];
        if (appState.presAutoAdvance && slides.length > 1) {
          const next = (cur.previewSlideIndex + 1) % slides.length;
          window.jly.selectPreviewSlide(next);
        } else {
          stopPresTimer();
        }
      }
      updatePresTimelineUi();
    }, 100);
  }

  // --- Schedule Rendering (EW expandable rows + thumbnails + italic notes) ---
  function renderSchedule(st) {
    const list = $('schedule-list');
    const empty = $('schedule-empty');
    const hdrLabel = $('schedule-header-label');
    if (hdrLabel) hdrLabel.textContent = st.schedule.title ? `Schedule - ${st.schedule.title}` : 'Schedule - UNTITLED';

    const items = st.schedule.items || [];
    for (const i of Array.from(appState.selectedScheduleIndices)) {
      if (i < 0 || i >= items.length) appState.selectedScheduleIndices.delete(i);
    }
    empty.style.display = items.length === 0 ? 'block' : 'none';
    list.innerHTML = '';
    list.className = `schedule-list vm-${(appState.viewModes && appState.viewModes.schedule) || 'large'}`;

    items.forEach((item, idx) => {
      const wrap = document.createElement('li');
      wrap.className = 'schedule-item-wrap';
      const isExpanded = appState.expandedScheduleIndices.has(idx);
      const firstSlide = (item.slides && item.slides[0]) || {};
      const isLowerThird = Boolean(firstSlide.lowerThird);
      const thumbHtml = firstSlide.mediaUrl && firstSlide.mediaType === 'image'
        ? `<img src="${escapeHtml(firstSlide.mediaUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;" />`
        : isLowerThird
          ? `<div class="checker-bg" style="width:100%;height:100%;position:relative;"><div class="lower-third-bar" style="bottom:0;padding:1px 3px;font-size:6px;">${escapeHtml(firstSlide.label || item.title)}</div></div>`
          : `<span>${escapeHtml((item.type || 'item').slice(0, 4).toUpperCase())}</span>`;

      const row = document.createElement('div');
      row.className = 'schedule-item';
      if (idx === st.previewItemIndex) row.classList.add('is-preview');
      if (idx === st.liveItemIndex) row.classList.add('is-live');
      if (appState.selectedScheduleIndices.has(idx)) row.classList.add('is-selected');
      row.draggable = true;

      row.innerHTML = `
        <button type="button" class="sched-exp-btn" title="Expand / Collapse">${isExpanded ? '▾' : '▸'}</button>
        <div class="sched-thumb">${thumbHtml}</div>
        <div style="min-width:0;flex:1;">
          <div class="schedule-item-title">${escapeHtml(item.title)}</div>
          <div class="sched-note-line">${escapeHtml(item.notes || 'notes')}</div>
        </div>
        <span class="muted" style="font-size:10px;">${idx === st.liveItemIndex ? 'LIVE' : ''}</span>
        <button type="button" class="sched-share-btn" title="Share this schedule item with a presenter" data-share-item="${escapeHtml(item.id || '')}">Share</button>
      `;

      const shareBtn = row.querySelector('.sched-share-btn');
      if (shareBtn) {
        shareBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          openSettingsModal('share', { itemIds: item.id ? [item.id] : [], label: item.title || '' });
        });
      }

      row.querySelector('.sched-exp-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        if (appState.expandedScheduleIndices.has(idx)) appState.expandedScheduleIndices.delete(idx);
        else appState.expandedScheduleIndices.add(idx);
        renderSchedule(appState.state);
      });

      row.addEventListener('click', (e) => {
        if (e.ctrlKey || e.metaKey) {
          if (appState.selectedScheduleIndices.has(idx)) appState.selectedScheduleIndices.delete(idx);
          else appState.selectedScheduleIndices.add(idx);
          renderSchedule(appState.state);
          return;
        }
        appState.selectedScheduleIndices.clear();
        appState.selectedScheduleIndices.add(idx);
        appState.presElapsed = 0;
        window.jly.selectPreviewItem(idx, 0);
      });

      row.addEventListener('dblclick', () => window.jly.goLive(idx, 0));

      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        appState.selectedScheduleIndices.clear();
        appState.selectedScheduleIndices.add(idx);
        renderSchedule(appState.state);
        showContextMenu(e.clientX, e.clientY, [
          { label: 'Preview', onClick: () => window.jly.selectPreviewItem(idx, 0) },
          { label: 'Go Live', onClick: () => window.jly.goLive(idx, 0) },
          { sep: true },
          { label: 'Edit Title...', onClick: () => openEditScheduleTitleModal(idx) },
          { label: 'Edit Note...', onClick: () => openEditScheduleNoteModal(idx) },
          { sep: true },
          { label: 'Move Item Up', disabled: idx === 0, onClick: () => window.jly.moveScheduleItem(idx, idx - 1) },
          { label: 'Move Item Down', disabled: idx >= items.length - 1, onClick: () => window.jly.moveScheduleItem(idx, idx + 1) },
          { label: 'Duplicate Item', onClick: () => window.jly.duplicateScheduleItem(idx) },
          { sep: true },
          { label: 'Cut', onClick: editCut },
          { label: 'Copy', onClick: editCopy },
          { label: 'Remove from Schedule', onClick: () => window.jly.removeScheduleItem(idx) },
        ]);
      });

      row.addEventListener('dragstart', () => {
        appState.dragIndex = idx;
        appState.dragPayload = null;
      });
      row.addEventListener('dragover', (e) => {
        e.preventDefault();
        row.classList.add('drag-over');
      });
      row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
      row.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        row.classList.remove('drag-over');
        if (appState.dragPayload) {
          await addDraggedItemToSchedule(appState.dragPayload);
          appState.dragPayload = null;
        } else if (appState.dragIndex >= 0 && appState.dragIndex !== idx) {
          window.jly.moveScheduleItem(appState.dragIndex, idx);
        }
        appState.dragIndex = -1;
      });

      wrap.appendChild(row);
      if (isExpanded && Array.isArray(item.slides) && item.slides.length > 0) {
        const kids = document.createElement('div');
        kids.className = 'sched-children';
        item.slides.forEach((s, sIdx) => {
          const k = document.createElement('div');
          k.className = 'sched-child-row';
          k.textContent = `${sIdx + 1}. ${s.label || s.text || `Slide ${sIdx + 1}`}`;
          k.addEventListener('click', (e) => {
            e.stopPropagation();
            window.jly.selectPreviewItem(idx, sIdx);
          });
          kids.appendChild(k);
        });
        wrap.appendChild(kids);
      }
      list.appendChild(wrap);
    });
    updateScheduleGearMenuState();
  }

  async function addDraggedItemToSchedule(payload) {
    if (!payload) return;
    if (payload.kind === 'song') {
      await addSongToSchedule(payload.song);
    } else if (payload.kind === 'media') {
      await addMediaToSchedule(payload.media);
    } else if (payload.kind === 'presentation') {
      await addPresentationToSchedule(payload.pres);
    } else if (payload.kind === 'scripture') {
      await addVerseToSchedule(payload.verse);
    }
  }

  function renderSlides(containerId, item, activeIndex, activeClass, viewMode, onClick, onDblClick) {
    const container = $(containerId);
    container.innerHTML = '';
    if (!item || !Array.isArray(item.slides) || item.slides.length === 0) {
      container.className = 'slide-rows';
      container.innerHTML = '<div class="empty-state">No slides.</div>';
      return;
    }

    const vm = appState.viewModes || {};
    const paneKey = containerId.startsWith('preview') ? 'preview' : 'live';
    const modeVal = vm[paneKey] || viewMode || 'medium';
    const showText = paneKey === 'preview' ? vm.previewShowText !== false : vm.liveShowText !== false;
    const useGrid = modeVal !== 'ledger' && (modeVal === 'large' || modeVal === 'medium' || modeVal === 'small' || item.type === 'presentation');
    container.className = `slide-rows${useGrid ? ` grid-mode vm-${modeVal}` : ' vm-ledger'}${showText ? '' : ' hide-text'}`;

    if (useGrid) {
      item.slides.forEach((slide, idx) => {
        const card = document.createElement('div');
        card.className = `pres-slide-card${idx === activeIndex ? ` ${activeClass}` : ''}`;
        const label = slide.label || `Slide ${idx + 1}`;
        const isEmpty = !slide.text && !slide.mediaUrl && !slide.lowerThird;
        const dur = Number(slide.durationSec) > 0 && slide.autoAdvance ? formatBadgeTime(slide.durationSec) : '';
        const ltParts = String(slide.text || '').split('\n');
        const thumbInner = slide.mediaUrl && slide.mediaType === 'image'
          ? `<img src="${escapeHtml(slide.mediaUrl)}" alt="" />`
          : slide.lowerThird
            ? `<div class="lower-third-bar"><div class="lt-title">${escapeHtml(ltParts[0] || label)}</div><div class="lt-sub">${escapeHtml(ltParts[1] || '')}</div></div>`
            : isEmpty
              ? ''
              : `<div class="pres-slide-thumb-text">${escapeHtml(slide.text || label)}</div>`;
        card.innerHTML = `
          <div class="pres-slide-card-num">${idx + 1}</div>
          <div class="pres-slide-card-body">
            <div class="pres-slide-thumb${slide.lowerThird || isEmpty ? ' checker-bg' : ''}" style="${slide.bgColor ? `background:${escapeHtml(slide.bgColor)};` : ''}">
              ${thumbInner}
              ${dur ? `<span class="pres-slide-badge">▸ ${dur}</span>` : ''}
            </div>
            <div class="pres-slide-caption"${isEmpty ? ' style="font-style:italic;"' : ''}>${escapeHtml(label)}</div>
          </div>
        `;
        card.addEventListener('click', () => onClick(idx));
        if (onDblClick) card.addEventListener('dblclick', () => onDblClick(idx));
        container.appendChild(card);
      });
      return;
    }

    item.slides.forEach((slide, idx) => {
      const row = document.createElement('div');
      const label = slide.label || `Slide ${idx + 1}`;
      const secCls = sectionColorClass(label, item.type);
      const groupCls = secCls === 'sec-chorus'
        ? 'sec-group-chorus'
        : secCls === 'sec-verse'
          ? 'sec-group-verse'
          : secCls === 'sec-scripture'
            ? 'sec-group-scripture'
            : '';
      row.className = `slide-row ${groupCls}${idx === activeIndex ? ` ${activeClass}` : ''}`;
      const body = slide.text || (slide.mediaType ? `[${slide.mediaType.toUpperCase()}]` : '');
      row.innerHTML = `
        <div class="slide-row-num">${idx + 1}</div>
        <div class="slide-row-content">
          <div class="slide-row-label ${secCls}"><span class="mini-slide-icon"></span><span>${escapeHtml(label)}</span></div>
          <div class="slide-row-text">${escapeHtml(body)}</div>
        </div>
      `;
      row.addEventListener('click', () => onClick(idx));
      if (onDblClick) row.addEventListener('dblclick', () => onDblClick(idx));
      container.appendChild(row);
    });
  }

  function renderState(st) {
    if (!st) return;
    const prevKey = appState.state ? `${appState.state.previewItemIndex}:${appState.state.previewSlideIndex}` : '';
    const nextKey = `${st.previewItemIndex}:${st.previewSlideIndex}`;
    if (prevKey !== nextKey) appState.presElapsed = 0;

    appState.state = st;
    renderSchedule(st);

    const prevCount = st.previewItem && Array.isArray(st.previewItem.slides) ? st.previewItem.slides.length : 0;
    const prevTitle = st.previewItem ? st.previewItem.title : 'None selected';
    $('preview-header-title').textContent = st.previewItem ? `Preview - ${st.previewItem.title}` : 'Preview';
    $('preview-item-title').textContent = prevTitle;
    $('preview-counter').textContent = prevCount > 0 ? `Slide ${st.previewSlideIndex + 1} of ${prevCount}` : 'Slide 0 of 0';
    renderStage('preview', st.previewSlide, st.previewTheme || st.activeTheme, {});
    renderSlides(
      'preview-slides',
      st.previewItem,
      st.previewSlideIndex,
      'active-preview',
      appState.previewViewMode,
      (idx) => {
        appState.presElapsed = 0;
        window.jly.selectPreviewSlide(idx);
      },
      (idx) => window.jly.goLive(st.previewItemIndex, idx)
    );
    updatePresTimelineUi();
    renderVideoMarksPanel('preview', st.previewSlide, st.previewVideoMarks);

    const liveCount = st.liveItem && Array.isArray(st.liveItem.slides) ? st.liveItem.slides.length : 0;
    const liveTitle = st.liveItem ? st.liveItem.title : 'Standby';
    $('live-header-title').textContent = st.liveItem ? `Live - ${st.liveItem.title}` : 'Live';
    $('live-item-title').textContent = liveTitle;
    $('live-counter').textContent = liveCount > 0 ? `Slide ${st.liveSlideIndex + 1} of ${liveCount}` : 'Slide 0 of 0';

    renderStage('live', st.liveSlide, st.liveTheme || st.activeTheme, {
      black: st.black,
      logo: st.logo,
      clear: st.clear,
    });
    renderSlides(
      'live-slides',
      st.liveItem,
      st.liveSlideIndex,
      'active-live',
      appState.liveViewMode,
      (idx) => window.jly.setLiveSlide(idx)
    );
    renderVideoMarksPanel('live', st.liveSlide, st.liveVideoMarks);

    $('btn-logo').classList.toggle('active-flag', Boolean(st.logo));
    $('btn-clear').classList.toggle('active-flag', Boolean(st.clear));
    $('btn-black').classList.toggle('active-flag', Boolean(st.black));
    const backBtn = $('btn-go-back');
    if (backBtn) backBtn.disabled = !st.canGoBack;
  }

  // --- Songs Tab ---
  function getFilteredSortedSongs() {
    let list = Array.isArray(appState.songs) ? [...appState.songs] : [];
    const activeId = appState.activeCollectionId;
    if (activeId && activeId !== 'all') {
      if (activeId === 'sys-public-domain') {
        list = list.filter((s) => /public domain/i.test(`${s.author || ''} ${s.copyright || ''}`));
      } else {
        const col = appState.collections.find((c) => c.id === activeId);
        const ids = new Set(col && Array.isArray(col.songIds) ? col.songIds : []);
        list = list.filter((s) => ids.has(s.id));
      }
    }
    const { key, dir } = appState.songSort;
    const mult = dir === 'desc' ? -1 : 1;
    list.sort((a, b) => String(a[key] || '').toLowerCase().localeCompare(String(b[key] || '').toLowerCase()) * mult);
    return list;
  }

  function renderCollectionsTree() {
    const sysBox = $('tree-system-collections');
    const usrBox = $('tree-user-collections');
    if (!sysBox || !usrBox) return;

    document.querySelectorAll('.tree-item[data-collection="all"]').forEach((el) => {
      el.classList.toggle('active', appState.activeCollectionId === 'all');
    });

    sysBox.innerHTML = '';
    const pdBtn = document.createElement('button');
    pdBtn.className = `tree-item${appState.activeCollectionId === 'sys-public-domain' ? ' active' : ''}`;
    pdBtn.textContent = 'Public Domain';
    pdBtn.addEventListener('click', () => {
      appState.activeCollectionId = 'sys-public-domain';
      renderCollectionsTree();
      renderSongs();
    });
    sysBox.appendChild(pdBtn);

    usrBox.innerHTML = '';
    const userCols = appState.collections.filter((c) => c.kind !== 'system');
    if (userCols.length === 0) {
      usrBox.innerHTML = '<div class="muted" style="padding:2px 14px;font-size:10.5px;">No collections</div>';
      return;
    }
    userCols.forEach((col) => {
      const btn = document.createElement('button');
      btn.className = `tree-item${appState.activeCollectionId === col.id ? ' active' : ''}`;
      btn.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(col.name)}</span><span style="display:flex;gap:4px;align-items:center;"><span class="tree-share" data-share-col="${escapeHtml(col.id)}" title="Share collection">↗</span><span class="tree-del" data-del-col="${escapeHtml(col.id)}" title="Delete collection">✕</span></span>`;
      btn.addEventListener('click', (e) => {
        if (e.target.getAttribute('data-share-col')) {
          e.stopPropagation();
          openSettingsModal('share', { collectionIds: [col.id], label: col.name || '' });
          return;
        }
        if (e.target.getAttribute('data-del-col')) {
          e.stopPropagation();
          window.jly.deleteCollection(col.id).then(async () => {
            if (appState.activeCollectionId === col.id) appState.activeCollectionId = 'all';
            await refreshCollections();
            renderSongs();
          });
          return;
        }
        appState.activeCollectionId = col.id;
        renderCollectionsTree();
        renderSongs();
      });
      usrBox.appendChild(btn);
    });
  }

  async function addSongToSchedule(song) {
    if (!song) return null;
    const slides = await window.jly.parseLyrics(song.lyrics);
    const item = {
      id: `item-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      type: 'song',
      refId: song.id,
      title: song.title,
      subtitle: song.author || '',
      slides,
    };
    await window.jly.addScheduleItem(item);
    toast(`Added "${song.title}" to schedule`);
    return item;
  }

  function renderSongs() {
    const tbody = $('songs-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';
    const list = getFilteredSortedSongs();

    document.querySelectorAll('#tab-songs thead th.sortable').forEach((th) => {
      const ind = th.querySelector('.sort-ind');
      if (!ind) return;
      ind.textContent = th.dataset.sort === appState.songSort.key
        ? (appState.songSort.dir === 'asc' ? ' ▲' : ' ▼')
        : '';
    });

    const countEl = $('songs-count');
    if (countEl) countEl.textContent = `${list.length} song${list.length === 1 ? '' : 's'}`;

    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="3" class="empty-state">No songs found.</td></tr>';
      return;
    }

    list.forEach((song) => {
      const tr = document.createElement('tr');
      if (song.id === appState.selectedSongId) tr.classList.add('is-selected');
      tr.draggable = true;
      const copyrightText = song.copyright || (/public domain/i.test(song.author || '') ? 'Public Domain' : '');
      tr.innerHTML = `
        <td title="${escapeHtml(song.title)}">${escapeHtml(song.title)}</td>
        <td title="${escapeHtml(song.author || '')}">${escapeHtml(song.author || '')}</td>
        <td title="${escapeHtml(copyrightText)}">${escapeHtml(copyrightText)}</td>
      `;
      tr.addEventListener('click', () => {
        appState.selectedSongId = song.id;
        renderSongs();
      });
      tr.addEventListener('dblclick', () => addSongToSchedule(song));
      tr.addEventListener('dragstart', () => {
        appState.dragPayload = { kind: 'song', song };
      });
      tr.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        appState.selectedSongId = song.id;
        renderSongs();
        showContextMenu(e.clientX, e.clientY, [
          { label: 'Add to Schedule', onClick: () => addSongToSchedule(song) },
          {
            label: 'Go Live',
            onClick: async () => {
              const idx = appState.state.schedule.items.length;
              await addSongToSchedule(song);
              await window.jly.goLive(idx, 0);
            },
          },
          { sep: true },
          { label: 'Edit Song...', onClick: () => openSongModal(song) },
          { label: 'Add to Collection...', onClick: () => openAssignCollectionModal(song) },
          { sep: true },
          {
            label: 'Delete Song',
            onClick: async () => {
              await window.jly.deleteSong(song.id);
              await refreshSongs();
            },
          },
        ]);
      });
      tbody.appendChild(tr);
    });
  }

  async function refreshSongs() {
    const q = $('song-search').value.trim();
    const res = await window.jly.listSongs(q);
    if (Array.isArray(res)) {
      appState.songs = res;
      renderSongs();
    }
  }

  async function refreshCollections() {
    if (!window.jly.listCollections) return;
    const res = await window.jly.listCollections();
    if (Array.isArray(res)) {
      appState.collections = res;
      renderCollectionsTree();
    }
  }

  // --- Scriptures Tab ---
  function renderBibles() {
    const sel = $('bible-select');
    const prev = sel.value;
    sel.innerHTML = '';
    appState.bibles.forEach((b) => {
      const opt = document.createElement('option');
      opt.value = b.id;
      opt.textContent = `${b.shortName} — ${b.name}`;
      sel.appendChild(opt);
    });
    if (prev && appState.bibles.some((b) => b.id === prev)) sel.value = prev;
  }

  async function loadBibleBooks() {
    if (!window.jly.listBibleBooks) return;
    const bibleId = $('bible-select').value || 'kjv';
    const res = await window.jly.listBibleBooks(bibleId);
    if (res && res.ok && Array.isArray(res.books)) {
      appState.bibleBooks = res.books;
      if (!appState.bibleBooks.some((b) => b.name === appState.selectedBook) && appState.bibleBooks[0]) {
        appState.selectedBook = appState.bibleBooks[0].name;
      }
      renderBibleBooks();
    }
  }

  function renderBibleBooks() {
    const box = $('scripture-books-list');
    if (!box) return;
    box.innerHTML = '';
    appState.bibleBooks.forEach((bk) => {
      const btn = document.createElement('button');
      btn.className = `tree-item${bk.name === appState.selectedBook ? ' active' : ''}`;
      btn.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(bk.name)}</span><span class="muted" style="margin-left:auto;font-size:9.5px;">${bk.chapterCount}</span>`;
      btn.addEventListener('click', () => {
        appState.selectedBook = bk.name;
        appState.selectedChapter = 1;
        $('scripture-chapter-input').value = '1';
        renderBibleBooks();
        loadBibleChapter(bk.name, 1);
      });
      box.appendChild(btn);
    });
  }

  async function loadBibleChapter(book, chapter) {
    if (!window.jly.getBibleChapter) return;
    const bibleId = $('bible-select').value || 'kjv';
    const res = await window.jly.getBibleChapter({ bibleId, book, chapter });
    if (res && res.ok) {
      $('scripture-error').textContent = '';
      appState.lastScripture = res;
      appState.scriptureVerses = res.verses || [];
      appState.selectedVerseIdx = appState.scriptureVerses.length > 0 ? 0 : -1;
      renderScriptureTable();
    } else {
      $('scripture-error').textContent = (res && res.error) || 'Chapter not found.';
    }
  }

  function renderScriptureTable() {
    const tbody = $('scripture-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';
    const countEl = $('scripture-count');
    const refEl = $('scripture-ref-label');
    if (countEl) countEl.textContent = `${appState.scriptureVerses.length} verse${appState.scriptureVerses.length === 1 ? '' : 's'}`;
    if (refEl) refEl.textContent = appState.lastScripture ? appState.lastScripture.reference : '';

    if (appState.scriptureVerses.length === 0) {
      tbody.innerHTML = '<tr><td colspan="2" class="empty-state">Pick a book/chapter or search a verse.</td></tr>';
      return;
    }

    appState.scriptureVerses.forEach((v, idx) => {
      const tr = document.createElement('tr');
      if (idx === appState.selectedVerseIdx) tr.classList.add('is-selected');
      tr.draggable = true;
      tr.innerHTML = `
        <td class="scripture-ref-cell">${escapeHtml(v.reference)}</td>
        <td title="${escapeHtml(v.text)}">${escapeHtml(v.text)}</td>
      `;
      tr.addEventListener('click', () => {
        appState.selectedVerseIdx = idx;
        renderScriptureTable();
      });
      tr.addEventListener('dblclick', () => addVerseToSchedule(v));
      tr.addEventListener('dragstart', () => {
        appState.dragPayload = { kind: 'scripture', verse: v };
      });
      tr.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        appState.selectedVerseIdx = idx;
        renderScriptureTable();
        showContextMenu(e.clientX, e.clientY, [
          { label: 'Add Verse to Schedule', onClick: () => addVerseToSchedule(v) },
          {
            label: 'Go Live with Verse',
            onClick: async () => {
              const nextIdx = appState.state.schedule.items.length;
              await addVerseToSchedule(v);
              await window.jly.goLive(nextIdx, 0);
            },
          },
          { sep: true },
          { label: 'Add All Shown Verses', onClick: addCurrentScriptureToSchedule },
        ]);
      });
      tbody.appendChild(tr);
    });
  }

  function renderScriptureResults(res) {
    const errEl = $('scripture-error');
    if (!res || !res.ok) {
      errEl.textContent = res && res.error ? res.error : 'Search failed.';
      appState.lastScripture = null;
      appState.scriptureVerses = [];
      appState.selectedVerseIdx = -1;
      renderScriptureTable();
      return;
    }
    errEl.textContent = '';
    appState.lastScripture = res;
    appState.scriptureVerses = res.verses || [];
    appState.selectedVerseIdx = appState.scriptureVerses.length > 0 ? 0 : -1;
    renderScriptureTable();
  }

  function buildScriptureItem(res) {
    return {
      id: `item-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      type: 'scripture',
      refId: `${res.bible.id}:${res.reference}`,
      title: `${res.reference} (${res.bible.shortName})`,
      subtitle: res.bible.name,
      slides: res.verses.map((v) => ({
        label: `${v.reference} (${res.bible.shortName})`,
        text: `${v.text}\n— ${v.reference} (${res.bible.shortName})`,
      })),
    };
  }

  async function addVerseToSchedule(verse) {
    const bible = (appState.lastScripture && appState.lastScripture.bible) || { id: $('bible-select').value, shortName: 'KJV', name: 'Bible' };
    const item = {
      id: `item-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      type: 'scripture',
      refId: `${bible.id}:${verse.reference}`,
      title: `${verse.reference} (${bible.shortName})`,
      subtitle: bible.name,
      slides: [{ label: `${verse.reference} (${bible.shortName})`, text: verse.text }],
    };
    await window.jly.addScheduleItem(item);
    toast(`Added ${item.title} to schedule`);
  }

  async function addCurrentScriptureToSchedule() {
    if (appState.selectedVerseIdx >= 0 && appState.scriptureVerses[appState.selectedVerseIdx]) {
      await addVerseToSchedule(appState.scriptureVerses[appState.selectedVerseIdx]);
      return;
    }
    if (!appState.lastScripture) return;
    const item = buildScriptureItem(appState.lastScripture);
    await window.jly.addScheduleItem(item);
    toast(`Added ${item.title} to schedule`);
  }

  // --- Media Tab ---
  async function addMediaToSchedule(m) {
    if (!m) return;
    await window.jly.addScheduleItem({
      id: `item-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      type: 'media',
      refId: m.id,
      title: m.name,
      subtitle: m.mediaType,
      slides: [{ label: m.mediaType.toUpperCase(), text: m.mediaType === 'audio' ? `♪ ${m.name}` : '', mediaPath: m.id, mediaType: m.mediaType }],
    });
    toast(`Added "${m.name}" to schedule`);
  }

  function renderMedia() {
    const grid = $('media-grid');
    if (!grid) return;
    const q = ($('media-search') && $('media-search').value.trim().toLowerCase()) || '';
    const titleEl = $('media-section-title');
    const backBtn = $('btn-media-back');
    let filtered = appState.media.filter((m) => {
      if (appState.mediaFilter !== 'all' && m.mediaType !== appState.mediaFilter) return false;
      if (q && !String(m.name || '').toLowerCase().includes(q)) return false;
      return true;
    });
    if (appState.mediaSort === 'name') {
      filtered = [...filtered].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    }
    const labelMap = { all: 'All Media', video: 'Videos', image: 'Images', audio: 'Audio' };
    if (titleEl) {
      titleEl.textContent = appState.mediaCollectionView
        ? `${appState.mediaCollectionView} (${filtered.length} Items)`
        : `${labelMap[appState.mediaFilter] || 'All Media'} (${filtered.length} Items)`;
    }
    if (backBtn) backBtn.classList.toggle('hidden', !appState.mediaCollectionView);
    const countEl = $('media-count');
    if (countEl) countEl.textContent = `${filtered.length} item${filtered.length === 1 ? '' : 's'}`;
    grid.innerHTML = '';
    if (filtered.length === 0) {
      grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;">No media found. Click ＋ to import images, video, or audio.</div>';
      return;
    }
    filtered.forEach((m) => {
      const card = document.createElement('div');
      card.className = `ew-card${m.id === appState.selectedMediaId ? ' is-selected' : ''}`;
      card.draggable = true;
      const durText = m.duration ? formatBadgeTime(m.duration) : '00:30';
      const thumbInner = m.mediaType === 'image'
        ? `<img src="${escapeHtml(m.url)}" alt="" />`
        : m.mediaType === 'audio'
          ? `<div style="font-size:18px;color:#93c5fd;">♪</div>`
          : `<div style="font-size:11px;color:#e5e7eb;">▶ VIDEO</div><div class="media-prog-track"><div class="media-prog-fill"></div></div><span class="media-dur-badge">${escapeHtml(durText)}</span>`;
      card.innerHTML = `
        <div class="ew-card-thumb" style="position:relative;">${thumbInner}<span class="ew-card-sub-badge">${escapeHtml(m.mediaType)}</span></div>
        <div class="ew-card-label" title="${escapeHtml(m.name)}">${escapeHtml(m.name)}</div>
      `;
      card.addEventListener('click', () => {
        appState.selectedMediaId = m.id;
        renderMedia();
      });
      card.addEventListener('dblclick', () => addMediaToSchedule(m));
      card.addEventListener('dragstart', () => {
        appState.dragPayload = { kind: 'media', media: m };
      });
      card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        appState.selectedMediaId = m.id;
        renderMedia();
        showContextMenu(e.clientX, e.clientY, [
          { label: 'Add to Schedule', onClick: () => addMediaToSchedule(m) },
          { sep: true },
          {
            label: 'Delete Media',
            onClick: async () => {
              await window.jly.deleteMedia(m.id);
              const list = await window.jly.listMedia();
              if (Array.isArray(list)) { appState.media = list; renderMedia(); }
            },
          },
        ]);
      });
      grid.appendChild(card);
    });
  }

  // --- Presentations Tab ---
  async function addPresentationToSchedule(p) {
    if (!p) return;
    await window.jly.addScheduleItem({
      id: `item-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      type: 'presentation',
      refId: p.id,
      title: p.title,
      subtitle: `${(p.slides || []).length} slides`,
      slides: p.slides || [],
    });
    toast(`Added "${p.title}" to schedule`);
  }

  function renderPresentations() {
    const grid = $('pres-grid');
    if (!grid) return;
    const q = ($('pres-search') && $('pres-search').value.trim().toLowerCase()) || '';
    const filtered = appState.presentations.filter((p) => !q || String(p.title || '').toLowerCase().includes(q));
    const countEl = $('pres-count');
    if (countEl) countEl.textContent = `${filtered.length} presentation${filtered.length === 1 ? '' : 's'}`;
    grid.innerHTML = '';
    if (filtered.length === 0) {
      grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;">No presentations yet. Click ＋ to create or import PNG/JPG slides.</div>';
      return;
    }
    filtered.forEach((p) => {
      const card = document.createElement('div');
      card.className = `ew-card${p.id === appState.selectedPresId ? ' is-selected' : ''}`;
      card.draggable = true;
      const first = (p.slides || [])[0];
      const thumbInner = first && first.mediaUrl && first.mediaType === 'image'
        ? `<img src="${escapeHtml(first.mediaUrl)}" alt="" />`
        : `<div class="ew-theme-preview-text" style="color:#d4d4d4;">${escapeHtml((first && first.text) || p.title)}</div>`;
      card.innerHTML = `
        <div class="ew-card-thumb" style="background:repeating-conic-gradient(#1f1f1f 0% 25%, #121212 0% 50%) 50%/10px 10px;">
          ${thumbInner}
          <span class="ew-card-sub-badge">${(p.slides || []).length}</span>
        </div>
        <div class="ew-card-label" title="${escapeHtml(p.title)}">${escapeHtml(p.title)}</div>
      `;
      card.addEventListener('click', () => {
        appState.selectedPresId = p.id;
        renderPresentations();
      });
      card.addEventListener('dblclick', () => addPresentationToSchedule(p));
      card.addEventListener('dragstart', () => {
        appState.dragPayload = { kind: 'presentation', pres: p };
      });
      card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        appState.selectedPresId = p.id;
        renderPresentations();
        showContextMenu(e.clientX, e.clientY, [
          { label: 'Add to Schedule', onClick: () => addPresentationToSchedule(p) },
          { label: 'Edit Presentation...', onClick: () => openPresentationModal(p) },
          { sep: true },
          {
            label: 'Delete Presentation',
            onClick: async () => {
              await window.jly.deletePresentation(p.id);
              const list = await window.jly.listPresentations();
              if (Array.isArray(list)) { appState.presentations = list; renderPresentations(); }
            },
          },
        ]);
      });
      grid.appendChild(card);
    });
  }

  // --- Themes Tab (37 original generated-gradient themes) ---
  function getActiveThemeForCategory(cat) {
    if (cat === 'scripture') return appState.settings.activeScriptureThemeId || appState.settings.activeThemeId;
    if (cat === 'presentation') return appState.settings.activePresentationThemeId || appState.settings.activeThemeId;
    return appState.settings.activeSongThemeId || appState.settings.activeThemeId;
  }

  async function applyThemeForCategory(theme, cat) {
    const patch = { activeThemeId: theme.id };
    if (cat === 'scripture') patch.activeScriptureThemeId = theme.id;
    else if (cat === 'presentation') patch.activePresentationThemeId = theme.id;
    else patch.activeSongThemeId = theme.id;
    await window.jly.updateSettings(patch);
    toast(`Applied "${theme.name}" to ${cat}s`);
  }

  function renderThemes() {
    const grid = $('themes-grid');
    if (!grid) return;
    const cat = appState.activeThemeCategory || 'song';
    const q = ($('theme-search') && $('theme-search').value.trim().toLowerCase()) || '';
    const activeId = getActiveThemeForCategory(cat);
    const list = appState.themes.filter((t) => {
      if (t.category && t.category !== 'all' && t.category !== cat) return false;
      if (q && !String(t.name || '').toLowerCase().includes(q)) return false;
      return true;
    });
    const countEl = $('themes-count');
    if (countEl) countEl.textContent = `${list.length} theme${list.length === 1 ? '' : 's'}`;
    grid.innerHTML = '';

    const sampleText = cat === 'scripture'
      ? 'In the beginning God created the heaven and the earth.'
      : cat === 'presentation'
        ? 'Title Slide\nPresentation Preview'
        : 'Amazing grace,\nhow sweet the sound';

    list.forEach((t) => {
      const card = document.createElement('div');
      card.className = `ew-card${(appState.selectedThemeId === t.id || (!appState.selectedThemeId && t.id === activeId)) ? ' is-selected' : ''}`;
      const bgStyle = t.bgImageUrl
        ? `background-image:url('${escapeHtml(t.bgImageUrl)}');background-color:${escapeHtml(t.bgColor || '#000')};`
        : t.bgGradient
          ? `background-image:${escapeHtml(t.bgGradient)};background-color:${escapeHtml(t.bgColor || '#000')};`
          : `background-color:${escapeHtml(t.bgColor || '#000')};`;
      const textStyle = `color:${escapeHtml(t.fontColor || '#fff')};font-family:${escapeHtml(t.fontFamily || 'inherit')};text-align:${escapeHtml(t.align || 'center')};${t.textShadow ? 'text-shadow:0 1px 3px rgba(0,0,0,0.9);' : ''}`;
      card.innerHTML = `
        <div class="ew-card-thumb" style="${bgStyle}">
          <div class="ew-theme-preview-text" style="${textStyle}">${escapeHtml(sampleText)}</div>
          ${t.id === activeId ? '<span class="ew-card-sub-badge">Active</span>' : ''}
        </div>
        <div class="ew-card-label" title="${escapeHtml(t.name)}">${escapeHtml(t.name)}</div>
      `;
      card.addEventListener('click', () => {
        appState.selectedThemeId = t.id;
        renderThemes();
      });
      card.addEventListener('dblclick', () => applyThemeForCategory(t, cat));
      card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        appState.selectedThemeId = t.id;
        renderThemes();
        showContextMenu(e.clientX, e.clientY, [
          { label: `Apply to ${cat[0].toUpperCase() + cat.slice(1)}s`, onClick: () => applyThemeForCategory(t, cat) },
          { label: 'Apply to All', onClick: () => window.jly.updateSettings({ activeThemeId: t.id, activeSongThemeId: t.id, activeScriptureThemeId: t.id, activePresentationThemeId: t.id }) },
          { sep: true },
          { label: 'Edit Theme...', onClick: () => openThemeModal(t) },
          { label: 'Duplicate Theme', onClick: () => openThemeModal({ ...t, id: '', name: `${t.name} Copy` }) },
          { sep: true },
          {
            label: 'Delete Theme',
            onClick: async () => {
              const res = await window.jly.deleteTheme(t.id);
              if (res && res.ok === false) toast(res.error, 'error');
            },
          },
        ]);
      });
      grid.appendChild(card);
    });
  }

  // --- Modals ---
  function openModal(title, bodyEl, footerButtons, opts = {}) {
    $('modal-title').textContent = title;
    const modalEl = document.querySelector('#modal-backdrop .modal');
    if (modalEl) modalEl.classList.toggle('modal-ew-wide', Boolean(opts && opts.wide));
    const body = $('modal-body');
    body.innerHTML = '';
    body.appendChild(bodyEl);
    const footer = $('modal-footer');
    footer.innerHTML = '';
    (footerButtons || []).forEach((btn) => {
      const el = document.createElement('button');
      el.textContent = btn.label;
      if (btn.className) el.className = btn.className;
      if (btn.disabled) el.disabled = true;
      el.addEventListener('click', btn.onClick);
      footer.appendChild(el);
    });
    $('modal-backdrop').classList.remove('hidden');
  }

  function closeModal() {
    $('modal-backdrop').classList.add('hidden');
    const modalEl = document.querySelector('#modal-backdrop .modal');
    if (modalEl) modalEl.classList.remove('modal-ew-wide');
  }

  function openEditScheduleTitleModal(idx) {
    const items = (appState.state && appState.state.schedule && appState.state.schedule.items) || [];
    const item = items[idx];
    if (!item) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="field"><label>Item Title</label><input id="m-si-title" type="text" value="${escapeHtml(item.title)}" /></div>`;
    openModal('Edit Title', wrap, [
      { label: 'Cancel', onClick: closeModal },
      {
        label: 'Save',
        className: 'primary',
        onClick: async () => {
          await window.jly.updateScheduleItem(idx, { title: $('m-si-title').value });
          closeModal();
        },
      },
    ]);
  }

  function openEditScheduleNoteModal(idx) {
    const items = (appState.state && appState.state.schedule && appState.state.schedule.items) || [];
    const item = items[idx];
    if (!item) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = `<div class="field"><label>Schedule Note</label><textarea id="m-si-note" rows="4">${escapeHtml(item.notes || '')}</textarea></div>`;
    openModal('Edit Note', wrap, [
      { label: 'Cancel', onClick: closeModal },
      {
        label: 'Save',
        className: 'primary',
        onClick: async () => {
          await window.jly.updateScheduleItem(idx, { notes: $('m-si-note').value });
          closeModal();
        },
      },
    ]);
  }

  // EW-style Song Editor (ref: live/new-song-6104.png)
  function parseLyricsToRows(text) {
    const blocks = String(text || '').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
    if (blocks.length === 0) return [{ label: 'label', text: '' }];
    return blocks.map((b, i) => {
      const lines = b.split('\n');
      const first = lines[0].trim();
      const isLabel = /^(verse|chorus|pre-?chorus|bridge|tag|intro|outro|ending|interlude|vamp|misc|koro|talata|tulay)\b/i.test(first) && first.length <= 32;
      return isLabel
        ? { label: first, text: lines.slice(1).join('\n') }
        : { label: `Slide ${i + 1}`, text: b };
    });
  }

  function openSongModal(song = null) {
    let rows = song ? parseLyricsToRows(song.lyrics) : [{ label: '', text: '' }];
    let activeIdx = 0;
    let sideTab = 'words';
    let zoom = 31;
    let showChecker = false;
    let dirty = false;
    let titleVal = song ? song.title : '';
    let authorVal = song ? (song.author || '') : '';
    let copyVal = song ? (song.copyright || '') : '';

    const shell = document.createElement('div');
    shell.className = 'ew-editor-shell';
    shell.innerHTML = `
      <div class="ew-editor-toolbar">
        <div class="ew-ed-left">
          <input id="se-title" class="ew-ed-title-input" type="text" placeholder="Title" value="${escapeHtml(titleVal)}" />
          <div class="ew-ed-mini-icons">
            <button type="button" class="ew-ed-mini-btn" id="se-import" title="Import Lyrics">📥</button>
            <button type="button" class="ew-ed-mini-btn" id="se-print" title="Print">🖨</button>
            <button type="button" class="ew-ed-mini-btn" id="se-spell" title="Spellcheck (unverified vs EW)">✓abc</button>
            <button type="button" class="ew-ed-mini-btn" id="se-undo" title="Undo">↩</button>
          </div>
        </div>
        <div class="ew-ed-center">
          <button type="button" class="ew-ed-tool" data-se-ins="text"><span>T</span><span>Text</span></button>
          <button type="button" class="ew-ed-tool" data-se-ins="scripture"><span>✝</span><span>Scripture</span></button>
          <button type="button" class="ew-ed-tool" data-se-ins="shape"><span>◇</span><span>Shape</span></button>
          <button type="button" class="ew-ed-tool" data-se-ins="media"><span>🖼</span><span>Media</span></button>
          <button type="button" class="ew-ed-tool" data-se-ins="reflow"><span>≡</span><span>Reflow</span></button>
        </div>
        <div class="ew-ed-right">
          <button type="button" class="ew-ed-tool" id="se-format"><span>T</span><span>Format</span></button>
          <button type="button" class="ew-ed-tool" id="se-animate"><span>✦</span><span>Animate</span></button>
          <button type="button" class="ew-ed-tool" id="se-pres"><span>▭</span><span>Presentation</span></button>
        </div>
      </div>
      <div class="ew-ed-body">
        <aside class="ew-ed-sidebar">
          <div class="ew-ed-side-tabs">
            <button type="button" class="ew-ed-side-tab active" data-st="words">Words</button>
            <button type="button" class="ew-ed-side-tab" data-st="slides">Slides</button>
          </div>
          <div class="ew-ed-side-list" id="se-side-list"></div>
          <div class="ew-ed-side-foot">
            <button type="button" class="foot-btn" id="se-add-row" title="Add Slide / Section">＋</button>
          </div>
        </aside>
        <div class="ew-ed-canvas-wrap">
          <div class="ew-ed-canvas-stage">
            <div class="ew-ed-canvas" id="se-canvas">
              <div class="ew-ed-canvas-text" id="se-canvas-text">Double click to edit song</div>
              <div class="ew-ed-canvas-copyright" id="se-canvas-copy">${escapeHtml(copyVal || 'copyright')}</div>
            </div>
          </div>
          <div class="ew-ed-canvas-foot">
            <div class="ew-ed-zoom-group">
              <button type="button" class="ew-ed-mini-btn" title="Text cursor">Iᵀ</button>
              <button type="button" class="ew-ed-mini-btn" id="se-checker" title="Toggle transparency checkerboard">◩</button>
            </div>
            <div class="ew-ed-zoom-group">
              <span id="se-zoom-lbl">31%</span>
              <input id="se-zoom" type="range" min="20" max="140" value="100" style="width:110px;" />
              <button type="button" class="ew-ed-mini-btn" id="se-fit" title="Fit">⊡</button>
            </div>
          </div>
        </div>
      </div>
      <div class="ew-ed-bottom">
        <label style="display:flex;align-items:center;gap:6px;font-size:11.5px;">
          <input type="checkbox" id="se-apply-sched" checked /> Apply changes to items in schedule
        </label>
        <div style="display:flex;gap:6px;">
          <button type="button" id="se-btn-apply" disabled>Apply</button>
          <button type="button" id="se-btn-ok" class="primary">OK</button>
          <button type="button" id="se-btn-cancel">Cancel</button>
        </div>
      </div>
    `;

    const markDirty = () => {
      dirty = true;
      const b = shell.querySelector('#se-btn-apply');
      if (b) b.disabled = false;
    };

    const drawCanvas = () => {
      const c = shell.querySelector('#se-canvas');
      const txt = shell.querySelector('#se-canvas-text');
      const cp = shell.querySelector('#se-canvas-copy');
      const cur = rows[activeIdx] || { text: '' };
      if (c) c.classList.toggle('checker-bg', showChecker);
      if (txt) txt.textContent = cur.text.trim() || 'Double click to edit song';
      if (cp) cp.textContent = copyVal || 'copyright';
    };

    const drawSide = () => {
      const list = shell.querySelector('#se-side-list');
      list.innerHTML = '';
      rows.forEach((r, idx) => {
        const el = document.createElement('div');
        el.className = `ew-ed-word-row${idx === activeIdx ? ' active' : ''}`;
        if (sideTab === 'slides') {
          el.innerHTML = `<div class="ew-ed-word-num">${idx + 1}</div><div style="flex:1;background:#000;border:1px solid #444;aspect-ratio:16/9;display:flex;align-items:center;justify-content:center;font-size:8px;padding:4px;text-align:center;">${escapeHtml((r.text || r.label || 'Empty').slice(0, 60))}</div>`;
          el.addEventListener('click', () => { activeIdx = idx; drawSide(); drawCanvas(); });
        } else {
          el.innerHTML = `
            <div class="ew-ed-word-num">${idx + 1}</div>
            <div class="ew-ed-word-fields">
              <input type="text" class="se-lbl" placeholder="label" value="${escapeHtml(r.label)}" />
              <textarea class="se-txt" placeholder="song">${escapeHtml(r.text)}</textarea>
            </div>
          `;
          el.addEventListener('click', () => { activeIdx = idx; drawCanvas(); });
          el.querySelector('.se-lbl').addEventListener('input', (e) => { rows[idx].label = e.target.value; markDirty(); });
          el.querySelector('.se-txt').addEventListener('input', (e) => { rows[idx].text = e.target.value; markDirty(); drawCanvas(); });
        }
        list.appendChild(el);
      });
    };

    const saveSongNow = async (shouldClose) => {
      const lyrics = rows
        .map((r) => [r.label && r.label !== 'label' ? r.label.trim() : '', (r.text || '').trim()].filter(Boolean).join('\n'))
        .filter(Boolean)
        .join('\n\n');
      const res = await window.jly.saveSong({
        id: song ? song.id : '',
        title: shell.querySelector('#se-title').value.trim() || 'Untitled',
        author: authorVal,
        copyright: copyVal,
        lyrics: lyrics || ' ',
      });
      if (res && res.ok === false) { toast(res.error, 'error'); return; }
      dirty = false;
      shell.querySelector('#se-btn-apply').disabled = true;
      await refreshSongs();
      toast('Song saved');
      if (shouldClose) closeModal();
    };

    shell.querySelector('#se-title').addEventListener('input', (e) => { titleVal = e.target.value; markDirty(); });
    shell.querySelector('#se-add-row').addEventListener('click', () => {
      rows.push({ label: `Verse ${rows.length + 1}`, text: '' });
      activeIdx = rows.length - 1;
      markDirty(); drawSide(); drawCanvas();
    });
    shell.querySelectorAll('.ew-ed-side-tab').forEach((b) => {
      b.addEventListener('click', () => {
        sideTab = b.dataset.st;
        shell.querySelectorAll('.ew-ed-side-tab').forEach((x) => x.classList.toggle('active', x === b));
        drawSide();
      });
    });
    shell.querySelector('#se-checker').addEventListener('click', () => { showChecker = !showChecker; drawCanvas(); });
    shell.querySelector('#se-zoom').addEventListener('input', (e) => {
      const v = Number(e.target.value) || 100;
      shell.querySelector('#se-zoom-lbl').textContent = `${Math.round(v * 0.31)}%`;
      shell.querySelector('#se-canvas').style.transform = `scale(${v / 100})`;
    });
    shell.querySelector('#se-fit').addEventListener('click', () => {
      shell.querySelector('#se-zoom').value = '100';
      shell.querySelector('#se-zoom-lbl').textContent = '31%';
      shell.querySelector('#se-canvas').style.transform = 'scale(1)';
    });
    shell.querySelector('#se-format').addEventListener('click', () => toast('Format inspector: unverified vs EW (use Themes tab for fonts/colors).'));
    shell.querySelector('#se-animate').addEventListener('click', () => toast('Animate inspector: unverified vs EW (transitions in Settings).'));
    shell.querySelector('#se-pres').addEventListener('click', () => {
      const a = prompt('Author:', authorVal);
      if (a !== null) { authorVal = a; markDirty(); }
      const c = prompt('Copyright:', copyVal);
      if (c !== null) { copyVal = c; markDirty(); drawCanvas(); }
    });
    shell.querySelector('#se-print').addEventListener('click', () => window.print());
    shell.querySelector('#se-btn-apply').addEventListener('click', () => saveSongNow(false));
    shell.querySelector('#se-btn-ok').addEventListener('click', () => saveSongNow(true));
    shell.querySelector('#se-btn-cancel').addEventListener('click', closeModal);

    drawSide();
    drawCanvas();
    openModal(`Song Editor - ${titleVal || 'Untitled'}`, shell, [], { wide: true });
  }

  function openPresentationModal(pres = null) {
    const slides = pres && Array.isArray(pres.slides) && pres.slides.length > 0
      ? pres.slides.map((s) => ({
          label: s.label || '',
          text: s.text || '',
          mediaPath: s.mediaPath || '',
          mediaType: s.mediaType || '',
          durationSec: Number(s.durationSec) >= 0 ? Number(s.durationSec) : 5,
          autoAdvance: Boolean(s.autoAdvance),
          bgColor: s.bgColor || '',
        }))
      : [{ label: 'Slide 1', text: '', mediaPath: '', mediaType: '', durationSec: 5, autoAdvance: false, bgColor: '' }];

    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';
    wrap.innerHTML = `
      <div class="field"><label>Title</label><input id="m-pres-title" type="text" value="${escapeHtml(pres ? pres.title : '')}" /></div>
      <div id="m-pres-slides" style="display:flex;flex-direction:column;gap:6px;max-height:360px;overflow-y:auto;"></div>
      <button id="m-pres-add-slide" class="small" style="align-self:flex-start;">+ Add Slide</button>
    `;

    const drawSlides = () => {
      const box = wrap.querySelector('#m-pres-slides');
      box.innerHTML = '';
      slides.forEach((s, idx) => {
        const row = document.createElement('div');
        row.className = 'pres-slide-row';
        row.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:4px;flex:1;">
            <div style="display:flex;gap:6px;align-items:center;">
              <input type="text" class="ps-lbl" style="flex:1;" value="${escapeHtml(s.label || `Slide ${idx + 1}`)}" placeholder="Label" />
              <label class="muted" style="display:flex;align-items:center;gap:3px;">Sec <input type="number" class="ps-dur" min="0" max="3600" value="${s.durationSec}" style="width:52px;" /></label>
              <label class="muted" style="display:flex;align-items:center;gap:3px;"><input type="checkbox" class="ps-auto"${s.autoAdvance ? ' checked' : ''} /> Auto</label>
            </div>
            <textarea class="ps-txt" placeholder="Slide text...">${escapeHtml(s.text)}</textarea>
          </div>
          <button class="small" type="button">✕</button>
        `;
        row.querySelector('.ps-lbl').addEventListener('input', (e) => { slides[idx].label = e.target.value; });
        row.querySelector('.ps-dur').addEventListener('input', (e) => { slides[idx].durationSec = Number(e.target.value) || 0; });
        row.querySelector('.ps-auto').addEventListener('change', (e) => { slides[idx].autoAdvance = e.target.checked; });
        row.querySelector('.ps-txt').addEventListener('input', (e) => { slides[idx].text = e.target.value; });
        row.querySelector('button').addEventListener('click', () => { slides.splice(idx, 1); drawSlides(); });
        box.appendChild(row);
      });
    };

    wrap.querySelector('#m-pres-add-slide').addEventListener('click', () => {
      slides.push({ label: `Slide ${slides.length + 1}`, text: '', mediaPath: '', mediaType: '', durationSec: 5, autoAdvance: false, bgColor: '' });
      drawSlides();
    });
    drawSlides();

    openModal(pres ? 'Edit Presentation' : 'New Presentation', wrap, [
      { label: 'Cancel', onClick: closeModal },
      {
        label: 'Save Presentation',
        className: 'primary',
        onClick: async () => {
          const res = await window.jly.savePresentation({
            id: pres ? pres.id : '',
            title: $('m-pres-title').value,
            slides,
          });
          if (res && res.ok === false) { toast(res.error, 'error'); return; }
          closeModal();
          const list = await window.jly.listPresentations();
          if (Array.isArray(list)) { appState.presentations = list; renderPresentations(); }
          toast('Presentation saved');
        },
      },
    ]);
  }

  // EW-style Theme Editor (ref: ew-theme-editor.png)
  function openThemeModal(theme = null) {
    let nameVal = theme ? (theme.name || 'Untitled') : 'Untitled';
    let catVal = theme && theme.category ? theme.category : 'all';
    let bgColor = theme ? (theme.bgColor || '#000000') : '#000000';
    let bgGradient = theme ? (theme.bgGradient || '') : '';
    let bgImage = theme ? (theme.bgImage || '') : '';
    let bgVideo = theme ? (theme.bgVideo || '') : '';
    let fontFamily = theme ? (theme.fontFamily || 'Segoe UI, Inter, Arial, sans-serif') : 'Segoe UI, Inter, Arial, sans-serif';
    let fontSize = theme ? (Number(theme.fontSize) || 54) : 54;
    let fontColor = theme ? (theme.fontColor || '#ffffff') : '#ffffff';
    let textShadow = theme ? Boolean(theme.textShadow) : true;
    let align = theme ? (theme.align || 'center') : 'center';
    let verticalAlign = theme ? (theme.verticalAlign || 'middle') : 'middle';
    let padding = theme && Number.isFinite(Number(theme.padding)) ? Number(theme.padding) : 40;
    let subPanel = '';

    const shell = document.createElement('div');
    shell.className = 'ew-editor-shell';
    shell.innerHTML = `
      <div class="ew-editor-toolbar">
        <div class="ew-ed-left">
          <input id="te-title" class="ew-ed-title-input" type="text" placeholder="Title" value="${escapeHtml(nameVal)}" />
          <div class="ew-ed-mini-icons">
            <button type="button" class="ew-ed-mini-btn" id="te-import" title="Import Background Image">📥</button>
            <button type="button" class="ew-ed-mini-btn" id="te-print" title="Print">🖨</button>
            <button type="button" class="ew-ed-mini-btn" id="te-spell" title="Spellcheck (unverified vs EW)">✓abc</button>
            <button type="button" class="ew-ed-mini-btn" id="te-undo" title="Undo">↩</button>
          </div>
        </div>
        <div class="ew-ed-center">
          <button type="button" class="ew-ed-tool" data-te-ins="text"><span>T</span><span>Text</span></button>
          <button type="button" class="ew-ed-tool" data-te-ins="scripture"><span>✝</span><span>Scripture</span></button>
          <button type="button" class="ew-ed-tool" data-te-ins="shape"><span>◇</span><span>Shape</span></button>
          <button type="button" class="ew-ed-tool" id="te-pick-media"><span>🖼</span><span>Media</span></button>
        </div>
        <div class="ew-ed-right">
          <button type="button" class="ew-ed-tool" id="te-format"><span>T</span><span>Format</span></button>
          <button type="button" class="ew-ed-tool" id="te-animate"><span>✦</span><span>Animate</span></button>
          <button type="button" class="ew-ed-tool" id="te-pres"><span>▭</span><span>Presentation</span></button>
        </div>
      </div>
      <div class="ew-ed-body">
        <aside class="ew-ed-sidebar">
          <div class="ew-ed-side-tabs">
            <button type="button" class="ew-ed-side-tab active">Slides</button>
          </div>
          <div class="ew-ed-side-list">
            <div class="ew-ed-master-card">
              <div class="ew-ed-master-thumb checker-bg" id="te-master-thumb">
                <span><sup>1</sup> In the beginning God created the heaven and the earth. <sup>2</sup> And the earth was without form, and void...<br/>Genesis 1:1-2 (KJV)</span>
              </div>
              <div style="font-size:11px;margin-top:4px;color:#e5e7eb;">Master</div>
            </div>
            <div id="te-subpanel" style="display:flex;flex-direction:column;gap:6px;margin-top:6px;"></div>
          </div>
          <div class="ew-ed-side-foot">
            <span class="muted" style="font-size:10px;">Master slide theme</span>
          </div>
        </aside>
        <div class="ew-ed-canvas-wrap">
          <div class="ew-ed-canvas-stage">
            <div class="ew-ed-canvas" id="te-canvas">
              <div id="te-canvas-sample" style="font-size:19px;font-weight:700;line-height:1.35;">
                <sup>1</sup> In the beginning God created the heaven and the earth. <sup>2</sup> And the earth was without form, and void; and darkness was upon the face of the deep. And the Spirit of God moved upon the face of the waters.
                <div style="margin-top:8px;font-size:15px;">Genesis 1:1-2 (KJV)</div>
              </div>
            </div>
          </div>
          <div class="ew-ed-canvas-foot">
            <div class="ew-ed-zoom-group">
              <button type="button" class="ew-ed-mini-btn" title="Text cursor">Iᵀ</button>
            </div>
            <div class="ew-ed-zoom-group">
              <span id="te-zoom-lbl">31%</span>
              <input id="te-zoom" type="range" min="20" max="140" value="100" style="width:110px;" />
              <button type="button" class="ew-ed-mini-btn" id="te-fit" title="Fit">⊡</button>
            </div>
          </div>
        </div>
      </div>
      <div class="ew-ed-bottom">
        <label style="display:flex;align-items:center;gap:6px;font-size:11.5px;">
          <input type="checkbox" id="te-apply-sched" checked /> Apply changes to items in schedule
        </label>
        <div style="display:flex;gap:6px;">
          <button type="button" id="te-btn-apply">Apply</button>
          <button type="button" id="te-btn-ok" class="primary">OK</button>
          <button type="button" id="te-btn-cancel">Cancel</button>
        </div>
      </div>
    `;

    const drawCanvas = () => {
      const c = shell.querySelector('#te-canvas');
      const m = shell.querySelector('#te-master-thumb');
      const bgStyle = bgGradient ? bgGradient : bgColor;
      if (c) {
        c.style.background = bgStyle;
        c.style.color = fontColor;
        c.style.fontFamily = fontFamily;
        c.style.textAlign = align;
        c.style.textShadow = textShadow ? '0 2px 6px rgba(0,0,0,0.85)' : 'none';
      }
      if (m) {
        m.style.background = bgStyle;
        m.style.color = fontColor;
      }
    };

    const drawSubPanel = () => {
      const box = shell.querySelector('#te-subpanel');
      if (!box) return;
      if (subPanel === 'format') {
        box.innerHTML = `
          <div class="muted" style="font-size:10px;">Format (unverified vs EW)</div>
          <label style="font-size:10.5px;">BG Color <input id="te-bg" type="color" value="${escapeHtml(bgColor)}" /></label>
          <label style="font-size:10.5px;">Font Color <input id="te-fg" type="color" value="${escapeHtml(fontColor)}" /></label>
          <label style="font-size:10.5px;">Font Size <input id="te-size" type="number" min="16" max="140" value="${fontSize}" style="width:62px;" /></label>
          <label style="font-size:10.5px;">Gradient <input id="te-grad" type="text" value="${escapeHtml(bgGradient)}" placeholder="linear-gradient(...)" style="width:100%;" /></label>
          <label style="font-size:10.5px;"><input id="te-shadow" type="checkbox"${textShadow ? ' checked' : ''} /> Text Shadow</label>
          <label style="font-size:10.5px;">Category <select id="te-cat">
            <option value="all"${catVal === 'all' ? ' selected' : ''}>All Types</option>
            <option value="song"${catVal === 'song' ? ' selected' : ''}>Song</option>
            <option value="scripture"${catVal === 'scripture' ? ' selected' : ''}>Scripture</option>
            <option value="presentation"${catVal === 'presentation' ? ' selected' : ''}>Presentation</option>
          </select></label>
        `;
        box.querySelector('#te-bg').addEventListener('input', (e) => { bgColor = e.target.value; drawCanvas(); });
        box.querySelector('#te-fg').addEventListener('input', (e) => { fontColor = e.target.value; drawCanvas(); });
        box.querySelector('#te-size').addEventListener('input', (e) => { fontSize = Number(e.target.value) || 54; });
        box.querySelector('#te-grad').addEventListener('input', (e) => { bgGradient = e.target.value; drawCanvas(); });
        box.querySelector('#te-shadow').addEventListener('change', (e) => { textShadow = e.target.checked; drawCanvas(); });
        box.querySelector('#te-cat').addEventListener('change', (e) => { catVal = e.target.value; });
      } else if (subPanel === 'animate') {
        box.innerHTML = `<div class="muted" style="font-size:10.5px;">Animate (unverified vs EW):<br/>Transitions are configured under Settings → Main Output → Transitions.</div>`;
      } else if (subPanel === 'pres') {
        box.innerHTML = `
          <div class="muted" style="font-size:10px;">Presentation (unverified vs EW)</div>
          <label style="font-size:10.5px;">Font <input id="te-font" type="text" value="${escapeHtml(fontFamily)}" style="width:100%;" /></label>
          <label style="font-size:10.5px;">Align <select id="te-align"><option value="left"${align === 'left' ? ' selected' : ''}>Left</option><option value="center"${align === 'center' ? ' selected' : ''}>Center</option><option value="right"${align === 'right' ? ' selected' : ''}>Right</option></select></label>
          <label style="font-size:10.5px;">V-Align <select id="te-valign"><option value="top"${verticalAlign === 'top' ? ' selected' : ''}>Top</option><option value="middle"${verticalAlign === 'middle' ? ' selected' : ''}>Middle</option><option value="bottom"${verticalAlign === 'bottom' ? ' selected' : ''}>Bottom</option></select></label>
          <label style="font-size:10.5px;">Padding <input id="te-pad" type="number" min="0" max="160" value="${padding}" style="width:62px;" /></label>
        `;
        box.querySelector('#te-font').addEventListener('input', (e) => { fontFamily = e.target.value; drawCanvas(); });
        box.querySelector('#te-align').addEventListener('change', (e) => { align = e.target.value; drawCanvas(); });
        box.querySelector('#te-valign').addEventListener('change', (e) => { verticalAlign = e.target.value; });
        box.querySelector('#te-pad').addEventListener('input', (e) => { padding = Number(e.target.value) || 40; });
      } else {
        box.innerHTML = '';
      }
    };

    const saveThemeNow = async (shouldClose) => {
      const res = await window.jly.saveTheme({
        id: theme ? theme.id : '',
        name: shell.querySelector('#te-title').value.trim() || 'Untitled',
        category: catVal,
        bgColor,
        bgGradient,
        bgImage,
        bgVideo,
        fontFamily,
        fontSize,
        fontColor,
        textShadow,
        align,
        verticalAlign,
        padding,
      });
      if (res && res.ok === false) { toast(res.error, 'error'); return; }
      toast('Theme saved');
      if (shouldClose) closeModal();
    };

    shell.querySelector('#te-format').addEventListener('click', () => { subPanel = subPanel === 'format' ? '' : 'format'; drawSubPanel(); });
    shell.querySelector('#te-animate').addEventListener('click', () => { subPanel = subPanel === 'animate' ? '' : 'animate'; drawSubPanel(); });
    shell.querySelector('#te-pres').addEventListener('click', () => { subPanel = subPanel === 'pres' ? '' : 'pres'; drawSubPanel(); });
    shell.querySelector('#te-pick-media').addEventListener('click', async () => {
      const r = await window.jly.pickBackgroundImage();
      if (r && r.ok) { bgImage = r.filePath; bgVideo = ''; toast('Background image selected'); }
    });
    shell.querySelector('#te-import').addEventListener('click', async () => {
      const r = await window.jly.pickBackgroundImage();
      if (r && r.ok) { bgImage = r.filePath; bgVideo = ''; toast('Background image imported'); }
    });
    shell.querySelector('#te-zoom').addEventListener('input', (e) => {
      const v = Number(e.target.value) || 100;
      shell.querySelector('#te-zoom-lbl').textContent = `${Math.round(v * 0.31)}%`;
      shell.querySelector('#te-canvas').style.transform = `scale(${v / 100})`;
    });
    shell.querySelector('#te-fit').addEventListener('click', () => {
      shell.querySelector('#te-zoom').value = '100';
      shell.querySelector('#te-zoom-lbl').textContent = '31%';
      shell.querySelector('#te-canvas').style.transform = 'scale(1)';
    });
    shell.querySelector('#te-btn-apply').addEventListener('click', () => saveThemeNow(false));
    shell.querySelector('#te-btn-ok').addEventListener('click', () => saveThemeNow(true));
    shell.querySelector('#te-btn-cancel').addEventListener('click', closeModal);

    subPanel = 'format';
    drawSubPanel();
    drawCanvas();
    openModal(`Theme Editor - ${nameVal}`, shell, [], { wide: true });
  }

  function buildPairingQrBlock(info, s) {
    const port = Number(info.port || s.wsPort || 8780);
    const tailscaleIp = info.tailscaleIp || '';
    const offlineIp = info.mode === 'offline' ? (info.displayIp || info.host || '') : '';
    const targetIp = tailscaleIp || offlineIp;
    const code = String(info.code || s.pairingCode || '');
    const canShowQr = Boolean(info.running) && Boolean(targetIp) && Boolean(code);
    const linkBuilder = (typeof window !== 'undefined' && window.RemoteLink && window.RemoteLink.buildPairingLink) || null;
    const qrRenderer = (typeof window !== 'undefined' && window.QrCode && window.QrCode.renderQrSvg) || null;
    const pairingLink = canShowQr && linkBuilder ? linkBuilder({ ip: targetIp, port, code }) : '';

    if (!canShowQr) {
      let reason = 'Turn Remote ON to show pairing QR code.';
      if (info.running && !targetIp) {
        reason = info.mode === 'lan'
          ? 'QR code hidden in LAN mode (less secure). Install Tailscale or enable local network for QR pairing.'
          : 'QR code hidden: no Tailscale or private local network IP detected (localhost only).';
      } else if (info.running && !code) {
        reason = 'Set a pairing code to generate QR code.';
      }
      return `<div id="m-ws-qr-box" class="muted" style="font-size:12px;">${escapeHtml(reason)}</div>`;
    }

    const svg = qrRenderer ? qrRenderer(pairingLink, { size: 176, margin: 4 }) : '';
    return `
      <div id="m-ws-qr-box" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
        <div id="m-ws-qr-svg" style="background:#fff;padding:6px;border-radius:6px;line-height:0;">${svg}</div>
        <div style="display:flex;flex-direction:column;gap:6px;min-width:160px;flex:1;">
          <div style="font-weight:600;font-size:13px;">Scan with phone camera</div>
          <div class="muted" style="font-size:12px;">Opens remote and pairs automatically. Code stays in <code>#hash</code> (not sent to server).</div>
          <button type="button" id="m-ws-copy-link" style="align-self:flex-start;">Copy Link</button>
        </div>
      </div>
    `;
  }

  function buildRemoteInstructionsHtml(info, s) {
    const port = Number(info.port || s.wsPort || 8780);
    const tailscaleIp = info.tailscaleIp || '';
    const isOffline = info.mode === 'offline';
    const targetIp = tailscaleIp || (isOffline ? (info.displayIp || info.host || '') : '');
    const displayIp = targetIp || info.displayIp || '127.0.0.1';
    const modeLabel = tailscaleIp
      ? 'Tailscale'
      : isOffline
        ? 'Offline (hotspot/Bluetooth)'
        : 'Localhost only';
    const ipLabel = targetIp || 'Tailscale not detected - install it';
    const ipFieldLabel = isOffline ? 'Local IP' : 'Tailscale IP';
    const fullUrl = info.url || `http://${displayIp}:${port}/`;
    const code = String(info.code || s.pairingCode || '');
    const connected = Number(info.connectedCount || 0);
    const remoteState = info.running ? 'ON' : 'OFF';
    const warning = info.warning || (!targetIp ? 'Tailscale not detected - remote reachable from this PC only' : '');

    return `
      <div class="remote-guide" style="border:1px solid var(--border, #334155);border-radius:8px;padding:10px;display:flex;flex-direction:column;gap:8px;">
        <div style="font-weight:700;">How to connect your phone</div>
        <div class="muted">Status: <strong>Remote ${remoteState}</strong> · Mode: <strong>${escapeHtml(modeLabel)}</strong> · Connected phones: <strong>${connected}</strong></div>
        ${warning ? `<div style="color:#fbbf24;font-weight:600;">${escapeHtml(warning)}</div>` : ''}
        ${buildPairingQrBlock(info, s)}
        <div style="display:grid;grid-template-columns:1fr auto;gap:6px;align-items:center;font-size:13px;">
          <div>${ipFieldLabel}: <code>${escapeHtml(ipLabel)}</code> · Port: <code>${port}</code></div>
          <div></div>
          <div>Pairing code: <code id="m-ws-live-code">${escapeHtml(code || '(not set)')}</code></div>
          <button type="button" id="m-ws-copy-code">Copy Code</button>
          <div>Browser URL: <code id="m-ws-live-url">${escapeHtml(fullUrl)}</code></div>
          <button type="button" id="m-ws-copy-url">Copy URL</button>
        </div>
        <ol style="margin:4px 0 0 18px;padding:0;font-size:13px;line-height:1.45;">
          <li>Install Tailscale on this PC and on the Android phone, log in with the SAME account.</li>
          <li>Turn Remote ON here.</li>
          <li>Scan the QR code with your phone camera (or install My Worship Remote APK and paste the link).</li>
          <li>Or open the URL in Chrome and enter the pairing code.</li>
          <li>Tap Go Live.</li>
        </ol>
        <div style="font-size:12px;background:rgba(148,163,184,0.1);border-radius:6px;padding:8px;">
          <strong>No Wi-Fi?</strong> Turn on the phone hotspot (or <em>Settings &gt; Hotspot &amp; tethering &gt; Bluetooth tethering</em>), connect this PC to it, turn on 'Allow local network', then scan the QR.
        </div>
        <div class="muted" style="font-size:12px;">
          <strong>Troubleshooting:</strong>
          Tailscale on both devices? Same account?
          Hotspot/tethering: check AP isolation (disable it if enabled), confirm the right network interface is selected, allow the firewall prompt, and if the hotspot changes IP, re-scan the QR code.
          Pairing locked? Click <em>Re-enable Pairing &amp; Rotate Code</em>.
          Sideloading APK? Allow Android <em>Install unknown apps</em>.
        </div>
      </div>
    `;
  }

  function openWsModal() {
    const info = appState.wsInfo || {};
    const s = appState.settings || {};
    const initialCode = String(s.pairingCode || '');
    const privateInterfaces = Array.isArray(info.privateInterfaces) ? info.privateInterfaces : [];
    const selectedIface = s.wsPreferredInterface || info.selectedInterface || '';
    const modeLabel = info.mode === 'tailscale' ? 'Tailscale' : info.mode === 'offline' ? 'Offline (hotspot/Bluetooth)' : 'Localhost only';
    const statusLabel = info.running ? (info.lockedOut ? 'Running (pairing locked)' : 'Running') : 'Stopped';
    const ifaceDropdownHtml = privateInterfaces.length > 1
      ? `<div class="field"><label>Local network interface</label><select id="m-ws-interface">${privateInterfaces.map((item) => {
          const val = String(item.name || '');
          return `<option value="${escapeHtml(val)}"${val === selectedIface ? ' selected' : ''}>${escapeHtml(`${val} (${item.address || ''})`)}</option>`;
        }).join('')}</select></div>`
      : '';

    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';
    wrap.innerHTML = `
      <div class="muted">Server: <strong>${escapeHtml(statusLabel)}</strong> · Mode: <code>${escapeHtml(modeLabel)}</code></div>
      ${info.error ? `<div style="color:#f87171;">Error: ${escapeHtml(info.error)}</div>` : ''}
      <div class="field-row">
        <div class="field"><label>Port</label><input id="m-ws-port" type="number" min="1024" max="65535" value="${Number(s.wsPort || 8780)}" /></div>
        <div class="field"><label>Pairing Code (min 6 digits)</label><input id="m-ws-code" type="text" value="${escapeHtml(initialCode)}" /></div>
      </div>
      <label style="display:flex;align-items:center;gap:6px;"><input id="m-ws-enabled" type="checkbox"${s.wsEnabled === true ? ' checked' : ''} /> Turn Remote ON (WebSocket + phone web page, off by default)</label>
      <label style="display:flex;align-items:center;gap:6px;"><input id="m-ws-allow-lan" type="checkbox"${s.wsAllowLan === true ? ' checked' : ''} /> Allow local network (hotspot / Bluetooth tethering)</label>
      ${ifaceDropdownHtml}
      ${buildRemoteInstructionsHtml(info, s)}
    `;

    const copyText = async (text, label) => {
      if (!text) { toast(`No ${label} to copy yet`); return; }
      try { await navigator.clipboard.writeText(text); toast(`${label} copied`); }
      catch { toast('Copy failed — select and copy manually'); }
    };
    const copyCodeBtn = wrap.querySelector('#m-ws-copy-code');
    if (copyCodeBtn) copyCodeBtn.addEventListener('click', () => copyText(String(wrap.querySelector('#m-ws-code')?.value.trim() || info.code || s.pairingCode || ''), 'Pairing code'));
    const copyUrlBtn = wrap.querySelector('#m-ws-copy-url');
    if (copyUrlBtn) copyUrlBtn.addEventListener('click', () => copyText(String(info.url || ''), 'URL'));

    const bindCopyLink = () => {
      const btn = wrap.querySelector('#m-ws-copy-link');
      if (!btn) return;
      btn.addEventListener('click', () => {
        const portVal = Number(wrap.querySelector('#m-ws-port')?.value || info.port || s.wsPort || 8780);
        const codeVal = String(wrap.querySelector('#m-ws-code')?.value.trim() || info.code || s.pairingCode || '');
        const targetIp = info.tailscaleIp || (info.mode === 'offline' ? (info.displayIp || info.host || '') : '');
        const link = window.RemoteLink && targetIp ? window.RemoteLink.buildPairingLink({ ip: targetIp, port: portVal, code: codeVal }) : '';
        copyText(link, 'Pairing link');
      });
    };
    bindCopyLink();

    const refreshQrPreview = () => {
      const qrBox = wrap.querySelector('#m-ws-qr-box');
      if (!qrBox) return;
      const portVal = Number(wrap.querySelector('#m-ws-port')?.value || info.port || s.wsPort || 8780);
      const codeVal = String(wrap.querySelector('#m-ws-code')?.value.trim() || '');
      const tmp = document.createElement('div');
      tmp.innerHTML = buildPairingQrBlock({ ...info, port: portVal, code: codeVal }, s);
      if (tmp.firstElementChild) qrBox.replaceWith(tmp.firstElementChild);
      const liveCodeEl = wrap.querySelector('#m-ws-live-code');
      if (liveCodeEl) liveCodeEl.textContent = codeVal || '(not set)';
      bindCopyLink();
    };
    wrap.querySelector('#m-ws-port')?.addEventListener('input', refreshQrPreview);
    wrap.querySelector('#m-ws-code')?.addEventListener('input', refreshQrPreview);

    const actions = [{ label: 'Close', onClick: closeModal }];
    if (info.running && info.lockedOut) {
      actions.push({
        label: 'Re-enable Pairing & Rotate Code',
        onClick: async () => {
          const res = await window.jly.reenableWsPairing();
          if (res && res.ok) { appState.wsInfo = res.wsInfo; updateRemoteIndicator(); toast(`Pairing re-enabled. New code: ${res.pairingCode}`); }
          closeModal();
        },
      });
    }
    actions.push({
      label: 'Save & Restart',
      className: 'primary',
      onClick: async () => {
        const patch = {
          wsEnabled: $('m-ws-enabled').checked,
          wsAllowLan: $('m-ws-allow-lan').checked,
          wsPort: Number($('m-ws-port').value),
        };
        const ifaceEl = wrap.querySelector('#m-ws-interface');
        if (ifaceEl) patch.wsPreferredInterface = ifaceEl.value;
        const editedCode = $('m-ws-code').value.trim();
        if (editedCode !== initialCode) patch.pairingCode = editedCode;
        await window.jly.updateSettings(patch);
        const restarted = await window.jly.restartWs();
        if (restarted && restarted.ok) {
          appState.wsInfo = restarted.wsInfo;
          updateRemoteIndicator();
          toast(restarted.wsInfo.running ? `Remote running on port ${restarted.wsInfo.port}` : 'Remote stopped');
        }
        closeModal();
      },
    });
    openModal('Remote Control (Tailscale / Offline / WebSocket)', wrap, actions);
  }

  // --- API, MIDI, Connector, AI ---
  let midiLearnAction = null;
  let midiLearnCallback = null;
  let midiStatusText = 'Not initialized';

  async function initWebMidi() {
    if (!navigator.requestMIDIAccess) { midiStatusText = 'Web MIDI unavailable'; return; }
    try {
      const access = await navigator.requestMIDIAccess();
      const bindInputs = () => {
        const inputs = Array.from(access.inputs.values());
        midiStatusText = inputs.length > 0 ? `Connected (${inputs.map((i) => i.name || 'MIDI').join(', ')})` : 'No MIDI devices';
        for (const input of inputs) {
          input.onmidimessage = async (event) => {
            const bytes = Array.from(event.data || []);
            if (midiLearnAction && midiLearnCallback) {
              const parsed = await window.jly.parseMidi(bytes);
              if (parsed) {
                const cb = midiLearnCallback; const action = midiLearnAction;
                midiLearnAction = null; midiLearnCallback = null;
                cb(action, parsed);
              }
              return;
            }
            if (appState.settings.midiEnabled !== false) {
              const res = await window.jly.triggerMidi(bytes);
              if (res && res.ok && res.action) toast(`MIDI: ${res.action}`);
            }
          };
        }
      };
      bindInputs();
      access.onstatechange = bindInputs;
    } catch (err) {
      midiStatusText = `Web MIDI error: ${err.message}`;
    }
  }

  function formatBindingLabel(binding) {
    if (!binding) return 'Unbound';
    const ch = binding.channel === null || binding.channel === undefined ? 'Omni' : `Ch ${binding.channel + 1}`;
    if (binding.type === 'cc') return `CC ${binding.number} (${ch})`;
    const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    return `${notes[binding.number % 12]}${Math.floor(binding.number / 12) - 1} / #${binding.number} (${ch})`;
  }

  async function openApiModal() {
    const statusRes = await window.jly.getApiStatus();
    const tokensRes = await window.jly.listTokens();
    const info = (statusRes && statusRes.apiInfo) || appState.apiInfo || {};
    const s = appState.settings || {};
    const tokens = (tokensRes && tokensRes.tokens) || [];
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';

    const renderBody = (tokenList, createdRawToken = '') => {
      wrap.innerHTML = `
        <div class="muted">Status: <strong>${info.running ? 'Running' : 'Stopped'}</strong> · Bind: <code>http://${info.allowLan ? '0.0.0.0' : '127.0.0.1'}:${Number(info.port || s.apiPort || 8790)}</code></div>
        <div class="field-row">
          <div class="field"><label>Port</label><input id="m-api-port" type="number" min="1024" max="65535" value="${Number(s.apiPort || 8790)}" /></div>
          <div class="field" style="justify-content:flex-end;">
            <label style="display:flex;align-items:center;gap:6px;"><input id="m-api-enabled" type="checkbox"${s.apiEnabled ? ' checked' : ''} /> Enable REST API</label>
            <label style="display:flex;align-items:center;gap:6px;"><input id="m-api-lan" type="checkbox"${s.apiAllowLan ? ' checked' : ''} /> Allow LAN (0.0.0.0)</label>
          </div>
        </div>
        ${createdRawToken ? `<div style="padding:8px;border:1px solid var(--ok);border-radius:6px;"><code style="word-break:break-all;user-select:all;">${escapeHtml(createdRawToken)}</code></div>` : ''}
        <div class="field-row">
          <div class="field"><label>Token Name</label><input id="m-tok-name" type="text" placeholder="e.g. operator-agent" /></div>
          <div class="field"><label>Scope</label><select id="m-tok-scope"><option value="read">read</option><option value="live">live</option><option value="write" selected>write</option></select></div>
          <div class="field" style="justify-content:flex-end;flex:0 0 auto;"><button id="m-tok-create" type="button" class="primary">Create</button></div>
        </div>
        <div style="display:flex;flex-direction:column;gap:4px;max-height:150px;overflow-y:auto;">
          ${tokenList.length === 0 ? '<div class="muted">No tokens yet.</div>' : tokenList.map((t) => `
            <div style="display:flex;align-items:center;justify-content:space-between;padding:4px 6px;border:1px solid var(--border);border-radius:4px;">
              <div><strong>${escapeHtml(t.name)}</strong> <span class="badge">${escapeHtml(t.scope)}</span> ${t.revokedAt ? '(revoked)' : ''}</div>
              ${t.revokedAt ? '' : `<button type="button" class="small danger" data-revoke-id="${escapeHtml(t.id)}">Revoke</button>`}
            </div>`).join('')}
        </div>
      `;
      wrap.querySelector('#m-tok-create').addEventListener('click', async () => {
        const name = wrap.querySelector('#m-tok-name').value.trim();
        const scope = wrap.querySelector('#m-tok-scope').value;
        if (!name) { toast('Token name required', 'error'); return; }
        const created = await window.jly.createToken({ name, scope });
        if (created && created.ok) {
          const refreshed = await window.jly.listTokens();
          renderBody((refreshed && refreshed.tokens) || [], created.token.token);
        }
      });
      wrap.querySelectorAll('[data-revoke-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await window.jly.revokeToken(btn.getAttribute('data-revoke-id'));
          const refreshed = await window.jly.listTokens();
          renderBody((refreshed && refreshed.tokens) || [], '');
        });
      });
    };
    renderBody(tokens);
    openModal('Local REST API & Tokens', wrap, [
      { label: 'Close', onClick: closeModal },
      {
        label: 'Save & Restart',
        className: 'primary',
        onClick: async () => {
          await window.jly.updateSettings({
            apiEnabled: wrap.querySelector('#m-api-enabled').checked,
            apiPort: Number(wrap.querySelector('#m-api-port').value),
            apiAllowLan: wrap.querySelector('#m-api-lan').checked,
          });
          const restarted = await window.jly.restartApi();
          if (restarted && restarted.ok) {
            appState.apiInfo = restarted.apiInfo;
            toast(restarted.apiInfo.running ? `API running on port ${restarted.apiInfo.port}` : 'API stopped');
          }
          closeModal();
        },
      },
    ]);
  }

  async function openMidiModal() {
    const res = await window.jly.getMidiMap();
    const midiMap = JSON.parse(JSON.stringify((res && res.midiMap) || { channel: 0, mappings: {} }));
    const actions = (res && res.actions) || appState.midiActions || [];
    const s = appState.settings || {};
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';
    const renderRows = () => {
      wrap.innerHTML = `
        <div class="muted">Web MIDI: <strong>${escapeHtml(midiStatusText)}</strong></div>
        <label style="display:flex;align-items:center;gap:6px;"><input id="m-midi-enabled" type="checkbox"${s.midiEnabled !== false ? ' checked' : ''} /> Enable MIDI input</label>
        <div style="display:flex;flex-direction:column;gap:4px;max-height:280px;overflow-y:auto;">
          ${actions.map((a) => {
            const binding = (midiMap.mappings || {})[a.id];
            const isLearning = midiLearnAction === a.id;
            return `<div style="display:grid;grid-template-columns:1fr auto auto;gap:8px;align-items:center;padding:4px 8px;border:1px solid var(--border);border-radius:4px;">
              <div><strong>${escapeHtml(a.label)}</strong></div>
              <code>${escapeHtml(isLearning ? 'Press MIDI...' : formatBindingLabel(binding))}</code>
              <button type="button" class="small${isLearning ? ' primary' : ''}" data-learn="${escapeHtml(a.id)}">${isLearning ? 'Stop' : 'Learn'}</button>
            </div>`;
          }).join('')}
        </div>`;
      wrap.querySelectorAll('[data-learn]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const actionId = btn.getAttribute('data-learn');
          if (midiLearnAction === actionId) { midiLearnAction = null; midiLearnCallback = null; }
          else {
            midiLearnAction = actionId;
            midiLearnCallback = (id, parsed) => {
              midiMap.mappings = midiMap.mappings || {};
              midiMap.mappings[id] = { type: parsed.type, number: parsed.number, channel: parsed.channel };
              renderRows();
            };
          }
          renderRows();
        });
      });
    };
    renderRows();
    openModal('MIDI Map Settings', wrap, [
      { label: 'Reset Defaults', onClick: async () => { const r = await window.jly.resetMidiMap(); if (r && r.ok) { Object.assign(midiMap, r.midiMap); renderRows(); } } },
      { label: 'Close', onClick: () => { midiLearnAction = null; midiLearnCallback = null; closeModal(); } },
      {
        label: 'Save',
        className: 'primary',
        onClick: async () => {
          midiLearnAction = null; midiLearnCallback = null;
          await window.jly.updateSettings({ midiEnabled: wrap.querySelector('#m-midi-enabled')?.checked !== false });
          await window.jly.setMidiMap(midiMap);
          toast('MIDI map saved');
          closeModal();
        },
      },
    ]);
  }

  function openConnectorModal() {
    const s = appState.settings || {};
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';
    wrap.innerHTML = `
      <div class="muted">Read-only adapter for <code>app.jlycc.org</code>.</div>
      <div class="field"><label>Base URL</label><input id="m-conn-url" type="text" value="${escapeHtml(s.jlyccBaseUrl || '')}" /></div>
      <div class="field"><label>Token</label><input id="m-conn-tok" type="text" placeholder="${s.jlyccToken ? 'Saved (masked)' : 'Enter token'}" /></div>
    `;
    openModal('JLYCC App Connector', wrap, [
      { label: 'Close', onClick: closeModal },
      {
        label: 'Save',
        className: 'primary',
        onClick: async () => {
          const patch = { jlyccBaseUrl: wrap.querySelector('#m-conn-url').value.trim() };
          const tok = wrap.querySelector('#m-conn-tok').value.trim();
          if (tok) patch.jlyccToken = tok;
          await window.jly.updateSettings(patch);
          toast('Connector saved');
          closeModal();
        },
      },
    ]);
  }

  function openNewCollectionModal() {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    wrap.innerHTML = '<label>Collection Name</label><input id="m-col-name" type="text" placeholder="e.g. Praise &amp; Worship" />';
    openModal('New Collection', wrap, [
      { label: 'Cancel', onClick: closeModal },
      {
        label: 'Create',
        className: 'primary',
        onClick: async () => {
          const name = wrap.querySelector('#m-col-name').value.trim();
          if (!name) { toast('Collection name required', 'error'); return; }
          const res = await window.jly.saveCollection({ name, kind: 'user', songIds: [] });
          if (res && res.ok === false) { toast(res.error, 'error'); return; }
          await refreshCollections();
          closeModal();
        },
      },
    ]);
  }

  function openAssignCollectionModal(song) {
    const userCols = appState.collections.filter((c) => c.kind !== 'system');
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '6px';
    if (userCols.length === 0) wrap.innerHTML = '<div class="muted">Create a collection first.</div>';
    else {
      wrap.innerHTML = `<div class="muted">Collections for <strong>${escapeHtml(song.title)}</strong>:</div>`;
      userCols.forEach((col) => {
        const has = Array.isArray(col.songIds) && col.songIds.includes(song.id);
        const lbl = document.createElement('label');
        lbl.style.display = 'flex'; lbl.style.alignItems = 'center'; lbl.style.gap = '8px';
        lbl.innerHTML = `<input type="checkbox" data-col-id="${escapeHtml(col.id)}" ${has ? 'checked' : ''} /> ${escapeHtml(col.name)}`;
        wrap.appendChild(lbl);
      });
    }
    openModal('Song Collections', wrap, [
      { label: 'Close', onClick: closeModal },
      ...(userCols.length > 0 ? [{
        label: 'Save',
        className: 'primary',
        onClick: async () => {
          for (const chk of wrap.querySelectorAll('input[data-col-id]')) {
            const col = appState.collections.find((c) => c.id === chk.dataset.colId);
            if (!col) continue;
            const set = new Set(Array.isArray(col.songIds) ? col.songIds : []);
            if (chk.checked) set.add(song.id); else set.delete(song.id);
            await window.jly.saveCollection({ id: col.id, name: col.name, kind: col.kind, songIds: Array.from(set) });
          }
          await refreshCollections();
          renderSongs();
          closeModal();
        },
      }] : []),
    ]);
  }

  function openRecentModal() {
    const recents = Array.isArray(appState.settings.recentFiles) ? appState.settings.recentFiles : [];
    const wrap = document.createElement('div');
    wrap.className = 'recent-list';
    if (recents.length === 0) wrap.innerHTML = '<div class="muted">No recent schedules yet.</div>';
    else recents.forEach((fp) => {
      const btn = document.createElement('button');
      btn.className = 'recent-item';
      btn.innerHTML = `<strong>${escapeHtml(fp.split(/[\\/]/).pop())}</strong><span class="muted">${escapeHtml(fp)}</span>`;
      btn.addEventListener('click', async () => { closeModal(); await window.jly.openSchedule(fp); });
      wrap.appendChild(btn);
    });
    openModal('Open Recent Schedule', wrap, [{ label: 'Close', onClick: closeModal }]);
  }

  function openRenameScheduleModal() {
    const cur = (appState.state && appState.state.schedule && appState.state.schedule.title) || 'Sunday Service';
    const wrap = document.createElement('div');
    wrap.className = 'field';
    wrap.innerHTML = `<label>Schedule Title</label><input id="m-sched-title" type="text" value="${escapeHtml(cur)}" />`;
    openModal('Rename Schedule', wrap, [
      { label: 'Cancel', onClick: closeModal },
      {
        label: 'Save',
        className: 'primary',
        onClick: () => { window.jly.setScheduleTitle(wrap.querySelector('#m-sched-title').value); closeModal(); },
      },
    ]);
  }

  function openReportsModal(kind = 'report:schedule-summary') {
    const items = (appState.state && appState.state.schedule && appState.state.schedule.items) || [];
    const songs = appState.songs || [];
    const titles = {
      'report:schedule-summary': 'Schedule Report (Summary)',
      'report:schedule-details': 'Schedule Report (Details)',
      'report:song-activity': 'Song Activity Report',
      'report:song-list': 'Song List Report',
    };
    const reportTitle = titles[kind] || 'Schedule Report (Summary)';
    let htmlBody = '';
    if (kind === 'report:song-list') {
      htmlBody = songs.map((s, i) => `<div>${i + 1}. <strong>${escapeHtml(s.title)}</strong> <span class="muted">${escapeHtml(s.author || '')} · ${escapeHtml(s.copyright || 'Public Domain')}</span></div>`).join('') || '<div class="muted">No songs.</div>';
    } else if (kind === 'report:song-activity') {
      const schedSongs = items.filter((it) => it.type === 'song');
      htmlBody = schedSongs.map((it, i) => `<div>${i + 1}. <strong>${escapeHtml(it.title)}</strong> <span class="muted">(${(it.slides || []).length} slides)</span></div>`).join('') || '<div class="muted">No songs in current schedule.</div>';
    } else if (kind === 'report:schedule-details') {
      htmlBody = items.map((it, i) => `<div style="margin-bottom:8px;"><div>${i + 1}. <strong>${escapeHtml(it.title)}</strong> <span class="muted">(${escapeHtml(it.type)})</span></div><div class="muted" style="font-size:11px;padding-left:14px;">${(it.slides || []).map((s) => escapeHtml(s.label || s.text || '')).join(' · ')}</div></div>`).join('') || '<div class="muted">Schedule is empty.</div>';
    } else {
      htmlBody = items.map((it, i) => `<div>${i + 1}. <strong>${escapeHtml(it.title)}</strong> <span class="muted">(${escapeHtml(it.type)}, ${(it.slides || []).length} slides)</span></div>`).join('') || '<div class="muted">Schedule is empty.</div>';
    }
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div class="muted" style="margin-bottom:6px;">${escapeHtml(reportTitle)} — offline generated report.</div>
      <div style="max-height:300px;overflow-y:auto;border:1px solid var(--border);border-radius:4px;padding:10px;background:#222;">${htmlBody}</div>`;
    openModal(`Reports — ${reportTitle}`, wrap, [
      { label: 'Close', onClick: closeModal },
      {
        label: 'Save Report...',
        onClick: async () => {
          const docHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(reportTitle)}</title></head><body><h1>${escapeHtml(reportTitle)}</h1>${htmlBody}</body></html>`;
          const r = await window.jly.saveReport({ filename: `${kind.replace('report:', '')}.html`, content: docHtml });
          if (r && r.ok) toast('Report saved');
        },
      },
      { label: 'Print', className: 'primary', onClick: () => { window.print(); closeModal(); } },
    ]);
  }

  function openHelpModal() {
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div><strong>My Worship — Keyboard Shortcuts</strong></div>
      <div style="display:grid;grid-template-columns:140px 1fr;gap:4px 10px;font-size:12px;">
        <code>F5</code><span>Go Live with Preview</span>
        <code>Alt+Left</code><span>Go Back to previous live slide</span>
        <code>Arrow / PgUp / PgDn</code><span>Previous / Next Live Slide</span>
        <code>L / B / C</code><span>Toggle Logo / Black / Clear Text</span>
        <code>Ctrl+N / O / S</code><span>New / Open / Save Schedule</span>
        <code>Double-click</code><span>Add library item to schedule or apply theme</span>
        <code>Right-click</code><span>Open context menu on any item</span>
      </div>`;
    openModal('My Worship Help', wrap, [{ label: 'Close', onClick: closeModal }]);
  }

  // --- EW-style Settings Dialog (dark-only, refs: live/set-*.png) ---
  async function openSettingsModal(initialCat = 'mainOutput', sharePreselect = null) {
    const s = appState.settings || {};
    const displays = (await window.jly.getDisplays()) || appState.displays || [];
    const ew = JSON.parse(JSON.stringify(s.ewSettings || {
      mainOutput: { alphaChannel: 'Disabled', left: 0, top: 0, width: 1920, height: 1080, marginLeft: 0, marginTop: 0, marginRight: 0, marginBottom: 0, defaultFont: 'Segoe UI', disableLogo: false, showVerseLabel: false, displayCopyright: true, licenseInfo: '', copyrightFirstSlideOnly: false, transition: 'Fade', transitionDurationMs: 400 },
      alternateOutput: { alphaChannel: 'Disabled', left: 0, top: 0, width: 1920, height: 1080, marginLeft: 0, marginTop: 0, marginRight: 0, marginBottom: 0, defaultFont: 'Segoe UI', disableLogo: false },
      foldback: { alphaChannel: 'Disabled', left: 0, top: 0, width: 1920, height: 1080, marginLeft: 0, marginTop: 0, marginRight: 0, marginBottom: 0, defaultFont: 'Segoe UI', disableLogo: true },
      serviceIntervals: [],
      slideLabels: [],
      advanced: { showLiveOnStartup: true, advanceScheduleAfterGoLive: true, preventDvdSpinDown: false, alwaysSaveStandalone: false, enableRemoteControl: true, remoteControlName: 'My Worship Remote' },
    }));
    const listenDraft = JSON.parse(JSON.stringify(s.listenSettings || {
      engine: 'whisper',
      model: 'base',
      micDeviceId: '',
      confidenceThreshold: 0.65,
      popupTimeoutSec: 20,
      language: 'both',
      alwaysAsk: true,
      saveTranscriptLog: false,
    }));
    let activeCat = initialCat || 'mainOutput';
    let activeSubTab = 'general';

    const shell = document.createElement('div');
    shell.className = 'ew-settings-shell';
    shell.innerHTML = `
      <nav class="ew-set-nav">
        <button type="button" class="ew-set-cat${activeCat === 'mainOutput' ? ' active' : ''}" data-cat="mainOutput">Main Output</button>
        <button type="button" class="ew-set-cat${activeCat === 'alternateOutput' ? ' active' : ''}" data-cat="alternateOutput">Alternate Output</button>
        <button type="button" class="ew-set-cat${activeCat === 'foldback' ? ' active' : ''}" data-cat="foldback">Foldback</button>
        <div class="ew-set-sep"></div>
        <button type="button" class="ew-set-cat${activeCat === 'serviceIntervals' ? ' active' : ''}" data-cat="serviceIntervals">Service Intervals</button>
        <button type="button" class="ew-set-cat${activeCat === 'slideLabels' ? ' active' : ''}" data-cat="slideLabels">Slide Labels</button>
        <div class="ew-set-sep"></div>
        <button type="button" class="ew-set-cat${activeCat === 'listen' ? ' active' : ''}" data-cat="listen">Listen</button>
        <button type="button" class="ew-set-cat${activeCat === 'share' ? ' active' : ''}" data-cat="share">Share</button>
        <button type="button" class="ew-set-cat${activeCat === 'advanced' ? ' active' : ''}" data-cat="advanced">Advanced</button>
        <div class="ew-set-preview-box">
          <div class="ew-set-preview-screen">
            <span class="ew-set-badge">12, 5</span>
            <span>song text line one<br/>song text line two<br/>song text line three<br/>song text line four</span>
          </div>
        </div>
      </nav>
      <div class="ew-set-main">
        <div class="ew-set-tabs" id="ew-set-tabs">
          <button type="button" class="ew-set-tab active" data-sub="general">General</button>
          <button type="button" class="ew-set-tab" data-sub="song">Song</button>
          <button type="button" class="ew-set-tab" data-sub="scripture">Scripture</button>
          <button type="button" class="ew-set-tab" data-sub="presentations">Presentations</button>
          <button type="button" class="ew-set-tab" data-sub="transitions">Transitions</button>
          <button type="button" class="ew-set-tab" data-sub="alerts">Alerts</button>
        </div>
        <div class="ew-set-content" id="ew-set-content"></div>
      </div>
    `;

    const drawContent = () => {
      const tabsBar = shell.querySelector('#ew-set-tabs');
      const content = shell.querySelector('#ew-set-content');
      const isOutputCat = activeCat === 'mainOutput' || activeCat === 'alternateOutput' || activeCat === 'foldback';
      tabsBar.style.display = isOutputCat ? 'flex' : 'none';
      tabsBar.querySelectorAll('.ew-set-tab').forEach((b) => b.classList.toggle('active', b.dataset.sub === activeSubTab));

      if (isOutputCat) {
        const cfg = ew[activeCat] || (ew[activeCat] = {});
        if (activeSubTab === 'general') {
          content.innerHTML = `
            <div class="ew-set-group">
              <div class="ew-set-group-title">Select Output Monitor</div>
              <div class="ew-set-group-body">
                <div class="ew-set-row"><label>Output Monitor</label><select id="ews-mon">${displays.map((d) => `<option value="${escapeHtml(d.id)}"${s.outputDisplayId === d.id || (s.outputDisplayId === null && d.isPrimary) ? ' selected' : ''}>${escapeHtml(d.label)}</option>`).join('')}</select></div>
                <div class="ew-set-row"><label>Alpha Channel</label><select id="ews-alpha"><option value="Disabled"${cfg.alphaChannel !== 'Enabled' ? ' selected' : ''}>Disabled</option><option value="Enabled"${cfg.alphaChannel === 'Enabled' ? ' selected' : ''}>Enabled</option></select></div>
                <div class="ew-set-row">
                  <label>Output Position</label>
                  <span class="muted">L</span><input id="ews-l" type="number" value="${cfg.left || 0}" style="width:66px;" />
                  <span class="muted">T</span><input id="ews-t" type="number" value="${cfg.top || 0}" style="width:66px;" />
                  <span class="muted">W</span><input id="ews-w" type="number" value="${cfg.width || 1920}" style="width:68px;" />
                  <span class="muted">H</span><input id="ews-h" type="number" value="${cfg.height || 1080}" style="width:68px;" />
                </div>
              </div>
            </div>
            <div class="ew-set-group">
              <div class="ew-set-group-title">Screen Margins</div>
              <div class="ew-set-group-body">
                <div class="ew-set-row">
                  <span class="muted">Left</span><input id="ews-ml" type="number" value="${cfg.marginLeft || 0}" style="width:64px;" />
                  <span class="muted">Top</span><input id="ews-mt" type="number" value="${cfg.marginTop || 0}" style="width:64px;" />
                  <span class="muted">Right</span><input id="ews-mr" type="number" value="${cfg.marginRight || 0}" style="width:64px;" />
                  <span class="muted">Bottom</span><input id="ews-mb" type="number" value="${cfg.marginBottom || 0}" style="width:64px;" />
                </div>
              </div>
            </div>
            <div class="ew-set-group">
              <div class="ew-set-group-title">Options</div>
              <div class="ew-set-group-body">
                <div class="ew-set-row"><label>Default Font</label><input id="ews-font" type="text" value="${escapeHtml(cfg.defaultFont || 'Segoe UI')}" /></div>
                <label style="display:flex;align-items:center;gap:6px;"><input id="ews-nologo" type="checkbox"${cfg.disableLogo ? ' checked' : ''} /> Disable Logo on Live Output</label>
                <div class="ew-set-row"><button type="button" class="small" id="ews-picklogo">Set Logo Image...</button></div>
              </div>
            </div>
          `;
          content.querySelector('#ews-alpha').addEventListener('change', (e) => { cfg.alphaChannel = e.target.value; });
          content.querySelector('#ews-l').addEventListener('input', (e) => { cfg.left = Number(e.target.value) || 0; });
          content.querySelector('#ews-t').addEventListener('input', (e) => { cfg.top = Number(e.target.value) || 0; });
          content.querySelector('#ews-w').addEventListener('input', (e) => { cfg.width = Number(e.target.value) || 1920; });
          content.querySelector('#ews-h').addEventListener('input', (e) => { cfg.height = Number(e.target.value) || 1080; });
          content.querySelector('#ews-ml').addEventListener('input', (e) => { cfg.marginLeft = Number(e.target.value) || 0; });
          content.querySelector('#ews-mt').addEventListener('input', (e) => { cfg.marginTop = Number(e.target.value) || 0; });
          content.querySelector('#ews-mr').addEventListener('input', (e) => { cfg.marginRight = Number(e.target.value) || 0; });
          content.querySelector('#ews-mb').addEventListener('input', (e) => { cfg.marginBottom = Number(e.target.value) || 0; });
          content.querySelector('#ews-font').addEventListener('input', (e) => { cfg.defaultFont = e.target.value; });
          content.querySelector('#ews-nologo').addEventListener('change', (e) => { cfg.disableLogo = e.target.checked; });
          content.querySelector('#ews-picklogo').addEventListener('click', async () => { const r = await window.jly.pickLogo(); if (r && r.ok) toast('Logo updated'); });
        } else if (activeSubTab === 'song') {
          content.innerHTML = `
            <div class="ew-set-group">
              <div class="ew-set-group-title">Song Layout</div>
              <div class="ew-set-group-body">
                <div class="ew-set-row"><label>Song Font</label><input id="ews-sfont" type="text" value="${escapeHtml(cfg.defaultFont || 'Segoe UI')}" /></div>
                <label style="display:flex;align-items:center;gap:6px;"><input id="ews-vlbl" type="checkbox"${cfg.showVerseLabel ? ' checked' : ''} /> Show Verse/Chorus Label</label>
              </div>
            </div>
            <div class="ew-set-group">
              <div class="ew-set-group-title">Copyright Info</div>
              <div class="ew-set-group-body">
                <label style="display:flex;align-items:center;gap:6px;"><input id="ews-copy" type="checkbox"${cfg.displayCopyright !== false ? ' checked' : ''} /> Display Copyright Information</label>
                <div class="ew-set-row"><label>License Info</label><input id="ews-lic" type="text" value="${escapeHtml(cfg.licenseInfo || '')}" style="flex:1;" /></div>
                <label style="display:flex;align-items:center;gap:6px;"><input id="ews-cfirst" type="checkbox"${cfg.copyrightFirstSlideOnly ? ' checked' : ''} /> Show on first displayed slide only</label>
              </div>
            </div>
          `;
          content.querySelector('#ews-vlbl').addEventListener('change', (e) => { cfg.showVerseLabel = e.target.checked; });
          content.querySelector('#ews-copy').addEventListener('change', (e) => { cfg.displayCopyright = e.target.checked; });
          content.querySelector('#ews-lic').addEventListener('input', (e) => { cfg.licenseInfo = e.target.value; });
          content.querySelector('#ews-cfirst').addEventListener('change', (e) => { cfg.copyrightFirstSlideOnly = e.target.checked; });
        } else if (activeSubTab === 'transitions') {
          content.innerHTML = `
            <div class="ew-set-group">
              <div class="ew-set-group-title">Transitions (unverified vs EW)</div>
              <div class="ew-set-group-body">
                <div class="ew-set-row"><label>Effect</label><select id="ews-tr"><option value="Fade"${cfg.transition !== 'Cut' ? ' selected' : ''}>Fade</option><option value="Cut"${cfg.transition === 'Cut' ? ' selected' : ''}>Cut</option></select></div>
                <div class="ew-set-row"><label>Duration (ms)</label><input id="ews-trms" type="number" min="0" max="5000" value="${cfg.transitionDurationMs || 400}" style="width:90px;" /></div>
              </div>
            </div>
          `;
          content.querySelector('#ews-tr').addEventListener('change', (e) => { cfg.transition = e.target.value; });
          content.querySelector('#ews-trms').addEventListener('input', (e) => { cfg.transitionDurationMs = Number(e.target.value) || 0; });
        } else {
          content.innerHTML = `<div class="muted">${escapeHtml(activeSubTab)} settings (unverified vs EW — recapture not available without Mac host). Configure active themes in the Themes tab.</div>`;
        }
      } else if (activeCat === 'serviceIntervals') {
        const list = Array.isArray(ew.serviceIntervals) ? ew.serviceIntervals : (ew.serviceIntervals = []);
        content.innerHTML = `
          <div class="ew-set-group">
            <div class="ew-set-group-title">Service Intervals - Service start and stop times</div>
            <div class="ew-set-group-body">
              <table class="ew-set-table">
                <thead><tr><th>Day</th><th>Start Time</th><th>Stop Time</th><th></th></tr></thead>
                <tbody id="ews-si-body">${list.map((r, i) => `<tr><td>${escapeHtml(r.day)}</td><td>${escapeHtml(r.start)}</td><td>${escapeHtml(r.stop)}</td><td><button type="button" class="small" data-del-si="${i}">✕</button></td></tr>`).join('')}</tbody>
              </table>
              <button type="button" id="ews-add-si" style="align-self:flex-end;">Add Service Interval</button>
            </div>
          </div>
        `;
        content.querySelector('#ews-add-si').addEventListener('click', () => {
          list.push({ day: 'Sunday', start: '09:00', stop: '11:30' });
          drawContent();
        });
        content.querySelectorAll('[data-del-si]').forEach((b) => {
          b.addEventListener('click', () => { list.splice(Number(b.dataset.delSi), 1); drawContent(); });
        });
      } else if (activeCat === 'slideLabels') {
        const labels = Array.isArray(ew.slideLabels) ? ew.slideLabels : (ew.slideLabels = []);
        content.innerHTML = `
          <div class="ew-set-group">
            <div class="ew-set-group-title">Slide Labels and Shortcuts</div>
            <div class="ew-set-group-body">
              <table class="ew-set-table">
                <thead><tr><th>Label</th><th>Color</th><th>Shortcut</th></tr></thead>
                <tbody>${labels.map((l) => `<tr><td><span class="ew-label-pill" style="background:${escapeHtml(l.color || '#334155')};color:${escapeHtml(l.textColor || '#fff')};">${escapeHtml(l.name)}</span></td><td>${escapeHtml(l.color || '')}</td><td>${escapeHtml(l.shortcut || '')}</td></tr>`).join('')}</tbody>
              </table>
            </div>
          </div>
        `;
      } else if (activeCat === 'advanced') {
        const adv = ew.advanced || (ew.advanced = {});
        content.innerHTML = `
          <div class="ew-set-group">
            <div class="ew-set-group-title">Live Options</div>
            <div class="ew-set-group-body">
              <label style="display:flex;align-items:center;gap:6px;"><input id="ewa-start" type="checkbox"${adv.showLiveOnStartup !== false ? ' checked' : ''} /> Show live screen on startup</label>
              <label style="display:flex;align-items:center;gap:6px;"><input id="ewa-adv" type="checkbox"${adv.advanceScheduleAfterGoLive !== false ? ' checked' : ''} /> Advance Schedule after Go Live is pressed</label>
            </div>
          </div>
          <div class="ew-set-group">
            <div class="ew-set-group-title">DVD Options</div>
            <div class="ew-set-group-body">
              <label style="display:flex;align-items:center;gap:6px;"><input id="ewa-dvd" type="checkbox"${adv.preventDvdSpinDown ? ' checked' : ''} /> Prevent DVD spin down</label>
            </div>
          </div>
          <div class="ew-set-group">
            <div class="ew-set-group-title">Schedule File Options</div>
            <div class="ew-set-group-body">
              <label style="display:flex;align-items:center;gap:6px;"><input id="ewa-sa" type="checkbox"${adv.alwaysSaveStandalone ? ' checked' : ''} /> Always save schedules as standalone files (slower)</label>
            </div>
          </div>
          <div class="ew-set-group">
            <div class="ew-set-group-title">Remote Control Settings</div>
            <div class="ew-set-group-body">
              <label style="display:flex;align-items:center;gap:6px;"><input id="ewa-rc" type="checkbox"${adv.enableRemoteControl !== false ? ' checked' : ''} /> Enable Remote Control</label>
              <div class="ew-set-row"><label>Name</label><input id="ewa-rcname" type="text" value="${escapeHtml(adv.remoteControlName || 'My Worship Remote')}" style="flex:1;" /></div>
              <div class="ew-set-row">
                <button id="m-open-ws" type="button" class="small">Remote Control...</button>
                <button id="m-open-api" type="button" class="small">Local API...</button>
                <button id="m-open-midi" type="button" class="small">MIDI Map...</button>
              </div>
            </div>
          </div>
        `;
        content.querySelector('#ewa-start').addEventListener('change', (e) => { adv.showLiveOnStartup = e.target.checked; });
        content.querySelector('#ewa-adv').addEventListener('change', (e) => { adv.advanceScheduleAfterGoLive = e.target.checked; });
        content.querySelector('#ewa-dvd').addEventListener('change', (e) => { adv.preventDvdSpinDown = e.target.checked; });
        content.querySelector('#ewa-sa').addEventListener('change', (e) => { adv.alwaysSaveStandalone = e.target.checked; });
        content.querySelector('#ewa-rc').addEventListener('change', (e) => { adv.enableRemoteControl = e.target.checked; });
        content.querySelector('#ewa-rcname').addEventListener('input', (e) => { adv.remoteControlName = e.target.value; });
        content.querySelector('#m-open-ws').addEventListener('click', openWsModal);
        content.querySelector('#m-open-api').addEventListener('click', openApiModal);
        content.querySelector('#m-open-midi').addEventListener('click', openMidiModal);
      } else if (activeCat === 'listen') {
        const isGoogle = listenDraft.engine === 'google';
        const isMac = /mac/i.test(navigator.platform || '');
        const permHint = isMac
          ? 'macOS: System Settings > Privacy & Security > Microphone > enable My Worship.'
          : 'Windows: Settings > Privacy & security > Microphone > allow desktop apps to access your microphone.';
        content.innerHTML = `
          <div class="ew-set-group">
            <div class="ew-set-group-title">Speech-to-Text Engine</div>
            <div class="ew-set-group-body">
              <div class="ew-set-row">
                <label>Engine</label>
                <select id="ewl-engine">
                  <option value="whisper"${!isGoogle ? ' selected' : ''}>Offline (whisper.cpp — audio stays on PC)</option>
                  <option value="google"${isGoogle ? ' selected' : ''}>Online (Google Cloud STT via My AI — billed)</option>
                </select>
              </div>
              ${isGoogle ? `<div class="listen-warn-box">Cost warning: Google Cloud Speech-to-Text sends live microphone audio to Google Cloud and bills your My AI project per minute.</div>` : ''}
              <div class="ew-set-row">
                <label>Whisper Model</label>
                <select id="ewl-model">
                  <option value="tiny"${listenDraft.model === 'tiny' ? ' selected' : ''}>Tiny (74 MB — fastest)</option>
                  <option value="base"${listenDraft.model === 'base' ? ' selected' : ''}>Base (141 MB — balanced)</option>
                  <option value="small"${listenDraft.model === 'small' ? ' selected' : ''}>Small (465 MB — accurate)</option>
                </select>
                <button id="ewl-dl-model" type="button" class="small">Download</button>
              </div>
              <div id="ewl-status" class="muted" style="font-size:11px;margin-top:4px;">Checking engine status…</div>
            </div>
          </div>
          <div class="ew-set-group">
            <div class="ew-set-group-title">Microphone</div>
            <div class="ew-set-group-body">
              <div class="ew-set-row">
                <label>Input Device</label>
                <select id="ewl-mic" style="flex:1;"><option value="">Default microphone</option></select>
                <button id="ewl-meter-btn" type="button" class="small">Test Mic</button>
              </div>
              <div class="listen-meter-wrap"><div id="ewl-meter-fill" class="listen-meter-fill"></div></div>
              <div class="muted" style="font-size:11px;margin-top:5px;">${escapeHtml(permHint)}</div>
            </div>
          </div>
          <div class="ew-set-group">
            <div class="ew-set-group-title">Detection &amp; Safety</div>
            <div class="ew-set-group-body">
              <div class="ew-set-row">
                <label>Languages</label>
                <select id="ewl-lang">
                  <option value="both"${listenDraft.language === 'both' ? ' selected' : ''}>English + Tagalog (Taglish)</option>
                  <option value="en"${listenDraft.language === 'en' ? ' selected' : ''}>English only</option>
                  <option value="tl"${listenDraft.language === 'tl' ? ' selected' : ''}>Tagalog only</option>
                </select>
              </div>
              <div class="ew-set-row">
                <label>Confidence</label>
                <input id="ewl-thresh" type="range" min="0.3" max="0.95" step="0.05" value="${listenDraft.confidenceThreshold}" style="flex:1;" />
                <span id="ewl-thresh-val" class="muted" style="width:36px;text-align:right;">${Number(listenDraft.confidenceThreshold).toFixed(2)}</span>
              </div>
              <div class="ew-set-row">
                <label>Popup timeout</label>
                <input id="ewl-timeout" type="number" min="5" max="60" value="${listenDraft.popupTimeoutSec}" style="width:66px;" />
                <span class="muted">seconds</span>
              </div>
              <label style="display:flex;align-items:center;gap:6px;margin-top:4px;opacity:0.85;">
                <input type="checkbox" checked disabled /> Always ask in popup before displaying (fixed — no auto mode)
              </label>
              <label style="display:flex;align-items:center;gap:6px;margin-top:4px;">
                <input id="ewl-log" type="checkbox"${listenDraft.saveTranscriptLog ? ' checked' : ''} /> Save transcript log to disk (off = memory only, last 20 lines)
              </label>
            </div>
          </div>
        `;
        content.querySelector('#ewl-engine').addEventListener('change', (e) => { listenDraft.engine = e.target.value; drawContent(); });
        content.querySelector('#ewl-model').addEventListener('change', (e) => { listenDraft.model = e.target.value; });
        content.querySelector('#ewl-lang').addEventListener('change', (e) => { listenDraft.language = e.target.value; });
        content.querySelector('#ewl-thresh').addEventListener('input', (e) => {
          listenDraft.confidenceThreshold = Number(e.target.value);
          content.querySelector('#ewl-thresh-val').textContent = listenDraft.confidenceThreshold.toFixed(2);
        });
        content.querySelector('#ewl-timeout').addEventListener('input', (e) => {
          listenDraft.popupTimeoutSec = Number(e.target.value) || 20;
        });
        content.querySelector('#ewl-log').addEventListener('change', (e) => {
          listenDraft.saveTranscriptLog = e.target.checked;
        });
        const statusEl = content.querySelector('#ewl-status');
        if (window.jly.listenStatus) {
          window.jly.listenStatus().then((st) => {
            if (!statusEl || !st) return;
            statusEl.textContent = isGoogle ? (st.google && st.google.message) : (st.whisper && st.whisper.message);
          }).catch(() => {});
        }
        content.querySelector('#ewl-dl-model').addEventListener('click', async () => {
          if (!window.jly.listenDownloadModel) return;
          statusEl.textContent = `Downloading ${listenDraft.model} model over HTTPS (SHA256 verified)…`;
          const res = await window.jly.listenDownloadModel(listenDraft.model);
          statusEl.textContent = res && res.ok ? `Downloaded ${res.modelId} (${res.sizeLabel}), SHA256 verified.` : ((res && res.error) || 'Download failed.');
        });
        const micSel = content.querySelector('#ewl-mic');
        micSel.addEventListener('change', (e) => { listenDraft.micDeviceId = e.target.value; });
        if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
          navigator.mediaDevices.enumerateDevices().then((devices) => {
            const inputs = devices.filter((d) => d.kind === 'audioinput');
            micSel.innerHTML = `<option value="">Default microphone</option>` + inputs.map((d) =>
              `<option value="${escapeHtml(d.deviceId)}"${listenDraft.micDeviceId === d.deviceId ? ' selected' : ''}>${escapeHtml(d.label || 'Microphone')}</option>`
            ).join('');
          }).catch(() => {});
        }
        content.querySelector('#ewl-meter-btn').addEventListener('click', async () => {
          const fill = content.querySelector('#ewl-meter-fill');
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            statusEl.textContent = 'Microphone API unavailable in this environment.';
            return;
          }
          try {
            const constraints = { audio: listenDraft.micDeviceId ? { deviceId: { exact: listenDraft.micDeviceId } } : true };
            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const src = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            src.connect(analyser);
            const data = new Uint8Array(analyser.frequencyBinCount);
            let ticks = 0;
            const timer = setInterval(() => {
              analyser.getByteFrequencyData(data);
              const avg = data.reduce((a, b) => a + b, 0) / data.length;
              if (fill) fill.style.width = `${Math.min(100, Math.round((avg / 128) * 100))}%`;
              ticks += 1;
              if (ticks > 60) {
                clearInterval(timer);
                stream.getTracks().forEach((t) => t.stop());
                ctx.close().catch(() => {});
              }
            }, 80);
          } catch (err) {
            statusEl.textContent = `Mic access error: ${err && err.message ? err.message : 'permission denied'}. ${permHint}`;
          }
        });
      } else if (activeCat === 'share') {
        const preCols = new Set((sharePreselect && sharePreselect.collectionIds) || []);
        const preItems = new Set((sharePreselect && sharePreselect.itemIds) || []);
        const preLabel = (sharePreselect && sharePreselect.label) || '';
        const userCols = (appState.collections || []).filter((c) => c.kind !== 'system');
        const schedItems = (appState.state && appState.state.schedule && appState.state.schedule.items) || [];

        content.innerHTML = `
          <div class="ew-set-section">Presenter Share Link</div>
          <div class="share-form">
            <label class="ew-set-label">Label (e.g. "Pastor Mike - Sunday Jan 5")</label>
            <input type="text" id="sh-label" class="ew-set-input" placeholder="Pastor Mike - Sunday" value="${escapeHtml(preLabel)}" />
            <div class="share-scope-grid">
              <div>
                <div class="ew-set-subhdr">Collections</div>
                <div id="sh-cols" class="share-check-list">
                  ${userCols.length ? userCols.map((c) => `
                    <label class="share-check"><input type="checkbox" data-col-id="${escapeHtml(c.id)}"${preCols.has(c.id) ? ' checked' : ''} /> ${escapeHtml(c.name)}</label>
                  `).join('') : '<div class="muted" style="font-size:11px;">No custom collections yet.</div>'}
                </div>
              </div>
              <div>
                <div class="ew-set-subhdr">Schedule Items</div>
                <div id="sh-items" class="share-check-list">
                  ${schedItems.length ? schedItems.map((it) => `
                    <label class="share-check"><input type="checkbox" data-item-id="${escapeHtml(it.id || '')}"${preItems.has(it.id) ? ' checked' : ''} /> ${escapeHtml(it.title || 'Untitled')}</label>
                  `).join('') : '<div class="muted" style="font-size:11px;">No schedule items loaded.</div>'}
                </div>
              </div>
            </div>
            <label class="share-check" style="margin-top:6px;">
              <input type="checkbox" id="sh-require-req" /> Presenter must request control (Ask → Approve/Deny)
            </label>
            <div style="margin-top:8px;display:flex;gap:8px;align-items:center;">
              <button type="button" id="sh-create-btn" class="primary">Share (starts 4-day countdown)</button>
              <span class="muted" style="font-size:11px;">Hard auto-expire at 96h. Collections/slides are never deleted.</span>
            </div>
            <div id="sh-created-box" class="share-created-box" style="display:none;"></div>
          </div>

          <div class="ew-set-section" style="margin-top:14px;">Active & Recent Links</div>
          <div id="sh-links-list" class="share-links-list"><div class="muted" style="font-size:11px;">Loading…</div></div>

          <div class="ew-set-section" style="margin-top:14px;">Public access via Tailscale Funnel</div>
          <div id="sh-funnel-box" class="share-funnel-box"><div class="muted" style="font-size:11px;">Checking presenter server…</div></div>
        `;

        const renderLinks = (shares) => {
          const box = content.querySelector('#sh-links-list');
          if (!box) return;
          if (!Array.isArray(shares) || shares.length === 0) {
            box.innerHTML = '<div class="muted" style="font-size:11px;">No share links created yet.</div>';
            return;
          }
          box.innerHTML = shares.map((sh) => {
            const expired = sh.presenterState === 'expired' || Boolean(sh.revokedAt);
            const scopeCount = ((sh.scope && sh.scope.collectionIds && sh.scope.collectionIds.length) || 0) +
              ((sh.scope && sh.scope.itemIds && sh.scope.itemIds.length) || 0);
            const lastAct = Array.isArray(sh.activity) && sh.activity[0]
              ? `${escapeHtml(sh.activity[0].who)}: ${escapeHtml(sh.activity[0].what)}`
              : '—';
            const lastSeen = sh.lastSeenAt ? new Date(sh.lastSeenAt).toLocaleString() : 'never';
            return `
              <div class="share-link-row${expired ? ' is-expired' : ''}">
                <div class="share-link-main">
                  <div><strong>${escapeHtml(sh.label)}</strong> <span class="share-badge share-badge-${escapeHtml(sh.presenterState || 'preview')}">${escapeHtml(sh.presenterState || 'preview')}</span></div>
                  <div class="muted" style="font-size:11px;">Scope: ${scopeCount} item(s) · ${escapeHtml(sh.remainingText || '')} · Last seen: ${escapeHtml(lastSeen)}</div>
                  <div class="muted" style="font-size:10.5px;">Activity: ${lastAct}</div>
                </div>
                <div class="share-link-actions">
                  ${!expired ? `
                    <button type="button" data-sh-handover="${escapeHtml(sh.id)}" data-active="${sh.handoverActive ? '0' : '1'}">${sh.handoverActive ? 'Take back (ESC)' : 'Hand over'}</button>
                    <button type="button" data-sh-extend="${escapeHtml(sh.id)}"${(sh.extendedCount || 0) >= 1 ? ' disabled title="Already extended or at 96h cap"' : ''}>Extend once</button>
                    <button type="button" class="danger" data-sh-revoke="${escapeHtml(sh.id)}">Revoke now</button>
                  ` : ''}
                </div>
              </div>
            `;
          }).join('');

          box.querySelectorAll('[data-sh-handover]').forEach((b) => {
            b.addEventListener('click', async () => {
              await window.jly.shareHandover({ id: b.dataset.shHandover, active: b.dataset.active === '1' });
              const list = await window.jly.shareList();
              renderLinks(list);
            });
          });
          box.querySelectorAll('[data-sh-extend]').forEach((b) => {
            b.addEventListener('click', async () => {
              const res = await window.jly.shareExtend(b.dataset.shExtend);
              if (res && !res.ok) toast(res.error || 'Cannot extend link.');
              const list = await window.jly.shareList();
              renderLinks(list);
            });
          });
          box.querySelectorAll('[data-sh-revoke]').forEach((b) => {
            b.addEventListener('click', async () => {
              await window.jly.shareRevoke(b.dataset.shRevoke);
              const list = await window.jly.shareList();
              renderLinks(list);
            });
          });
        };

        const renderFunnel = (info) => {
          const box = content.querySelector('#sh-funnel-box');
          if (!box || !info) return;
          const f = info.funnel || {};
          box.innerHTML = `
            <div style="font-size:11.5px;margin-bottom:6px;">
              Presenter port: <code>${escapeHtml(String(info.host || '127.0.0.1'))}:${escapeHtml(String(info.port || 8785))}</code>
              (${info.running ? 'running' : 'starts on first share'})
            </div>
            <div style="font-size:11.5px;margin-bottom:6px;">
              Tailscale CLI: <strong>${f.installed ? 'detected' : 'not detected'}</strong>
              ${f.active ? ` · Active public URL: <code>${escapeHtml(f.publicUrl)}</code>` : ''}
            </div>
            ${f.warning ? `<div class="share-warn">${escapeHtml(f.warning)}</div>` : ''}
            <div class="share-cmd">
              <div>Enable (presenter port only): <code>${escapeHtml(f.enableCmd || `tailscale funnel --bg ${info.port || 8785}`)}</code></div>
              <div>Disable: <code>${escapeHtml(f.disableCmd || 'tailscale funnel --bg off')}</code></div>
            </div>
            <div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" id="sh-funnel-check">Check Funnel Status</button>
              <button type="button" id="sh-funnel-on"${!f.installed ? ' disabled' : ''}>Run Funnel Enable</button>
              <button type="button" id="sh-funnel-off"${!f.installed ? ' disabled' : ''}>Turn Funnel Off</button>
            </div>
          `;
          box.querySelector('#sh-funnel-check').addEventListener('click', async () => {
            const next = await window.jly.shareCheckFunnel();
            renderFunnel(next);
          });
          box.querySelector('#sh-funnel-on').addEventListener('click', async () => {
            const res = await window.jly.shareRunFunnel('on');
            if (res && !res.ok) toast(res.error || 'Funnel enable failed');
            if (res && res.info) renderFunnel(res.info);
          });
          box.querySelector('#sh-funnel-off').addEventListener('click', async () => {
            const res = await window.jly.shareRunFunnel('off');
            if (res && !res.ok) toast(res.error || 'Funnel disable failed');
            if (res && res.info) renderFunnel(res.info);
          });
        };

        content.querySelector('#sh-create-btn').addEventListener('click', async () => {
          const label = content.querySelector('#sh-label').value.trim();
          const collectionIds = Array.from(content.querySelectorAll('#sh-cols input:checked')).map((el) => el.dataset.colId).filter(Boolean);
          const itemIds = Array.from(content.querySelectorAll('#sh-items input:checked')).map((el) => el.dataset.itemId).filter(Boolean);
          const requireRequest = Boolean(content.querySelector('#sh-require-req').checked);
          try {
            const res = await window.jly.shareCreate({ label, collectionIds, itemIds, requireRequest });
            if (res && res.ok) {
              const createdBox = content.querySelector('#sh-created-box');
              const qrSvg = window.QrCode && typeof window.QrCode.renderQrSvg === 'function'
                ? window.QrCode.renderQrSvg(res.url, 140)
                : '';
              createdBox.style.display = 'flex';
              createdBox.innerHTML = `
                <div class="share-qr">${qrSvg}</div>
                <div style="flex:1;min-width:0;">
                  <div style="font-size:11px;font-weight:700;margin-bottom:4px;">Share link created (shown once — copy now):</div>
                  <input type="text" readonly class="ew-set-input" id="sh-url-out" value="${escapeHtml(res.url)}" style="width:100%;" />
                  <div style="margin-top:6px;display:flex;gap:8px;align-items:center;">
                    <button type="button" id="sh-copy-btn">Copy link</button>
                    <span class="muted" style="font-size:10.5px;">${escapeHtml(res.share && res.share.remainingText || '')}</span>
                  </div>
                </div>
              `;
              createdBox.querySelector('#sh-copy-btn').addEventListener('click', () => {
                navigator.clipboard.writeText(res.url).then(() => toast('Share link copied')).catch(() => toast('Copy failed'));
              });
              const list = await window.jly.shareList();
              renderLinks(list);
              const info = await window.jly.shareStatus();
              renderFunnel(info);
            }
          } catch (err) {
            toast((err && err.message) || 'Could not create share link.');
          }
        });

        window.jly.shareList().then(renderLinks).catch(() => {});
        window.jly.shareStatus().then(renderFunnel).catch(() => {});
      }
    };

    shell.querySelectorAll('.ew-set-cat').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCat = btn.dataset.cat;
        shell.querySelectorAll('.ew-set-cat').forEach((b) => b.classList.toggle('active', b === btn));
        drawContent();
      });
    });
    shell.querySelectorAll('.ew-set-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeSubTab = btn.dataset.sub;
        drawContent();
      });
    });

    drawContent();
    openModal('Settings', shell, [
      { label: 'Cancel', onClick: closeModal },
      {
        label: 'OK',
        className: 'primary',
        onClick: async () => {
          await window.jly.updateSettings({ ewSettings: ew, listenSettings: listenDraft });
          const monSel = shell.querySelector('#ews-mon');
          if (monSel) {
            const displayId = Number(monSel.value);
            if (Number.isFinite(displayId)) await window.jly.setOutputDisplay(displayId);
          }
          closeModal();
          toast('Settings saved');
        },
      },
    ], { wide: true });
  }

  // --- Schedule Edit Clipboard ---
  function getSelectedScheduleIndicesSorted() {
    const items = (appState.state && appState.state.schedule && appState.state.schedule.items) || [];
    const sel = Array.from(appState.selectedScheduleIndices).filter((i) => i >= 0 && i < items.length);
    if (sel.length === 0 && appState.state && appState.state.previewItemIndex >= 0 && appState.state.previewItemIndex < items.length) {
      return [appState.state.previewItemIndex];
    }
    return sel.sort((a, b) => a - b);
  }
  function editCopy() {
    const items = (appState.state && appState.state.schedule && appState.state.schedule.items) || [];
    const idxs = getSelectedScheduleIndicesSorted();
    if (!idxs.length) return;
    appState.scheduleClipboard = idxs.map((i) => JSON.parse(JSON.stringify(items[i])));
    toast(`Copied ${appState.scheduleClipboard.length} item(s)`);
  }
  async function editCut() {
    const idxs = getSelectedScheduleIndicesSorted();
    if (!idxs.length) return;
    editCopy();
    for (let i = idxs.length - 1; i >= 0; i -= 1) await window.jly.removeScheduleItem(idxs[i]);
    appState.selectedScheduleIndices.clear();
  }
  async function editPaste() {
    if (!appState.scheduleClipboard.length) { toast('Clipboard is empty', 'error'); return; }
    for (const item of appState.scheduleClipboard) {
      const clone = JSON.parse(JSON.stringify(item));
      clone.id = `item-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
      await window.jly.addScheduleItem(clone);
    }
    toast(`Pasted ${appState.scheduleClipboard.length} item(s)`);
  }
  async function editDelete() {
    const idxs = getSelectedScheduleIndicesSorted();
    if (!idxs.length) return;
    for (let i = idxs.length - 1; i >= 0; i -= 1) await window.jly.removeScheduleItem(idxs[i]);
    appState.selectedScheduleIndices.clear();
  }
  function editSelectAll() {
    const items = (appState.state && appState.state.schedule && appState.state.schedule.items) || [];
    appState.selectedScheduleIndices.clear();
    items.forEach((_, i) => appState.selectedScheduleIndices.add(i));
    if (appState.state) renderSchedule(appState.state);
  }

  // --- Event Wiring ---
  function switchTab(target) {
    appState.activeTab = target;
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === target));
    document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === `tab-${target}`));
    if (target === 'scriptures' && appState.bibleBooks.length === 0) {
      loadBibleBooks().then(() => loadBibleChapter(appState.selectedBook, appState.selectedChapter));
    }
  }

  function wireEvents() {
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#alerts-popover') && !e.target.closest('#btn-alerts-dropdown')
        && !e.target.closest('#schedule-gear-menu') && !e.target.closest('#btn-sched-gear')
        && !e.target.closest('#schedule-view-menu') && !e.target.closest('#btn-sched-view')
        && !e.target.closest('#preview-view-menu') && !e.target.closest('#btn-preview-view')
        && !e.target.closest('#live-view-menu') && !e.target.closest('#btn-live-view')
        && !e.target.closest('#context-menu')) {
        closeMenus();
      }
    });

    // Listen (preacher verse detector) buttons
    const tbListen = $('btn-tb-listen');
    const scrListen = $('btn-scripture-listen');
    if (tbListen) tbListen.addEventListener('click', toggleListen);
    if (scrListen) scrListen.addEventListener('click', toggleListen);

    // Bottom panel collapse/expand toggle
    const collapseBtn = $('btn-bin-collapse');
    if (collapseBtn) {
      collapseBtn.addEventListener('click', () => {
        appState.panelLayout.resourceCollapsed = !appState.panelLayout.resourceCollapsed;
        applyPanelLayout();
        persistPanelLayout();
      });
    }

    // Resizable splitters
    function bindSplitter(id, onDrag, onReset) {
      const el = $(id);
      if (!el) return;
      el.addEventListener('dblclick', () => { onReset(); persistPanelLayout(); });
      el.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        el.classList.add('dragging');
        const startX = ev.clientX;
        const startY = ev.clientY;
        const startLayout = { ...appState.panelLayout };
        const onMove = (mv) => {
          onDrag(mv.clientX - startX, mv.clientY - startY, startLayout);
          applyPanelLayout();
        };
        const onUp = () => {
          el.classList.remove('dragging');
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          persistPanelLayout();
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });
    }
    bindSplitter(
      'splitter-sched-prev',
      (dx, _dy, st) => { appState.panelLayout.scheduleWidth = st.scheduleWidth + dx; },
      () => { appState.panelLayout.scheduleWidth = 220; applyPanelLayout(); }
    );
    bindSplitter(
      'splitter-prev-live',
      (dx, _dy, st) => {
        const ws = $('workspace');
        const avail = Math.max(400, (ws ? ws.clientWidth : 1000) - st.scheduleWidth);
        appState.panelLayout.previewRatio = st.previewRatio + dx / avail;
      },
      () => { appState.panelLayout.previewRatio = 0.56; applyPanelLayout(); }
    );
    bindSplitter(
      'splitter-prev-out',
      (_dx, dy, st) => { appState.panelLayout.previewOutputHeight = st.previewOutputHeight - dy; },
      () => { appState.panelLayout.previewOutputHeight = 148; applyPanelLayout(); }
    );
    bindSplitter(
      'splitter-live-out',
      (_dx, dy, st) => { appState.panelLayout.liveOutputHeight = st.liveOutputHeight - dy; },
      () => { appState.panelLayout.liveOutputHeight = 148; applyPanelLayout(); }
    );
    bindSplitter(
      'splitter-resource',
      (_dx, dy, st) => {
        appState.panelLayout.resourceCollapsed = false;
        appState.panelLayout.resourceHeight = st.resourceHeight - dy;
      },
      () => { appState.panelLayout.resourceHeight = 235; appState.panelLayout.resourceCollapsed = false; applyPanelLayout(); }
    );

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (resizeTimer) return;
      resizeTimer = requestAnimationFrame(() => {
        resizeTimer = null;
        applyPanelLayout();
      });
    });

    $('modal-close').addEventListener('click', closeModal);
    $('modal-backdrop').addEventListener('click', (e) => { if (e.target === $('modal-backdrop')) closeModal(); });

    // Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    $('btn-bin-add').addEventListener('click', () => {
      if (appState.activeTab === 'songs') openSongModal(null);
      else if (appState.activeTab === 'media') $('btn-media-import').click();
      else if (appState.activeTab === 'presentations') openPresentationModal(null);
      else if (appState.activeTab === 'themes') openThemeModal(null);
      else if (appState.activeTab === 'scriptures') addCurrentScriptureToSchedule();
    });
    $('btn-bin-live').addEventListener('click', async () => {
      if (appState.activeTab === 'songs' && appState.selectedSongId) {
        const song = appState.songs.find((s) => s.id === appState.selectedSongId);
        if (song) {
          const idx = appState.state.schedule.items.length;
          await addSongToSchedule(song);
          await window.jly.goLive(idx, 0);
        }
      } else if (appState.activeTab === 'scriptures' && appState.selectedVerseIdx >= 0) {
        const idx = appState.state.schedule.items.length;
        await addCurrentScriptureToSchedule();
        await window.jly.goLive(idx, 0);
      } else {
        await window.jly.goLive();
      }
    });

    // Topbar
    $('btn-tb-new').addEventListener('click', () => window.jly.newSchedule());
    $('btn-tb-open').addEventListener('click', () => window.jly.openSchedule());
    $('btn-tb-save').addEventListener('click', () => window.jly.saveSchedule(false));
    $('btn-api-open').addEventListener('click', openApiModal);
    $('btn-ws-open').addEventListener('click', openWsModal);
    $('btn-go-live').addEventListener('click', () => window.jly.goLive());
    $('btn-go-back').addEventListener('click', () => window.jly.command('back'));
    $('btn-logo').addEventListener('click', () => window.jly.command('logo'));
    $('btn-black').addEventListener('click', () => window.jly.command('black'));
    $('btn-clear').addEventListener('click', () => window.jly.command('clear'));
    $('btn-output-toggle').addEventListener('click', () => window.jly.toggleOutputWindow());

    // Alerts popover
    $('btn-alerts-dropdown').addEventListener('click', (e) => {
      e.stopPropagation();
      const pop = $('alerts-popover');
      const wasHidden = pop.classList.contains('hidden');
      closeMenus();
      if (wasHidden) {
        renderAlertHistory();
        pop.classList.remove('hidden');
        $('alert-input').focus();
      }
    });
    $('btn-alert-show').addEventListener('click', async () => {
      const txt = $('alert-input').value.trim();
      window.jly.setAlert(txt);
      if (txt) {
        const prev = Array.isArray(appState.settings.alertHistory) ? appState.settings.alertHistory : [];
        const next = [txt, ...prev.filter((x) => x !== txt)].slice(0, 12);
        await window.jly.updateSettings({ alertHistory: next });
        renderAlertHistory();
      }
      toast('Alert updated');
    });
    $('btn-alert-clear').addEventListener('click', () => { $('alert-input').value = ''; window.jly.clearAlert(); });
    $('btn-countdown-start').addEventListener('click', () => {
      const minutes = Number($('countdown-minutes').value);
      window.jly.startCountdown({ minutes, label: $('countdown-label').value });
      toast(`Countdown started (${minutes}m)`);
    });
    $('btn-countdown-clear').addEventListener('click', () => window.jly.clearCountdown());

    // Schedule view-mode menu
    const btnSchedView = $('btn-sched-view');
    const schedViewMenu = $('schedule-view-menu');
    if (btnSchedView && schedViewMenu) {
      btnSchedView.addEventListener('click', (e) => {
        e.stopPropagation();
        const wasHidden = schedViewMenu.classList.contains('hidden');
        closeMenus();
        if (wasHidden) { applyViewModes(); schedViewMenu.classList.remove('hidden'); }
      });
      schedViewMenu.addEventListener('click', (e) => {
        const mode = e.target.getAttribute('data-sv');
        if (!mode) return;
        appState.viewModes.schedule = mode;
        closeMenus();
        applyViewModes();
        persistViewModes();
      });
    }

    // Schedule gear menu (full EW items) & dropzone
    $('btn-sched-gear').addEventListener('click', (e) => {
      e.stopPropagation();
      const dd = $('schedule-gear-menu');
      const wasHidden = dd.classList.contains('hidden');
      closeMenus();
      if (wasHidden) { updateScheduleGearMenuState(); dd.classList.remove('hidden'); }
    });
    $('schedule-gear-menu').addEventListener('click', async (e) => {
      const act = e.target.getAttribute('data-sm');
      if (!act || act === 'add-item') return;
      closeMenus();
      const sel = getSelectedScheduleIndicesSorted();
      const firstIdx = sel.length > 0 ? sel[0] : -1;
      const items = (appState.state && appState.state.schedule && appState.state.schedule.items) || [];
      if (act === 'add-import-schedule') window.jly.openSchedule();
      else if (act === 'add-new-pres') openPresentationModal(null);
      else if (act === 'add-browse-pres') {
        const r = await window.jly.importPresentationImages();
        if (r && r.ok) { const list = await window.jly.listPresentations(); if (Array.isArray(list)) { appState.presentations = list; renderPresentations(); } toast('Presentation imported'); }
      } else if (act === 'add-browse-pptx') {
        const r = await window.jly.importPptx();
        if (r && r.ok && r.presentation) {
          const list = await window.jly.listPresentations();
          if (Array.isArray(list)) { appState.presentations = list; renderPresentations(); }
          await addPresentationToSchedule(r.presentation);
        } else if (r && !r.canceled && r.error) toast(r.error, 'error');
      } else if (act === 'add-browse-media') $('btn-media-import').click();
      else if (act === 'edit-item' && firstIdx >= 0) {
        const it = items[firstIdx];
        if (it.type === 'song') { const s = appState.songs.find((x) => x.id === it.refId); openSongModal(s || null); }
        else if (it.type === 'presentation') { const p = appState.presentations.find((x) => x.id === it.refId); openPresentationModal(p || null); }
        else openEditScheduleTitleModal(firstIdx);
      } else if (act === 'edit-title' && firstIdx >= 0) openEditScheduleTitleModal(firstIdx);
      else if (act === 'edit-note' && firstIdx >= 0) openEditScheduleNoteModal(firstIdx);
      else if (act === 'move-up' && firstIdx > 0) window.jly.moveScheduleItem(firstIdx, firstIdx - 1);
      else if (act === 'move-down' && firstIdx >= 0 && firstIdx < items.length - 1) window.jly.moveScheduleItem(firstIdx, firstIdx + 1);
      else if (act === 'dup' && firstIdx >= 0) window.jly.duplicateScheduleItem(firstIdx);
      else if (act === 'expand-all') { items.forEach((_, i) => appState.expandedScheduleIndices.add(i)); renderSchedule(appState.state); }
      else if (act === 'collapse-all') { appState.expandedScheduleIndices.clear(); renderSchedule(appState.state); }
      else if (act === 'check-changes') toast(`Schedule checked: ${items.length} item(s) up to date.`);
      else if (act === 'toggle-auto-expand') {
        const next = appState.settings.autoExpandOnDrag === false;
        appState.settings.autoExpandOnDrag = next;
        await window.jly.updateSettings({ autoExpandOnDrag: next });
        toast(`Auto-expand on drag: ${next ? 'ON' : 'OFF'}`);
      } else if (act === 'refresh-thumbs') { if (appState.state) renderState(appState.state); toast('Thumbnails refreshed.'); }
      else if (act === 'rename') openRenameScheduleModal();
      else if (act === 'recent') openRecentModal();
      else if (act === 'saveas') window.jly.saveSchedule(true);
      else if (act === 'export') window.jly.exportStandaloneSchedule();
      else if (act === 'cut') editCut();
      else if (act === 'copy') editCopy();
      else if (act === 'paste') editPaste();
      else if (act === 'del') editDelete();
      else if (act === 'all') editSelectAll();
      else if (act === 'close') { window.jly.closeSchedule(); appState.selectedScheduleIndices.clear(); }
    });
    const dz = $('schedule-dropzone');
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag-over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
    dz.addEventListener('drop', async (e) => {
      e.preventDefault();
      dz.classList.remove('drag-over');
      if (appState.dragPayload) { await addDraggedItemToSchedule(appState.dragPayload); appState.dragPayload = null; }
    });

    // Media sort chips & back arrow
    document.querySelectorAll('.sort-chip[data-media-sort]').forEach((chip) => {
      chip.addEventListener('click', () => {
        appState.mediaSort = chip.dataset.mediaSort;
        document.querySelectorAll('.sort-chip[data-media-sort]').forEach((c) => c.classList.toggle('active', c === chip));
        renderMedia();
      });
    });
    const mediaBack = $('btn-media-back');
    if (mediaBack) mediaBack.addEventListener('click', () => { appState.mediaCollectionView = ''; renderMedia(); });

    // Preview & Live View mode dropdowns
    const pvMenu = $('preview-view-menu');
    $('btn-preview-view').addEventListener('click', (e) => {
      e.stopPropagation();
      const wasHidden = pvMenu.classList.contains('hidden');
      closeMenus();
      if (wasHidden) { applyViewModes(); pvMenu.classList.remove('hidden'); }
    });
    pvMenu.addEventListener('click', (e) => {
      const m = e.target.getAttribute('data-pv');
      if (!m) return;
      if (m === 'toggle-text') appState.viewModes.previewShowText = !(appState.viewModes.previewShowText !== false);
      else appState.viewModes.preview = m;
      closeMenus();
      applyViewModes();
      persistViewModes();
      if (appState.state) renderState(appState.state);
    });

    const lvMenu = $('live-view-menu');
    $('btn-live-view').addEventListener('click', (e) => {
      e.stopPropagation();
      const wasHidden = lvMenu.classList.contains('hidden');
      closeMenus();
      if (wasHidden) { applyViewModes(); lvMenu.classList.remove('hidden'); }
    });
    lvMenu.addEventListener('click', (e) => {
      const m = e.target.getAttribute('data-lv');
      if (!m) return;
      if (m === 'toggle-text') appState.viewModes.liveShowText = !(appState.viewModes.liveShowText !== false);
      else appState.viewModes.live = m;
      closeMenus();
      applyViewModes();
      persistViewModes();
      if (appState.state) renderState(appState.state);
    });

    // Output strip nav
    const prevPreview = () => {
      const st = appState.state;
      if (st && st.previewItem && st.previewSlideIndex > 0) window.jly.selectPreviewSlide(st.previewSlideIndex - 1);
    };
    const nextPreview = () => {
      const st = appState.state;
      if (st && st.previewItem) {
        const max = Math.max(0, (st.previewItem.slides || []).length - 1);
        if (st.previewSlideIndex < max) window.jly.selectPreviewSlide(st.previewSlideIndex + 1);
      }
    };
    $('btn-preview-prev').addEventListener('click', prevPreview);
    $('btn-preview-next').addEventListener('click', nextPreview);
    $('btn-preview-prev-p').addEventListener('click', prevPreview);
    $('btn-preview-next-p').addEventListener('click', nextPreview);
    $('btn-prev-slide').addEventListener('click', () => window.jly.command('prev'));
    $('btn-next-slide').addEventListener('click', () => window.jly.command('next'));

    // Presentation timeline controls
    $('btn-pres-play').addEventListener('click', togglePresPlay);
    $('btn-pres-rew').addEventListener('click', () => { appState.presElapsed = 0; updatePresTimelineUi(); });
    $('btn-pres-fwd').addEventListener('click', () => {
      const st = appState.state;
      if (!st || !st.previewItem) return;
      const slides = st.previewItem.slides || [];
      if (slides.length > 0) {
        appState.presElapsed = 0;
        window.jly.selectPreviewSlide((st.previewSlideIndex + 1) % slides.length);
      }
    });
    $('btn-pres-auto').addEventListener('click', () => {
      appState.presAutoAdvance = !appState.presAutoAdvance;
      updatePresTimelineUi();
    });
    $('pres-seek').addEventListener('input', (e) => {
      appState.presElapsed = Number(e.target.value) || 0;
      updatePresTimelineUi();
    });

    // Songs
    document.querySelectorAll('.tree-item[data-collection="all"]').forEach((el) => {
      el.addEventListener('click', () => { appState.activeCollectionId = 'all'; renderCollectionsTree(); renderSongs(); });
    });
    $('btn-collection-new').addEventListener('click', openNewCollectionModal);
    $('btn-song-new').addEventListener('click', () => openSongModal(null));
    $('btn-song-gear').addEventListener('click', () => {
      const s = appState.songs.find((x) => x.id === appState.selectedSongId);
      if (s) openSongModal(s); else openSettingsModal();
    });
    $('btn-songs-settings').addEventListener('click', openSettingsModal);
    document.querySelectorAll('#tab-songs thead th.sortable').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        appState.songSort.dir = appState.songSort.key === key && appState.songSort.dir === 'asc' ? 'desc' : 'asc';
        appState.songSort.key = key;
        renderSongs();
      });
    });
    let searchTimer = null;
    $('song-search').addEventListener('input', () => {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(refreshSongs, 120);
    });

    // Scriptures
    const doScriptureSearch = async () => {
      const q = $('scripture-query').value.trim();
      if (!q) { loadBibleChapter(appState.selectedBook, appState.selectedChapter); return; }
      const bibleId = $('bible-select').value;
      const lookup = await window.jly.lookupScripture({ bibleId, reference: q });
      if (lookup && lookup.ok) { renderScriptureResults(lookup); return; }
      if (window.jly.searchScriptureText) {
        const txt = await window.jly.searchScriptureText({ bibleId, query: q });
        renderScriptureResults(txt);
      } else {
        renderScriptureResults(lookup);
      }
    };
    $('bible-select').addEventListener('change', () => {
      loadBibleBooks().then(() => loadBibleChapter(appState.selectedBook, appState.selectedChapter));
    });
    $('btn-scripture-load-ch').addEventListener('click', () => {
      appState.selectedChapter = Math.max(1, Number($('scripture-chapter-input').value) || 1);
      loadBibleChapter(appState.selectedBook, appState.selectedChapter);
    });
    $('btn-scripture-search').addEventListener('click', doScriptureSearch);
    $('scripture-query').addEventListener('keydown', (e) => { if (e.key === 'Enter') doScriptureSearch(); });
    $('btn-scripture-add').addEventListener('click', addCurrentScriptureToSchedule);
    $('btn-scripture-live').addEventListener('click', async () => {
      const idx = appState.state.schedule.items.length;
      await addCurrentScriptureToSchedule();
      await window.jly.goLive(idx, 0);
    });
    $('btn-bible-import').addEventListener('click', async () => {
      const res = await window.jly.importBible();
      if (res && res.ok) { appState.bibles = res.bibles; renderBibles(); toast(`Imported "${res.imported}"`); }
      else if (res && !res.canceled) toast(res.error || 'Import failed', 'error');
    });

    // Media
    document.querySelectorAll('[data-media-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.mediaFilter = btn.dataset.mediaFilter;
        document.querySelectorAll('[data-media-filter]').forEach((b) => b.classList.toggle('active', b === btn));
        renderMedia();
      });
    });
    $('media-search').addEventListener('input', renderMedia);
    const importMedia = async () => {
      const res = await window.jly.importMedia();
      if (res && res.ok) {
        const list = await window.jly.listMedia();
        if (Array.isArray(list)) { appState.media = list; renderMedia(); }
        toast(`Imported ${res.added.length} file(s)`);
      }
    };
    $('btn-media-import').addEventListener('click', importMedia);
    $('btn-media-add-bottom').addEventListener('click', importMedia);
    $('btn-media-del-bottom').addEventListener('click', async () => {
      if (!appState.selectedMediaId) return;
      await window.jly.deleteMedia(appState.selectedMediaId);
      appState.selectedMediaId = '';
      const list = await window.jly.listMedia();
      if (Array.isArray(list)) { appState.media = list; renderMedia(); }
    });

    // Presentations
    $('pres-search').addEventListener('input', renderPresentations);
    $('btn-pres-new').addEventListener('click', () => openPresentationModal(null));
    $('btn-pres-new-sb').addEventListener('click', () => openPresentationModal(null));
    $('btn-pres-gear').addEventListener('click', () => {
      const p = appState.presentations.find((x) => x.id === appState.selectedPresId);
      if (p) openPresentationModal(p);
    });
    $('btn-pres-import-img').addEventListener('click', async () => {
      if (!window.jly.importPresentationImages) return;
      const res = await window.jly.importPresentationImages('');
      if (res && res.ok) {
        const list = await window.jly.listPresentations();
        if (Array.isArray(list)) { appState.presentations = list; renderPresentations(); }
        toast(`Imported "${res.presentation.title}"`);
      }
    });

    // Themes
    document.querySelectorAll('[data-theme-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appState.activeThemeCategory = btn.dataset.themeCat;
        appState.selectedThemeId = '';
        document.querySelectorAll('[data-theme-cat]').forEach((b) => b.classList.toggle('active', b === btn));
        renderThemes();
      });
    });
    $('theme-search').addEventListener('input', renderThemes);
    $('btn-theme-new').addEventListener('click', () => openThemeModal(null));
    $('btn-theme-new-sb').addEventListener('click', () => openThemeModal(null));
    const editSelectedTheme = () => {
      const t = appState.themes.find((x) => x.id === appState.selectedThemeId) || appState.themes[0];
      if (t) openThemeModal(t);
    };
    $('btn-theme-gear').addEventListener('click', editSelectedTheme);
    $('btn-theme-gear-sb').addEventListener('click', editSelectedTheme);

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.metaKey || e.ctrlKey) return;
      if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); window.jly.command('back'); return; }
      if (e.altKey) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault(); window.jly.command('next');
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault(); window.jly.command('prev');
      } else if (e.key === 'F5') {
        e.preventDefault(); window.jly.goLive();
      } else if (e.key === 'b' || e.key === 'B') {
        window.jly.command('black');
      } else if (e.key === 'c' || e.key === 'C') {
        window.jly.command('clear');
      } else if (e.key === 'l' || e.key === 'L') {
        window.jly.command('logo');
      } else if (e.key === 'm' || e.key === 'M') {
        const target = getActiveVmTarget();
        if (target) {
          const btn = $(`${target}-vm-add`);
          if (btn) btn.click();
        }
      } else if (e.key >= '1' && e.key <= '9') {
        const target = getActiveVmTarget();
        const marks = target && vmState[target].data && Array.isArray(vmState[target].data.marks) ? vmState[target].data.marks : [];
        const idx = Number(e.key) - 1;
        if (marks[idx]) {
          e.preventDefault();
          seekVideoPanel(target, marks[idx].time, true);
        }
      } else if (e.key === '[' || e.key === ']') {
        const target = getActiveVmTarget();
        const marks = target && vmState[target].data && Array.isArray(vmState[target].data.marks) ? vmState[target].data.marks : [];
        if (target && marks.length > 0) {
          e.preventDefault();
          const cur = getVmCurrentTime(target);
          let pick = null;
          if (e.key === ']') {
            pick = marks.find((m) => m.time > cur + 0.05) || null;
          } else {
            for (let i = marks.length - 1; i >= 0; i -= 1) {
              if (marks[i].time < cur - 0.05) { pick = marks[i]; break; }
            }
          }
          if (pick) seekVideoPanel(target, pick.time, true);
        }
      } else if (e.key === 'Escape') {
        closeMenus();
        closeVmCtxMenu();
      }
    });
    document.addEventListener('click', closeVmCtxMenu);
    wireVideoMarksPanel('preview');
    wireVideoMarksPanel('live');
  }

  // --- Bootstrap ---
  async function init() {
    wireEvents();

    window.jly.onState(renderState);
    window.jly.onSettings((settings) => {
      appState.settings = settings || {};
      if (appState.settings.panelLayout) appState.panelLayout = { ...appState.panelLayout, ...appState.settings.panelLayout };
      if (appState.settings.viewModes) appState.viewModes = { ...appState.viewModes, ...appState.settings.viewModes };
      applyLayout(appState.settings.layoutMode);
      applyPanelLayout();
      applyViewModes();
      applyAccentColor(appState.settings.accentColor);
      renderThemes();
    });
    window.jly.onThemes((themes) => {
      appState.themes = themes || [];
      renderThemes();
    });
    window.jly.onOpenModal((name) => {
      if (name === 'ws') openWsModal();
      else if (name === 'api') openApiModal();
      else if (name === 'midi') openMidiModal();
      else if (name === 'connector') openConnectorModal();
      else if (name === 'settings') openSettingsModal();
      else if (name === 'recent') openRecentModal();
      else if (name === 'reports' || (typeof name === 'string' && name.startsWith('report:'))) openReportsModal(name);
      else if (name === 'new-song') openSongModal(null);
      else if (name === 'new-presentation') openPresentationModal(null);
      else if (name === 'new-theme') openThemeModal(null);
      else if (name === 'help') openHelpModal();
    });
    if (window.jly.onEditAction) {
      window.jly.onEditAction((action) => {
        if (action === 'cut') editCut();
        else if (action === 'copy') editCopy();
        else if (action === 'paste') editPaste();
        else if (action === 'delete') editDelete();
        else if (action === 'selectAll') editSelectAll();
      });
    }
    window.jly.onToast((t) => { if (t && t.message) toast(t.message, t.kind); else if (t && t.text) toast(t.text, t.type); });
    if (typeof window.jly.onListenStatus === 'function') {
      window.jly.onListenStatus((st) => updateListenUI(st));
    }
    if (typeof window.jly.onListenPopup === 'function') {
      window.jly.onListenPopup((popupState) => renderListenPopup(popupState));
    }
    if (typeof window.jly.onVideoSeek === 'function') {
      window.jly.onVideoSeek((payload) => {
        if (!payload) return;
        const prefix = payload.target === 'preview' ? 'preview' : 'live';
        seekVideoPanel(prefix, Number(payload.time), false);
      });
    }

    const boot = await window.jly.getBootstrap();
    if (!boot || !boot.ok) {
      toast((boot && boot.error) || 'Failed to initialize app', 'error');
      return;
    }

    appState.settings = boot.settings || {};
    appState.themes = boot.themes || [];
    appState.songs = boot.songs || [];
    appState.collections = boot.collections || [];
    appState.media = boot.media || [];
    appState.presentations = boot.presentations || [];
    appState.bibles = boot.bibles || [];
    appState.displays = boot.displays || [];
    appState.wsInfo = boot.wsInfo || {};
    appState.apiInfo = boot.apiInfo || {};
    appState.midiActions = boot.midiActions || [];

    initWebMidi();
    updateRemoteIndicator();

    if (appState.settings.panelLayout) appState.panelLayout = { ...appState.panelLayout, ...appState.settings.panelLayout };
    if (appState.settings.viewModes) appState.viewModes = { ...appState.viewModes, ...appState.settings.viewModes };
    applyLayout(appState.settings.layoutMode);
    applyPanelLayout();
    applyViewModes();
    applyAccentColor(appState.settings.accentColor);
    renderState(boot.state);
    renderCollectionsTree();
    renderSongs();
    renderBibles();
    renderMedia();
    renderPresentations();
    renderThemes();
    if (appState.songs[0]) appState.selectedSongId = appState.songs[0].id;
    renderSongs();
  }

  // --- Listen (Preacher Verse Detector; always confirm in non-modal popup) ---
  let listenState = { active: false, pausedReason: '', popup: { active: null, queue: [], pendingCount: 0 } };
  let listenCountdownTimer = null;

  function updateListenUI(st) {
    if (st) listenState = { ...listenState, ...st };
    const active = Boolean(listenState.active);
    const paused = Boolean(listenState.pausedReason && !active);
    const tb = $('btn-tb-listen');
    const tbDot = $('listen-tb-dot');
    const tbLbl = $('listen-tb-label');
    const scr = $('btn-scripture-listen');
    const scrDot = $('listen-scr-dot');
    const scrLbl = $('listen-scr-label');
    if (tb) {
      tb.classList.toggle('active', active);
      tb.classList.toggle('paused', paused);
      tb.setAttribute('aria-pressed', String(active));
    }
    if (tbDot) tbDot.setAttribute('fill', active ? '#22c55e' : paused ? '#f59e0b' : '#6b7280');
    if (tbLbl) tbLbl.textContent = active ? 'Listening' : paused ? 'Paused' : 'Listen';
    if (scr) {
      scr.classList.toggle('active', active);
      scr.setAttribute('aria-pressed', String(active));
    }
    if (scrDot) {
      scrDot.classList.toggle('active', active);
      scrDot.classList.toggle('paused', paused);
    }
    if (scrLbl) scrLbl.textContent = active ? 'Listen: ON' : paused ? 'Listen: PAUSED' : 'Listen: OFF';
  }

  async function toggleListen() {
    if (!window.jly.listenStart || !window.jly.listenStop) return;
    if (listenState.active) {
      const res = await window.jly.listenStop();
      updateListenUI(res);
      toast('Listen stopped');
    } else {
      const res = await window.jly.listenStart();
      if (!res || !res.ok) {
        updateListenUI(res && res.status ? res.status : { active: false });
        toast((res && res.error) || 'Listen engine unavailable. Check Settings > Listen.', 'error');
        return;
      }
      updateListenUI(res);
      toast('Listen ON — proposals will appear in popup for confirmation.');
    }
  }

  function renderListenPopup(popupState) {
    const el = $('listen-popup');
    if (!el) return;
    if (listenCountdownTimer) {
      clearInterval(listenCountdownTimer);
      listenCountdownTimer = null;
    }
    const item = popupState && popupState.active ? popupState.active : null;
    if (!item) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }
    const d = item.draft || {};
    const books = (appState.bibleBooks && appState.bibleBooks.length)
      ? appState.bibleBooks
      : [];
    const bookOpts = books.length
      ? books.map((b, i) => `<option value="${i}"${i === d.bookIndex ? ' selected' : ''}>${escapeHtml(b.name || b)}</option>`).join('')
      : `<option value="${Number(d.bookIndex) || 0}" selected>${escapeHtml(d.book || '')}</option>`;
    const bibleOpts = (appState.bibles || []).map((b) =>
      `<option value="${escapeHtml(b.id)}"${b.id === d.bibleId ? ' selected' : ''}>${escapeHtml(b.shortName || b.name || b.id)}</option>`
    ).join('');
    const altsHtml = (item.alternatives || []).length
      ? `<div class="listen-alts">${item.alternatives.map((a, idx) =>
        `<button type="button" class="listen-alt-btn" data-alt-idx="${idx}">${escapeHtml(a.reference || '')}</button>`
      ).join('')}</div>`
      : '';
    const remainSec = Math.max(0, Math.ceil(((item.expiresAtMs || Date.now()) - Date.now()) / 1000));

    el.innerHTML = `
      <div class="listen-popup-hdr">
        <span class="listen-popup-title">Heard Bible Verse</span>
        <div class="listen-popup-meta">
          <span class="listen-badge">${Math.min(popupState.pendingCount || 1, 3)}/3</span>
          <span id="lp-timer">${remainSec}s</span>
        </div>
      </div>
      <div class="listen-heard">“${escapeHtml(item.heard || '')}”</div>
      <div class="listen-fields">
        <select id="lp-book" aria-label="Book">${bookOpts}</select>
        <input id="lp-ch" type="number" min="1" value="${Number(d.chapter) || 1}" aria-label="Chapter" title="Chapter" />
        <input id="lp-vs" type="number" min="1" value="${Number(d.startVerse) || 1}" aria-label="Verse from" title="Verse from" />
        <input id="lp-ve" type="number" min="1" value="${d.endVerse === null ? '' : Number(d.endVerse) || Number(d.startVerse) || 1}" aria-label="Verse to" title="Verse to (blank = full chapter)" placeholder="all" />
      </div>
      <div class="listen-ver-row">
        <label for="lp-ver">Version</label>
        <select id="lp-ver">${bibleOpts}</select>
        <span class="muted" style="margin-left:auto;">${escapeHtml(d.reference || '')}</span>
      </div>
      <div class="listen-preview">${escapeHtml(d.previewText || '(Verse preview unavailable)')}</div>
      ${altsHtml}
      <div class="listen-actions">
        <button id="lp-btn-preview" type="button" class="primary">Send to Preview</button>
        <button id="lp-btn-live" type="button" class="btn-lp-live">Go Live</button>
        <button id="lp-btn-dismiss" type="button" class="btn-lp-dismiss">Dismiss</button>
      </div>
    `;
    el.classList.remove('hidden');

    const sendEdit = () => {
      const veRaw = el.querySelector('#lp-ve').value.trim();
      window.jly.listenPopupAction({
        action: 'edit',
        id: item.id,
        bibleId: el.querySelector('#lp-ver').value,
        patch: {
          bookIndex: Number(el.querySelector('#lp-book').value),
          chapter: Number(el.querySelector('#lp-ch').value),
          startVerse: Number(el.querySelector('#lp-vs').value),
          endVerse: veRaw === '' ? null : Number(veRaw),
          bibleId: el.querySelector('#lp-ver').value,
        },
      }).then((res) => { if (res && res.popup) renderListenPopup(res.popup); });
    };

    ['#lp-book', '#lp-ch', '#lp-vs', '#lp-ve', '#lp-ver'].forEach((sel) => {
      const node = el.querySelector(sel);
      if (node) node.addEventListener('change', sendEdit);
    });
    el.querySelectorAll('.listen-alt-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.jly.listenPopupAction({
          action: 'selectAlt',
          id: item.id,
          altIndex: Number(btn.dataset.altIdx),
          bibleId: d.bibleId,
        }).then((res) => { if (res && res.popup) renderListenPopup(res.popup); });
      });
    });
    el.querySelector('#lp-btn-preview').addEventListener('click', () => {
      window.jly.listenPopupAction({ action: 'confirmPreview', id: item.id })
        .then((res) => { if (res && res.popup) renderListenPopup(res.popup); });
    });
    el.querySelector('#lp-btn-live').addEventListener('click', () => {
      window.jly.listenPopupAction({ action: 'confirmLive', id: item.id })
        .then((res) => { if (res && res.popup) renderListenPopup(res.popup); });
    });
    el.querySelector('#lp-btn-dismiss').addEventListener('click', () => {
      window.jly.listenPopupAction({ action: 'dismiss', id: item.id })
        .then((res) => { if (res && res.popup) renderListenPopup(res.popup); });
    });
    el.onkeydown = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        window.jly.listenPopupAction({ action: 'dismiss', id: item.id })
          .then((res) => { if (res && res.popup) renderListenPopup(res.popup); });
      } else if (ev.key === 'Enter' && ev.target.tagName !== 'BUTTON') {
        ev.preventDefault();
        window.jly.listenPopupAction({ action: 'confirmPreview', id: item.id })
          .then((res) => { if (res && res.popup) renderListenPopup(res.popup); });
      }
    };

    listenCountdownTimer = setInterval(() => {
      const tEl = el.querySelector('#lp-timer');
      const r = Math.max(0, Math.ceil(((item.expiresAtMs || Date.now()) - Date.now()) / 1000));
      if (tEl) tEl.textContent = `${r}s`;
      if (r <= 0) {
        clearInterval(listenCountdownTimer);
        listenCountdownTimer = null;
        window.jly.listenPopupAction({ action: 'dismiss', id: item.id })
          .then((res) => { if (res && res.popup) renderListenPopup(res.popup); });
      }
    }, 1000);
  }

  function showShareBanner(id, html, onAction) {
    let wrap = document.getElementById('share-banners');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'share-banners';
      wrap.className = 'share-banners';
      document.body.appendChild(wrap);
    }
    const old = wrap.querySelector(`[data-banner-id="${id}"]`);
    if (old) old.remove();
    const el = document.createElement('div');
    el.className = 'share-banner';
    el.dataset.bannerId = id;
    el.innerHTML = html;
    el.querySelectorAll('button[data-act]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await onAction(btn.dataset.act);
        el.remove();
      });
    });
    wrap.appendChild(el);
  }

  if (window.jly.onSharePrompt) {
    window.jly.onSharePrompt((p) => {
      if (!p || !p.id) return;
      showShareBanner(
        `prompt-${p.id}`,
        `<div class="share-banner-msg">${escapeHtml(p.message || `Presentation done. Expire the link for ${p.label} now?`)}</div>
         <div class="share-banner-btns">
           <button type="button" data-act="expire" class="danger">Expire now</button>
           <button type="button" data-act="keep">Keep active</button>
           <button type="button" data-act="later">Ask me later</button>
         </div>`,
        (act) => window.jly.shareRespondPostPrompt({ id: p.id, choice: act })
      );
    });
  }

  if (window.jly.onShareRequest) {
    window.jly.onShareRequest((r) => {
      if (!r || !r.id) return;
      showShareBanner(
        `req-${r.id}`,
        `<div class="share-banner-msg"><strong>${escapeHtml(r.label)}</strong> is asking for slide control.</div>
         <div class="share-banner-btns">
           <button type="button" data-act="approve" class="primary">Approve</button>
           <button type="button" data-act="deny">Deny</button>
         </div>`,
        (act) => window.jly.shareRespondRequest({ id: r.id, approved: act === 'approve' })
      );
    });
  }

  // ESC takes back control from any handed-over presenter share link.
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (!window.jly.shareList || !window.jly.shareHandover) return;
    window.jly.shareList().then((shares) => {
      const active = (shares || []).filter((sh) => sh.handoverActive && !sh.revokedAt);
      active.forEach((sh) => {
        window.jly.shareHandover({ id: sh.id, active: false });
      });
      if (active.length > 0) toast('Took back presenter control');
    }).catch(() => {});
  });

  init();
})();
