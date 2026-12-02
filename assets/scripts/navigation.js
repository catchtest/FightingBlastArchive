(() => {
  'use strict';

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
    'encounters.js': 'SCHOOL_ENCOUNTERS', 'map-tiles.js': 'SCHOOL_MAP_TILES',
    'map-foregrounds.js': 'SCHOOL_MAP_FOREGROUNDS', 'story-index.js': 'SCHOOL_STORY_INDEX',
    'save-editor.js': 'SCHOOL_SAVE_DATA'
  };
  window.schoolData = data => {
    const path = new URL(document.currentScript.src).pathname;
    const file = path.startsWith(dataPath) ? path.slice(dataPath.length) : '';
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
    const path = sectionPaths.get(section === 'search' ? 'home' : section);
    const page = isFile ? path + 'index.html' : path;
    if (section === 'search') return `${page}?search=${encodeURIComponent(id || '')}`;
    return page + (hasId(id) ? `?id=${encodeURIComponent(id)}` : '');
  }

  function getRoute(target) {
    if (target.protocol !== archiveRoot.protocol || target.host !== archiveRoot.host) return null;
    const section = sectionsByPath.get(directoryPath(target.pathname));
    if (!section) return null;
    const search = section === 'home' && target.searchParams.has('search');
    return { section, category: search ? 'search' : section,
      id: target.searchParams.get(search ? 'search' : 'id'),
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

  async function showPage(target, route, mode, restoreScroll = false, source = null) {
    const request = ++revision;
    if (!isFile) target.pathname = directoryPath(target.pathname);
    main.querySelector('[data-opening-story]')?.removeAttribute('data-opening-story');
    const chapterLink = route.category === 'story' && source?.matches('.walkthrough-step h3 a') ? source : null;
    chapterLink?.setAttribute('data-opening-story', '');
    main.setAttribute('aria-busy', 'true');
    try {
      const playingStory = route.category === 'story' && hasId(route.id);
      const usesReader = !['home', 'walkthrough', 'music', 'story', 'save-editor'].includes(route.category);
      let [page, app] = await Promise.all([loadPage(route.section), usesReader ? loadReader() : null]);
      if (request !== revision) return;
      const redirect = app?.redirect(route.category, route.id);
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
        : await app?.prepare(route.category, route.id);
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
      document.body.dataset.page = route.category;
      skipLink.href = new URL('#content', target).href;
      const navLink = navLinks.get(route.category) ?? null;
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
      const title = playingStory ? '劇情' : app?.mount(route.category, route.id, prepared);
      if (playingStory) window.renderSchoolStory({
        main, prepared, close: () => navigateArchive(returnFromStory || href('story'), true)
      });
      if (route.category === 'music') window.mountSchoolMusic(main);
      if (route.category === 'save-editor') window.mountSchoolSaveEditor(main, href);
      if (route.category === 'story' && !playingStory) window.mountSchoolStoryIndex(main);
      document.title = title ? `${title}｜${page.title.split('｜').at(-1)}` : page.title;
      if (mode !== 'initial') {
        const savedScroll = mode === 'pop' || restoreScroll ? scrollPositions.get(target.href) : undefined;
        const fragment = route.category === 'walkthrough' && target.hash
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
        document.documentElement.removeAttribute('data-opening-search');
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
  main.addEventListener('submit', event => {
    if (event.defaultPrevented || !event.target.matches('.archive-search')) return;
    const query = new FormData(event.target).get('search');
    if (typeof query === 'string' && navigateArchive(href('search', query.trim()))) event.preventDefault();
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
