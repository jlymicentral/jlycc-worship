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
    songSort: { key: 'title', dir: 'asc' },
    selectedScheduleIndices: new Set(),
    scheduleClipboard: [],
    media: [],
    presentations: [],
    bibles: [],
    displays: [],
    wsInfo: { running: false, port: 8780, ips: [], code: '' },
    lastScripture: null,
    dragIndex: -1,
  };

  let toastTimer = null;

  function toast(message, kind = 'info') {
    const el = $('toast');
    el.textContent = message;
    el.className = `toast${kind === 'error' ? ' error' : ''}`;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 3200);
  }

  function applyMode(mode) {
    const isLight = mode === 'light';
    document.body.classList.toggle('light', isLight);
    const btn = $('btn-mode-toggle');
    if (btn) btn.textContent = isLight ? 'Dark' : 'Light';
  }

  function applyLayout(layoutMode) {
    const valid = ['split', 'combined', 'live-resource'];
    const mode = valid.includes(layoutMode) ? layoutMode : 'split';
    document.body.setAttribute('data-layout', mode);
  }

  function applyAccentColor(hex) {
    if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) {
      document.documentElement.style.setProperty('--accent', hex);
    }
  }

  function sectionColorClass(label) {
    const l = String(label || '').toLowerCase();
    if (/pre[\s-]*chorus/.test(l)) return 'sec-prechorus';
    if (/chorus|koro|refrain/.test(l)) return 'sec-chorus';
    if (/verse|talata|\bv\s*\d/.test(l)) return 'sec-verse';
    if (/bridge|tulay/.test(l)) return 'sec-bridge';
    if (/intro/.test(l)) return 'sec-intro';
    if (/outro|ending|tag|coda/.test(l)) return 'sec-outro';
    return '';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function applyStageTheme(stageEl, textEl, theme) {
    if (!theme) {
      stageEl.style.backgroundColor = '#0b1020';
      stageEl.style.backgroundImage = 'none';
      textEl.style.color = '#ffffff';
      textEl.style.textAlign = 'center';
      textEl.style.textShadow = '0 2px 8px rgba(0,0,0,0.8)';
      return;
    }
    stageEl.style.backgroundColor = theme.bgColor || '#0b1020';
    stageEl.style.backgroundImage = theme.bgImageUrl ? `url("${theme.bgImageUrl}")` : 'none';
    textEl.style.color = theme.fontColor || '#ffffff';
    textEl.style.fontFamily = theme.fontFamily || 'inherit';
    textEl.style.textAlign = theme.align || 'center';
    textEl.style.textShadow = theme.textShadow ? '0 2px 10px rgba(0,0,0,0.85)' : 'none';
    textEl.style.fontSize = `${Math.max(5, Math.min(8, Math.round((theme.fontSize || 54) * 0.11)))}px`;
  }

  function renderStage(prefix, slide, theme, flags = {}) {
    const stageEl = $(`${prefix}-stage`);
    const textEl = $(`${prefix}-text`);
    const imgEl = $(`${prefix}-img`);
    const vidEl = $(`${prefix}-video`);
    const flagEl = prefix === 'live' ? $('live-flag') : null;

    applyStageTheme(stageEl, textEl, theme);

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

  function renderSchedule(st) {
    const list = $('schedule-list');
    const empty = $('schedule-empty');
    $('schedule-title').value = st.schedule.title || 'Sunday Service';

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
        <input type="checkbox" class="sched-chk" ${appState.selectedScheduleIndices.has(idx) ? 'checked' : ''} title="Select item" />
        <div style="min-width:0;">
          <div class="schedule-item-title">${escapeHtml(item.title)}</div>
          <div class="schedule-item-meta">${escapeHtml(item.type)}${item.slides ? ` · ${item.slides.length} slide${item.slides.length === 1 ? '' : 's'}` : ''}</div>
        </div>
        <div class="schedule-item-actions">
          <button class="small" data-act="up" title="Move up">↑</button>
          <button class="small" data-act="down" title="Move down">↓</button>
          <button class="small" data-act="rm" title="Remove">✕</button>
        </div>
      `;

      const chk = li.querySelector('.sched-chk');
      chk.addEventListener('click', (e) => {
        e.stopPropagation();
        if (chk.checked) appState.selectedScheduleIndices.add(idx);
        else appState.selectedScheduleIndices.delete(idx);
        li.classList.toggle('is-selected', chk.checked);
      });

      li.addEventListener('click', (e) => {
        const act = e.target.getAttribute('data-act');
        if (act === 'up') {
          e.stopPropagation();
          if (idx > 0) window.jly.moveScheduleItem(idx, idx - 1);
          return;
        }
        if (act === 'down') {
          e.stopPropagation();
          if (idx < items.length - 1) window.jly.moveScheduleItem(idx, idx + 1);
          return;
        }
        if (act === 'rm') {
          e.stopPropagation();
          window.jly.removeScheduleItem(idx);
          return;
        }
        if (e.ctrlKey || e.metaKey) {
          if (appState.selectedScheduleIndices.has(idx)) appState.selectedScheduleIndices.delete(idx);
          else appState.selectedScheduleIndices.add(idx);
          renderSchedule(appState.state);
          return;
        }
        appState.selectedScheduleIndices.clear();
        appState.selectedScheduleIndices.add(idx);
        window.jly.selectPreviewItem(idx, 0);
      });

      li.addEventListener('dblclick', () => {
        window.jly.goLive(idx, 0);
      });

      li.addEventListener('dragstart', () => {
        appState.dragIndex = idx;
      });
      li.addEventListener('dragover', (e) => {
        e.preventDefault();
        li.classList.add('drag-over');
      });
      li.addEventListener('dragleave', () => {
        li.classList.remove('drag-over');
      });
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        li.classList.remove('drag-over');
        if (appState.dragIndex >= 0 && appState.dragIndex !== idx) {
          window.jly.moveScheduleItem(appState.dragIndex, idx);
        }
        appState.dragIndex = -1;
      });

      list.appendChild(li);
    });
  }

  function renderSlides(containerId, item, activeIndex, activeClass, onClick, onDblClick) {
    const container = $(containerId);
    container.innerHTML = '';
    if (!item || !Array.isArray(item.slides) || item.slides.length === 0) {
      container.innerHTML = '<div class="empty-state">No slides.</div>';
      return;
    }
    item.slides.forEach((slide, idx) => {
      const row = document.createElement('div');
      row.className = `slide-row${idx === activeIndex ? ` ${activeClass}` : ''}`;
      const label = slide.label || `Slide ${idx + 1}`;
      const secCls = sectionColorClass(label);
      const body = slide.text || (slide.mediaType ? `[${slide.mediaType.toUpperCase()}]` : '');
      row.innerHTML = `
        <div class="slide-row-num">${idx + 1}</div>
        <div class="slide-row-content">
          <div class="slide-row-label ${secCls}">${escapeHtml(label)}</div>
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
    appState.state = st;

    renderSchedule(st);

    // Preview
    const prevCount = st.previewItem && Array.isArray(st.previewItem.slides) ? st.previewItem.slides.length : 0;
    const prevTitle = st.previewItem ? st.previewItem.title : 'None selected';
    $('preview-header-title').textContent = st.previewItem ? `Preview - ${st.previewItem.title}` : 'Preview';
    $('preview-item-title').textContent = prevTitle;
    $('preview-counter').textContent = prevCount > 0 ? `Slide ${st.previewSlideIndex + 1} of ${prevCount}` : 'Slide 0 of 0';
    renderStage('preview', st.previewSlide, st.activeTheme, {});
    renderSlides(
      'preview-slides',
      st.previewItem,
      st.previewSlideIndex,
      'active-preview',
      (idx) => window.jly.selectPreviewSlide(idx),
      (idx) => window.jly.goLive(st.previewItemIndex, idx)
    );

    // Live
    const liveCount = st.liveItem && Array.isArray(st.liveItem.slides) ? st.liveItem.slides.length : 0;
    const liveTitle = st.liveItem ? st.liveItem.title : 'Standby';
    const badge = $('live-status');
    const isOnAir = st.liveItemIndex >= 0 || st.logo || st.black || st.clear;
    badge.textContent = st.black ? 'BLACK' : st.logo ? 'LOGO' : st.clear ? 'CLEAR' : isOnAir ? 'LIVE' : 'Standby';
    badge.className = `badge${isOnAir ? ' live' : ''}`;
    $('live-header-title').textContent = st.liveItem ? `Live - ${st.liveItem.title}` : 'Live';
    $('live-item-title').textContent = liveTitle;
    $('live-counter').textContent = liveCount > 0 ? `Slide ${st.liveSlideIndex + 1} of ${liveCount}` : 'Slide 0 of 0';

    renderStage('live', st.liveSlide, st.activeTheme, {
      black: st.black,
      logo: st.logo,
      clear: st.clear,
    });
    renderSlides(
      'live-slides',
      st.liveItem,
      st.liveSlideIndex,
      'active-live',
      (idx) => window.jly.setLiveSlide(idx)
    );

    $('btn-logo').classList.toggle('active-flag', Boolean(st.logo));
    $('btn-clear').classList.toggle('active-flag', Boolean(st.clear));
    $('btn-black').classList.toggle('active-flag', Boolean(st.black));
    const backBtn = $('btn-go-back');
    if (backBtn) backBtn.disabled = !st.canGoBack;
  }

  // --- Resource Tabs ---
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
    pdBtn.dataset.collection = 'sys-public-domain';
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
      usrBox.innerHTML = '<div class="muted" style="padding:3px 16px;font-size:11px;">No collections</div>';
      return;
    }
    userCols.forEach((col) => {
      const btn = document.createElement('button');
      btn.className = `tree-item${appState.activeCollectionId === col.id ? ' active' : ''}`;
      btn.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(col.name)}</span><span class="tree-del" data-del-col="${escapeHtml(col.id)}" title="Delete collection">✕</span>`;
      btn.addEventListener('click', (e) => {
        if (e.target.getAttribute('data-del-col')) {
          e.stopPropagation();
          if (window.jly.deleteCollection) {
            window.jly.deleteCollection(col.id).then(async () => {
              if (appState.activeCollectionId === col.id) appState.activeCollectionId = 'all';
              await refreshCollections();
              renderSongs();
            });
          }
          return;
        }
        appState.activeCollectionId = col.id;
        renderCollectionsTree();
        renderSongs();
      });
      usrBox.appendChild(btn);
    });
  }

  function renderSongs() {
    const tbody = $('songs-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';
    const list = getFilteredSortedSongs();

    // Update sort indicators
    document.querySelectorAll('.songs-table thead th.sortable').forEach((th) => {
      const ind = th.querySelector('.sort-ind');
      if (!ind) return;
      if (th.dataset.sort === appState.songSort.key) {
        ind.textContent = appState.songSort.dir === 'asc' ? '▲' : '▼';
      } else {
        ind.textContent = '';
      }
    });

    const countEl = $('songs-count');
    if (countEl) countEl.textContent = `${list.length} song${list.length === 1 ? '' : 's'}`;
    const colLabelEl = $('songs-collection-label');
    if (colLabelEl) {
      if (appState.activeCollectionId === 'all') colLabelEl.textContent = 'All Songs';
      else if (appState.activeCollectionId === 'sys-public-domain') colLabelEl.textContent = 'Public Domain';
      else {
        const col = appState.collections.find((c) => c.id === appState.activeCollectionId);
        colLabelEl.textContent = col ? col.name : 'Collection';
      }
    }

    if (list.length === 0) {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td colspan="4" class="empty-state">No songs found.</td>';
      tbody.appendChild(tr);
      return;
    }

    list.forEach((song) => {
      const tr = document.createElement('tr');
      const copyrightText = song.copyright || (/public domain/i.test(song.author || '') ? 'Public Domain' : '');
      tr.innerHTML = `
        <td title="${escapeHtml(song.title)}">${escapeHtml(song.title)}</td>
        <td title="${escapeHtml(song.author || '')}">${escapeHtml(song.author || '')}</td>
        <td title="${escapeHtml(copyrightText)}">${escapeHtml(copyrightText)}</td>
        <td>
          <div class="song-row-actions">
            <button class="small primary" data-act="add" title="Add to Schedule">+</button>
            <button class="small" data-act="col" title="Add to Collection">☆</button>
            <button class="small" data-act="edit" title="Edit Song">Edit</button>
            <button class="small" data-act="del" title="Delete Song">✕</button>
          </div>
        </td>
      `;
      const addToSchedule = async () => {
        const slides = await window.jly.parseLyrics(song.lyrics);
        await window.jly.addScheduleItem({
          id: `item-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
          type: 'song',
          refId: song.id,
          title: song.title,
          subtitle: song.author || '',
          slides,
        });
        toast(`Added "${song.title}" to schedule`);
      };
      tr.addEventListener('dblclick', addToSchedule);
      tr.querySelector('[data-act="add"]').addEventListener('click', (e) => { e.stopPropagation(); addToSchedule(); });
      tr.querySelector('[data-act="col"]').addEventListener('click', (e) => { e.stopPropagation(); openAssignCollectionModal(song); });
      tr.querySelector('[data-act="edit"]').addEventListener('click', (e) => { e.stopPropagation(); openSongModal(song); });
      tr.querySelector('[data-act="del"]').addEventListener('click', async (e) => {
        e.stopPropagation();
        await window.jly.deleteSong(song.id);
        await refreshSongs();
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

  function renderScriptureResults(res) {
    const errEl = $('scripture-error');
    const box = $('scripture-results');
    box.innerHTML = '';
    if (!res || !res.ok) {
      errEl.textContent = res && res.error ? res.error : 'Search failed.';
      appState.lastScripture = null;
      return;
    }
    errEl.textContent = '';
    appState.lastScripture = res;
    res.verses.forEach((v) => {
      const row = document.createElement('div');
      row.className = 'verse-row';
      row.innerHTML = `
        <div class="verse-ref">${escapeHtml(v.reference)}</div>
        <div>${escapeHtml(v.text)}</div>
      `;
      box.appendChild(row);
    });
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

  function renderMedia() {
    const grid = $('media-grid');
    grid.innerHTML = '';
    if (appState.media.length === 0) {
      grid.innerHTML = '<div class="empty-state">No media imported yet.</div>';
      return;
    }
    appState.media.forEach((m) => {
      const card = document.createElement('div');
      card.className = 'resource-card';
      const thumb = m.mediaType === 'image'
        ? `<img class="media-thumb" src="${escapeHtml(m.url)}" alt="" />`
        : `<div class="media-thumb" style="display:flex;align-items:center;justify-content:center;color:#fff;font-size:10px;">VIDEO</div>`;
      card.innerHTML = `
        ${thumb}
        <div class="resource-card-main">
          <div class="resource-card-title">${escapeHtml(m.name)}</div>
          <div class="resource-card-sub">${escapeHtml(m.mediaType)}</div>
        </div>
        <div class="resource-card-actions">
          <button class="small primary" data-act="add">+ Sched</button>
          <button class="small" data-act="del">✕</button>
        </div>
      `;
      card.querySelector('[data-act="add"]').addEventListener('click', async () => {
        await window.jly.addScheduleItem({
          id: `item-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
          type: 'media',
          refId: m.id,
          title: m.name,
          subtitle: m.mediaType,
          slides: [{ label: m.mediaType.toUpperCase(), text: '', mediaPath: m.id, mediaType: m.mediaType }],
        });
        toast(`Added "${m.name}" to schedule`);
      });
      card.querySelector('[data-act="del"]').addEventListener('click', async () => {
        await window.jly.deleteMedia(m.id);
        const list = await window.jly.listMedia();
        if (Array.isArray(list)) {
          appState.media = list;
          renderMedia();
        }
      });
      grid.appendChild(card);
    });
  }

  function renderPresentations() {
    const grid = $('pres-grid');
    grid.innerHTML = '';
    if (appState.presentations.length === 0) {
      grid.innerHTML = '<div class="empty-state">No presentations yet.</div>';
      return;
    }
    appState.presentations.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'resource-card';
      card.innerHTML = `
        <div class="resource-card-main">
          <div class="resource-card-title">${escapeHtml(p.title)}</div>
          <div class="resource-card-sub">${(p.slides || []).length} slide${(p.slides || []).length === 1 ? '' : 's'}</div>
        </div>
        <div class="resource-card-actions">
          <button class="small primary" data-act="add">+ Sched</button>
          <button class="small" data-act="edit">Edit</button>
          <button class="small" data-act="del">✕</button>
        </div>
      `;
      card.querySelector('[data-act="add"]').addEventListener('click', async () => {
        await window.jly.addScheduleItem({
          id: `item-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
          type: 'presentation',
          refId: p.id,
          title: p.title,
          subtitle: `${(p.slides || []).length} slides`,
          slides: p.slides || [],
        });
        toast(`Added "${p.title}" to schedule`);
      });
      card.querySelector('[data-act="edit"]').addEventListener('click', () => openPresentationModal(p));
      card.querySelector('[data-act="del"]').addEventListener('click', async () => {
        await window.jly.deletePresentation(p.id);
        const list = await window.jly.listPresentations();
        if (Array.isArray(list)) {
          appState.presentations = list;
          renderPresentations();
        }
      });
      grid.appendChild(card);
    });
  }

  function renderThemes() {
    const grid = $('themes-grid');
    grid.innerHTML = '';
    const activeId = appState.settings.activeThemeId;
    appState.themes.forEach((t) => {
      const card = document.createElement('div');
      card.className = 'resource-card';
      if (t.id === activeId) card.style.borderColor = 'var(--accent)';
      card.innerHTML = `
        <div class="theme-swatch" style="background:${escapeHtml(t.bgColor)};color:${escapeHtml(t.fontColor)};">Aa</div>
        <div class="resource-card-main">
          <div class="resource-card-title">${escapeHtml(t.name)}</div>
          <div class="resource-card-sub">${t.fontSize}px · ${escapeHtml(t.align)}</div>
        </div>
        <div class="resource-card-actions">
          <button class="small primary" data-act="use">${t.id === activeId ? 'Active' : 'Use'}</button>
          <button class="small" data-act="edit">Edit</button>
          <button class="small" data-act="del">✕</button>
        </div>
      `;
      card.querySelector('[data-act="use"]').addEventListener('click', async () => {
        await window.jly.updateSettings({ activeThemeId: t.id });
        toast(`Theme set to "${t.name}"`);
      });
      card.querySelector('[data-act="edit"]').addEventListener('click', () => openThemeModal(t));
      card.querySelector('[data-act="del"]').addEventListener('click', async () => {
        const res = await window.jly.deleteTheme(t.id);
        if (res && res.ok === false) toast(res.error, 'error');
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
          if (res && res.ok === false) {
            toast(res.error, 'error');
            return;
          }
          closeModal();
          await refreshSongs();
          toast('Song saved');
        },
      },
    ]);
  }

  function openPresentationModal(pres = null) {
    const slides = pres && Array.isArray(pres.slides) && pres.slides.length > 0
      ? pres.slides.map((s) => ({ label: s.label || '', text: s.text || '' }))
      : [{ label: 'Slide 1', text: '' }];

    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';
    wrap.innerHTML = `
      <div class="field"><label>Title</label><input id="m-pres-title" type="text" value="${escapeHtml(pres ? pres.title : '')}" /></div>
      <div id="m-pres-slides" style="display:flex;flex-direction:column;gap:6px;"></div>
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
            <input type="text" value="${escapeHtml(s.label || `Slide ${idx + 1}`)}" placeholder="Label" />
            <textarea placeholder="Slide text...">${escapeHtml(s.text)}</textarea>
          </div>
          <button class="small" type="button">✕</button>
        `;
        row.querySelector('input').addEventListener('input', (e) => { slides[idx].label = e.target.value; });
        row.querySelector('textarea').addEventListener('input', (e) => { slides[idx].text = e.target.value; });
        row.querySelector('button').addEventListener('click', () => {
          slides.splice(idx, 1);
          drawSlides();
        });
        box.appendChild(row);
      });
    };

    wrap.querySelector('#m-pres-add-slide').addEventListener('click', () => {
      slides.push({ label: `Slide ${slides.length + 1}`, text: '' });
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
          if (res && res.ok === false) {
            toast(res.error, 'error');
            return;
          }
          closeModal();
          const list = await window.jly.listPresentations();
          if (Array.isArray(list)) {
            appState.presentations = list;
            renderPresentations();
          }
          toast('Presentation saved');
        },
      },
    ]);
  }

  function openThemeModal(theme = null) {
    let bgImage = theme ? theme.bgImage || '' : '';
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';
    wrap.innerHTML = `
      <div class="field"><label>Name</label><input id="m-th-name" type="text" value="${escapeHtml(theme ? theme.name : '')}" /></div>
      <div class="field-row">
        <div class="field"><label>Background Color</label><input id="m-th-bg" type="color" value="${escapeHtml(theme ? theme.bgColor : '#0b1020')}" /></div>
        <div class="field"><label>Font Color</label><input id="m-th-fg" type="color" value="${escapeHtml(theme ? theme.fontColor : '#ffffff')}" /></div>
        <div class="field"><label>Font Size (px)</label><input id="m-th-size" type="number" min="16" max="140" value="${theme ? theme.fontSize : 54}" /></div>
        <div class="field"><label>Alignment</label>
          <select id="m-th-align">
            <option value="left"${theme && theme.align === 'left' ? ' selected' : ''}>Left</option>
            <option value="center"${!theme || theme.align === 'center' ? ' selected' : ''}>Center</option>
            <option value="right"${theme && theme.align === 'right' ? ' selected' : ''}>Right</option>
          </select>
        </div>
      </div>
      <div class="field"><label>Font Family</label><input id="m-th-font" type="text" value="${escapeHtml(theme ? theme.fontFamily : 'Segoe UI, Inter, Arial, sans-serif')}" /></div>
      <div class="toolbar-row">
        <label style="display:flex;align-items:center;gap:6px;"><input id="m-th-shadow" type="checkbox"${!theme || theme.textShadow ? ' checked' : ''} /> Text shadow</label>
        <button id="m-th-pickbg" class="small" type="button">Pick Background Image...</button>
        <button id="m-th-clearbg" class="small" type="button">Clear Image</button>
        <span id="m-th-bgname" class="muted">${bgImage ? escapeHtml(bgImage.split(/[\\/]/).pop()) : 'No image'}</span>
      </div>
    `;
    wrap.querySelector('#m-th-pickbg').addEventListener('click', async () => {
      const res = await window.jly.pickBackgroundImage();
      if (res && res.ok) {
        bgImage = res.filePath;
        wrap.querySelector('#m-th-bgname').textContent = bgImage.split(/[\\/]/).pop();
      }
    });
    wrap.querySelector('#m-th-clearbg').addEventListener('click', () => {
      bgImage = '';
      wrap.querySelector('#m-th-bgname').textContent = 'No image';
    });

    openModal(theme ? 'Edit Theme' : 'New Theme', wrap, [
      { label: 'Cancel', onClick: closeModal },
      {
        label: 'Save Theme',
        className: 'primary',
        onClick: async () => {
          const res = await window.jly.saveTheme({
            id: theme ? theme.id : '',
            name: $('m-th-name').value,
            bgColor: $('m-th-bg').value,
            bgImage,
            fontFamily: $('m-th-font').value,
            fontSize: Number($('m-th-size').value),
            fontColor: $('m-th-fg').value,
            textShadow: $('m-th-shadow').checked,
            align: $('m-th-align').value,
          });
          if (res && res.ok === false) {
            toast(res.error, 'error');
            return;
          }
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
    const modeLabel = info.mode === 'tailscale'
      ? 'Tailscale'
      : info.mode === 'offline'
        ? 'Offline (hotspot/Bluetooth)'
        : 'Localhost only';
    const statusLabel = info.running
      ? info.lockedOut
        ? 'Running (pairing locked — existing remotes stay connected)'
        : 'Running'
      : 'Stopped';

    const ifaceDropdownHtml = privateInterfaces.length > 1
      ? `<div class="field"><label>Local network interface</label><select id="m-ws-interface">${privateInterfaces.map((item) => {
          const val = String(item.name || '');
          const label = `${val} (${item.address || ''})`;
          return `<option value="${escapeHtml(val)}"${val === selectedIface ? ' selected' : ''}>${escapeHtml(label)}</option>`;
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
      <div class="muted">JSON commands: <code>goLive, next, prev, nextItem, prevItem, clear, logo, black, getState</code>. Pass <code>{"cmd":"auth","code":"..."}</code> first.</div>
    `;

    const copyText = async (text, label) => {
      if (!text) {
        toast(`No ${label} to copy yet`);
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        toast(`${label} copied`);
      } catch {
        toast(`Copy failed — select and copy manually`);
      }
    };
    const copyCodeBtn = wrap.querySelector('#m-ws-copy-code');
    if (copyCodeBtn) {
      copyCodeBtn.addEventListener('click', () => copyText(String(wrap.querySelector('#m-ws-code')?.value.trim() || info.code || s.pairingCode || ''), 'Pairing code'));
    }
    const copyUrlBtn = wrap.querySelector('#m-ws-copy-url');
    if (copyUrlBtn) {
      copyUrlBtn.addEventListener('click', () => copyText(String(info.url || ''), 'URL'));
    }

    const bindCopyLink = () => {
      const btn = wrap.querySelector('#m-ws-copy-link');
      if (!btn) return;
      btn.addEventListener('click', () => {
        const portVal = Number(wrap.querySelector('#m-ws-port')?.value || info.port || s.wsPort || 8780);
        const codeVal = String(wrap.querySelector('#m-ws-code')?.value.trim() || info.code || s.pairingCode || '');
        const targetIp = info.tailscaleIp || (info.mode === 'offline' ? (info.displayIp || info.host || '') : '');
        const link = window.RemoteLink && targetIp
          ? window.RemoteLink.buildPairingLink({ ip: targetIp, port: portVal, code: codeVal })
          : '';
        copyText(link, 'Pairing link');
      });
    };
    bindCopyLink();

    const refreshQrPreview = () => {
      const qrBox = wrap.querySelector('#m-ws-qr-box');
      if (!qrBox) return;
      const portVal = Number(wrap.querySelector('#m-ws-port')?.value || info.port || s.wsPort || 8780);
      const codeVal = String(wrap.querySelector('#m-ws-code')?.value.trim() || '');
      const liveInfo = { ...info, port: portVal, code: codeVal };
      const tmp = document.createElement('div');
      tmp.innerHTML = buildPairingQrBlock(liveInfo, s);
      const nextBox = tmp.firstElementChild;
      if (nextBox) qrBox.replaceWith(nextBox);
      const liveCodeEl = wrap.querySelector('#m-ws-live-code');
      if (liveCodeEl) liveCodeEl.textContent = codeVal || '(not set)';
      bindCopyLink();
    };
    const portInputEl = wrap.querySelector('#m-ws-port');
    const codeInputEl = wrap.querySelector('#m-ws-code');
    if (portInputEl) portInputEl.addEventListener('input', refreshQrPreview);
    if (codeInputEl) codeInputEl.addEventListener('input', refreshQrPreview);

    const actions = [{ label: 'Close', onClick: closeModal }];
    if (info.running && info.lockedOut) {
      actions.push({
        label: 'Re-enable Pairing & Rotate Code',
        onClick: async () => {
          const res = await window.jly.reenableWsPairing();
          if (res && res.ok) {
            appState.wsInfo = res.wsInfo;
            toast(`Pairing re-enabled. New code: ${res.pairingCode}`);
          }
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
        if (ifaceEl) {
          patch.wsPreferredInterface = ifaceEl.value;
        }
        const editedCode = $('m-ws-code').value.trim();
        if (editedCode !== initialCode) {
          patch.pairingCode = editedCode;
        }
        await window.jly.updateSettings(patch);
        const restarted = await window.jly.restartWs();
        if (restarted && restarted.ok) {
          appState.wsInfo = restarted.wsInfo;
          toast(restarted.wsInfo.running ? `Remote running on port ${restarted.wsInfo.port}` : 'Remote stopped');
        }
        closeModal();
      },
    });
    openModal('Remote Control (Tailscale / Offline / WebSocket)', wrap, actions);
  }

  // --- Web MIDI runtime ---
  let midiLearnAction = null;
  let midiLearnCallback = null;
  let midiStatusText = 'Not initialized';

  async function initWebMidi() {
    if (!navigator.requestMIDIAccess) {
      midiStatusText = 'Web MIDI unavailable in this runtime';
      return;
    }
    try {
      const access = await navigator.requestMIDIAccess();
      const bindInputs = () => {
        const inputs = Array.from(access.inputs.values());
        midiStatusText = inputs.length > 0
          ? `Connected (${inputs.map((i) => i.name || 'MIDI Input').join(', ')})`
          : 'No MIDI input devices detected';
        for (const input of inputs) {
          input.onmidimessage = async (event) => {
            const bytes = Array.from(event.data || []);
            if (midiLearnAction && midiLearnCallback) {
              const parsed = await window.jly.parseMidi(bytes);
              if (parsed) {
                const cb = midiLearnCallback;
                const action = midiLearnAction;
                midiLearnAction = null;
                midiLearnCallback = null;
                cb(action, parsed);
              }
              return;
            }
            if (appState.settings.midiEnabled !== false) {
              const res = await window.jly.triggerMidi(bytes);
              if (res && res.ok && res.action) {
                toast(`MIDI: ${res.action}`);
              }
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
    const oct = Math.floor(binding.number / 12) - 1;
    return `${notes[binding.number % 12]}${oct} / #${binding.number} (${ch})`;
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
      const bindHost = info.allowLan ? '0.0.0.0' : '127.0.0.1';
      wrap.innerHTML = `
        <div class="muted">Status: <strong>${info.running ? 'Running' : 'Stopped'}</strong> · Bind: <code>http://${escapeHtml(bindHost)}:${Number(info.port || s.apiPort || 8790)}</code></div>
        ${info.error ? `<div style="color:#f87171;">Error: ${escapeHtml(info.error)}</div>` : ''}
        <div class="field-row">
          <div class="field"><label>Port</label><input id="m-api-port" type="number" min="1024" max="65535" value="${Number(s.apiPort || 8790)}" /></div>
          <div class="field" style="justify-content:flex-end;">
            <label style="display:flex;align-items:center;gap:6px;"><input id="m-api-enabled" type="checkbox"${s.apiEnabled ? ' checked' : ''} /> Enable Local REST API</label>
            <label style="display:flex;align-items:center;gap:6px;"><input id="m-api-lan" type="checkbox"${s.apiAllowLan ? ' checked' : ''} /> Allow LAN (0.0.0.0)</label>
          </div>
        </div>
        <hr style="border:none;border-top:1px solid var(--border);margin:4px 0;" />
        <div><strong>API Tokens</strong> <span class="muted">(stored SHA-256 hashed, shown once)</span></div>
        ${createdRawToken ? `<div style="padding:8px;border:1px solid var(--ok);border-radius:6px;background:rgba(34,197,94,0.12);">
          <div class="muted">Copy this token now (it will NOT be shown again):</div>
          <code style="word-break:break-all;user-select:all;">${escapeHtml(createdRawToken)}</code>
        </div>` : ''}
        <div class="field-row">
          <div class="field"><label>Token Name</label><input id="m-tok-name" type="text" placeholder="e.g. agy-agent" /></div>
          <div class="field"><label>Scope</label>
            <select id="m-tok-scope">
              <option value="read">read</option>
              <option value="live">live</option>
              <option value="write" selected>write</option>
            </select>
          </div>
          <div class="field" style="justify-content:flex-end;flex:0 0 auto;">
            <button id="m-tok-create" type="button" class="primary">Create Token</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:4px;max-height:160px;overflow-y:auto;">
          ${tokenList.length === 0 ? '<div class="muted">No tokens yet.</div>' : tokenList.map((t) => `
            <div style="display:flex;align-items:center;justify-content:space-between;padding:4px 6px;border:1px solid var(--border);border-radius:6px;">
              <div><strong>${escapeHtml(t.name)}</strong> <span class="badge">${escapeHtml(t.scope)}</span> ${t.revokedAt ? '<span class="muted">(revoked)</span>' : ''}</div>
              ${t.revokedAt ? '' : `<button type="button" class="small danger" data-revoke-id="${escapeHtml(t.id)}">Revoke</button>`}
            </div>
          `).join('')}
        </div>
      `;

      wrap.querySelector('#m-tok-create').addEventListener('click', async () => {
        const name = wrap.querySelector('#m-tok-name').value.trim();
        const scope = wrap.querySelector('#m-tok-scope').value;
        if (!name) {
          toast('Token name required', 'error');
          return;
        }
        const created = await window.jly.createToken({ name, scope });
        if (created && created.ok) {
          const refreshed = await window.jly.listTokens();
          renderBody((refreshed && refreshed.tokens) || [], created.token.token);
          toast(`Created token "${name}"`);
        } else {
          toast((created && created.error) || 'Failed to create token', 'error');
        }
      });

      wrap.querySelectorAll('[data-revoke-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-revoke-id');
          await window.jly.revokeToken(id);
          const refreshed = await window.jly.listTokens();
          renderBody((refreshed && refreshed.tokens) || [], '');
          toast('Token revoked');
        });
      });
    };

    renderBody(tokens);

    openModal('Local API & Tokens', wrap, [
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
            toast(
              restarted.apiInfo.running
                ? `REST API running on ${restarted.apiInfo.host}:${restarted.apiInfo.port}`
                : 'REST API stopped'
            );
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
            return `
              <div style="display:grid;grid-template-columns:1fr auto auto;gap:8px;align-items:center;padding:5px 8px;border:1px solid var(--border);border-radius:6px;">
                <div><strong>${escapeHtml(a.label)}</strong> <span class="muted">(${escapeHtml(a.id)})</span></div>
                <code>${escapeHtml(isLearning ? 'Press MIDI key...' : formatBindingLabel(binding))}</code>
                <button type="button" class="small${isLearning ? ' primary' : ''}" data-learn="${escapeHtml(a.id)}">${isLearning ? 'Listening...' : 'Learn'}</button>
              </div>
            `;
          }).join('')}
        </div>
      `;

      wrap.querySelectorAll('[data-learn]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const actionId = btn.getAttribute('data-learn');
          if (midiLearnAction === actionId) {
            midiLearnAction = null;
            midiLearnCallback = null;
          } else {
            midiLearnAction = actionId;
            midiLearnCallback = (id, parsed) => {
              midiMap.mappings = midiMap.mappings || {};
              midiMap.mappings[id] = { type: parsed.type, number: parsed.number, channel: parsed.channel };
              renderRows();
              toast(`Learned ${id}: ${formatBindingLabel(midiMap.mappings[id])}`);
            };
          }
          renderRows();
        });
      });
    };

    renderRows();

    openModal('MIDI Map Settings', wrap, [
      {
        label: 'Reset Defaults',
        onClick: async () => {
          midiLearnAction = null;
          midiLearnCallback = null;
          const reset = await window.jly.resetMidiMap();
          if (reset && reset.ok) {
            Object.assign(midiMap, reset.midiMap);
            renderRows();
            toast('MIDI map reset to defaults');
          }
        },
      },
      {
        label: 'Close',
        onClick: () => {
          midiLearnAction = null;
          midiLearnCallback = null;
          closeModal();
        },
      },
      {
        label: 'Save',
        className: 'primary',
        onClick: async () => {
          midiLearnAction = null;
          midiLearnCallback = null;
          const enabledEl = wrap.querySelector('#m-midi-enabled');
          await window.jly.updateSettings({ midiEnabled: enabledEl ? enabledEl.checked : true });
          const saved = await window.jly.setMidiMap(midiMap);
          if (saved && saved.ok) {
            toast('MIDI map saved');
            closeModal();
          } else {
            toast((saved && saved.error) || 'Failed to save MIDI map', 'error');
          }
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
      <div class="muted">Read-only adapter for <code>app.jlycc.org</code>. Note: live HTTP API schema is NOT wired yet.</div>
      <div class="field"><label>Base URL</label><input id="m-conn-url" type="text" placeholder="https://app.jlycc.org" value="${escapeHtml(s.jlyccBaseUrl || '')}" /></div>
      <div class="field"><label>Token (leave unchanged to keep current)</label><input id="m-conn-tok" type="text" placeholder="${s.jlyccToken ? 'Token saved (masked)' : 'Enter read-only token'}" value="" /></div>
      <div class="field"><label>Service Date (for Pull Now)</label><input id="m-conn-date" type="text" placeholder="YYYY-MM-DD" value="${new Date().toISOString().slice(0, 10)}" /></div>
    `;

    openModal('JLYCC App Connector (Read-Only)', wrap, [
      { label: 'Close', onClick: closeModal },
      {
        label: 'Pull Now',
        onClick: async () => {
          const date = wrap.querySelector('#m-conn-date').value.trim();
          const res = await window.jly.pullJlycc({ date });
          if (res && res.ok) toast(`Pulled ${res.addedCount} item(s)`);
          else toast((res && res.error) || 'Connector pull failed', 'error');
        },
      },
      {
        label: 'Save',
        className: 'primary',
        onClick: async () => {
          const patch = { jlyccBaseUrl: wrap.querySelector('#m-conn-url').value.trim() };
          const tok = wrap.querySelector('#m-conn-tok').value.trim();
          if (tok) patch.jlyccToken = tok;
          await window.jly.updateSettings(patch);
          toast('Connector settings saved');
          closeModal();
        },
      },
    ]);
  }

  // --- Wire UI events ---
  function wireEvents() {
    $('modal-close').addEventListener('click', closeModal);
    $('modal-backdrop').addEventListener('click', (e) => {
      if (e.target === $('modal-backdrop')) closeModal();
    });

    // Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab');
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === `tab-${target}`));
      });
    });

    // Topbar controls
    $('btn-tb-new').addEventListener('click', () => window.jly.newSchedule());
    $('btn-tb-open').addEventListener('click', () => window.jly.openSchedule());
    $('btn-tb-save').addEventListener('click', () => window.jly.saveSchedule(false));
    $('btn-prev-item').addEventListener('click', () => window.jly.command('prevItem'));
    $('btn-prev-slide').addEventListener('click', () => window.jly.command('prev'));
    $('btn-go-live').addEventListener('click', () => window.jly.goLive());
    $('btn-go-back').addEventListener('click', () => window.jly.command('back'));
    $('btn-next-slide').addEventListener('click', () => window.jly.command('next'));
    $('btn-next-item').addEventListener('click', () => window.jly.command('nextItem'));
    $('btn-preview-prev').addEventListener('click', () => {
      const st = appState.state;
      if (!st || !st.previewItem) return;
      if (st.previewSlideIndex > 0) window.jly.selectPreviewSlide(st.previewSlideIndex - 1);
    });
    $('btn-preview-next').addEventListener('click', () => {
      const st = appState.state;
      if (!st || !st.previewItem) return;
      const max = Math.max(0, (st.previewItem.slides || []).length - 1);
      if (st.previewSlideIndex < max) window.jly.selectPreviewSlide(st.previewSlideIndex + 1);
    });
    $('btn-logo').addEventListener('click', () => window.jly.command('logo'));
    $('btn-clear').addEventListener('click', () => window.jly.command('clear'));
    $('btn-black').addEventListener('click', () => window.jly.command('black'));
    $('btn-output-toggle').addEventListener('click', () => window.jly.toggleOutputWindow());
    $('btn-ws-open').addEventListener('click', openWsModal);
    $('btn-api-open').addEventListener('click', openApiModal);
    $('btn-midi-open').addEventListener('click', openMidiModal);
    $('btn-settings-open').addEventListener('click', openSettingsModal);
    $('btn-mode-toggle').addEventListener('click', () => {
      const next = appState.settings.themeMode === 'light' ? 'dark' : 'light';
      window.jly.updateSettings({ themeMode: next });
    });

    // Schedule controls
    $('btn-sched-recent').addEventListener('click', openRecentModal);
    $('btn-sched-saveas').addEventListener('click', () => window.jly.saveSchedule(true));
    $('btn-sched-close').addEventListener('click', () => {
      if (window.jly.closeSchedule) window.jly.closeSchedule();
      else window.jly.newSchedule();
      appState.selectedScheduleIndices.clear();
    });
    $('btn-edit-cut').addEventListener('click', editCut);
    $('btn-edit-copy').addEventListener('click', editCopy);
    $('btn-edit-paste').addEventListener('click', editPaste);
    $('btn-edit-del').addEventListener('click', editDelete);
    $('btn-edit-all').addEventListener('click', editSelectAll);
    $('schedule-title').addEventListener('change', (e) => window.jly.setScheduleTitle(e.target.value));

    // Songs tree & table sorting
    document.querySelectorAll('.tree-item[data-collection="all"]').forEach((el) => {
      el.addEventListener('click', () => {
        appState.activeCollectionId = 'all';
        renderCollectionsTree();
        renderSongs();
      });
    });
    $('btn-collection-new').addEventListener('click', openNewCollectionModal);
    $('btn-quick-add').addEventListener('click', () => openSongModal(null));
    document.querySelectorAll('.songs-table thead th.sortable').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        if (appState.songSort.key === key) {
          appState.songSort.dir = appState.songSort.dir === 'asc' ? 'desc' : 'asc';
        } else {
          appState.songSort.key = key;
          appState.songSort.dir = 'asc';
        }
        renderSongs();
      });
    });

    // Songs
    let searchTimer = null;
    $('song-search').addEventListener('input', () => {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(refreshSongs, 120);
    });
    $('btn-song-new').addEventListener('click', () => openSongModal(null));

    // Scriptures
    const doScriptureSearch = async () => {
      const reference = $('scripture-query').value.trim();
      if (!reference) return;
      const res = await window.jly.lookupScripture({ bibleId: $('bible-select').value, reference });
      renderScriptureResults(res);
    };
    $('btn-scripture-search').addEventListener('click', doScriptureSearch);
    $('scripture-query').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doScriptureSearch();
    });
    $('btn-scripture-add').addEventListener('click', async () => {
      if (!appState.lastScripture) await doScriptureSearch();
      if (!appState.lastScripture) return;
      const item = buildScriptureItem(appState.lastScripture);
      await window.jly.addScheduleItem(item);
      toast(`Added ${item.title} to schedule`);
    });
    $('btn-scripture-live').addEventListener('click', async () => {
      if (!appState.lastScripture) await doScriptureSearch();
      if (!appState.lastScripture) return;
      const item = buildScriptureItem(appState.lastScripture);
      const nextIdx = appState.state.schedule.items.length;
      await window.jly.addScheduleItem(item);
      await window.jly.goLive(nextIdx, 0);
    });
    $('btn-bible-import').addEventListener('click', async () => {
      const res = await window.jly.importBible();
      if (res && res.ok) {
        appState.bibles = res.bibles;
        renderBibles();
        toast(`Imported Bible "${res.imported}"`);
      } else if (res && !res.canceled) {
        toast(res.error || 'Import failed', 'error');
      }
    });

    // Media
    $('btn-media-import').addEventListener('click', async () => {
      const res = await window.jly.importMedia();
      if (res && res.ok) {
        const list = await window.jly.listMedia();
        if (Array.isArray(list)) {
          appState.media = list;
          renderMedia();
        }
        toast(`Imported ${res.added.length} file(s)`);
      } else if (res && !res.canceled) {
        toast(res.error || 'Import failed', 'error');
      }
    });

    // Presentations & Themes
    $('btn-pres-new').addEventListener('click', () => openPresentationModal(null));
    $('btn-theme-new').addEventListener('click', () => openThemeModal(null));
    const aiBtn = $('btn-ai-open');
    if (aiBtn) aiBtn.addEventListener('click', () => openAiAssistantModal());

    // Overlays (Alert + Countdown)
    $('btn-alert-show').addEventListener('click', () => {
      window.jly.setAlert($('alert-input').value);
      toast('Alert updated');
    });
    $('btn-alert-clear').addEventListener('click', () => {
      $('alert-input').value = '';
      window.jly.clearAlert();
    });
    $('btn-countdown-start').addEventListener('click', () => {
      const minutes = Number($('countdown-minutes').value);
      const label = $('countdown-label').value;
      window.jly.startCountdown({ minutes, label });
      toast(`Countdown started (${minutes}m)`);
    });
    $('btn-countdown-clear').addEventListener('click', () => {
      window.jly.clearCountdown();
    });

    // Global hotkeys (ignored when typing inside inputs/textareas/selects)
    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown') {
        e.preventDefault();
        window.jly.command('next');
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        window.jly.command('prev');
      } else if (e.key === 'b' || e.key === 'B') {
        window.jly.command('black');
      } else if (e.key === 'c' || e.key === 'C') {
        window.jly.command('clear');
      } else if (e.key === 'l' || e.key === 'L') {
        window.jly.command('logo');
      }
    });
  }

  // --- Schedule Edit Clipboard (Cut / Copy / Paste / Delete / Select All) ---
  function getSelectedScheduleIndicesSorted() {
    const items = (appState.state && appState.state.schedule && appState.state.schedule.items) || [];
    const selected = Array.from(appState.selectedScheduleIndices).filter((i) => i >= 0 && i < items.length);
    if (selected.length === 0 && appState.state && appState.state.previewItemIndex >= 0 && appState.state.previewItemIndex < items.length) {
      return [appState.state.previewItemIndex];
    }
    return selected.sort((a, b) => a - b);
  }

  function editCopy() {
    const items = (appState.state && appState.state.schedule && appState.state.schedule.items) || [];
    const idxs = getSelectedScheduleIndicesSorted();
    if (idxs.length === 0) return;
    appState.scheduleClipboard = idxs.map((i) => JSON.parse(JSON.stringify(items[i])));
    toast(`Copied ${appState.scheduleClipboard.length} item(s)`);
  }

  async function editCut() {
    const idxs = getSelectedScheduleIndicesSorted();
    if (idxs.length === 0) return;
    editCopy();
    for (let i = idxs.length - 1; i >= 0; i -= 1) {
      await window.jly.removeScheduleItem(idxs[i]);
    }
    appState.selectedScheduleIndices.clear();
  }

  async function editPaste() {
    if (!appState.scheduleClipboard.length) {
      toast('Clipboard is empty', 'error');
      return;
    }
    for (const item of appState.scheduleClipboard) {
      const clone = JSON.parse(JSON.stringify(item));
      clone.id = `item-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
      await window.jly.addScheduleItem(clone);
    }
    toast(`Pasted ${appState.scheduleClipboard.length} item(s)`);
  }

  async function editDelete() {
    const idxs = getSelectedScheduleIndicesSorted();
    if (idxs.length === 0) return;
    for (let i = idxs.length - 1; i >= 0; i -= 1) {
      await window.jly.removeScheduleItem(idxs[i]);
    }
    appState.selectedScheduleIndices.clear();
    toast(`Deleted ${idxs.length} item(s)`);
  }

  function editSelectAll() {
    const items = (appState.state && appState.state.schedule && appState.state.schedule.items) || [];
    appState.selectedScheduleIndices.clear();
    items.forEach((_, i) => appState.selectedScheduleIndices.add(i));
    if (appState.state) renderSchedule(appState.state);
  }

  // --- Collections Modals ---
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
          if (!name) {
            toast('Collection name required', 'error');
            return;
          }
          if (!window.jly.saveCollection) return;
          const res = await window.jly.saveCollection({ name, kind: 'user', songIds: [] });
          if (res && res.ok === false) {
            toast(res.error, 'error');
            return;
          }
          await refreshCollections();
          closeModal();
          toast(`Created collection "${name}"`);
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
    if (userCols.length === 0) {
      wrap.innerHTML = '<div class="muted">Create a collection under MY COLLECTIONS first.</div>';
    } else {
      wrap.innerHTML = `<div class="muted">Toggle collections for <strong>${escapeHtml(song.title)}</strong>:</div>`;
      userCols.forEach((col) => {
        const has = Array.isArray(col.songIds) && col.songIds.includes(song.id);
        const label = document.createElement('label');
        label.style.display = 'flex';
        label.style.alignItems = 'center';
        label.style.gap = '8px';
        label.innerHTML = `<input type="checkbox" data-col-id="${escapeHtml(col.id)}" ${has ? 'checked' : ''} /> ${escapeHtml(col.name)}`;
        wrap.appendChild(label);
      });
    }
    openModal('Song Collections', wrap, [
      { label: 'Close', onClick: closeModal },
      ...(userCols.length > 0 ? [{
        label: 'Save',
        className: 'primary',
        onClick: async () => {
          const checks = wrap.querySelectorAll('input[data-col-id]');
          for (const chk of checks) {
            const colId = chk.dataset.colId;
            const col = appState.collections.find((c) => c.id === colId);
            if (!col) continue;
            const set = new Set(Array.isArray(col.songIds) ? col.songIds : []);
            if (chk.checked) set.add(song.id);
            else set.delete(song.id);
            await window.jly.saveCollection({ id: col.id, name: col.name, kind: col.kind, songIds: Array.from(set) });
          }
          await refreshCollections();
          renderSongs();
          closeModal();
          toast('Collections updated');
        },
      }] : []),
    ]);
  }

  function openRecentModal() {
    const recents = Array.isArray(appState.settings.recentFiles) ? appState.settings.recentFiles : [];
    const wrap = document.createElement('div');
    wrap.className = 'recent-list';
    if (recents.length === 0) {
      wrap.innerHTML = '<div class="muted">No recent schedules yet.</div>';
    } else {
      recents.forEach((fp) => {
        const btn = document.createElement('button');
        btn.className = 'recent-item';
        const name = fp.split(/[\\/]/).pop();
        btn.innerHTML = `<span><strong>${escapeHtml(name)}</strong></span><span class="muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:340px;">${escapeHtml(fp)}</span>`;
        btn.addEventListener('click', async () => {
          closeModal();
          const res = await window.jly.openSchedule(fp);
          if (res && res.ok === false && !res.canceled) toast(res.error || 'Failed to open schedule', 'error');
        });
        wrap.appendChild(btn);
      });
    }
    openModal('Open Recent Schedule', wrap, [{ label: 'Close', onClick: closeModal }]);
  }

  async function openSettingsModal() {
    const s = appState.settings || {};
    const displays = (await window.jly.getDisplays()) || appState.displays || [];
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';
    wrap.innerHTML = `
      <div class="field-row">
        <div class="field">
          <label>Theme Mode</label>
          <select id="m-set-mode">
            <option value="dark"${s.themeMode !== 'light' ? ' selected' : ''}>Dark</option>
            <option value="light"${s.themeMode === 'light' ? ' selected' : ''}>Light</option>
          </select>
        </div>
        <div class="field">
          <label>Layout Mode</label>
          <select id="m-set-layout">
            <option value="split"${!s.layoutMode || s.layoutMode === 'split' ? ' selected' : ''}>Preview and Live</option>
            <option value="combined"${s.layoutMode === 'combined' ? ' selected' : ''}>Preview and Live Combined</option>
            <option value="live-resource"${s.layoutMode === 'live-resource' ? ' selected' : ''}>Live with Resource Preview</option>
          </select>
        </div>
        <div class="field">
          <label>Interface Color</label>
          <input id="m-set-accent" type="color" value="${escapeHtml(s.accentColor || '#3b82f6')}" />
        </div>
      </div>
      <div class="field">
        <label>Output Display</label>
        <select id="m-set-display">
          ${displays.map((d) => `<option value="${escapeHtml(d.id)}"${s.outputDisplayId === d.id || (s.outputDisplayId === null && d.isPrimary) ? ' selected' : ''}>${escapeHtml(d.label)}</option>`).join('')}
        </select>
      </div>
      <div class="toolbar-row">
        <button id="m-set-logo" type="button" class="small">Set Logo Image...</button>
        <button id="m-set-export" type="button" class="small">Export Standalone Schedule...</button>
        <span class="muted">${s.logoPath ? escapeHtml(s.logoPath.split(/[\\/]/).pop()) : 'Default text logo'}</span>
      </div>
      <div class="ai-section">
        <strong>AI Quick Connect (Google Cloud Service Account JSON)</strong>
        <div class="ai-status-line">
          <span id="ai-status-badge" class="badge">Not connected</span>
          <span id="ai-status-detail" class="muted"></span>
        </div>
        <div class="field-row">
          <div class="field">
            <label>Region</label>
            <input id="ai-region" type="text" value="us-central1" placeholder="us-central1" />
          </div>
          <div class="field">
            <label>Model</label>
            <input id="ai-model" type="text" value="gemini-2.5-flash" placeholder="gemini-2.5-flash" />
          </div>
        </div>
        <div id="ai-dropzone" class="ai-dropzone">
          <div>Click <strong>Choose JSON</strong> to select your Google Cloud service-account <code>.json</code> securely</div>
        </div>
        <div class="toolbar-row">
          <button id="ai-choose-btn" type="button" class="small">Choose JSON</button>
          <button id="ai-test-btn" type="button" class="small">Test</button>
          <button id="ai-disconnect-btn" type="button" class="small">Disconnect</button>
        </div>
      </div>
    `;

    const refreshAiStatusUi = async () => {
      if (!window.jly.aiStatus) return;
      const st = await window.jly.aiStatus();
      const badge = wrap.querySelector('#ai-status-badge');
      const detail = wrap.querySelector('#ai-status-detail');
      const regionIn = wrap.querySelector('#ai-region');
      const modelIn = wrap.querySelector('#ai-model');
      const testBtn = wrap.querySelector('#ai-test-btn');
      const discBtn = wrap.querySelector('#ai-disconnect-btn');
      if (st && st.connected) {
        badge.textContent = `Connected: ${st.project_id}`;
        badge.classList.add('live');
        detail.textContent = `${st.region} · ${st.model} · ${st.client_email_masked}`;
        regionIn.value = st.region || 'us-central1';
        modelIn.value = st.model || 'gemini-2.5-flash';
        testBtn.disabled = false;
        discBtn.disabled = false;
      } else {
        badge.textContent = 'Not connected';
        badge.classList.remove('live');
        detail.textContent = '';
        testBtn.disabled = true;
        discBtn.disabled = true;
      }
    };

    const connectViaDialog = async () => {
      if (!window.jly.aiConnect) return;
      try {
        const res = await window.jly.aiConnect({
          choose: true,
          region: wrap.querySelector('#ai-region').value.trim() || 'us-central1',
          model: wrap.querySelector('#ai-model').value.trim() || 'gemini-2.5-flash',
        });
        if (!res || res.canceled) return;
        if (res.ok === false) {
          toast(res.error || 'Failed to connect AI', 'error');
        } else {
          toast(`AI connected: ${res.project_id}`);
        }
        await refreshAiStatusUi();
      } catch (err) {
        toast(err.message || 'Could not connect AI', 'error');
      }
    };

    const dropzone = wrap.querySelector('#ai-dropzone');
    wrap.querySelector('#ai-choose-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      connectViaDialog();
    });
    dropzone.addEventListener('click', () => connectViaDialog());
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      toast('Click Choose JSON to select your service-account file securely.');
    });
    wrap.querySelector('#ai-test-btn').addEventListener('click', async () => {
      toast('Testing Vertex AI connection...');
      const res = await window.jly.aiTest();
      if (res && res.ok) toast(`AI OK (${res.project_id}): ${res.preview || 'connected'}`);
      else toast((res && res.error) || 'AI test failed', 'error');
    });
    wrap.querySelector('#ai-disconnect-btn').addEventListener('click', async () => {
      await window.jly.aiDisconnect();
      await refreshAiStatusUi();
      toast('AI disconnected');
    });
    refreshAiStatusUi();
    wrap.querySelector('#m-set-logo').addEventListener('click', async () => {
      const res = await window.jly.pickLogo();
      if (res && res.ok) toast('Logo updated');
    });
    wrap.querySelector('#m-set-export').addEventListener('click', async () => {
      if (!window.jly.exportStandaloneSchedule) return;
      const res = await window.jly.exportStandaloneSchedule();
      if (res && res.ok) toast(`Exported standalone schedule (${res.embeddedCount} embedded, ${res.missingCount} listed)`);
      else if (res && !res.canceled) toast(res.error || 'Export failed', 'error');
    });
    openModal('Settings', wrap, [
      { label: 'Cancel', onClick: closeModal },
      {
        label: 'Save',
        className: 'primary',
        onClick: async () => {
          const patch = {
            themeMode: wrap.querySelector('#m-set-mode').value,
            layoutMode: wrap.querySelector('#m-set-layout').value,
            accentColor: wrap.querySelector('#m-set-accent').value,
          };
          await window.jly.updateSettings(patch);
          const displayId = Number(wrap.querySelector('#m-set-display').value);
          if (Number.isFinite(displayId)) await window.jly.setOutputDisplay(displayId);
          closeModal();
          toast('Settings saved');
        },
      },
    ]);
  }

  const AI_SKILLS = [
    { id: 'song-slides', label: 'Song Slides Formatter', placeholder: 'Paste song lyrics to split into slides (max 4 lines)...' },
    { id: 'scripture-finder', label: 'Scripture Finder', placeholder: 'Topic or question (e.g. comfort in grief, pag-asa sa gitna ng pagsubok)...' },
    { id: 'announcement-writer', label: 'Announcement Writer', placeholder: 'Paste announcement text to shorten into an alert (<= 80 chars)...' },
    { id: 'lyric-translate', label: 'Lyric Translator', placeholder: 'Paste lyrics to translate side by side (default target: Tagalog)...' },
    { id: 'service-planner', label: 'Service Planner', placeholder: 'Theme + length (e.g. Sunday Worship: Gratitude, 60 min)...' },
  ];

  async function openAiAssistantModal() {
    const status = window.jly.aiStatus ? await window.jly.aiStatus() : { connected: false };
    let lastPreview = null;
    let lastSkillId = AI_SKILLS[0].id;

    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';
    wrap.innerHTML = `
      <div class="ai-status-line">
        <span class="badge ${status.connected ? 'live' : ''}">${status.connected ? `Connected: ${escapeHtml(status.project_id)}` : 'Not connected'}</span>
        <span class="muted">${status.connected ? escapeHtml(`${status.region} · ${status.model}`) : 'Connect a Google Cloud JSON in Settings > AI Quick Connect to enable.'}</span>
      </div>
      <div class="field-row">
        <div class="field">
          <label>Skill</label>
          <select id="ai-skill-select">
            ${AI_SKILLS.map((sk) => `<option value="${sk.id}">${escapeHtml(sk.label)}</option>`).join('')}
          </select>
        </div>
        <div class="field" id="ai-target-lang-wrap" style="display:none;">
          <label>Target Language</label>
          <input id="ai-target-lang" type="text" value="Tagalog" placeholder="Tagalog / English / Cebuano" />
        </div>
      </div>
      <div class="field">
        <label>Input</label>
        <textarea id="ai-input" rows="5" placeholder="${escapeHtml(AI_SKILLS[0].placeholder)}"></textarea>
      </div>
      <div class="toolbar-row">
        <button id="ai-run-btn" type="button" class="primary" ${status.connected ? '' : 'disabled'}>Run</button>
        <span id="ai-run-hint" class="muted">${status.connected ? 'Results are previewed before changing any app data.' : 'Disabled: connect AI in Settings first.'}</span>
      </div>
      <div id="ai-preview-wrap" style="display:none;flex-direction:column;gap:6px;">
        <strong>Preview Result</strong>
        <pre id="ai-preview-box" class="ai-preview-box"></pre>
        <div class="toolbar-row">
          <button id="ai-confirm-btn" type="button" class="primary">Confirm &amp; Apply</button>
          <button id="ai-discard-btn" type="button">Discard</button>
        </div>
      </div>
    `;

    const sel = wrap.querySelector('#ai-skill-select');
    const langWrap = wrap.querySelector('#ai-target-lang-wrap');
    const inputEl = wrap.querySelector('#ai-input');
    const runBtn = wrap.querySelector('#ai-run-btn');
    const previewWrap = wrap.querySelector('#ai-preview-wrap');
    const previewBox = wrap.querySelector('#ai-preview-box');

    sel.addEventListener('change', () => {
      const sk = AI_SKILLS.find((x) => x.id === sel.value) || AI_SKILLS[0];
      inputEl.placeholder = sk.placeholder;
      langWrap.style.display = sk.id === 'lyric-translate' ? 'flex' : 'none';
      previewWrap.style.display = 'none';
      lastPreview = null;
    });

    runBtn.addEventListener('click', async () => {
      const text = inputEl.value.trim();
      if (!text) {
        toast('Enter input first', 'error');
        return;
      }
      runBtn.disabled = true;
      runBtn.textContent = 'Running...';
      try {
        lastSkillId = sel.value;
        const payload = { text };
        if (lastSkillId === 'lyric-translate') {
          payload.targetLang = wrap.querySelector('#ai-target-lang').value.trim() || 'Tagalog';
        }
        const bibleSel = $('bible-select');
        if (bibleSel && bibleSel.value) payload.bibleId = bibleSel.value;

        const res = await window.jly.aiRun(lastSkillId, payload);
        if (!res || res.ok === false) {
          toast((res && res.error) || 'AI run failed', 'error');
          return;
        }
        lastPreview = res.preview;
        previewBox.textContent = JSON.stringify(res.preview, null, 2);
        previewWrap.style.display = 'flex';
      } finally {
        runBtn.disabled = !status.connected;
        runBtn.textContent = 'Run';
      }
    });

    wrap.querySelector('#ai-discard-btn').addEventListener('click', () => {
      lastPreview = null;
      previewWrap.style.display = 'none';
    });

    wrap.querySelector('#ai-confirm-btn').addEventListener('click', async () => {
      if (!lastPreview) return;
      const res = await window.jly.aiRun(lastSkillId, { confirm: true, preview: lastPreview });
      if (!res || res.ok === false) {
        toast((res && res.error) || 'Failed to apply AI result', 'error');
        return;
      }
      if (res.applied === 'song') {
        const list = await window.jly.listSongs();
        if (Array.isArray(list)) {
          appState.songs = list;
          renderSongs();
        }
        toast(`Saved song: ${res.song.title}`);
      } else if (res.applied === 'alert') {
        toast(`Alert updated: ${res.alertText}`);
      } else if (res.applied === 'scriptures') {
        toast(`Added ${res.added.length} verified scripture(s) to schedule`);
      } else if (res.applied === 'schedule') {
        toast(`Added ${res.added.length} item(s) to schedule`);
      }
      closeModal();
    });

    openModal('AI Assistant', wrap, [
      { label: 'Close', onClick: closeModal },
    ]);
  }

  // --- Bootstrap & IPC listeners ---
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
    window.jly.onToast((t) => {
      if (t && t.message) toast(t.message, t.kind);
    });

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
  }

  init();
})();
