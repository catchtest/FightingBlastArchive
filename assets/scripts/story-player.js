'use strict';

function saveStoryPreference(name, value) {
  try { localStorage.setItem(storyStorageKey(name), value); } catch {}
}

const storyWidth = 320;
const storyHeight = 200;

function storyCamera(x, y, map) {
  const clamp = (position, size, view) => size < view
    ? Math.round((size - view) / 2) : Math.max(0, Math.min(size - view, Math.round(position)));
  return [clamp(x, map.width, storyWidth), clamp(y, map.height, storyHeight)];
}

function visibleStoryTiles(grid, left, top, right, bottom) {
  return grid.tiles.filter(tile => tile.x < right && tile.x + tile.width > left &&
    tile.y < bottom && tile.y + tile.height > top);
}

function shotNumbers(steps, last) {
  return new Set([last, ...steps.flatMap(([from, to]) => [from, to])]);
}

function storyTimeline(frame) {
  const script = frame.stage[1];
  if (!frame.movies) return script;
  const steps = [];
  let start = 0;
  for (const [index, path, replaces] of frame.movies) {
    steps.push(...script.slice(start, index));
    steps.push([null, null, replaces ? script[index][2] : 0, path]);
    start = index + Number(replaces);
  }
  steps.push(...script.slice(start));
  return steps;
}

function storySceneSteps(steps) {
  return steps.filter(step => !step[3]);
}

function loadStoryForegrounds(steps, last, stage, loadScript) {
  const scenes = new Set([...shotNumbers(steps, last)].map(number => stage.shots[number][0]));
  return Promise.all([...scenes].map(scene => window.loadSchoolForegrounds(scene, loadScript)));
}

function visibleForeground(tiles, left, top, right, bottom) {
  return tiles.filter(([, , , x, y, w, h]) => x < right && x + w > left && y < bottom && y + h > top);
}

function storyFrameImages(frame, steps, last, stage, maps) {
  const paths = new Set(frame.image && !window.schoolMapGrid(frame.image) ? [frame.image] : []);
  if (frame.portrait) {
    const rect = window.SCHOOL_SPRITES.images[frame.portrait];
    paths.add(rect ? window.SCHOOL_SPRITES.sheets[rect[0]].image : frame.portrait);
  }
  function addBackground(from, to) {
    const path = from[1] || maps[from[0]];
    if (!path) return;
    const grid = window.schoolMapGrid(path);
    const size = window.SCHOOL_MAP_FOREGROUNDS?.[from[0]]?.size;
    if (!grid) paths.add(path);
    const bounds = grid || (size && { width: size[0], height: size[1] });
    if (bounds) {
      const [x1, y1] = storyCamera(...from[2], bounds);
      const [x2, y2] = storyCamera(...to[2], bounds);
      const view = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2) + storyWidth, Math.max(y1, y2) + storyHeight];
      if (grid) for (const tile of visibleStoryTiles(grid, ...view)) paths.add(tile.src);
      for (const tile of visibleForeground(window.schoolForegroundTiles(from[0], path), ...view)) paths.add(tile[7]);
    }
  }
  for (const [from, to] of steps) addBackground(stage.shots[from], stage.shots[to]);
  for (const number of shotNumbers(steps, last)) {
    const shot = stage.shots[number];
    addBackground(shot, shot);
    for (const [, clip] of shot[3]) {
      for (const [rect] of stage.clips[clip]) {
        if (rect) paths.add(stage.sheets[rect[0]].image);
      }
    }
  }
  return paths;
}

function loadStoryImage(images, path) {
  if (!images.has(path)) {
    const image = new Image();
    image.src = path;
    images.set(path, { image, ready: image.decode().catch(() => {}) });
  }
  return images.get(path).ready;
}

