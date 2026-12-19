'use strict';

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
    const size = window.schoolMapSize(from[0]);
    if (!grid) paths.add(path);
    const bounds = grid || (size && { width: size[0], height: size[1] });
    if (bounds) {
      const [x1, y1] = storyCamera(...from[2], bounds);
      const [x2, y2] = storyCamera(...to[2], bounds);
      const view = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2) + storyWidth, Math.max(y1, y2) + storyHeight];
      if (grid) for (const tile of visibleStoryTiles(grid, ...view)) paths.add(tile.src);
      for (const tile of visibleForeground(window.schoolForegroundTiles(from[0], path), ...view)) {
        paths.add(window.schoolForegroundImage(tile[7]));
      }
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
    image.src = window.schoolMapSource(path);
    images.set(path, { image, ready: image.decode().catch(() => {}) });
  }
  return images.get(path).ready;
}

function unpackStoryIndex(index) {
  if (!index.webp) return index;
  const strings = index.strings.concat(index.webp.map(name => `assets/images/${name}.webp`));
  const maps = Object.fromEntries(Object.entries(index.maps).map(([scene, path]) => [scene, strings[path]]));
  const sheets = index.sheets.map(([path, width, height]) => ({ image: strings[path], width, height }));
  return { ...index, strings, maps, sheets };
}

function unpackStoryStage(last, durations) {
  if (Array.isArray(last)) return last;
  // Positive durations use one shot, negative durations a pair of shots.
  let cursor = last;
  const steps = durations.reverse().map(ticks => {
    const end = cursor - 1;
    cursor = ticks < 0 ? end - 1 : end;
    return [cursor, end, Math.abs(ticks)];
  });
  return [last, steps.reverse()];
}

