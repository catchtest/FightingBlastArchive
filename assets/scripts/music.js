(() => {
  'use strict';

  let player;
  let mounted = false;
  const trackLink = '.music-track';
  const clock = seconds => {
    const whole = Math.floor(seconds);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  };

  window.mountSchoolMusic = main => {
    if (mounted) {
      player?.markCurrent();
      return;
    }
    mounted = true;
    main.addEventListener('click', event => {
      const link = event.target.closest(trackLink);
      if (!link || event.defaultPrevented || event.button !== 0 ||
          event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      player ??= createPlayer(main, [...main.querySelectorAll(trackLink)]);
      player.select(link.href);
    });
  };
  window.suspendSchoolMusic = suspended => player?.suspend(suspended);

  function createPlayer(main, links) {
    const tracks = links.map(link => ({ url: link.href, title: link.querySelector('strong').textContent }));
    const panel = document.createElement('aside');
    panel.className = 'music-player';
    panel.setAttribute('aria-label', '樂譜播放器');
    panel.innerHTML = `
      <header class="music-player-heading">
        <strong data-title aria-live="polite"></strong>
        <button type="button" class="close-button" data-close aria-label="關閉播放器" title="關閉播放器">✕</button>
      </header>
      <div class="music-progress">
        <span data-elapsed>0:00</span>
        <input type="range" data-seek aria-label="播放進度" min="0" max="0" step="0.1" disabled>
        <span data-duration>--:--</span>
      </div>
      <div class="music-controls">
        <div class="music-transport">
          <button type="button" class="player-icon" data-previous aria-label="上一首" title="上一首"></button>
          <button type="button" class="player-icon" data-toggle aria-label="播放" title="播放"></button>
          <button type="button" class="player-icon" data-stop aria-label="停止" title="停止"></button>
          <button type="button" class="player-icon" data-next aria-label="下一首" title="下一首"></button>
        </div>
        <select data-mode aria-label="播放模式">
          <option value="loop">清單循環</option>
          <option value="single">單曲播放</option>
          <option value="shuffle">隨機播放</option>
        </select>
        <div class="music-volume">
          <button type="button" class="player-icon speaker-icon" data-mute aria-label="樂譜聲音" aria-pressed="true" title="靜音"></button>
          <input type="range" data-volume aria-label="音量" min="0" max="1" step="0.01" value="1">
        </div>
      </div>
      <p class="music-error" role="status" hidden></p>
      <audio preload="metadata"></audio>`;
    const control = name => panel.querySelector(`[data-${name}]`);
    const audio = panel.querySelector('audio');
    const status = panel.querySelector('[role="status"]');
    const previous = control('previous');
    const toggle = control('toggle');
    const seek = control('seek');
    const mode = control('mode');
    const mute = control('mute');
    const volume = control('volume');
    const volumeKey = `school-music-volume:${new URL(document.baseURI).pathname}`;
    const sound = window.schoolMusicSound;
    let selected = -1;
    let playRequest = 0;
    let shuffle = [];
    let shuffleIndex = 0;
    let suspended = false;
    let resumeAfterStory = false;

    audio.volume = 0.5;
    volume.hidden = audio.volume !== 0.5;
    try { volume.value = localStorage.getItem(volumeKey) ?? '1'; } catch {}
    audio.volume = volume.valueAsNumber;

    function markCurrent() {
      for (const link of main.querySelectorAll(trackLink)) {
        if (link.href === tracks[selected]?.url) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
      }
    }

    function showError(message = '') {
      status.textContent = message;
      status.hidden = !message;
    }

    function updateProgress() {
      const ready = Number.isFinite(audio.duration) && audio.duration > 0;
      seek.disabled = !ready;
      seek.max = ready ? audio.duration : 0;
      seek.value = ready ? audio.currentTime : 0;
      const elapsed = clock(audio.currentTime);
      const duration = ready ? clock(audio.duration) : '--:--';
      control('elapsed').textContent = elapsed;
      control('duration').textContent = duration;
      if (ready) seek.setAttribute('aria-valuetext', `${elapsed}／${duration}`);
      else seek.removeAttribute('aria-valuetext');
    }

    function updatePlaying() {
      const playing = !audio.paused && !audio.ended;
      toggle.toggleAttribute('data-playing', playing);
      toggle.title = playing ? '暫停' : '播放';
      toggle.setAttribute('aria-label', toggle.title);
    }

    async function play() {
      const request = ++playRequest;
      showError();
      if (audio.error) audio.load();
      try {
        await audio.play();
      } catch (error) {
        if (request === playRequest && error.name !== 'AbortError') showError('無法播放，請重試。');
      }
    }

    function choose(index) {
      if (index !== selected) {
        selected = index;
        const track = tracks[index];
        audio.src = track.url;
        control('title').textContent = track.title;
        markCurrent();
        updateProgress();
      }
      panel.hidden = false;
      play();
    }

    function resetShuffle() {
      shuffle = [selected];
      shuffleIndex = 0;
      previous.disabled = mode.value === 'shuffle';
    }

    function step(direction) {
      if (mode.value !== 'shuffle') {
        choose((selected + direction + tracks.length) % tracks.length);
        return;
      }
      const index = shuffleIndex + direction;
      if (index < 0) return;
      if (index === shuffle.length) {
        const cycleStart = Math.floor(index / tracks.length) * tracks.length;
        const played = new Set(shuffle.slice(cycleStart));
        const choices = tracks.map((_, i) => i).filter(i => i !== selected && !played.has(i));
        shuffle.push(choices[Math.floor(Math.random() * choices.length)] ?? selected);
      }
      shuffleIndex = index;
      previous.disabled = index === 0;
      choose(shuffle[index]);
    }

    function stop() {
      ++playRequest;
      audio.pause();
      if (audio.readyState) audio.currentTime = 0;
      updateProgress();
      showError();
    }

    previous.addEventListener('click', () => step(-1));
    control('next').addEventListener('click', () => step(1));
    control('stop').addEventListener('click', stop);
    control('close').addEventListener('click', () => {
      const focus = main.querySelector(`${trackLink}[aria-current]`) ?? main;
      stop();
      selected = -1;
      audio.removeAttribute('src');
      audio.load();
      panel.hidden = true;
      document.body.style.removeProperty('--music-player-space');
      markCurrent();
      focus.focus({ preventScroll: true });
    });
    toggle.addEventListener('click', () => {
      if (audio.paused || audio.ended) play();
      else {
        ++playRequest;
        audio.pause();
      }
    });
    mode.addEventListener('change', resetShuffle);
    seek.addEventListener('input', () => {
      audio.currentTime = seek.valueAsNumber;
      updateProgress();
    });
    function updateMute() {
      audio.muted = !sound.enabled;
      mute.setAttribute('aria-pressed', String(!audio.muted));
      mute.title = audio.muted ? '解除靜音' : '靜音';
    }
    updateMute();
    sound.listen(updateMute);
    mute.addEventListener('click', () => sound.setEnabled(!sound.enabled));
    volume.addEventListener('input', () => {
      audio.volume = volume.valueAsNumber;
      try { localStorage.setItem(volumeKey, volume.value); } catch {}
    });
    for (const event of ['play', 'pause', 'ended', 'emptied']) audio.addEventListener(event, updatePlaying);
    for (const event of ['loadedmetadata', 'durationchange', 'timeupdate', 'emptied']) {
      audio.addEventListener(event, updateProgress);
    }
    audio.addEventListener('ended', () => {
      if (selected >= 0 && mode.value !== 'single') step(1);
    });
    audio.addEventListener('error', () => {
      if (selected >= 0) showError('無法播放，請重試。');
    });
    panel.hidden = true;
    document.body.append(panel);
    new ResizeObserver(() => {
      if (panel.offsetHeight) {
        const bottom = parseFloat(getComputedStyle(panel).bottom);
        document.body.style.setProperty('--music-player-space', `${panel.offsetHeight + bottom + 12}px`);
      }
    }).observe(panel);
    return {
      select(url) {
        choose(tracks.findIndex(track => track.url === url));
        resetShuffle();
      },
      markCurrent,
      suspend(next) {
        if (suspended === next) return;
        suspended = next;
        if (suspended) {
          resumeAfterStory = !audio.paused;
          ++playRequest;
          audio.pause();
        } else if (resumeAfterStory) play();
      },
    };
  }
})();