function unpackStoryChapter(data, sharedClips = {}) {
  if (!data.actorSets) return data;
  const { actorSets, views } = data;
  let { actors, frameMetadata, clips } = data;
  let shotEntries;
  if (data.shotRuns) {
    actors = actors.map(([slot, clip, x, y, depth, tick = 0, loop = true]) => [slot, clip, x, y, depth, tick, loop]);
    frameMetadata = frameMetadata.map(([context, speaker, extra]) =>
      ({ ...data.settings[context], ...data.speakers[speaker], ...extra }));
    shotEntries = data.shotRuns.flatMap(([first, run]) => {
      let view = 0, cast = 0, tick = 0;
      return run.map(([nextView, nextCast, elapsed], index) => {
        view += nextView;
        cast += nextCast;
        tick += elapsed;
        return [first + index, [view, cast, tick]];
      });
    });
    clips = { ...clips };
    for (const [, clip] of actors) clips[clip] ??= sharedClips[clip];
    for (const [id, clip] of Object.entries(clips)) {
      if (!Array.isArray(clip)) clips[id] = clip.order.map(index => clip.poses[index]);
    }
  } else {
    shotEntries = Object.entries(data.shots);
  }
  const casts = actorSets.map(cast => cast.map(number => actors[number]));
  const shots = Object.fromEntries(shotEntries.map(([number, [view, cast, tick]]) => {
    const [scene, image, camera, light] = views[view];
    return [number, [scene, image, camera, casts[cast], light, tick]];
  }));
  const frames = data.frames.map(([text, stage, metadata]) => ({ text, stage, ...frameMetadata[metadata] }));
  return { frames, shots, clips };
}

// Earlier saved positions counted the archive's ten narration cards and omitted silent portraits.
const previousNarrationOffsets = {
  '1-1': [6], '1-5': [18], '2-13': [0], '2-17': [20], '2-19': [73],
  '3-3': [15, 27, 42, 85], '3-4': [0]
};

function storyResumeOffset(frames, chapter, position) {
  const index = parseStoryIndex(position.frame);
  if (index === null || Number(position.timeline) >= 2 || position.page == null) return index;
  const narration = previousNarrationOffsets[chapter] || [];
  const ordinal = index - narration.filter(offset => offset < index).length;
  let visible = 0;
  const offset = frames.findIndex(frame => (frame.text || frame.kind === 'art') && visible++ === ordinal);
  // The airport chapter used to end on a narration card after its last line.
  return offset < 0 && visible === ordinal && narration.includes(index) ? frames.length - 1 : offset;
}

window.prepareSchoolStory = async function (id, position, progress, loadScript) {
  const { chapters, sheets, maps } = window.SCHOOL_STORY_INDEX;
  const chunks = window.SCHOOL_STORY_CHAPTERS ??= Object.create(null);
  async function loadChapter(chapterId) {
    if (!chunks[chapterId]) await loadScript(`assets/data/story/${chapterId}.js`);
    const chunk = chunks[chapterId];
    if (!chunk) throw new Error(`Story chapter is missing: ${chapterId}`);
    if (chunk.atlasPaths) return chunk;
    const chapter = unpackStoryChapter(chunk, window.SCHOOL_STORY_INDEX.sharedClips);
    const atlasPaths = new Set();
    for (const poses of Object.values(chapter.clips)) {
      for (const [rect] of poses) {
        if (rect) atlasPaths.add(sheets[rect[0]].image);
      }
    }
    return chunks[chapterId] = { ...chapter, sheets, atlasPaths };
  }
  const savedIndex = Number.isSafeInteger(progress?.frame)
    ? chapters.findIndex(entry => entry.id === progress.chapter) : -1;
  const saved = savedIndex >= 0 ? await loadChapter(chapters[savedIndex].id) : null;
  const savedOffset = saved && storyResumeOffset(saved.frames, progress.chapter, progress);
  const useSaved = Boolean(saved?.frames[savedOffset]);
  const chapterIndex = useSaved ? savedIndex : Math.max(0, chapters.findIndex(entry => entry.id === id));
  const chapterId = chapters[chapterIndex].id;
  const stage = useSaved ? saved : await loadChapter(chapterId);
  const requested = useSaved ? savedOffset : chapterId === id ? storyResumeOffset(stage.frames, chapterId, position) : null;
  const resume = Boolean(stage.frames[requested]);
  const resumeDialogue = useSaved || (resume && parseStoryIndex(position.page) !== null);
  const first = resume ? requested : 0;
  let offset = stage.frames.findIndex((frame, index) => index >= first && isPlayableStoryFrame(frame));
  if (offset < 0) offset = stage.frames.findIndex(isPlayableStoryFrame);
  const page = resume && offset === first ? parseStoryIndex((useSaved ? progress : position).page) ?? 0 : 0;
  const frame = stage.frames[offset];
  const [last] = frame.stage;
  const images = new Map();
  const sequence = resume ? [] : storySceneSteps(storyTimeline(frame));
  await loadStoryForegrounds(sequence, last, stage, loadScript);
  const paths = storyFrameImages(frame, sequence, last, stage, maps);
  await Promise.all([
    window.loadSchoolDialogueFont(loadScript),
    ...Array.from(paths, path => loadStoryImage(images, path)),
  ]);
  return { images, stage, chapters, maps, chapterIndex, offset, page, resume, resumeDialogue, loadChapter, loadScript };
};

