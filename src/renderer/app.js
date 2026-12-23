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
    previewViewMode: 'auto', // 'auto' | 'list' | 'grid'
    liveViewMode: 'auto',
    media: [],
    mediaFilter: 'all',
    selectedMediaId: '',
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

  function applyMode(mode) {
    document.body.classList.toggle('light', mode === 'light');
  }

  function applyLayout(layoutMode) {
    const valid = ['split', 'combined', 'live-resource'];
    document.body.setAttribute('data-layout', valid.includes(layoutMode) ? layoutMode : 'split');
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
    const dd = $('schedule-gear-menu');
    if (dd) dd.classList.add('hidden');
    const pop = $('alerts-popover');
    if (pop) pop.classList.add('hidden');
    const cm = $('context-menu');
    if (cm) cm.classList.add('hidden');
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

  // --- Schedule Rendering ---
  function renderSchedule(st) {
    const list = $('schedule-list');
    const empty = $('schedule-empty');
    const hdrLabel = $('schedule-header-label');
    if (hdrLabel) hdrLabel.textContent = st.schedule.title ? `Schedule — ${st.schedule.title}` : 'Schedule';

    const items = st.schedule.items || [];
    for (const i of Array.from(appState.selectedScheduleIndices)) {
      if (i < 0 || i >= items.length) appState.selectedScheduleIndices.delete(i);
    }
    empty.style.display = items.length === 0 ? 'block' : 'none';
    list.innerHTML = '';

    items.forEach((item, idx) => {
      const li = document.createElement('li');
      li.className = 'schedule-item';
      if (idx === st.previewItemIndex) li.classList.add('is-preview');
      if (idx === st.liveItemIndex) li.classList.add('is-live');
      if (appState.selectedScheduleIndices.has(idx)) li.classList.add('is-selected');
      li.draggable = true;

      li.innerHTML = `
        <span class="sched-type-dot ${escapeHtml(item.type)}" title="${escapeHtml(item.type)}"></span>
        <div style="min-width:0;">
          <div class="schedule-item-title">${escapeHtml(item.title)}</div>
          <div class="schedule-item-meta">${escapeHtml(item.type)} · ${(item.slides || []).length} slide${(item.slides || []).length === 1 ? '' : 's'}</div>
        </div>
        <span class="muted" style="font-size:10px;">${idx === st.liveItemIndex ? 'LIVE' : ''}</span>
      `;

      li.addEventListener('click', (e) => {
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

      li.addEventListener('dblclick', () => window.jly.goLive(idx, 0));

      li.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        appState.selectedScheduleIndices.clear();
        appState.selectedScheduleIndices.add(idx);
        renderSchedule(appState.state);
        showContextMenu(e.clientX, e.clientY, [
          { label: 'Preview', onClick: () => window.jly.selectPreviewItem(idx, 0) },
          { label: 'Go Live', onClick: () => window.jly.goLive(idx, 0) },
          { sep: true },
          { label: 'Move Up', disabled: idx === 0, onClick: () => window.jly.moveScheduleItem(idx, idx - 1) },
          { label: 'Move Down', disabled: idx >= items.length - 1, onClick: () => window.jly.moveScheduleItem(idx, idx + 1) },
          { sep: true },
          { label: 'Cut', onClick: editCut },
          { label: 'Copy', onClick: editCopy },
          { label: 'Delete', onClick: () => window.jly.removeScheduleItem(idx) },
        ]);
      });

      li.addEventListener('dragstart', () => {
        appState.dragIndex = idx;
        appState.dragPayload = null;
      });
      li.addEventListener('dragover', (e) => {
        e.preventDefault();
        li.classList.add('drag-over');
      });
      li.addEventListener('dragleave', () => li.classList.remove('drag-over'));
      li.addEventListener('drop', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        li.classList.remove('drag-over');
        if (appState.dragPayload) {
          await addDraggedItemToSchedule(appState.dragPayload);
          appState.dragPayload = null;
        } else if (appState.dragIndex >= 0 && appState.dragIndex !== idx) {
          window.jly.moveScheduleItem(appState.dragIndex, idx);
        }
        appState.dragIndex = -1;
      });

      list.appendChild(li);
    });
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

    const useGrid = viewMode === 'grid' || (viewMode === 'auto' && item.type === 'presentation');
    container.className = useGrid ? 'slide-rows grid-mode' : 'slide-rows';

    if (useGrid) {
      item.slides.forEach((slide, idx) => {
        const card = document.createElement('div');
        card.className = `pres-slide-card${idx === activeIndex ? ` ${activeClass}` : ''}`;
        const label = slide.label || `Slide ${idx + 1}`;
        const dur = Number(slide.durationSec) > 0 ? formatBadgeTime(slide.durationSec) : '00:05';
        const thumbInner = slide.mediaUrl && slide.mediaType === 'image'
          ? `<img src="${escapeHtml(slide.mediaUrl)}" alt="" />`
          : `<div class="pres-slide-thumb-text">${escapeHtml(slide.text || label)}</div>`;
        card.innerHTML = `
          <div class="pres-slide-card-num">${idx + 1}</div>
          <div class="pres-slide-card-body">
            <div class="pres-slide-thumb" style="${slide.bgColor ? `background:${escapeHtml(slide.bgColor)};` : ''}">
              ${thumbInner}
              ${item.type === 'presentation' ? `<span class="pres-slide-badge">${dur}</span>` : ''}
            </div>
            <div class="pres-slide-caption">${escapeHtml(label)}</div>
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
      btn.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(col.name)}</span><span class="tree-del" data-del-col="${escapeHtml(col.id)}" title="Delete collection">✕</span>`;
      btn.addEventListener('click', (e) => {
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
    const filtered = appState.media.filter((m) => {
      if (appState.mediaFilter !== 'all' && m.mediaType !== appState.mediaFilter) return false;
      if (q && !String(m.name || '').toLowerCase().includes(q)) return false;
      return true;
    });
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
      const thumbInner = m.mediaType === 'image'
        ? `<img src="${escapeHtml(m.url)}" alt="" />`
        : m.mediaType === 'audio'
          ? `<div style="font-size:18px;color:#93c5fd;">♪</div>`
          : `<div style="font-size:11px;color:#e5e7eb;">▶ VIDEO</div>`;
      card.innerHTML = `
        <div class="ew-card-thumb">${thumbInner}<span class="ew-card-sub-badge">${escapeHtml(m.mediaType)}</span></div>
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
  function openModal(title, bodyEl, footerButtons) {
    $('modal-title').textContent = title;
    const body = $('modal-body');
    body.innerHTML = '';
    body.appendChild(bodyEl);
    const footer = $('modal-footer');
    footer.innerHTML = '';
    footerButtons.forEach((btn) => {
      const el = document.createElement('button');
      el.textContent = btn.label;
      if (btn.className) el.className = btn.className;
      el.addEventListener('click', btn.onClick);
      footer.appendChild(el);
    });
    $('modal-backdrop').classList.remove('hidden');
  }

  function closeModal() {
    $('modal-backdrop').classList.add('hidden');
  }

  function openSongModal(song = null) {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';
    wrap.innerHTML = `
      <div class="field-row">
        <div class="field"><label>Title</label><input id="m-song-title" type="text" value="${escapeHtml(song ? song.title : '')}" /></div>
        <div class="field"><label>Author</label><input id="m-song-author" type="text" value="${escapeHtml(song ? song.author : '')}" /></div>
        <div class="field"><label>Copyright</label><input id="m-song-copyright" type="text" value="${escapeHtml(song ? (song.copyright || '') : '')}" placeholder="e.g. Public Domain" /></div>
      </div>
      <div class="field">
        <label>Lyrics (separate slides with a blank line; Verse 1 / Chorus / Koro labels supported)</label>
        <textarea id="m-song-lyrics" rows="12" style="resize:vertical;">${escapeHtml(song ? song.lyrics : '')}</textarea>
      </div>
    `;
    openModal(song ? 'Edit Song' : 'New Song', wrap, [
      { label: 'Cancel', onClick: closeModal },
      {
        label: 'Save Song',
        className: 'primary',
        onClick: async () => {
          const res = await window.jly.saveSong({
            id: song ? song.id : '',
            title: $('m-song-title').value,
            author: $('m-song-author').value,
            copyright: $('m-song-copyright').value,
            lyrics: $('m-song-lyrics').value,
          });
          if (res && res.ok === false) { toast(res.error, 'error'); return; }
          closeModal();
          await refreshSongs();
          toast('Song saved');
        },
      },
    ]);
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

  function openThemeModal(theme = null) {
    let bgImage = theme ? theme.bgImage || '' : '';
    let bgVideo = theme ? theme.bgVideo || '' : '';
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '9px';
    wrap.innerHTML = `
      <div class="field-row">
        <div class="field"><label>Name</label><input id="m-th-name" type="text" value="${escapeHtml(theme ? theme.name : '')}" /></div>
        <div class="field"><label>Category</label>
          <select id="m-th-cat">
            <option value="all"${!theme || !theme.category || theme.category === 'all' ? ' selected' : ''}>All Types</option>
            <option value="song"${theme && theme.category === 'song' ? ' selected' : ''}>Song</option>
            <option value="scripture"${theme && theme.category === 'scripture' ? ' selected' : ''}>Scripture</option>
            <option value="presentation"${theme && theme.category === 'presentation' ? ' selected' : ''}>Presentation</option>
          </select>
        </div>
      </div>
      <div class="field-row">
        <div class="field"><label>Background Color</label><input id="m-th-bg" type="color" value="${escapeHtml(theme ? theme.bgColor : '#0b1020')}" /></div>
        <div class="field"><label>Font Color</label><input id="m-th-fg" type="color" value="${escapeHtml(theme ? theme.fontColor : '#ffffff')}" /></div>
        <div class="field"><label>Font Size (px)</label><input id="m-th-size" type="number" min="16" max="140" value="${theme ? theme.fontSize : 54}" /></div>
        <div class="field"><label>Padding (px)</label><input id="m-th-pad" type="number" min="0" max="160" value="${theme && Number.isFinite(Number(theme.padding)) ? theme.padding : 40}" /></div>
      </div>
      <div class="field"><label>CSS Gradient (optional, e.g. linear-gradient(135deg, #0f172a, #1d4ed8))</label><input id="m-th-grad" type="text" value="${escapeHtml(theme ? (theme.bgGradient || '') : '')}" placeholder="linear-gradient(135deg, #1e293b 0%, #3b82f6 100%)" /></div>
      <div class="field-row">
        <div class="field"><label>Font Family</label><input id="m-th-font" type="text" value="${escapeHtml(theme ? theme.fontFamily : 'Segoe UI, Inter, Arial, sans-serif')}" /></div>
        <div class="field"><label>Horizontal Align</label>
          <select id="m-th-align">
            <option value="left"${theme && theme.align === 'left' ? ' selected' : ''}>Left</option>
            <option value="center"${!theme || theme.align === 'center' ? ' selected' : ''}>Center</option>
            <option value="right"${theme && theme.align === 'right' ? ' selected' : ''}>Right</option>
          </select>
        </div>
        <div class="field"><label>Vertical Position</label>
          <select id="m-th-valign">
            <option value="top"${theme && theme.verticalAlign === 'top' ? ' selected' : ''}>Top</option>
            <option value="middle"${!theme || !theme.verticalAlign || theme.verticalAlign === 'middle' ? ' selected' : ''}>Middle</option>
            <option value="bottom"${theme && theme.verticalAlign === 'bottom' ? ' selected' : ''}>Bottom</option>
          </select>
        </div>
      </div>
      <div class="toolbar-row">
        <label style="display:flex;align-items:center;gap:5px;"><input id="m-th-shadow" type="checkbox"${!theme || theme.textShadow ? ' checked' : ''} /> Text shadow</label>
        <button id="m-th-pickbg" class="small" type="button">Pick Image...</button>
        <button id="m-th-pickvid" class="small" type="button">Pick Video...</button>
        <button id="m-th-clearbg" class="small" type="button">Clear Media</button>
        <span id="m-th-bgname" class="muted">${bgImage ? escapeHtml(bgImage.split(/[\\/]/).pop()) : bgVideo ? escapeHtml(bgVideo.split(/[\\/]/).pop()) : 'No media'}</span>
      </div>
    `;
    wrap.querySelector('#m-th-pickbg').addEventListener('click', async () => {
      const res = await window.jly.pickBackgroundImage();
      if (res && res.ok) { bgImage = res.filePath; bgVideo = ''; wrap.querySelector('#m-th-bgname').textContent = bgImage.split(/[\\/]/).pop(); }
    });
    wrap.querySelector('#m-th-pickvid').addEventListener('click', async () => {
      if (!window.jly.pickBackgroundVideo) return;
      const res = await window.jly.pickBackgroundVideo();
      if (res && res.ok) { bgVideo = res.filePath; bgImage = ''; wrap.querySelector('#m-th-bgname').textContent = bgVideo.split(/[\\/]/).pop(); }
    });
    wrap.querySelector('#m-th-clearbg').addEventListener('click', () => {
      bgImage = ''; bgVideo = ''; wrap.querySelector('#m-th-bgname').textContent = 'No media';
    });

    openModal(theme && theme.id ? 'Edit Theme' : 'New Theme', wrap, [
      { label: 'Cancel', onClick: closeModal },
      {
        label: 'Save Theme',
        className: 'primary',
        onClick: async () => {
          const res = await window.jly.saveTheme({
            id: theme ? theme.id : '',
            name: $('m-th-name').value,
            category: $('m-th-cat').value,
            bgColor: $('m-th-bg').value,
            bgGradient: $('m-th-grad').value,
            bgImage,
            bgVideo,
            fontFamily: $('m-th-font').value,
            fontSize: Number($('m-th-size').value),
            fontColor: $('m-th-fg').value,
            textShadow: $('m-th-shadow').checked,
            align: $('m-th-align').value,
            verticalAlign: $('m-th-valign').value,
            padding: Number($('m-th-pad').value),
          });
          if (res && res.ok === false) { toast(res.error, 'error'); return; }
          closeModal();
          toast('Theme saved');
        },
      },
    ]);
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

  function openReportsModal() {
    const items = (appState.state && appState.state.schedule && appState.state.schedule.items) || [];
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div class="muted">Schedule summary (${items.length} items). Full CCLI online reporting is not built in offline mode.</div>
      <div style="max-height:260px;overflow-y:auto;border:1px solid var(--border);border-radius:4px;padding:8px;background:#222;">
        ${items.length === 0 ? '<div class="muted">Schedule is empty.</div>' : items.map((it, i) => `<div>${i + 1}. <strong>${escapeHtml(it.title)}</strong> <span class="muted">(${escapeHtml(it.type)}, ${(it.slides || []).length} slides)</span></div>`).join('')}
      </div>`;
    openModal('Reports and Printing', wrap, [
      { label: 'Close', onClick: closeModal },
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

  // --- Tabbed Settings Modal ---
  async function openSettingsModal() {
    const s = appState.settings || {};
    const displays = (await window.jly.getDisplays()) || appState.displays || [];
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div class="modal-tabs">
        <button class="modal-tab-btn active" data-mt="general">General</button>
        <button class="modal-tab-btn" data-mt="displays">Displays</button>
        <button class="modal-tab-btn" data-mt="live">Live &amp; Output</button>
        <button class="modal-tab-btn" data-mt="remote">Remote / API</button>
        <button class="modal-tab-btn" data-mt="ai">AI</button>
      </div>
      <div class="modal-tab-pane active" data-mp="general">
        <div class="field-row">
          <div class="field"><label>Theme Mode</label><select id="m-set-mode"><option value="dark"${s.themeMode !== 'light' ? ' selected' : ''}>Dark</option><option value="light"${s.themeMode === 'light' ? ' selected' : ''}>Light</option></select></div>
          <div class="field"><label>Layout Mode</label><select id="m-set-layout"><option value="split"${!s.layoutMode || s.layoutMode === 'split' ? ' selected' : ''}>Preview and Live</option><option value="combined"${s.layoutMode === 'combined' ? ' selected' : ''}>Preview and Live Combined</option><option value="live-resource"${s.layoutMode === 'live-resource' ? ' selected' : ''}>Live with Resource Preview</option></select></div>
          <div class="field"><label>Interface Color</label><input id="m-set-accent" type="color" value="${escapeHtml(s.accentColor || '#3f76c7')}" /></div>
        </div>
      </div>
      <div class="modal-tab-pane" data-mp="displays">
        <div class="field"><label>Output Display</label><select id="m-set-display">${displays.map((d) => `<option value="${escapeHtml(d.id)}"${s.outputDisplayId === d.id || (s.outputDisplayId === null && d.isPrimary) ? ' selected' : ''}>${escapeHtml(d.label)}</option>`).join('')}</select></div>
      </div>
      <div class="modal-tab-pane" data-mp="live">
        <div class="toolbar-row">
          <button id="m-set-logo" type="button" class="small">Set Logo Image...</button>
          <button id="m-set-export" type="button" class="small">Export Standalone Schedule...</button>
          <span class="muted">${s.logoPath ? escapeHtml(s.logoPath.split(/[\\/]/).pop()) : 'Default text logo'}</span>
        </div>
      </div>
      <div class="modal-tab-pane" data-mp="remote">
        <div class="toolbar-row">
          <button id="m-open-ws" type="button" class="small">Open Remote Control (WebSocket)...</button>
          <button id="m-open-api" type="button" class="small">Open Local REST API &amp; Tokens...</button>
          <button id="m-open-midi" type="button" class="small">Open MIDI Map...</button>
        </div>
      </div>
      <div class="modal-tab-pane" data-mp="ai">
        <div class="ai-status-line"><span id="ai-status-badge" class="badge">Not connected</span><span id="ai-status-detail" class="muted"></span></div>
        <div class="field-row">
          <div class="field"><label>Region</label><input id="ai-region" type="text" value="us-central1" /></div>
          <div class="field"><label>Model</label><input id="ai-model" type="text" value="gemini-2.5-flash" /></div>
        </div>
        <div id="ai-dropzone" class="ai-dropzone">Click <strong>Choose JSON</strong> to select your service-account <code>.json</code> securely</div>
        <div class="toolbar-row">
          <button id="ai-choose-btn" type="button" class="small">Choose JSON</button>
          <button id="ai-test-btn" type="button" class="small">Test</button>
          <button id="ai-disconnect-btn" type="button" class="small">Disconnect</button>
        </div>
      </div>
    `;

    wrap.querySelectorAll('.modal-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = btn.dataset.mt;
        wrap.querySelectorAll('.modal-tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        wrap.querySelectorAll('.modal-tab-pane').forEach((p) => p.classList.toggle('active', p.dataset.mp === t));
      });
    });

    wrap.querySelector('#m-set-logo').addEventListener('click', async () => { const r = await window.jly.pickLogo(); if (r && r.ok) toast('Logo updated'); });
    wrap.querySelector('#m-set-export').addEventListener('click', async () => { const r = await window.jly.exportStandaloneSchedule(); if (r && r.ok) toast(`Exported (${r.embeddedCount} embedded)`); });
    wrap.querySelector('#m-open-ws').addEventListener('click', openWsModal);
    wrap.querySelector('#m-open-api').addEventListener('click', openApiModal);
    wrap.querySelector('#m-open-midi').addEventListener('click', openMidiModal);

    const refreshAiStatusUi = async () => {
      if (!window.jly.aiStatus) return;
      const st = await window.jly.aiStatus();
      const badge = wrap.querySelector('#ai-status-badge');
      const detail = wrap.querySelector('#ai-status-detail');
      if (st && st.connected) {
        badge.textContent = `Connected: ${st.project_id}`;
        badge.classList.add('live');
        detail.textContent = `${st.region} · ${st.model}`;
      } else {
        badge.textContent = 'Not connected';
        badge.classList.remove('live');
        detail.textContent = '';
      }
    };
    const connectViaDialog = async () => {
      if (!window.jly.aiConnect) return;
      const res = await window.jly.aiConnect({ choose: true, region: wrap.querySelector('#ai-region').value.trim() || 'us-central1', model: wrap.querySelector('#ai-model').value.trim() || 'gemini-2.5-flash' });
      if (res && res.ok) toast(`AI connected: ${res.project_id}`);
      else if (res && !res.canceled) toast(res.error || 'AI connect failed', 'error');
      await refreshAiStatusUi();
    };
    wrap.querySelector('#ai-choose-btn').addEventListener('click', connectViaDialog);
    wrap.querySelector('#ai-dropzone').addEventListener('click', connectViaDialog);
    wrap.querySelector('#ai-test-btn').addEventListener('click', async () => { const r = await window.jly.aiTest(); toast(r && r.ok ? `AI OK (${r.project_id})` : ((r && r.error) || 'Failed'), r && r.ok ? 'info' : 'error'); });
    wrap.querySelector('#ai-disconnect-btn').addEventListener('click', async () => { await window.jly.aiDisconnect(); await refreshAiStatusUi(); toast('AI disconnected'); });
    refreshAiStatusUi();

    openModal('Settings', wrap, [
      { label: 'Cancel', onClick: closeModal },
      {
        label: 'Save',
        className: 'primary',
        onClick: async () => {
          await window.jly.updateSettings({
            themeMode: wrap.querySelector('#m-set-mode').value,
            layoutMode: wrap.querySelector('#m-set-layout').value,
            accentColor: wrap.querySelector('#m-set-accent').value,
          });
          const displayId = Number(wrap.querySelector('#m-set-display').value);
          if (Number.isFinite(displayId)) await window.jly.setOutputDisplay(displayId);
          closeModal();
          toast('Settings saved');
        },
      },
    ]);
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
        && !e.target.closest('#context-menu')) {
        closeMenus();
      }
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

    // Schedule gear menu & dropzone
    $('btn-sched-gear').addEventListener('click', (e) => {
      e.stopPropagation();
      const dd = $('schedule-gear-menu');
      const wasHidden = dd.classList.contains('hidden');
      closeMenus();
      if (wasHidden) dd.classList.remove('hidden');
    });
    $('schedule-gear-menu').addEventListener('click', (e) => {
      const act = e.target.getAttribute('data-sm');
      if (!act) return;
      closeMenus();
      if (act === 'rename') openRenameScheduleModal();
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

    // View mode toggles
    $('btn-preview-view').addEventListener('click', () => {
      appState.previewViewMode = appState.previewViewMode === 'grid' ? 'list' : 'grid';
      if (appState.state) renderState(appState.state);
    });
    $('btn-live-view').addEventListener('click', () => {
      appState.liveViewMode = appState.liveViewMode === 'grid' ? 'list' : 'grid';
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
      applyMode(appState.settings.themeMode);
      applyLayout(appState.settings.layoutMode);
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
      else if (name === 'reports') openReportsModal();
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
    window.jly.onToast((t) => { if (t && t.message) toast(t.message, t.kind); });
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

    applyMode(appState.settings.themeMode);
    applyLayout(appState.settings.layoutMode);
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

  init();
})();
