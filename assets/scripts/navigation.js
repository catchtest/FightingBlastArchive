'use strict';

window.createSchoolImages = function (spriteData) {
  const h = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const local = value => typeof value === 'string' && value && !/^(?:[A-Za-z][\w+.-]*:|[/\\])|(?:^|[/\\])\.\.(?:[/\\]|$)/.test(value) ? value : '';

  function sheetFor(rect) {
    const [index, x, y, width, height] = Array.isArray(rect) ? rect : [];
    const sheet = spriteData.sheets?.[index];
    if (!sheet || !local(sheet.image) || ![index, x, y, width, height].every(Number.isInteger) ||
        index < 0 || x < 0 || y < 0 || width <= 0 || height <= 0 ||
        x + width > sheet.width || y + height > sheet.height) return null;
    return sheet;
  }

  function sprite(rect, label = '', scale = 1, lazy = false) {
    const sheet = sheetFor(rect);
    if (!sheet) return '';
    const [, x, y, width, height] = rect;
    const factor = Number.isFinite(scale) && scale > 0 && scale <= 3 ? scale : 1;
    const url = new URL(sheet.image, document.baseURI).href.replace(/["\\]/g, '\\$&');
    const style = [
      `--sprite-width:${width}px`, `--sprite-height:${height}px`,
      `--sprite-x:${-x}px`, `--sprite-y:${-y}px`,
      `--sheet-width:${sheet.width}px`, `--sheet-height:${sheet.height}px`,
      `--sprite-default-scale:${factor}`,
      ...(lazy ? [] : [`background-image:url("${url}")`])
    ].join(';');
    const deferred = lazy ? ` data-sprite-src="${h(url)}"` : '';
    return `<span class="pixel-sprite"${label ? ` role="img" aria-label="${h(label)}"` : ' aria-hidden="true"'}${deferred} style="${h(style)}"></span>`;
  }

  function img(src, alt = '', options = '', allowSprite = true) {
    const safe = local(src);
    if (!safe) return '';
    const packed = allowSprite && sprite(spriteData.images?.[safe], alt, 1, options.includes('loading="lazy"'));
    if (packed) return packed;
    const loading = /\bloading=/.test(options) ? '' : ' loading="lazy"';
    const decoding = /\bdecoding=/.test(options) ? '' : ' decoding="async"';
    return `<img src="${h(safe)}" alt="${h(alt)}"${loading}${decoding} ${options}>`;
  }

  return { h, local, sheetFor, sprite, img };
};

(() => {
  const main = document.querySelector('#content');

  const deferredMedia = '[data-image-src], [data-sprite-src]';

  function revealSchoolMedia(element) {
    if (element.dataset.imageSrc) {
      element.src = element.dataset.imageSrc;
      delete element.dataset.imageSrc;
    }
    if (element.dataset.spriteSrc) {
      element.style.backgroundImage = `url("${element.dataset.spriteSrc}")`;
      delete element.dataset.spriteSrc;
    }
  }

  const mediaObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      mediaObserver.unobserve(target);
      revealSchoolMedia(target);
    }
  }, { rootMargin: '128px' }) : null;

  function visitSchoolMedia(node, visit) {
    if (!(node instanceof Element)) return;
    if (node.matches(deferredMedia)) visit(node);
    for (const element of node.querySelectorAll(deferredMedia)) visit(element);
  }

  new MutationObserver(records => {
    for (const record of records) {
      if (mediaObserver) {
        for (const node of record.removedNodes) visitSchoolMedia(node, target => mediaObserver.unobserve(target));
      }
      for (const node of record.addedNodes) {
        visitSchoolMedia(node, mediaObserver ? target => mediaObserver.observe(target) : revealSchoolMedia);
      }
    }
  }).observe(main, { childList: true, subtree: true });

  visitSchoolMedia(main, mediaObserver ? target => mediaObserver.observe(target) : revealSchoolMedia);

  const skipLink = document.querySelector('.skip-link');
  const description = document.querySelector('meta[name="description"]');
  const navigationScript = document.currentScript.src;
  const shellVersion = new URL(navigationScript).searchParams.get('v');
  const stylesheet = document.querySelector('link[rel="stylesheet"]').href;
  const navLinks = new Map([...document.querySelectorAll('#navigation .nav-link')]
    .map(anchor => [anchor.dataset.pageLink, anchor]));
  const sectionPaths = new Map([...navLinks]
    .map(([section, anchor]) => [section, anchor.getAttribute('href') ?? anchor.dataset.navHref]));
  const archiveRoot = new URL('./', document.baseURI);
  const dataPath = new URL('assets/data/', archiveRoot).pathname;
  const dataTables = {
    'catalog.js': 'ARCHIVE', 'sprite-data.js': 'SCHOOL_SPRITES', 'details.js': 'SCHOOL_DETAILS',
    'maps.js': 'SCHOOL_MAPS', 'story-index.js': 'SCHOOL_STORY_INDEX',
    'save-editor.js': 'SCHOOL_SAVE_DATA'
  };
  window.schoolData = data => {
    const path = new URL(document.currentScript.src).pathname;
    const file = path.startsWith(dataPath) ? path.slice(dataPath.length) : '';
    if (file === 'sprite-data.js' && data.prefixes) {
      data.images = Object.fromEntries(data.images.map(([i, name, ...rect]) => [`${data.prefixes[i]}${name}.webp`, rect]));
      data.sheets = data.sheets.map(([name, width, height]) => ({ image: `assets/images/${name}.webp`, width, height }));
      delete data.prefixes;
    }
    if (Object.hasOwn(dataTables, file)) {
      window[dataTables[file]] = data;
      return;
    }
    const chunk = /^(scenes|story)\/([\w-]+)\.js$/.exec(file);
    if (!chunk) throw new Error(`Unknown archive data file: ${path}`);
    const table = chunk[1] === 'scenes' ? 'SCHOOL_SCENE_BUNDLES' : 'SCHOOL_STORY_CHAPTERS';
    (window[table] ??= Object.create(null))[chunk[2]] = data;
  };
  const sectionsByPath = new Map([...sectionPaths].map(([section, path]) => [new URL(path, archiveRoot).pathname, section]));
  const isFile = location.protocol === 'file:';
  const pages = new Map();
  const scripts = new Map();
  const scrollPositions = new Map();
  let activeNavLink = document.querySelector('#navigation [aria-current="page"]');
  activeNavLink?.removeAttribute('href');
  let reader;
  let revision = 0;
  let renderedAddress = location.href;
  let returnFromStory = '';

  const base = document.querySelector('base') || document.head.appendChild(document.createElement('base'));
  base.href = archiveRoot.href;
  history.scrollRestoration = 'manual';

  const storyPositionKey = `school-story-position:${archiveRoot.pathname}`;
  const soundKey = `school-story-music:${archiveRoot.pathname}`;
  const sound = new EventTarget();
  function readSound() {
    try { return localStorage.getItem(soundKey) !== 'off'; } catch { return true; }
  }
  let soundEnabled = readSound();
  window.schoolMusicSound = {
    get enabled() { return soundEnabled; },
    setEnabled(value) {
      soundEnabled = value;
      try { localStorage.setItem(soundKey, value ? 'on' : 'off'); } catch {}
      sound.dispatchEvent(new Event('change'));
    },
    listen(update, options) { sound.addEventListener('change', update, options); },
  };
  window.addEventListener('storage', event => {
    if (event.key !== soundKey && event.key !== null) return;
    soundEnabled = readSound();
    sound.dispatchEvent(new Event('change'));
  });

  const hasId = id => id !== null && id !== undefined && id !== '';
  const directoryPath = pathname => pathname.replace(/\/index\.html?$/, '/');

  function href(section, id) {
    const path = sectionPaths.get(section);
    const page = isFile ? path + 'index.html' : path;
    return page + (hasId(id) ? `?id=${encodeURIComponent(id)}` : '');
  }

  function getRoute(target) {
    if (target.protocol !== archiveRoot.protocol || target.host !== archiveRoot.host) return null;
    const section = sectionsByPath.get(directoryPath(target.pathname));
    if (!section) return null;
    return { section, id: target.searchParams.get('id'),
      frame: target.searchParams.get('frame'), page: target.searchParams.get('page'),
      timeline: target.searchParams.get('timeline') };
  }

  function scriptList(doc, id) {
    return [...(doc.getElementById(id)?.content.querySelectorAll('script[src]') || [])];
  }

  function readPage(doc, section) {
    const content = doc.querySelector('#content');
    if (doc.body.dataset.page !== section || !content) throw new Error(`Invalid archive page: ${section}`);
    return {
      title: doc.title,
      description: doc.querySelector('meta[name="description"]').content,
      content: [...content.children].filter(element => element.localName !== 'noscript')
        .map(element => element.cloneNode(true)),
      scripts: scriptList(doc, 'page-scripts'),
    };
  }

  function loadPage(section) {
    if (!pages.has(section)) {
      const url = new URL(sectionPaths.get(section), archiveRoot);
      pages.set(section, fetch(url).then(async response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        const matches = (selector, attribute, expected) => {
          const path = doc.querySelector(selector)?.getAttribute(attribute);
          return path && new URL(path, archiveRoot).href === expected;
        };
        if (!matches('#archive-navigation', 'src', navigationScript) || !matches('link[rel="stylesheet"]', 'href', stylesheet)) {
          throw new Error('The archive has been updated');
        }
        return readPage(doc, section);
      }).catch(error => {
        pages.delete(section);
        throw error;
      }));
    }
    return pages.get(section);
  }

  function loadScript(source) {
    const url = new URL(typeof source === 'string' ? source : source.getAttribute('src'), archiveRoot);
    if (shellVersion) url.searchParams.set('v', shellVersion);
    if (!scripts.has(url.href)) {
      scripts.set(url.href, new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = url.href;
        script.onload = resolve;
        script.onerror = () => {
          scripts.delete(url.href);
          script.remove();
          reject(new Error(`Could not load ${url}`));
        };
        document.head.append(script);
      }));
    }
    return scripts.get(url.href);
  }

  async function loadReader() {
    if (!reader) {
      await Promise.all(scriptList(document, 'reader-scripts').map(loadScript));
      reader ??= window.createArchiveReader({ main, href, navigateArchive, loadScript });
    }
    return reader;
  }

  function updateAddress(target, replace) {
    try {
      history[replace ? 'replaceState' : 'pushState'](replace ? history.state : null, '', target);
      return true;
    } catch (error) {
      if (!isFile || error.name !== 'SecurityError') throw error;
      location[replace ? 'replace' : 'assign'](target.href);
      return false;
    }
  }

  function navigateArchive(address, restoreScroll = false, source = null) {
    const target = new URL(address, archiveRoot);
    const route = getRoute(target);
    if (!route) return false;
    if (isFile) {
      target.pathname = new URL(href(route.section), archiveRoot).pathname;
      if (target.pathname !== location.pathname) {
        location.assign(target.href);
        return true;
      }
    }
    showPage(target, route, 'push', restoreScroll, source);
    return true;
  }

  function showStoryResume() {
    const index = main.querySelector('.story-index');
    let saved;
    try { saved = JSON.parse(localStorage.getItem(storyPositionKey)); } catch { return; }
    if (!index || !saved || !Number.isInteger(saved.frame) || saved.frame < 0) return;
    const chapter = [...index.querySelectorAll('.page-index a')]
      .find(link => new URL(link.href).searchParams.get('id') === saved.chapter);
    if (!chapter) return;
    const target = new URL(chapter.href);
    target.searchParams.set('frame', saved.frame);
    target.searchParams.set('page', Number.isInteger(saved.page) && saved.page > 0 ? saved.page : 0);
    if (saved.timeline) target.searchParams.set('timeline', saved.timeline);
    const resume = document.createElement('a');
    resume.className = 'button story-resume';
    resume.href = target.href;
    resume.textContent = `繼續上次觀看・${chapter.textContent}`;
    index.querySelector('h1').after(resume);
  }

  function showHomePortrait() {
    const members = main.querySelectorAll('.home-party .roster-entry');
    if (!members.length) return;
    const member = members[Math.floor(Math.random() * members.length)];
    const portrait = document.createElement('a');
    portrait.className = 'home-portrait';
    portrait.href = member.href;
    const image = new Image();
    image.alt = member.querySelector('.roster-name').textContent;
    image.src = member.querySelector('img').src;
    portrait.append(image);
    main.querySelector('.home-cover').append(portrait);
  }

  async function showPage(target, route, mode, restoreScroll = false, source = null) {
    const request = ++revision;
    if (!isFile) target.pathname = directoryPath(target.pathname);
    main.querySelector('[data-opening-story]')?.removeAttribute('data-opening-story');
    const chapterLink = route.section === 'story' && source?.matches('.walkthrough-step h3 a') ? source : null;
    chapterLink?.setAttribute('data-opening-story', '');
    main.setAttribute('aria-busy', 'true');
    try {
      const playingStory = route.section === 'story' && hasId(route.id);
      const usesReader = !['home', 'walkthrough', 'music', 'story', 'save-editor'].includes(route.section);
      let [page, app] = await Promise.all([loadPage(route.section), usesReader ? loadReader() : null]);
      if (request !== revision) return;
      const redirect = app?.redirect(route.section, route.id);
      if (redirect) {
        target = new URL(href(redirect.section, redirect.id), archiveRoot);
        if (isFile) {
          location[mode === 'push' ? 'assign' : 'replace'](target.href);
          return;
        }
        route = getRoute(target);
        page = await loadPage(route.section);
      }
      if (request !== revision) return;
      await Promise.all(page.scripts.filter(script => !script.hasAttribute('data-detail') || hasId(route.id)).map(loadScript));
      if (request !== revision) return;
      const progress = playingStory && mode !== 'push' ? history.state?.storyPosition : null;
      const prepared = playingStory
        ? await window.prepareSchoolStory(route.id, route, progress, loadScript)
        : await app?.prepare(route.section, route.id);
      if (request !== revision) return;
      if (target.href !== location.href && !updateAddress(target, mode !== 'push')) return;
      if (renderedAddress !== target.href) {
        scrollPositions.set(renderedAddress, {
          top: window.scrollY,
          mapLeft: main.querySelector('.atlas-viewport')?.scrollLeft
        });
        renderedAddress = target.href;
      }
      if (!playingStory) returnFromStory = target.href;
      window.dispatchEvent(new Event('archive:navigate'));
      window.suspendSchoolMusic?.(playingStory);
      document.body.dataset.page = route.section;
      skipLink.href = new URL('#content', target).href;
      const navLink = navLinks.get(route.section) ?? null;
      if (navLink !== activeNavLink) {
        if (activeNavLink) {
          activeNavLink.setAttribute('href', href(activeNavLink.dataset.pageLink));
          activeNavLink.removeAttribute('aria-current');
        }
        if (navLink) {
          navLink.removeAttribute('href');
          navLink.setAttribute('aria-current', 'page');
        }
        activeNavLink = navLink;
      }
      description.content = page.description;
      if (mode !== 'initial' || usesReader || playingStory) {
        main.replaceChildren(...page.content.map(element => document.importNode(element, true)));
        if (isFile) restoreFileLinks(main);
      }
      if (mode !== 'initial') window.scrollTo(0, 0);
      const title = playingStory ? '劇情' : app?.mount(route.section, route.id, prepared);
      if (playingStory) window.renderSchoolStory({
        main, prepared, storyPositionKey, close: () => navigateArchive(returnFromStory || href('story'), true)
      });
      if (route.section === 'home') showHomePortrait();
      if (route.section === 'music') window.mountSchoolMusic(main);
      if (route.section === 'save-editor') window.mountSchoolSaveEditor(main, href);
      if (route.section === 'story' && !playingStory) showStoryResume();
      document.title = title ? `${title}｜${page.title.split('｜').at(-1)}` : page.title;
      if (mode !== 'initial') {
        const savedScroll = mode === 'pop' || restoreScroll ? scrollPositions.get(target.href) : undefined;
        const fragment = route.section === 'walkthrough' && target.hash
          ? document.getElementById(target.hash.slice(1))
          : null;
        if (savedScroll) {
          const viewport = main.querySelector('.atlas-viewport');
          if (viewport && savedScroll.mapLeft !== undefined) viewport.scrollLeft = savedScroll.mapLeft;
          window.scrollTo(0, savedScroll.top);
        } else if (fragment) fragment.scrollIntoView();
        (fragment || main).focus({ preventScroll: true });
      }
    } catch (error) {
      if (request !== revision) return;
      console.error(error);
      if (mode === 'push' && target.href !== location.href) location.assign(target.href);
      else if (mode === 'pop') location.reload();
      else {
        const notice = document.createElement('p');
        notice.className = 'notice';
        notice.setAttribute('role', 'alert');
        notice.textContent = '無法載入圖鑑資料。請確認網站資料夾完整後重新整理。';
        main.append(notice);
      }
    } finally {
      if (request === revision) {
        chapterLink?.removeAttribute('data-opening-story');
        main.removeAttribute('aria-busy');
      }
    }
  }

  function restoreFileLinks(container) {
    for (const anchor of container.querySelectorAll('a[href]')) {
      if (anchor.getAttribute('href') === '#') continue;
      const target = new URL(anchor.href);
      const section = getRoute(target)?.section;
      if (section) {
        target.pathname = new URL(href(section), archiveRoot).pathname;
        anchor.href = target.href;
      }
    }
  }

  const initialTarget = new URL(location.href);
  const initialRoute = getRoute(initialTarget);
  pages.set(initialRoute.section, readPage(document, initialRoute.section));
  if (isFile) restoreFileLinks(document);

  skipLink.addEventListener('click', event => {
    event.preventDefault();
    main.focus();
  });
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const anchor = event.target.closest('a[href]');
    if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return;
    const destination = anchor.getAttribute('href');
    if (destination === '#' || (!destination.startsWith('#') && navigateArchive(anchor.href, false, anchor))) {
      event.preventDefault();
    }
  });
  window.addEventListener('popstate', () => {
    const target = new URL(location.href);
    const route = getRoute(target);
    if (route) showPage(target, route, 'pop');
  });
  showPage(initialTarget, initialRoute, 'initial');
})();