function parseStoryIndex(value) {
  if (value === null || value === undefined || value === '') return null;
  const index = Number(value);
  return Number.isSafeInteger(index) && index >= 0 ? index : null;
}

function isPlayableStoryFrame(frame) {
  return frame.kind !== 'battle' || frame.stage[1].length > 0 || Boolean(frame.movies?.length);
}

function playableStoryFrames(frames) {
  return frames.flatMap((frame, offset) => isPlayableStoryFrame(frame) ? [{ frame, offset }] : []);
}

function createStoryMoviePlayer(overlay) {
  const video = overlay.querySelector('video');
  const skip = overlay.querySelector('[data-skip-movie]');
  const play = overlay.querySelector('[data-play-movie]');
  const message = overlay.querySelector('[role="status"]');
  const holdDuration = 1000;
  overlay.style.setProperty('--movie-hold-duration', `${holdDuration}ms`);
  let events;
  let holdTimer;
  let pointer;
  let soundMuted = false;
  let autoplayMuted = false;

  function cancelHold() {
    clearTimeout(holdTimer);
    holdTimer = undefined;
    pointer = undefined;
    skip.removeAttribute('data-holding');
  }

  function stop() {
    if (!events) return;
    events.abort();
    events = undefined;
    autoplayMuted = false;
    cancelHold();
    video.pause();
    video.removeAttribute('src');
    video.load();
    overlay.hidden = true;
  }

  return {
    get active() { return Boolean(events); },
    setMuted(muted) {
      soundMuted = muted;
      video.muted = muted || autoplayMuted;
      if (events && !play.hidden) play.click();
    },
    stop,
    start(src, resume) {
      events = new AbortController();
      const { signal } = events;
      const finish = () => {
        stop();
        resume();
      };
      const hold = () => {
        if (holdTimer !== undefined) return;
        skip.setAttribute('data-holding', '');
        holdTimer = setTimeout(finish, holdDuration);
      };
      const fail = () => {
        play.hidden = true;
        message.textContent = '無法播放影片。';
      };
      const playVideo = async () => {
        try {
          await video.play();
          if (!signal.aborted) play.hidden = true;
        } catch (error) {
          if (signal.aborted) return;
          if (error.name !== 'NotAllowedError') return fail();
          if (!video.muted) {
            autoplayMuted = true;
            video.muted = true;
            return playVideo();
          }
          play.hidden = false;
        }
      };
      const restoreSound = event => {
        if (!event.isTrusted || !autoplayMuted) return;
        autoplayMuted = false;
        video.muted = soundMuted;
      };
      window.addEventListener('click', restoreSound, { signal, capture: true });
      window.addEventListener('keydown', restoreSound, { signal, capture: true });
      video.addEventListener('ended', finish, { signal });
      video.addEventListener('error', fail, { signal });
      play.addEventListener('click', playVideo, { signal });
      overlay.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0 || holdTimer !== undefined || play.contains(event.target)) return;
        pointer = event.pointerId;
        overlay.setPointerCapture(pointer);
        hold();
      }, { signal });
      for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        overlay.addEventListener(name, event => {
          if (pointer === event.pointerId) cancelHold();
        }, { signal });
      }
      skip.addEventListener('keydown', event => {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        if (!event.repeat) hold();
      }, { signal });
      skip.addEventListener('keyup', event => {
        if ((event.key === ' ' || event.key === 'Enter') && pointer === undefined) cancelHold();
      }, { signal });
      skip.addEventListener('blur', () => {
        if (pointer === undefined) cancelHold();
      }, { signal });
      window.addEventListener('blur', cancelHold, { signal });
      message.textContent = '';
      play.hidden = true;
      overlay.hidden = false;
      video.muted = soundMuted;
      video.src = src;
      playVideo();
    },
  };
}