function unpackStoryChapter(data, { sharedClips = {}, strings } = {}) {
  if (!data.actorSets) return data;
  const { actorSets } = data;
  let { actors, frameMetadata, clips, views } = data;
  const text = value => Number.isInteger(value) ? strings[value] : value;
  if (data.backgrounds) {
    views = views.map(([background, camera, light]) =>
      [...data.backgrounds[background].map(text), camera, data.lights[light]]);
  }
  let shotEntries;
  if (data.shotRuns) {
    actors = actors.map(([slot, clip, x, y, depth, tick = 0, loop = true]) => [slot, clip, x, y, depth, tick, loop]);
    frameMetadata = frameMetadata.map(([context, speaker, extra]) => {
      const fields = { ...data.settings[context], ...data.speakers[speaker] };
      if (data.backgrounds) {
        for (const key of ['scene', 'image', 'speaker', 'portrait']) {
          if (key in fields) fields[key] = text(fields[key]);
        }
        extra = data.captions[extra];
      }
      return { ...fields, ...extra };
    });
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
  const frames = data.backgrounds
    ? data.frames.map(([line, metadata, last, ...steps]) =>
      ({ text: text(line), stage: unpackStoryStage(last, steps), ...frameMetadata[metadata] }))
    : data.frames.map(([text, stage, metadata]) => ({ text, stage, ...frameMetadata[metadata] }));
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
  const story = unpackStoryIndex(window.SCHOOL_STORY_INDEX);
  const { chapters, sheets, maps } = story;
  const chunks = window.SCHOOL_STORY_CHAPTERS ??= Object.create(null);
  async function loadChapter(chapterId) {
    if (!chunks[chapterId]) await loadScript(`assets/data/story/${chapterId}.js`);
    const chunk = chunks[chapterId];
    if (!chunk) throw new Error(`Story chapter is missing: ${chapterId}`);
    if (chunk.atlasPaths) return chunk;
    const chapter = unpackStoryChapter(chunk, story);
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
  const paths = storyFrameImages(frame, sequence, last, stage, maps);
  await Promise.all([
    window.loadSchoolDialogueFont(),
    ...Array.from(paths, path => loadStoryImage(images, path)),
  ]);
  return { images, stage, chapters, maps, chapterIndex, offset, page, resume, resumeDialogue, loadChapter };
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

window.renderSchoolStory = function ({ main, close, prepared, storyPositionKey }) {
  const { h, img: portrait } = window.createSchoolImages(window.SCHOOL_SPRITES);
  const { images, chapters, maps, offset, page, resume, resumeDialogue, loadChapter } = prepared;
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

  function prepare(frame, steps, last) {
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

  function spritePoses(actors, clock, cameraX, cameraY) {
    return actors.flatMap(([slot, clip, ax, ay, depth, start, loop]) => {
      const [rect, ox, oy] = spriteFrame(clip, clock - start, loop);
      if (!rect) return [];
      // Only scripted animations and movie frames use (0, 0) as a screen anchor.
      const fixed = (slot >= 1000 && slot < 2000 || slot === 3000) && ax === 0 && ay === 0;
      return [{ slot, rect, x: (fixed ? cameraX : ax) + ox, y: (fixed ? cameraY : ay) + oy, depth }];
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
      const [, , , left, top, , , crop] = tile;
      const key = tile.join('/');
      visible.add(key);
      if (!foregroundNodes.has(key)) {
        const image = document.createElement('span');
        image.className = 'story-foreground pixel-sprite';
        image.setAttribute('aria-hidden', 'true');
        image.style.cssText = window.schoolForegroundStyle(tile);
        image.style.backgroundImage = `url("${window.schoolForegroundImage(crop)}")`;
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

  function blendForeground(image, tile, left, top) {
    const [, mode, power, , , w, h, crop] = tile;
    let pixels = foregroundPixels.get(crop);
    if (!pixels) {
      const [, sx, sy] = crop;
      const sample = document.createElement('canvas');
      sample.width = w;
      sample.height = h;
      const source = sample.getContext('2d', { willReadFrequently: true });
      source.drawImage(image, sx, sy, w, h, 0, 0, w, h);
      pixels = source.getImageData(0, 0, w, h);
      foregroundPixels.set(crop, pixels);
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
    const operations = tiles.map(tile => [tile[0] * 3, () => {
      const [, mode, , left, top, w, h, crop] = tile;
      const image = drawable(window.schoolForegroundImage(crop));
      if (image && mode) blendForeground(image, tile, left - x, top - y);
      else if (image) context.drawImage(image, crop[1], crop[2], w, h, left - x, top - y, w, h);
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
    const poses = spritePoses(actors, clock, x, y);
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
    try { localStorage.setItem(storyPositionKey, JSON.stringify(position)); } catch {}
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
      await prepare(frame, fastForward ? [] : storySceneSteps(steps), last);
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

// Archive data
schoolData({"chapters":[{"id":"1-1","day":"第一天","title":"轉學的第一天"},{"id":"1-2","day":"第一天","title":"保健室與風紀委員"},{"id":"1-3","day":"第一天","title":"午休與屋頂便當"},{"id":"1-4","day":"第一天","title":"學生會辦公室的爆炸"},{"id":"1-5","day":"第一天","title":"深夜的召喚儀式"},{"id":"2-1","day":"第二天","title":"父親的委託"},{"id":"2-2","day":"第二天","title":"鐘聲與播音室鑰匙"},{"id":"2-3","day":"第二天","title":"洗腦電波"},{"id":"2-4","day":"第二天","title":"保健室遭襲"},{"id":"2-5","day":"第二天","title":"救援艾琳與聲紋鎖"},{"id":"2-6","day":"第二天","title":"鐘塔下的攻防"},{"id":"2-7","day":"第二天","title":"禁閉室裡的沈麗"},{"id":"2-8","day":"第二天","title":"蕙與即興舞台劇"},{"id":"2-9","day":"第二天","title":"拷問室與舊校舍"},{"id":"2-10","day":"第二天","title":"千香的學生名冊"},{"id":"2-11","day":"第二天","title":"舊校舍下的月台"},{"id":"2-12","day":"第二天","title":"電容器與西部校區"},{"id":"2-13","day":"第二天","title":"巨妖樹與游擊隊"},{"id":"2-14","day":"第二天","title":"螺旋塔上的艾琳"},{"id":"2-15","day":"第二天","title":"研究基地與解毒音樂"},{"id":"2-16","day":"第二天","title":"冷凍室的強化人間"},{"id":"2-17","day":"第二天","title":"千香與芸雁"},{"id":"2-18","day":"第二天","title":"逃出研究基地"},{"id":"2-19","day":"第二天","title":"全校解除洗腦"},{"id":"3-1","day":"第三天","title":"安妮的來訪"},{"id":"3-2","day":"第三天","title":"校長的私宅"},{"id":"3-3","day":"第三天","title":"機場決戰"},{"id":"3-4","day":"第三天","title":"重逢"}],"sheets":[[459,648,680],[457,2048,4092],[453,2048,4096],[454,2048,4095],[423,484,39],[438,320,200],[455,2048,4079],[456,2041,598],[458,1870,1899],[424,171,25],[425,641,2009],[426,88,308],[431,51,142],[432,962,2612],[433,1604,200],[434,320,200],[435,2622,200],[427,320,200],[428,1660,71],[429,1058,850],[430,2888,401],[436,330,525],[437,1698,803],[439,641,2009],[440,320,200],[446,962,3014],[447,1925,200],[448,1283,200],[441,320,200],[442,320,200],[443,767,1521],[444,320,200],[445,962,1004],[449,320,200],[450,641,1477]],"sharedClips":{"8":[[[0,286,503,25,36],151,78,6]],"11":[[[0,156,503,25,36],151,78,6]],"12":[[[0,350,333,25,37],151,77,6],[[0,358,576,23,35],152,78,6],[[0,324,447,25,37],151,77,6],[[0,286,576,23,35],152,78,6]],"16":[[[0,350,371,25,37],151,77,6],[[0,310,576,23,35],152,78,6],[[0,376,371,25,37],151,77,6],[[0,478,576,23,35],152,78,6]],"28":[[[0,364,540,25,35],151,79,6],[[0,430,612,23,33],152,80,6],[[0,338,540,25,35],151,79,6],[[0,144,647,23,33],152,80,6]],"29":[[[0,286,540,25,35],151,79,6],[[0,454,612,23,33],152,80,6],[[0,52,540,25,35],151,79,6],[[0,72,647,23,33],152,80,6]],"32":[[[0,156,576,25,35],151,79,6],[[0,24,647,23,33],152,80,6],[[0,546,540,25,35],151,79,6],[[0,550,612,23,33],152,80,6]],"34":[[[0,26,540,25,35],151,79,6],[[0,0,647,23,33],152,80,6],[[0,104,540,25,35],151,79,6],[[0,598,612,23,33],152,80,6]],"35":[[[0,582,576,25,34],151,80,6]],"36":[[[0,608,576,25,34],151,80,6]],"44":[[[0,78,612,25,34],151,80,6]],"73":[[[0,350,409,25,37],151,77,6],[[0,430,576,23,35],152,78,6],[[0,376,447,25,37],151,77,6],[[0,382,576,23,35],152,78,6]],"74":[[[0,104,503,25,36],151,78,6]],"75":[[[0,156,612,25,34],151,80,6]],"77":[[[0,234,503,25,36],151,78,6]],"90":{"poses":[[[6,745,3761,61,100],185,70,2],[[6,1985,3683,61,100],185,70,2],[[6,320,3775,61,100],185,70,2],[[6,811,3660,61,100],185,70,2],[[6,1840,3784,61,99],185,71,2],[[2,1907,3752,61,99],185,71,2],[[6,811,3862,61,98],185,72,2],[[6,1207,3785,61,98],185,72,2],[[6,1283,3884,61,98],185,72,2],[[6,1207,3884,61,98],185,72,2],[[2,1982,3527,61,99],185,71,2],[[6,1964,3784,61,99],185,71,2],[[6,1511,3784,60,99],186,71,2],[[6,943,3784,60,99],186,71,2],[[6,1283,3785,61,98],185,72,2],[[6,877,3861,61,98],185,72,2],[[6,1435,3785,61,97],185,73,2],[[6,1026,3557,61,97],185,73,2],[[6,1359,3884,61,97],185,73,2],[[6,1435,3883,61,97],185,73,2],[[6,811,3761,60,100],185,71,2],[[6,632,2937,53,102],190,68,62],[[6,811,3351,52,102],189,68,3],[[6,745,3351,59,102],182,68,3],[[6,745,3145,62,102],179,68,4],[[6,745,3248,60,102],181,68,4],[[6,877,3351,51,102],190,68,3],[[6,811,3557,51,102],190,68,4],[[6,877,3248,51,102],190,68,4],[[6,877,3145,51,102],190,68,3],[[6,811,3454,51,102],190,68,2],[[6,632,2937,53,102],190,68,30],[[6,1435,3883,61,97],185,73,12]],"order":[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,24,25,26,27,28,27,28,29,30,31,20,32]},"91":{"poses":[[[7,1859,97,72,90],180,79,3],[[7,1713,97,72,90],180,79,3],[[7,1786,97,72,90],180,79,3],[[7,1888,190,72,89],180,80,3],[[7,374,281,71,88],181,81,3],[[7,1564,281,71,87],181,82,3],[[7,1492,281,71,87],181,82,3],[[7,229,281,72,88],180,81,3],[[7,1815,190,72,89],180,80,3],[[7,1420,281,71,87],181,82,3]],"order":[0,1,2,3,4,5,6,7,8,0,1,2,3,4,5,6,7,8,0,1,2,3,4,5,6,7,8,0,1,2,3,4,5,6,7,8,0,1,2,3,4,5,9,7,8]},"104":[[[0,298,371,25,37],151,77,6],[[0,526,576,23,35],152,78,6],[[0,298,333,25,37],151,77,6],[[0,406,576,23,35],152,78,6]],"148":[[[0,505,201,25,40],151,74,6]],"151":[[[0,119,415,25,40],151,74,6]],"517":[[[0,119,333,25,40],151,74,6]]},"maps":{"AIRP1":192,"AIRP3":193,"ASTRO":194,"BASCH1":195,"BASCH4":196,"BASCH7":197,"BASCH8":198,"BASCH9":199,"BEAK":200,"BEAK2":201,"BEAK3":202,"BELL1":203,"BELL3F":205,"BELL4":206,"CLUB1":207,"CLUB1F":208,"CLUB21":209,"CLUB3":210,"CLUB6":211,"COLL2F":212,"CURIO":214,"ESCH1F":215,"ESCH2F":216,"ESCH3F":217,"ESCH4F":218,"GOV1":219,"GOV1F":220,"GOV3F":221,"GOV5":222,"GOV6":223,"GOV7":224,"GYM10":225,"GYM11":226,"HALL1":227,"HOME1":228,"HOME2":229,"INST5":230,"INST7":231,"JUNG1":232,"JUNG5":233,"JUNG7":234,"JUNG8":235,"JUNG9":236,"LIB1F":237,"LIB2":238,"LIBGF":239,"N_SHOP":240,"OSCH0A":241,"OSCH2A":242,"OSCH3A":243,"PASCH1B":244,"PASCH2F":246,"PASCH3F":247,"PERI2":248,"PILL":249,"RECE":251,"SCH2A":252,"SCH2D":253,"SCH3A":254,"SCH3D":254,"SCH4":255,"SCH5":256,"SCH_A":257,"SCH_B":258,"SCH_C":259,"SCH_D":260,"SCREW1":261,"SCREW3":262,"SCREW5":263,"SPI1":264,"SPI10":265,"SPI11":266,"SPI12":267,"SPI13":268,"SPI3":269,"SPI5":270,"SPI6":271,"SPI_1B":273,"SPI_2B":274,"SPI_A":275,"SPI_B":276,"SPI_C":277,"TEST":286,"TREE":287,"TUN5":288,"TUN7":289,"TUN8":290,"WDORM41":291,"WILD1":292,"WILD2":293,"WILD3":294,"WSCH3F":295,"WSCH4F":296},"strings":["高天翔","白芸雁","GOV1","BASCH7","正治","BEAK2","SCH_A","敏敏","BASCH9","SCREW5","安妮","TEST","SCH2D","BELL2","艾琳","沈麗","PILL","CLUB1FN","WSCH4F","HOME2","GYM11","管萍香","AIRP1","『............』","SCH_C","GOV1F","蕙","貝瑞塔","COLL3F","ESCH4F","TREE","INST5","校長","OSCH2A","WILD1","COLL2F","POW1","SPI8","SPI_B","『嗯。』","BELL3F","SPI5","RECE","LIB2","CURIO","SPI12","SPI3","PERI2","『咦！？』","SPI_C","CLUB1","修一","TUN7","CLUB3","WDORM41","阿福","蝙蝠","辛格","WILD2","N_SHOP","Krsnik","謎之小姐","『怎麼了？』","BELL4","BASCH8","JUNG1","TUN8","HALL1","翔的老爸","BASCH1","『什麼？』","教務主任","GOV7","『如何？』","BELL1","SCREW3","SPI10","GOV5","『咦？』","謎之男","ESCH3F","SCH5","PASCH1B","BASCH4","風紀隊長","INST7","學生會長","謎之女巫","『....","大龍","SPI_A","BEAK","『是。』","JUNG5","『什麼意思？』","CLUB21","阿婆","謎之隊長","謎之女學生","冰島惡夢的兒子","明良","SPI6","SPI11","好心的英文老師","PASCH3F","PLATL1","HOME1","國文老師","『....嗯。』","千香","『阿翔！』","SCH4","『好。』","異珍堂老闆","風紀委員男","『這是....？』","CLUB6","『小芸！』","『OK。』","『DAMN！』","WILD3","ASTRO","BEAK3","『吱吱！』","『沒有。』","柯特","AIRP3","教務處小姐","『謝謝。』","OSCH0A","謎之聲音B","『阿翔。』","『沒問題。』","男學生","歌迷中","『沒錯。』","羅曼諾夫","『嗯....』","『好！』","怪異老頭","謎之委託人","謎之學生","謎之女性","『什麼事？』","『你說什麼？』","『為什麼？』","謎之人物","『怎麼辦？』","『吱。』","『怎麼說？』","SCH2A","『這....』","『誰？』","『吱吱。』","像是正治的學生","『怎麼？』","『啊！？』","TUN5","『哇！』","啊！』","SPI1","『哇！！！』","『謝謝老師。』","『知道了。』","ESCH1F","『嘿嘿。』","!","『....就是這麼回事。』","『....什麼意思？』","『可是....』","CLUB1F","謎之聲音A","『糟了！』","！？","『....唉。』","『走吧。』","WSCH3F","『阿翔....』","『....好。』","『正治。』","『說的也是。』","宏美","『當真？』","SCH_B","『這是....』","『耶！』","不明機器","親衛隊男","親衛隊員","GOV6","學生委員","『！？』"],"webp":["maps/airp1","maps/airp3","maps/astro","maps/basch1","maps/basch4","maps/basch7","maps/basch8","maps/basch9","maps/beak","maps/beak2","maps/beak3","maps/bell1","maps/bell2","maps/bell3f","maps/bell4","maps/club1","maps/club1f","maps/club21","maps/club3","maps/club6","maps/coll2f","maps/coll3f","maps/curio","maps/esch1f","maps/esch2f","maps/esch3f","maps/esch4f","maps/gov1","maps/gov1f","maps/gov3f","maps/gov5","maps/gov6","maps/gov7","maps/gym10","maps/gym11","maps/hall1","maps/home1","maps/home2","maps/inst5","maps/inst7","maps/jung1","maps/jung5","maps/jung7","maps/jung8","maps/jung9","maps/lib1f","maps/lib2","maps/libgf","maps/n_shop","maps/osch0a","maps/osch2a","maps/osch3a","maps/pasch1b","maps/pasch1g","maps/pasch2f","maps/pasch3f","maps/peri2","maps/pill","maps/platl1","maps/rece","maps/sch1a","maps/sch2b","maps/sch3a","maps/sch4","maps/sch5","maps/sch_a","maps/sch_b","maps/sch_c","maps/sch_d","maps/screw1","maps/screw3","maps/screw5","maps/spi1","maps/spi10","maps/spi11","maps/spi12","maps/spi13","maps/spi3","maps/spi5","maps/spi6","maps/spi8","maps/spi_1b","maps/spi_2b","maps/spi_a","maps/spi_b","maps/spi_c","maps/state-bell2-0-0","maps/state-club1fn-0-0","maps/state-club1fn-0-1","maps/state-coll3f-0-0","maps/state-pasch1g-0-0","maps/state-platl1-0-0","maps/state-pow1-0-0","maps/state-spi8-0-0","maps/test","maps/tree","maps/tun5","maps/tun7","maps/tun8","maps/wdorm41","maps/wild1","maps/wild2","maps/wild3","maps/wsch3f","maps/wsch4f","motion/event-0065-000-000","motion/event-0065-001-001","motion/event-0065-002-002","motion/event-0066-000-000","motion/event-0066-001-001","motion/event-0066-002-002","motion/event-0066-003-003","motion/event-0066-004-004","motion/event-0067-000-000","motion/event-0067-001-001","motion/event-0067-002-003","motion/event-0067-004-004","motion/event-0068-000-000","motion/event-0068-001-001","motion/event-0068-002-002","motion/event-0068-003-003","motion/event-0068-004-004","motion/event-0068-005-005","motion/event-0069-000-000","motion/event-0069-001-001","motion/event-0069-002-002","motion/event-0069-003-003","motion/event-0069-004-004","motion/event-0070-000-000","motion/event-0070-001-001","motion/event-0070-002-002","motion/event-0071-000-000","motion/event-0071-001-001","motion/event-0071-002-002","motion/event-0071-003-003","motion/event-0072-000-000","motion/event-0072-001-001","motion/event-0106-000-000","motion/event-0106-001-001","motion/event-0106-002-002","motion/event-0106-003-003","motion/event-0106-004-004","motion/event-0106-005-005","motion/event-0106-006-006","motion/event-0106-007-007","motion/event-0106-008-008","motion/event-0106-009-009","motion/event-0106-010-010","motion/event-0107-000-000","motion/event-0107-001-001","motion/event-0107-002-002","motion/event-0107-003-003","motion/event-0107-004-004","motion/event-0107-005-005","motion/event-0107-006-006","motion/event-0107-007-007","motion/event-0107-008-008","motion/event-0107-009-009","motion/event-0107-010-010","motion/event-0108-000-000","motion/event-0108-001-001","motion/event-0108-003-003","motion/event-0108-004-004","motion/event-0108-005-005","motion/event-0109-000-000","motion/event-0109-001-001","motion/event-0110-000-000","motion/event-0110-001-001","motion/event-0110-002-002","motion/event-0110-003-003","motion/event-0110-004-004","motion/event-0110-005-005","motion/event-0111-000-000","motion/event-0111-001-001","motion/event-0111-002-002","motion/event-0111-003-003","motion/event-0111-004-004","motion/event-0111-005-005","motion/event-0111-006-006","motion/event-0111-007-007","motion/event-0159-000-000","motion/event-0159-001-001","motion/event-0159-002-002","motion/event-0159-003-003","motion/event-0159-004-004","motion/event-0159-005-005","motion/event-0160-000-000","motion/event-0160-002-002","motion/event-0161-000-000","motion/event-0161-001-001","motion/event-0162-000-000","motion/event-0162-001-001","motion/event-0162-003-003","motion/event-0163-000-000","motion/event-0163-001-001","motion/event-0163-002-002","motion/event-0163-003-003","motion/event-0163-004-004","motion/event-0164-000-000","motion/event-0164-001-001","motion/event-0164-002-002","motion/event-0164-003-003","motion/event-0164-004-004","motion/event-0164-005-005","motion/event-0165-000-000","motion/event-0165-001-001","motion/event-0165-002-002","motion/event-0165-003-003","motion/event-0165-004-004","motion/event-0165-005-005","motion/event-0165-006-006","motion/event-0165-007-007","motion/event-0165-008-008","motion/event-0166-000-000","motion/event-0166-001-001","motion/event-0166-002-002","motion/event-0166-003-003","motion/event-0166-004-004","motion/event-0166-005-005","motion/event-0167-000-000","motion/event-0167-001-001","motion/event-0167-002-002","motion/event-0167-003-003","motion/event-0167-004-004","motion/event-0168-000-000","motion/event-0168-001-001","motion/event-0168-002-002","motion/event-0168-003-003","motion/event-0168-004-004","motion/event-0168-005-005","motion/event-0169-000-000","story-effects-4-1-1","story-effects-4-1-4","story-effects-4-1-5","story-effects-4-2-1","story-effects-4-2-12","story-effects-4-2-14","story-effects-4-2-17","story-effects-4-2-19","story-effects-4-2-2","story-effects-4-2-3","story-effects-4-2-7","story-effects-4-2-8","story-effects-4-2-9","story-effects-4-3-2","story-effects-4-3-3","story-effects-5-1-4","story-effects-5-1-5","story-effects-5-2-1","story-effects-5-2-12","story-effects-5-2-15","story-effects-5-2-17","story-effects-5-2-18","story-effects-5-2-19","story-effects-5-2-3","story-effects-5-2-7","story-effects-5-2-9","story-effects-5-3-2","story-effects-5-3-3","story-ending-1","story-ending-2","story-sprites-2","story-sprites-3","story-sprites-6","story-sprites-7","story-sprites","story-walking-later","story-walking-start"]});
