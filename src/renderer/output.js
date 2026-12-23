'use strict';

(() => {
  const stage = document.getElementById('stage');
  const textBox = document.getElementById('text-box');
  const mediaImg = document.getElementById('media-img');
  const mediaVideo = document.getElementById('media-video');
  const logoImg = document.getElementById('logo-img');
  const alertBanner = document.getElementById('alert-banner');
  const countdownBox = document.getElementById('countdown-box');
  const countdownLabel = document.getElementById('countdown-label');
  const countdownTime = document.getElementById('countdown-time');

  let currentState = null;
  let countdownTimer = null;
  let activeVideoUrl = '';
  let activeVideoLoop = null;
  let rvfcHandle = null;
  const SEEK_LEAD_SEC = 0.08;

  function computeNextLoopTime(current, loop, duration) {
    if (!loop || !loop.loopOn) return null;
    const dur = Number(duration);
    const cur = Number(current);
    if (!Number.isFinite(cur) || !Number.isFinite(dur) || dur <= 0) return null;
    const start = loop.loopStart !== null && loop.loopStart !== undefined && Number.isFinite(Number(loop.loopStart))
      ? Math.max(0, Math.min(dur, Number(loop.loopStart)))
      : 0;
    const end = loop.loopEnd !== null && loop.loopEnd !== undefined && Number.isFinite(Number(loop.loopEnd))
      ? Math.max(0, Math.min(dur, Number(loop.loopEnd)))
      : dur;
    if (end <= start) return null;
    if (cur >= Math.max(start, end - SEEK_LEAD_SEC) || cur >= dur - 0.001) return start;
    return null;
  }

  function checkLoopJump() {
    if (!mediaVideo || mediaVideo.style.display === 'none' || !activeVideoLoop) return;
    const target = computeNextLoopTime(mediaVideo.currentTime, activeVideoLoop, mediaVideo.duration);
    if (target !== null && Math.abs(mediaVideo.currentTime - target) > 0.05) {
      mediaVideo.currentTime = target;
    }
  }

  function scheduleRvfc() {
    if (typeof mediaVideo.requestVideoFrameCallback !== 'function') return;
    if (rvfcHandle !== null && typeof mediaVideo.cancelVideoFrameCallback === 'function') {
      mediaVideo.cancelVideoFrameCallback(rvfcHandle);
    }
    const tick = () => {
      checkLoopJump();
      if (mediaVideo.style.display !== 'none' && activeVideoLoop && activeVideoLoop.loopOn) {
        rvfcHandle = mediaVideo.requestVideoFrameCallback(tick);
      } else {
        rvfcHandle = null;
      }
    };
    rvfcHandle = mediaVideo.requestVideoFrameCallback(tick);
  }

  mediaVideo.addEventListener('timeupdate', checkLoopJump);
  mediaVideo.addEventListener('seeked', () => {
    if (window.jly && typeof window.jly.notifySeekSettled === 'function') {
      window.jly.notifySeekSettled();
    }
  });

  function applyTheme(theme) {
    if (!theme) {
      stage.style.backgroundColor = '#0b1020';
      stage.style.backgroundImage = 'none';
      textBox.style.color = '#ffffff';
      textBox.style.fontFamily = '"Segoe UI", Arial, sans-serif';
      textBox.style.textAlign = 'center';
      textBox.style.alignItems = 'center';
      textBox.style.padding = '40px';
      textBox.style.textShadow = '0 3px 14px rgba(0,0,0,0.85)';
      return;
    }
    stage.style.backgroundColor = theme.bgColor || '#0b1020';
    if (theme.bgImageUrl) {
      stage.style.backgroundImage = `url("${theme.bgImageUrl}")`;
    } else if (theme.bgGradient) {
      stage.style.backgroundImage = theme.bgGradient;
    } else {
      stage.style.backgroundImage = 'none';
    }
    textBox.style.color = theme.fontColor || '#ffffff';
    textBox.style.fontFamily = theme.fontFamily || '"Segoe UI", Arial, sans-serif';
    textBox.style.textAlign = theme.align || 'center';
    textBox.style.justifyContent =
      theme.align === 'left' ? 'flex-start' : theme.align === 'right' ? 'flex-end' : 'center';
    textBox.style.alignItems =
      theme.verticalAlign === 'top' ? 'flex-start' : theme.verticalAlign === 'bottom' ? 'flex-end' : 'center';
    const pad = Number.isFinite(Number(theme.padding)) ? Number(theme.padding) : 40;
    textBox.style.padding = `${pad}px`;
    textBox.style.textShadow = theme.textShadow ? '0 4px 18px rgba(0,0,0,0.9)' : 'none';
  }

  function autoFitText(maxFontPx) {
    const maxW = window.innerWidth * 0.88;
    const maxH = window.innerHeight * 0.84;
    let size = Math.max(20, Math.min(140, Number(maxFontPx) || 56));
    textBox.style.fontSize = `${size}px`;

    while (size > 18 && (textBox.scrollHeight > maxH || textBox.scrollWidth > maxW)) {
      size -= 2;
      textBox.style.fontSize = `${size}px`;
    }
  }

  function updateCountdown() {
    const cd = currentState && currentState.countdown;
    if (!cd || !cd.active || !cd.endTimeMs) {
      countdownBox.style.display = 'none';
      if (countdownTimer) {
        clearInterval(countdownTimer);
        countdownTimer = null;
      }
      return;
    }
    const remainingMs = Math.max(0, cd.endTimeMs - Date.now());
    const totalSec = Math.ceil(remainingMs / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    countdownLabel.textContent = cd.label || '';
    countdownLabel.style.display = cd.label ? 'block' : 'none';
    countdownTime.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    countdownBox.style.display = 'block';

    if (remainingMs <= 0 && countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
  }

  function hideMedia() {
    mediaImg.style.display = 'none';
    mediaImg.src = '';
    mediaVideo.pause();
    mediaVideo.style.display = 'none';
    mediaVideo.src = '';
  }

  function render(state) {
    currentState = state;
    if (!state) return;

    const theme = state.liveTheme || state.activeTheme;
    applyTheme(theme);

    // Alert & countdown overlays persist across slide changes
    if (state.alertText) {
      alertBanner.textContent = state.alertText;
      alertBanner.style.display = 'block';
    } else {
      alertBanner.style.display = 'none';
    }

    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
    updateCountdown();
    if (state.countdown && state.countdown.active) {
      countdownTimer = setInterval(updateCountdown, 250);
    }

    if (state.black) {
      hideMedia();
      logoImg.style.display = 'none';
      textBox.textContent = '';
      stage.style.backgroundColor = '#000000';
      stage.style.backgroundImage = 'none';
      return;
    }

    if (state.logo) {
      hideMedia();
      textBox.textContent = '';
      if (state.logoUrl) {
        logoImg.src = state.logoUrl;
        logoImg.style.display = 'block';
      } else {
        logoImg.style.display = 'none';
        textBox.textContent = 'My Worship';
        autoFitText(72);
      }
      return;
    }

    logoImg.style.display = 'none';

    if (state.clear) {
      hideMedia();
      textBox.textContent = '';
      return;
    }

    const slide = state.liveSlide;
    if (!slide) {
      hideMedia();
      textBox.textContent = '';
      return;
    }

    if (slide.mediaUrl && slide.mediaType === 'video') {
      mediaImg.style.display = 'none';
      const loopData = state.liveVideoMarks || null;
      activeVideoLoop = loopData;
      mediaVideo.loop = !(loopData && loopData.loopOn && (loopData.loopStart !== null || loopData.loopEnd !== null));
      const isNewVideo = activeVideoUrl !== slide.mediaUrl || mediaVideo.getAttribute('src') !== slide.mediaUrl;
      if (isNewVideo) {
        activeVideoUrl = slide.mediaUrl;
        mediaVideo.src = slide.mediaUrl;
        const startOffset = loopData && Number.isFinite(Number(loopData.startOffset)) ? Number(loopData.startOffset) : null;
        if (startOffset !== null && startOffset > 0) {
          mediaVideo.addEventListener('loadedmetadata', () => {
            try { mediaVideo.currentTime = Math.min(startOffset, mediaVideo.duration || startOffset); } catch {}
          }, { once: true });
        }
      }
      mediaVideo.style.display = 'block';
      mediaVideo.play().catch(() => {});
      scheduleRvfc();
    } else if (slide.mediaUrl && slide.mediaType === 'image') {
      mediaVideo.pause();
      mediaVideo.style.display = 'none';
      mediaImg.src = slide.mediaUrl;
      mediaImg.style.display = 'block';
    } else {
      hideMedia();
    }

    textBox.textContent = slide.text || '';
    if (slide.text) {
      autoFitText(theme ? theme.fontSize : 56);
    }
  }

  window.addEventListener('resize', () => {
    if (currentState && currentState.liveSlide && currentState.liveSlide.text) {
      const theme = currentState.liveTheme || currentState.activeTheme;
      autoFitText(theme ? theme.fontSize : 56);
    }
  });

  window.jly.onState(render);
  if (typeof window.jly.onVideoSeek === 'function') {
    window.jly.onVideoSeek((payload) => {
      if (!payload || payload.target !== 'live') return;
      const t = Number(payload.time);
      if (Number.isFinite(t) && t >= 0 && mediaVideo.style.display !== 'none') {
        try {
          mediaVideo.currentTime = mediaVideo.duration ? Math.min(t, mediaVideo.duration) : t;
        } catch {
          if (window.jly.notifySeekSettled) window.jly.notifySeekSettled();
        }
      } else if (window.jly.notifySeekSettled) {
        window.jly.notifySeekSettled();
      }
    });
  }
  window.jly.getBootstrap().then((res) => {
    if (res && res.ok) render(res.state);
  });
})();