window.renderSchoolStory = function ({ main, close, prepared }) {
  const { h, img: portrait } = window.createSchoolImages(window.SCHOOL_SPRITES);
  const { images, chapters, maps, offset, page, resume, resumeDialogue, loadChapter, loadScript } = prepared;
  let { stage, chapterIndex } = prepared;
  let playlist = playableStoryFrames(stage.frames);
  const days = new Map();
  for (const chapter of chapters) {
    if (!days.has(chapter.day)) days.set(chapter.day, []);
    days.get(chapter.day).push(chapter);
  }
  const first = playlist.findIndex(entry => entry.offset === offset);
  const address = location.href;

  main.innerHTML = `<section class="story-player" aria-label="主線劇情">
    <header class="story-toolbar">
      <span class="story-select"><select data-chapter aria-label="章節">${[...days].map(([day, entries]) =>
        `<optgroup label="${h(day)}">${entries.map(chapter =>
          `<option value="${h(chapter.id)}">${h(chapter.id)} ${h(chapter.title)}</option>`).join('')}</optgroup>`).join('')}</select></span>
      <span class="story-select"><select data-speed aria-label="播放速度">
        <option value="1">1x</option><option value="2">2x</option><option value="3">3x</option>
        <option value="instant">瞬間</option>
      </select></span>
      <button type="button" class="player-icon speaker-icon" data-story-music aria-label="劇情音樂" aria-pressed="false"></button>
      <button type="button" class="close-button" data-close aria-label="關閉" title="關閉">✕</button>
    </header>
    <p class="story-status" role="status" hidden></p>
    <div class="story-area">
      <div class="story-screen">
        <div class="story-layers">
          <canvas width="${storyWidth}" height="${storyHeight}" aria-label="遊戲場景"></canvas>
          <div class="story-light" aria-hidden="true" hidden></div>
        </div>
        <div class="story-dialogue-layer">
          <p class="story-end" hidden>THE END</p>
        </div>
        <div class="story-movie" hidden>
          <video playsinline preload="none" aria-label="原版劇情影片"></video>
          <button class="button story-movie-play" type="button" data-play-movie hidden>播放影片</button>
          <div class="story-movie-controls">
            <p role="status"></p>
            <button class="button story-movie-skip" type="button" data-skip-movie>按住 1 秒略過</button>
          </div>
        </div>
      </div>
    </div>
    <dialog class="story-close-dialog" aria-labelledby="story-close-title">
      <form method="dialog">
        <h2 id="story-close-title">要關閉劇情嗎？</h2>
        <div class="story-close-actions">
          <button type="submit" value="continue" class="button" autofocus>繼續播放</button>
          <button type="submit" value="close" class="button">關閉劇情</button>
        </div>
      </form>
    </dialog>
    <audio preload="none"></audio>
  </section>`;

  const player = main.querySelector('.story-player');
  const status = player.querySelector('.story-status');
  const toolbar = player.querySelector('.story-toolbar');
  const closeDialog = player.querySelector('.story-close-dialog');
  const screen = player.querySelector('.story-screen');
  const canvas = screen.querySelector('canvas');
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  const layers = screen.querySelector('.story-layers');
  const light = screen.querySelector('.story-light');
  const ending = screen.querySelector('.story-end');
  const picker = player.querySelector('[data-chapter]');
  const speed = player.querySelector('[data-speed]');
  const audio = player.querySelector('audio');
  const musicButton = player.querySelector('[data-story-music]');
  const sound = window.schoolMusicSound;
  const movie = createStoryMoviePlayer(screen.querySelector('.story-movie'));
  const talk = window.createSchoolTalk(screen.querySelector('.story-dialogue-layer'), portrait, () => step(1));
  const abort = new AbortController();
  const spriteClips = clips => Object.fromEntries(Object.entries(clips).map(([id, clip]) =>
    [id, { frames: clip, ticks: clip.reduce((sum, frame) => sum + frame[3], 0) }]));
  let sprites = spriteClips(stage.clips);
  const spriteNodes = new Map();
  const foregroundNodes = new Map();
  const foregroundPixels = new WeakMap();
  const width = canvas.width, height = canvas.height;
  let index = first;
  let revision = 0;
  let animation = 0;
  let resumeAuto = null;
  let shown = false;
  let fastForward = false;
  let ignoreMovieClick = false;
  let toolbarTimer;
  let cue;

  function updateMusicButton() {
    const enabled = sound.enabled;
    musicButton.setAttribute('aria-pressed', String(enabled));
    musicButton.title = enabled ? '關閉劇情音樂' : '開啟劇情音樂';
    audio.muted = !enabled || movie.active;
    movie.setMuted(!enabled);
  }

  function unloadMusic() {
    if (!audio.hasAttribute('src')) return;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }

  function syncMusic(next) {
    if (cue?.[2] !== next?.[2] || !next) unloadMusic();
    cue = next;
    if (!cue || movie.active) return;
    const [track, loop] = cue;
    audio.loop = loop;
    if (!audio.hasAttribute('src')) audio.src = `assets/audio/track-${String(track).padStart(2, '0')}.m4a`;
    if (audio.paused && !audio.ended) audio.play().catch(() => {});
  }

  function revealToolbar() {
    toolbar.classList.add('is-visible');
    clearTimeout(toolbarTimer);
    toolbarTimer = setTimeout(() => toolbar.classList.remove('is-visible'), 2000);
  }

  function drawable(path) {
    const image = images.get(path)?.image;
    return image?.complete && image.naturalWidth ? image : null;
  }

  function background(shot) {
    return shot[1] || maps[shot[0]];
  }

  async function prepare(frame, steps, last, request) {
    await loadStoryForegrounds(steps, last, stage, loadScript);
    if (request !== revision) return;
    const paths = storyFrameImages(frame, steps, last, stage, maps);
    for (const path of images.keys()) {
      if (!paths.has(path) && !stage.atlasPaths.has(path)) images.delete(path);
    }
    return Promise.all([...paths].map(path => loadStoryImage(images, path)));
  }

  function spriteFrame(clip, tick, loop) {
    const { frames, ticks } = sprites[clip];
    let age = loop ? Math.max(0, tick) % ticks : Math.min(Math.max(0, tick), ticks - 1);
    for (const frame of frames) {
      if (age < frame[3]) return frame;
      age -= frame[3];
    }
    return frames.at(-1);
  }

  function spritePoses(actors, clock) {
    return actors.flatMap(([slot, clip, ax, ay, depth, start, loop]) => {
      const [rect, ox, oy] = spriteFrame(clip, clock - start, loop);
      return rect ? [{ slot, rect, x: ax + ox, y: ay + oy, depth }] : [];
    });
  }

  function drawSprites(poses, x, y) {
    const visible = new Set();
    let previous = light;
    for (const { slot, rect, x: ax, y: ay, depth } of poses) {
      const [sheet, sx, sy, width, height] = rect;
      const left = Math.round(ax - x), top = Math.round(ay - y);
      visible.add(slot);
      let node = spriteNodes.get(slot);
      if (!node) {
        const element = document.createElement('span');
        element.className = 'story-sprite';
        element.dataset.slot = slot;
        element.setAttribute('aria-hidden', 'true');
        node = { element };
        spriteNodes.set(slot, node);
      }
      // Equal z-indices follow the draw queue instead of the order nodes first appeared.
      if (previous.nextElementSibling !== node.element) previous.after(node.element);
      previous = node.element;
      const zIndex = Math.round(depth) * 3 + 2;
      const style = `left:${left}px;top:${top}px;z-index:${zIndex};width:${width}px;height:${height}px;` +
        `background-position:-${sx}px -${sy}px;background-image:url("${stage.sheets[sheet].image}")`;
      if (node.style !== style) {
        node.style = style;
        node.element.style.cssText = style;
      }
    }
    for (const [slot, node] of spriteNodes) {
      if (visible.has(slot)) continue;
      node.element.remove();
      spriteNodes.delete(slot);
    }
  }

  function drawForegrounds(tiles, x, y) {
    const visible = new Set();
    for (const tile of tiles) {
      const [depth, mode, power, left, top, , , path] = tile;
      const key = tile.join('/');
      visible.add(key);
      if (!foregroundNodes.has(key)) {
        const image = document.createElement('img');
        image.className = 'story-foreground';
        image.alt = '';
        image.style.cssText = window.schoolForegroundStyle(depth, mode, power);
        image.src = path;
        layers.append(image);
        foregroundNodes.set(key, image);
      }
      foregroundNodes.get(key).style.transform = `translate(${left - x}px, ${top - y}px)`;
    }
    for (const [key, image] of foregroundNodes) {
      if (visible.has(key)) continue;
      image.remove();
      foregroundNodes.delete(key);
    }
  }

  function blendForeground(image, mode, power, left, top) {
    let pixels = foregroundPixels.get(image);
    if (!pixels) {
      const sample = document.createElement('canvas');
      sample.width = image.naturalWidth;
      sample.height = image.naturalHeight;
      const source = sample.getContext('2d', { willReadFrequently: true });
      source.drawImage(image, 0, 0);
      pixels = source.getImageData(0, 0, sample.width, sample.height);
      foregroundPixels.set(image, pixels);
    }
    const x = Math.max(left, 0), y = Math.max(top, 0);
    const cols = Math.min(left + pixels.width, width) - x;
    const rows = Math.min(top + pixels.height, height) - y;
    const target = context.getImageData(x, y, cols, rows);
    for (let row = 0; row < rows; row += 1) {
      let source = ((y - top + row) * pixels.width + x - left) * 4;
      let dest = row * cols * 4;
      for (let col = 0; col < cols; col += 1, source += 4, dest += 4) {
        if (!pixels.data[source + 3]) continue;
        for (let channel = 0; channel < 3; channel += 1) {
          const s = pixels.data[source + channel] >> 3;
          const d = target.data[dest + channel] >> 3;
          const result = mode === 2 ? (d * power + s * (16 - power)) >> 4 : Math.min(31, d + s);
          target.data[dest + channel] = (result * 255 / 31) | 0;
        }
      }
    }
    context.putImageData(target, x, y);
  }

  function paintMixedScene(tiles, poses, x, y, lightDepth, lightColor) {
    drawForegrounds([]);
    drawSprites([]);
    light.hidden = true;
    const operations = tiles.map(([depth, mode, power, left, top, , , path]) => [depth * 3, () => {
      const image = drawable(path);
      if (image && mode) blendForeground(image, mode, power, left - x, top - y);
      else if (image) context.drawImage(image, left - x, top - y);
    }]);
    for (const pose of poses) {
      const [sheet, sx, sy, w, h] = pose.rect;
      const image = drawable(stage.sheets[sheet].image);
      if (image) operations.push([Math.round(pose.depth) * 3 + 2, () =>
        context.drawImage(image, sx, sy, w, h, Math.round(pose.x - x), Math.round(pose.y - y), w, h)]);
    }
    if (lightColor) operations.push([Math.round(lightDepth) * 3 + 1, () => {
      context.fillStyle = lightColor;
      context.fillRect(0, 0, width, height);
    }]);
    operations.sort((a, b) => a[0] - b[0]);
    for (const [, draw] of operations) draw();
  }

  function blend(a, b, fraction) {
    return a + (b - a) * fraction;
  }

  function paint(from, to, fraction, clock, art) {
    context.fillStyle = '#000';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingEnabled = false;
    if (art) {
      drawSprites([]);
      drawForegrounds([]);
      light.hidden = true;
      const cinematic = drawable(art);
      if (cinematic) context.drawImage(cinematic, 0, 0, width, height);
      return;
    }
    const path = background(from);
    const grid = window.schoolMapGrid(path);
    const map = grid ? null : drawable(path);
    let x = Math.round(blend(from[2][0], to[2][0], fraction));
    let y = Math.round(blend(from[2][1], to[2][1], fraction));
    if (grid) {
      [x, y] = storyCamera(x, y, grid);
      for (const tile of visibleStoryTiles(grid, x, y, x + width, y + height)) {
        const art = drawable(tile.src);
        if (art) context.drawImage(art, tile.x - x, tile.y - y);
      }
    } else if (map) {
      [x, y] = storyCamera(x, y, { width: map.naturalWidth, height: map.naturalHeight });
      context.drawImage(map, -x, -y);
    }
    const destinations = new Map(to[3].map(actor => [actor[0], actor]));
    const origins = new Map(from[3].map(actor => [actor[0], actor]));
    // Saved event actor depths are camera-relative. The original draw queue uses world Y.
    const priority = (actor, shot) => actor[4] + (actor[0] < 1000 && shot[0] ? shot[2][1] + 2 : 0);
    const slots = new Set([...origins.keys(), ...destinations.keys()]);
    const actors = [...slots].map(slot => {
      const start = origins.get(slot), finish = destinations.get(slot);
      const actor = start || finish, target = finish || start;
      const depth = blend(priority(actor, start ? from : to), priority(target, finish ? to : from), fraction);
      return [slot, target[1], blend(actor[2], target[2], fraction), blend(actor[3], target[3], fraction), depth, actor[5], actor[6]];
    }).sort((left, right) => left[4] - right[4]);
    const [red, green, blue, opacity] = from[4].slice(0, 4).map((channel, axis) => blend(channel, to[4][axis], fraction));
    const lightDepth = from[4][4] ?? to[4][4] ?? Infinity;
    const lightColor = opacity > 0 ? `rgb(${red}% ${green}% ${blue}% / ${opacity / 16})` : '';
    const poses = spritePoses(actors, clock);
    const tiles = visibleForeground(window.schoolForegroundTiles(from[0], path), x, y, x + width, y + height);
    if (location.protocol !== 'file:' && tiles.some(tile => tile[1])) {
      paintMixedScene(tiles, poses, x, y, lightDepth, lightColor);
      return;
    }
    drawForegrounds(tiles, x, y);
    drawSprites(poses, x, y);
    light.hidden = !lightColor;
    light.style.zIndex = Number.isFinite(lightDepth) ? Math.round(lightDepth) * 3 + 1 : 2147483647;
    light.style.backgroundColor = lightColor;
  }

  function savePosition() {
    if (address !== location.href) return;
    const position = { chapter: chapters[chapterIndex].id, frame: playlist[index].offset, page: talk.page, timeline: 2 };
    saveStoryPreference('position', JSON.stringify(position));
    try { history.replaceState({ ...history.state, storyPosition: position }, ''); } catch {}
  }

  async function seek(target, replay = true, backwards = false, startPage = 0, atDialogue = false, overlapTicks = 0) {
    const request = ++revision;
    resumeAuto = null;
    cancelAnimationFrame(animation);
    movie.stop();
    updateMusicButton();
    status.hidden = true;
    index = Math.max(0, Math.min(playlist.length - 1, target));
    const { frame } = playlist[index];
    if (frame.kind !== 'battle') syncMusic(frame.music);
    const [last] = frame.stage;
    const steps = backwards || atDialogue ? [] : storyTimeline(frame);
    fastForward = !replay || speed.value === 'instant';
    const autoTicks = backwards ? 0 : frame.autoTicks;
    picker.value = chapters[chapterIndex].id;
    ending.hidden = true;
    if (!overlapTicks) talk.show(null);
    shown = false;
    try {
      await prepare(frame, fastForward ? [] : storySceneSteps(steps), last, request);
    } catch (error) {
      if (request !== revision) return;
      console.error(error);
      status.textContent = '無法讀取場景圖層，請再試一次。';
      status.hidden = false;
      return;
    }
    if (request !== revision) return;

    const final = stage.shots[last];
    let stamp, elapsed = 0, completed = 0, current = 0, lastTick = -1, pageStarted = 0;
    function draw(now) {
      if (request !== revision) return;
      if (stamp !== undefined && !closeDialog.open && speed.value !== 'instant') {
        elapsed += (now - stamp) * Number(speed.value) / 33;
      }
      stamp = now;
      while (steps[current]) {
        const [, , duration, path] = steps[current];
        if (path) {
          talk.show(null);
          audio.pause();
          movie.start(path, () => {
            updateMusicButton();
            syncMusic(cue);
            completed += duration;
            current += 1;
            elapsed = completed;
            stamp = undefined;
            lastTick = -1;
            animation = requestAnimationFrame(draw);
          });
          updateMusicButton();
          return;
        }
        if (!fastForward && speed.value !== 'instant' && elapsed < completed + duration) break;
        completed += duration;
        current += 1;
      }
      elapsed = Math.max(elapsed, completed);
      const tick = Math.floor(elapsed);
      if (tick === lastTick && speed.value !== 'instant') {
        animation = requestAnimationFrame(draw);
        return;
      }
      lastTick = tick;
      if (overlapTicks && (tick >= overlapTicks || !steps[current])) {
        talk.show(null);
        overlapTicks = 0;
      }
      if (speed.value !== 'instant' && steps[current]) {
        const [from, to, duration] = steps[current];
        const local = tick - completed;
        paint(stage.shots[from], stage.shots[to], local / duration, stage.shots[from][5] + local);
      } else {
        if (!shown) {
          if (frame.kind === 'battle') {
            shown = true;
            step(backwards ? -1 : 1);
            return;
          }
          ending.hidden = frame.kind !== 'end' || Number.isInteger(frame.captionOffset);
          if (ending.hidden && frame.kind !== 'art') talk.show(frame, backwards, startPage);
          savePosition();
          shown = true;
          pageStarted = tick;
        }
        if (frame.kind === 'end') {
          drawSprites([]);
          drawForegrounds([]);
          light.hidden = true;
          context.fillStyle = '#000';
          context.fillRect(0, 0, width, height);
          return;
        }
        paint(final, final, 0, final[5] + Math.max(0, tick - completed),
          frame.kind === 'art' ? frame.image : '');
        const auto = autoTicks && speed.value !== 'instant';
        const pageCount = talk.pageCount;
        const pageTicks = autoTicks / pageCount;
        if (auto && frame.nowait && talk.page === pageCount - 1 && !closeDialog.open &&
            playlist[index + 1]?.frame.stage[1].length) {
          seek(index + 1, true, false, 0, false, Math.max(1, Math.ceil(pageTicks - (tick - pageStarted))));
          return;
        }
        if (auto && !closeDialog.open && tick >= pageStarted + pageTicks) {
          step(1);
          if (request !== revision) return;
          pageStarted += pageTicks;
        }
        if (speed.value === 'instant') {
          if (autoTicks) resumeAuto = () => {
            stamp = undefined;
            lastTick = -1;
            animation = requestAnimationFrame(draw);
          };
          return;
        }
        if (!auto && (frame.kind === 'art' || !final[3].some(actor => sprites[actor[1]].frames.length > 1))) return;
      }
      animation = requestAnimationFrame(draw);
    }
    draw(performance.now());
  }

  async function selectChapter(target, atEnd = false, backwards = false) {
    if (target < 0 || target >= chapters.length) return;
    if (target === chapterIndex) {
      seek(atEnd ? playlist.length - 1 : 0, !atEnd, backwards);
      return;
    }
    const request = ++revision;
    cancelAnimationFrame(animation);
    movie.stop();
    status.hidden = true;
    const chapter = chapters[target];
    try {
      const next = await loadChapter(chapter.id);
      if (request !== revision) return;
      stage = next;
      playlist = playableStoryFrames(stage.frames);
      sprites = spriteClips(stage.clips);
      chapterIndex = target;
      seek(atEnd ? playlist.length - 1 : 0, !atEnd, backwards);
    } catch (error) {
      if (request !== revision) return;
      console.error(error);
      seek(index, false, false, talk.page);
      status.textContent = `無法讀取「${chapter.title}」，請再試一次。`;
      status.hidden = false;
    }
  }

  function step(direction) {
    if (movie.active) return;
    if (!shown && direction > 0) {
      fastForward = true;
      return;
    }
    if (shown && talk.turn(direction, speed.value === 'instant')) {
      savePosition();
      return;
    }
    if (index + direction < 0 || index + direction >= playlist.length) {
      selectChapter(chapterIndex + direction, direction < 0, direction < 0);
      return;
    }
    seek(index + direction, direction > 0, direction < 0);
  }

  picker.addEventListener('change', () => selectChapter(chapters.findIndex(chapter => chapter.id === picker.value)));
  speed.addEventListener('change', () => {
    if (speed.value === 'instant' && !shown) fastForward = true;
    if (speed.value !== 'instant' && resumeAuto) {
      resumeAuto();
      resumeAuto = null;
    }
  });
  updateMusicButton();
  sound.listen(() => {
    updateMusicButton();
    syncMusic(cue);
  }, { signal: abort.signal });
  musicButton.addEventListener('click', () => sound.setEnabled(!sound.enabled));
  player.querySelector('[data-close]').addEventListener('click', close);
  screen.addEventListener('pointerdown', () => { ignoreMovieClick = movie.active; });
  screen.addEventListener('click', () => {
    if (!ignoreMovieClick) step(1);
    ignoreMovieClick = false;
  });
  player.addEventListener('pointermove', revealToolbar);
  player.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') revealToolbar();
  });
  player.addEventListener('contextmenu', event => {
    event.preventDefault();
    if (closeDialog.open || movie.active) return;
    closeDialog.returnValue = '';
    closeDialog.showModal();
  });
  closeDialog.addEventListener('close', () => {
    if (closeDialog.returnValue === 'close') close();
  });
  window.addEventListener('keydown', event => {
    if (closeDialog.open || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== 'Escape' && event.target instanceof HTMLSelectElement) return;
    switch (event.key) {
      case 'Escape': close(); break;
      case 'ArrowLeft': step(-1); break;
      case 'ArrowRight': step(1); break;
      case 'Home': selectChapter(0); break;
      case 'End': selectChapter(chapters.length - 1, true); break;
      default: return;
    }
    event.preventDefault();
  }, { signal: abort.signal });
  function sizeStage() {
    screen.style.setProperty('--story-scale', String(screen.getBoundingClientRect().width / width));
    talk.resize();
  }
  sizeStage();
  const resize = new ResizeObserver(sizeStage);
  resize.observe(screen);
  window.addEventListener('archive:navigate', () => {
    revision += 1;
    movie.stop();
    syncMusic(undefined);
    cancelAnimationFrame(animation);
    clearTimeout(toolbarTimer);
    resize.disconnect();
    abort.abort();
  }, { once: true });
  seek(first, !resume, false, page, resumeDialogue);
};
