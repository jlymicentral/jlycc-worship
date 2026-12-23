'use strict';

(() => {
  const $ = (id) => document.getElementById(id);

  const appState = {
    state: null,
    settings: {},
    themes: [],
    songs: [],
    media: [],
    presentations: [],
    bibles: [],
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
    $('btn-mode-toggle').textContent = isLight ? 'Dark' : 'Light';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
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
    textEl.style.fontSize = `${Math.max(10, Math.min(24, Math.round((theme.fontSize || 54) * 0.28)))}px`;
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
    empty.style.display = items.length === 0 ? 'block' : 'none';
    list.innerHTML = '';

    items.forEach((item, idx) => {
      const li = document.createElement('li');
      li.className = 'schedule-item';
      if (idx === st.previewItemIndex) li.classList.add('is-preview');
      if (idx === st.liveItemIndex) li.classList.add('is-live');
      li.draggable = true;

      li.innerHTML = `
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
      const card = document.createElement('div');
      card.className = `slide-card${idx === activeIndex ? ` ${activeClass}` : ''}`;
      const label = slide.label || `Slide ${idx + 1}`;
      const body = slide.text || (slide.mediaType ? `[${slide.mediaType.toUpperCase()}]` : '');
      card.innerHTML = `
        <div class="slide-card-label">${escapeHtml(label)}</div>
        <div class="slide-card-text">${escapeHtml(body)}</div>
      `;
      card.addEventListener('click', () => onClick(idx));
      if (onDblClick) card.addEventListener('dblclick', () => onDblClick(idx));
      container.appendChild(card);
    });
  }

  function renderState(st) {
    if (!st) return;
    appState.state = st;

    renderSchedule(st);

    // Preview
    $('preview-item-title').textContent = st.previewItem ? st.previewItem.title : 'None selected';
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
    const badge = $('live-status');
    const isOnAir = st.liveItemIndex >= 0 || st.logo || st.black || st.clear;
    badge.textContent = st.black ? 'BLACK' : st.logo ? 'LOGO' : st.clear ? 'CLEAR' : isOnAir ? 'LIVE' : 'Standby';
    badge.className = `badge${isOnAir ? ' live' : ''}`;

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
  }

  // --- Resource Tabs ---
  function renderSongs() {
    const grid = $('songs-grid');
    grid.innerHTML = '';
    if (appState.songs.length === 0) {
      grid.innerHTML = '<div class="empty-state">No songs found.</div>';
      return;
    }
    appState.songs.forEach((song) => {
      const card = document.createElement('div');
      card.className = 'resource-card';
      card.innerHTML = `
        <div class="resource-card-main">
          <div class="resource-card-title">${escapeHtml(song.title)}</div>
          <div class="resource-card-sub">${escapeHtml(song.author || 'Unknown author')}</div>
        </div>
        <div class="resource-card-actions">
          <button class="small primary" data-act="add">+ Sched</button>
          <button class="small" data-act="edit">Edit</button>
          <button class="small" data-act="del">✕</button>
        </div>
      `;
      card.querySelector('[data-act="add"]').addEventListener('click', async () => {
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
      });
      card.querySelector('[data-act="edit"]').addEventListener('click', () => openSongModal(song));
      card.querySelector('[data-act="del"]').addEventListener('click', async () => {
        await window.jly.deleteSong(song.id);
        await refreshSongs();
      });
      grid.appendChild(card);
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
          slides: [{ label: m.mediaType.toUpperCase(), text: '', mediaPath: m.filePath, mediaType: m.mediaType }],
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

  function openWsModal() {
    const info = appState.wsInfo || {};
    const s = appState.settings || {};
    const ipsText = (info.ips && info.ips.length > 0 ? info.ips : ['localhost'])
      .map((ip) => `ws://${ip}:${info.port || s.wsPort || 8780}`)
      .join(', ');

    const initialCode = String(s.pairingCode || '');
    const statusLabel = info.running
      ? info.lockedOut
        ? 'Running (pairing locked — existing remotes stay connected)'
        : 'Running'
      : 'Stopped';

    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.flexDirection = 'column';
    wrap.style.gap = '10px';
    wrap.innerHTML = `
      <div class="muted">Status: <strong>${escapeHtml(statusLabel)}</strong> · Endpoints: <code>${escapeHtml(ipsText)}</code></div>
      ${info.error ? `<div style="color:#f87171;">Error: ${escapeHtml(info.error)}</div>` : ''}
      <div class="field-row">
        <div class="field"><label>Port</label><input id="m-ws-port" type="number" min="1024" max="65535" value="${Number(s.wsPort || 8780)}" /></div>
        <div class="field"><label>Pairing Code (min 6 digits)</label><input id="m-ws-code" type="text" value="${escapeHtml(initialCode)}" /></div>
      </div>
      <label style="display:flex;align-items:center;gap:6px;"><input id="m-ws-enabled" type="checkbox"${s.wsEnabled === true ? ' checked' : ''} /> Enable LAN WebSocket server (off by default)</label>
      <div class="muted">JSON commands: <code>next, prev, nextItem, prevItem, clear, logo, black, getState</code>. Pass <code>{"cmd":"auth","code":"..."}</code> first.</div>
    `;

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
          wsPort: Number($('m-ws-port').value),
        };
        const editedCode = $('m-ws-code').value.trim();
        if (editedCode !== initialCode) {
          patch.pairingCode = editedCode;
        }
        await window.jly.updateSettings(patch);
        const restarted = await window.jly.restartWs();
        if (restarted && restarted.ok) {
          appState.wsInfo = restarted.wsInfo;
          toast(restarted.wsInfo.running ? `WS running on port ${restarted.wsInfo.port}` : 'WS stopped');
        }
        closeModal();
      },
    });
    openModal('Remote Control (WebSocket)', wrap, actions);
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
    $('btn-prev-item').addEventListener('click', () => window.jly.command('prevItem'));
    $('btn-prev-slide').addEventListener('click', () => window.jly.command('prev'));
    $('btn-go-live').addEventListener('click', () => window.jly.goLive());
    $('btn-next-slide').addEventListener('click', () => window.jly.command('next'));
    $('btn-next-item').addEventListener('click', () => window.jly.command('nextItem'));
    $('btn-logo').addEventListener('click', () => window.jly.command('logo'));
    $('btn-clear').addEventListener('click', () => window.jly.command('clear'));
    $('btn-black').addEventListener('click', () => window.jly.command('black'));
    $('btn-output-toggle').addEventListener('click', () => window.jly.toggleOutputWindow());
    $('btn-ws-open').addEventListener('click', openWsModal);
    $('btn-api-open').addEventListener('click', openApiModal);
    $('btn-midi-open').addEventListener('click', openMidiModal);
    $('btn-mode-toggle').addEventListener('click', () => {
      const next = appState.settings.themeMode === 'light' ? 'dark' : 'light';
      window.jly.updateSettings({ themeMode: next });
    });

    // Schedule controls
    $('btn-sched-new').addEventListener('click', () => window.jly.newSchedule());
    $('btn-sched-open').addEventListener('click', () => window.jly.openSchedule());
    $('btn-sched-save').addEventListener('click', () => window.jly.saveSchedule(false));
    $('schedule-title').addEventListener('change', (e) => window.jly.setScheduleTitle(e.target.value));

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

  // --- Bootstrap & IPC listeners ---
  async function init() {
    wireEvents();

    window.jly.onState(renderState);
    window.jly.onSettings((settings) => {
      appState.settings = settings || {};
      applyMode(appState.settings.themeMode);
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
    });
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
    appState.media = boot.media || [];
    appState.presentations = boot.presentations || [];
    appState.bibles = boot.bibles || [];
    appState.wsInfo = boot.wsInfo || {};
    appState.apiInfo = boot.apiInfo || {};
    appState.midiActions = boot.midiActions || [];

    initWebMidi();

    applyMode(appState.settings.themeMode);
    renderState(boot.state);
    renderSongs();
    renderBibles();
    renderMedia();
    renderPresentations();
    renderThemes();
  }

  init();
})();
