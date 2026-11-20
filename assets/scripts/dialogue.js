'use strict';

(() => {
  let active;
  let library;
  let libraryNumber = 0;
  window.createSchoolTalk = function (host, portraitMarkup, next) {
    const stage = document.createElement('div');
    stage.className = 'school-talk-stage';
    stage.innerHTML = `
      <div class="school-talk-portrait" data-portrait hidden></div>
      <div class="school-talk-panel">
        <div class="school-talk-art" aria-hidden="true">
          <span class="school-talk-piece school-talk-fill"></span>
          <span class="school-talk-piece school-talk-tab"></span>
          <span class="school-talk-piece school-talk-outline"></span>
        </div>
        <b class="school-talk-speaker" data-speaker></b>
        <div class="school-talk-text"><p data-text aria-live="polite"></p></div>
        <button type="button" class="school-talk-next" aria-label="繼續對話">
          <span class="school-talk-piece school-talk-arrow" aria-hidden="true"></span>
        </button>
      </div>`;
    host.append(stage);
    const portrait = stage.querySelector('[data-portrait]');
    const speaker = stage.querySelector('[data-speaker]');
    const text = stage.querySelector('.school-talk-text');
    const lines = stage.querySelector('[data-text]');
    const button = stage.querySelector('button');
    let page = 0;
    let lastPage = 0;

    function scroll(behavior = 'instant') {
      text.scrollTo({ top: page * parseFloat(getComputedStyle(text).lineHeight) * 4, behavior });
    }

    function resize(toLast = false) {
      if (!stage.clientWidth) return;
      stage.style.setProperty('--sprite-scale', String(stage.clientWidth / 319));
      const lineHeight = parseFloat(getComputedStyle(text).lineHeight);
      if (!lineHeight) return;
      lines.style.paddingBottom = '';
      const count = Math.round(lines.getBoundingClientRect().height / lineHeight);
      lastPage = Math.max(0, Math.ceil(count / 4) - 1);
      lines.style.paddingBottom = `${Math.max(0, (lastPage + 1) * 4 - count) * lineHeight}px`;
      page = toLast ? lastPage : Math.min(page, lastPage);
      scroll();
    }

    button.addEventListener('click', event => { event.stopPropagation(); next(); });
    return {
      stage, button, resize,
      get page() { return stage.hidden ? 0 : page; },
      show(line, toLast = false, startPage = 0) {
        stage.hidden = !line;
        if (!line) return;
        speaker.textContent = line.speaker || '';
        stage.classList.toggle('school-talk-anonymous', !line.speaker);
        stage.classList.toggle('school-talk-caption', Number.isInteger(line.captionOffset));
        stage.style.setProperty('--caption-offset', String(line.captionOffset ?? 0));
        const markup = line.portrait ? portraitMarkup(line.portrait) : '';
        portrait.hidden = !markup;
        portrait.innerHTML = markup;
        lines.textContent = line.text || '';
        lines.dataset.leadingQuote = String(/^[『「]/u.test(lines.textContent));
        page = startPage;
        resize(toLast);
      },
      turn(direction, instant = false) {
        if (stage.hidden || page + direction < 0 || page + direction > lastPage) return false;
        page += direction;
        scroll(instant || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');
        return true;
      }
    };
  };

  window.showSchoolConversations = function (records, label, sprite) {
    const entries = Array.isArray(records) ? records.filter(entry => Array.isArray(entry?.lines) && entry.lines.length) : [];
    if (!entries.length) return false;
    if (entries.length === 1) return window.showSchoolDialogue(entries[0].lines, sprite);
    active?.close();
    library?.close();
    const previousFocus = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'conversation-library';
    const titleId = `conversation-title-${++libraryNumber}`;
    dialog.setAttribute('aria-labelledby', titleId);
    dialog.innerHTML = `<header class="conversation-library-heading"><h2 id="${titleId}"></h2><form method="dialog"><button class="button" aria-label="關閉">×</button></form></header><div class="conversation-groups"></div>`;
    dialog.querySelector('h2').textContent = `${label || '場景'}・對話`;
    const grouped = new Map();
    for (const entry of entries) {
      const group = entry.group || '人物交談';
      if (!grouped.has(group)) grouped.set(group, []);
      grouped.get(group).push(entry);
    }
    const container = dialog.querySelector('.conversation-groups');
    if (entries.some(entry => !entry.periods?.some(rule => rule.length) && !entry.title?.includes('選擇：'))) {
      const note = document.createElement('p');
      note.className = 'page-meta conversation-note';
      note.textContent = '部分分支的觸發條件未標明。';
      container.before(note);
    }
    for (const [name, conversations] of grouped) {
      const section = document.createElement('details');
      section.className = 'conversation-group';
      section.open = container.children.length === 0;
      const heading = document.createElement('summary');
      heading.textContent = name;
      section.append(heading);
      const choices = document.createElement('div');
      choices.className = 'conversation-choices';
      for (const entry of conversations) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'conversation-choice';
        button.dataset.conversation = entry.id;
        button.textContent = entry.title || entry.lines[0].text;
        const stock = entry.lines.find(line => line.shop)?.shop;
        if (stock) {
          const summary = document.createElement('small');
          summary.textContent = `${stock.kind}・${stock.items.length} 項商品`;
          button.append(summary);
        }
        button.addEventListener('click', () => {
          dialog.addEventListener('close', () => window.showSchoolDialogue(entry.lines, sprite), { once: true });
          dialog.close();
        });
        choices.append(button);
      }
      section.append(choices);
      container.append(section);
    }
    dialog.addEventListener('contextmenu', event => { event.preventDefault(); dialog.close(); });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (library === dialog) {
        library = null;
        if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      }
    });
    document.body.append(dialog);
    library = dialog;
    dialog.showModal();
    return true;
  };
  window.showSchoolDialogue = function (records, sprite) {
    const lines = Array.isArray(records) ? records.filter(line => line?.text || line?.shop) : [];
    if (!lines.length || typeof sprite !== 'function') return false;
    active?.close();
    const previousFocus = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'school-talk';
    dialog.setAttribute('aria-label', '人物對話');
    dialog.setAttribute('aria-describedby', 'school-talk-keys');
    dialog.innerHTML = '<p class="visually-hidden" id="school-talk-keys"></p><section class="school-shop" hidden></section>';
    const talk = window.createSchoolTalk(dialog, sprite, forward);
    const { stage, button } = talk;
    button.autofocus = true;
    const shop = dialog.querySelector('.school-shop');
    const keys = dialog.querySelector('#school-talk-keys');
    const items = new Map((window.ARCHIVE?.items || []).map(item => [item.name, item]));
    let selectedItem = 0;
    let stock = [];
    let index = 0;

    function itemImage(item, target) {
      const rect = window.SCHOOL_SPRITES?.images?.[item.image];
      target.replaceChildren();
      if (rect) {
        const scale = target.classList.contains('shop-detail-image') ? Math.min(1, 64 / rect[3], 50 / rect[4]) : 1;
        target.innerHTML = sprite(rect, item.name, scale);
      } else if (/^assets\//.test(item.image || '')) {
        const image = new Image();
        image.src = item.image;
        image.alt = item.name;
        target.append(image);
      }
    }

    function selectItem(selection) {
      selectedItem = Math.max(0, Math.min(stock.length - 1, selection));
      const { item } = stock[selectedItem];
      for (const [position, button] of [...shop.querySelectorAll('[data-stock]')].entries()) {
        const selected = position === selectedItem;
        button.setAttribute('aria-pressed', String(selected));
        button.tabIndex = selected ? 0 : -1;
      }
      shop.querySelector('[data-item-name]').textContent = item.name;
      shop.querySelector('[data-item-description]').textContent = String(item.fields?.['說明'] || '').replace(/(\p{Script=Han})\n(?=\p{Script=Han})/gu, '$1').replace(/_/g, ' ');
      for (const target of shop.querySelectorAll('[data-item-image]')) itemImage(item, target);
    }

    function renderShop(action) {
      const vending = action.kind === '販賣機';
      const exchange = action.kind === '兌換商品';
      stock = action.items.map(row => ({ item: items.get(row.name), price: row.price })).filter(row => row.item);
      if (!stock.length) { forward(); return; }
      const title = vending ? '自動販賣機' : exchange ? '兌換商品' : '購買';
      shop.className = `school-shop ${vending ? 'school-shop--vending' : 'school-shop--store'}`;
      dialog.setAttribute('aria-label', title);
      const preview = `<div class="game-shop-preview"><div class="shop-detail-image" data-item-image></div><h2 data-item-name></h2></div>
        <p data-item-description></p>`;
      const leave = '<button type="button" class="game-shop-leave">離開</button>';
      shop.innerHTML = vending ? `
        <div class="vending-machine"><img class="vending-art" src="assets/images/shop-vending.webp" alt="原作自動販賣機介面"><div class="vending-stock"></div><div class="vending-preview" data-item-image></div></div>
        <section class="game-shop-panel vending-detail">${preview}${leave}</section>` : `
        <section class="game-shop-panel">
          <h2 class="game-shop-heading">${title}</h2>
          <div class="game-shop-body">
            <div class="game-shop-stock">
              <div class="game-shop-columns"><span>商品</span><span>${exchange ? '所需點數' : '價格'}</span></div>
              <div class="game-shop-rows"></div>
            </div>
            <section class="game-shop-detail">${preview}</section>
          </div>
          ${leave}
        </section>`;
      const container = shop.querySelector(vending ? '.vending-stock' : '.game-shop-rows');
      for (const [position, { item, price }] of stock.entries()) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.stock = String(position);
        button.className = vending ? 'vending-row' : 'game-shop-row';
        if (vending) button.style.top = `${(29 + position * 16) / 195 * 100}%`;
        const name = document.createElement('span');
        name.className = 'shop-product-name';
        name.textContent = item.name;
        const amount = document.createElement('span');
        amount.className = 'shop-product-price';
        amount.textContent = `${Number(price ?? item.fields?.['買值'] ?? 0).toLocaleString('zh-TW')}${vending ? '' : exchange ? ' 點' : ' 元'}`;
        button.append(name, amount);
        button.addEventListener('click', () => selectItem(position));
        container.append(button);
      }
      if (vending) for (let position = stock.length; position < 6; position++) {
        const empty = document.createElement('span');
        empty.className = 'vending-row';
        empty.setAttribute('aria-hidden', 'true');
        empty.style.top = `${(29 + position * 16) / 195 * 100}%`;
        empty.innerHTML = '<span class="shop-product-price"></span>';
        container.append(empty);
      }
      shop.querySelector('.game-shop-leave').addEventListener('click', forward);
      selectItem(0);
      shop.querySelector('[data-stock]')?.focus({ preventScroll: true });
      sizePortrait();
    }

    function render(backwards = false) {
      const line = lines[index];
      const wasShopping = !shop.hidden;
      stage.hidden = Boolean(line.shop);
      shop.hidden = !line.shop;
      dialog.classList.toggle('school-talk--shopping', Boolean(line.shop));
      keys.textContent = line.shop ? '上下方向鍵選擇商品，商店可用 Page Up 和 Page Down 翻頁。按離開、右鍵或 Esc 返回對話。' :
        '點選畫面繼續。左右方向鍵切換，按右鍵或 Esc 關閉。';
      if (line.shop) { renderShop(line.shop); return; }
      dialog.setAttribute('aria-label', '人物對話');
      talk.show(line, backwards);
      if (wasShopping) button.focus({ preventScroll: true });
    }

    function forward() {
      if (talk.turn(1)) return;
      if (index === lines.length - 1) {
        dialog.close();
      } else {
        index += 1;
        render();
      }
    }

    function sizePortrait() {
      talk.resize();
      const machine = shop.querySelector('.vending-machine');
      if (machine) machine.style.setProperty('--sprite-scale', String(machine.clientWidth / 207));
    }

    dialog.addEventListener('click', event => {
      if (lines[index].shop || event.target.closest('.school-shop')) return;
      if (event.button === 0) forward();
    });
    dialog.addEventListener('contextmenu', event => {
      event.preventDefault();
      if (lines[index].shop) forward();
      else dialog.close();
    });
    dialog.addEventListener('cancel', event => {
      if (lines[index].shop) { event.preventDefault(); forward(); }
    });
    dialog.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (lines[index].shop) {
        const direction = { ArrowUp: -1, ArrowDown: 1, PageUp: -1, PageDown: 1 }[event.key];
        if (!direction) return;
        const paged = event.key.startsWith('Page');
        const list = shop.querySelector('.game-shop-rows');
        if (paged && !list) return;
        event.preventDefault();
        const rows = shop.querySelectorAll('[data-stock]');
        const step = paged ? Math.max(1, Math.floor(list.clientHeight / rows[selectedItem].offsetHeight)) : 1;
        selectItem(selectedItem + direction * step);
        rows[selectedItem].focus({ preventScroll: true });
        rows[selectedItem].scrollIntoView({ block: 'nearest' });
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        forward();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        if (!talk.turn(-1) && index > 0) {
          index -= 1;
          render(true);
        }
      }
    });
    const resize = new ResizeObserver(sizePortrait);
    dialog.addEventListener('close', () => {
      resize.disconnect();
      dialog.remove();
      if (active === dialog) {
        active = null;
        if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      }
    });
    document.body.append(dialog);
    active = dialog;
    render();
    dialog.showModal();
    sizePortrait();
    resize.observe(stage);
    resize.observe(shop);
    return true;
  };

  window.addEventListener('archive:navigate', () => { active?.close(); library?.close(); });
})();
