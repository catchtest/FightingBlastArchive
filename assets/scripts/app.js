'use strict';

function unpackCatalogRecords(catalog) {
  const columns = catalog.recordColumns;
  if (!columns) return;
  const unpack = ([index, ...values]) =>
    Object.fromEntries(columns[index].map((key, i) => [key, values[i]]));
  for (const section of ['scenes', 'people', 'enemies', 'combatRecords', 'items', 'skills']) {
    catalog[section] = catalog[section].map(row => {
      const record = unpack(row);
      if (record.fields) record.fields = unpack(record.fields);
      return record;
    });
  }
  delete catalog.recordColumns;
}

window.createArchiveReader = function ({ main, href, navigateArchive, loadScript }) {

  const archive = window.ARCHIVE;
  unpackCatalogRecords(archive);
  const spriteData = window.SCHOOL_SPRITES || {};
  const { h, local, sheetFor, sprite, img } = window.createSchoolImages(spriteData);
  const sceneSprites = window.SCHOOL_SCENES = Object.create(null);
  const sceneBundles = window.SCHOOL_SCENE_BUNDLES = Object.create(null);
  const sceneAreas = new Map(Object.entries(spriteData.sceneBundles || {}).flatMap(([area, ids]) => ids.map(id => [id, area])));
  const sceneLoads = new Map();
  const topicNames = new Map(['characters', 'enemies', 'items', 'skills', 'gallery'].map(key => {
    const anchor = document.querySelector(`#navigation [data-page-link="${key}"]`);
    return [key, anchor.textContent.trim()];
  }));
  const list = value => Array.isArray(value) ? value : [];
  const defined = value => value !== null && value !== undefined && value !== '';
  const skillPower = value => !defined(value) || Number(value) === 0 ? '—' : value;
  const skillSideLabel = value => value?.replace('技能', '特技');
  const recordIcon = (section, size) => `<span class="record-icon" data-page-link="${section}" style="--icon-size:${size}px" aria-hidden="true"></span>`;
  const link = (section, id, label, className = '') => `<a${className ? ` class="${className}"` : ''} href="${href(section, id)}">${h(label)}</a>`;
  const notice = message => `<p class="notice">${h(message)}</p>`;
  const titleOf = record => record?.title || record?.displayName || record?.label || record?.name || '未命名';
  const collection = value => new Map(list(value).map(record => [String(record.id), record]));
  const normalize = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase('zh-TW');
  const searchTerms = value => normalize(value).trim().split(/\s+/).filter(Boolean);
  const mapZoomModes = ['1', '2', '3', 'fit', 'window'];
  let mapZoom = '2';
  const mapMomentKey = 'school-map-moment';
  const mapLayerKey = 'school-map-layers';
  let mapMoment;
  let hiddenMapLayers = new Set(['blocking']);
  try {
    const saved = sessionStorage.getItem('school-map-zoom');
    if (mapZoomModes.includes(saved)) mapZoom = saved;
    mapMoment = sessionStorage.getItem(mapMomentKey);
    const hidden = sessionStorage.getItem(mapLayerKey);
    if (hidden) hiddenMapLayers = new Set(list(JSON.parse(hidden)));
  } catch { /* Local files may not allow browser storage. */ }

  const scenes = list(archive.scenes);
  const people = list(archive.people);
  const enemies = list(archive.enemies);
  const items = list(archive.items);
  const skills = list(archive.skills);
  const combatRecords = list(archive.combatRecords);
  const actors = collection([...enemies, ...combatRecords]);
  const sceneIndex = collection(scenes);
  const personIndex = collection(people);
  const enemyIndex = collection(enemies);
  const itemIndex = collection(items);
  const skillIndex = collection(skills);
  const party = people.filter(isRecruitable);
  const partySkills = new Map();
  party.forEach((person, owner) => {
    for (const entry of list(person.learnedSkills)) {
      const id = String(entry.id);
      if (!partySkills.has(id)) partySkills.set(id, { owner, entry });
    }
  });
  const enemySkillOwners = new Map();
  enemies.forEach((enemy, owner) => {
    for (const skill of list(enemy.skills)) {
      const id = String(skill);
      if (!enemySkillOwners.has(id)) enemySkillOwners.set(id, owner);
    }
  });
  const skillTypeOrder = ['打擊', '斬擊', '突進', '亂舞', '能量', '補血', '輔助', 'ＨＰ吸收', 'ＴＰ吸收'];
  const skillRanks = new Map(skills.map(skill => {
    const id = String(skill.id);
    const learned = partySkills.get(id);
    const enemy = enemySkillOwners.get(id);
    const threshold = Math.min(...list(learned?.entry.sources).map(source => source.kind === '初始習得' ? 0 : Number(source.spirit ?? Infinity)));
    return [id, [learned ? 0 : enemy !== undefined ? 1 : 2, learned?.owner ?? enemy ?? 999,
      skillTypeOrder.indexOf(skill.fields?.['必殺技屬性']), threshold, Number(skill.fields?.['威力']) || 0, Number(skill.id)]];
  }));
  function compareSkills(a, b) {
    const left = skillRanks.get(String(a.id)), right = skillRanks.get(String(b.id));
    for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
    return 0;
  }
  const itemOrder = new Map(['武器', '防具', '飾物'].map((kind, index) => [kind, index]));
  const catalogs = { enemies,
    items: [...items].sort((a, b) => (itemOrder.get(a.fields?.['裝備種類']) ?? 3) - (itemOrder.get(b.fields?.['裝備種類']) ?? 3)),
    skills: [...skills].sort(compareSkills),
    gallery: people.filter(person => portraitImages(person).length) };
  const indexes = { maps: sceneIndex, characters: personIndex, enemies: enemyIndex, items: itemIndex, skills: skillIndex };
  const layoutIds = new Set(archive.layoutIds || []);
  const campus = sceneIndex.get(String(archive.featured?.scene)) || scenes.find(scene => scene.image);

  // Original SVG symbols for the archive, separate from the game's pixel art.
  const genderPaths = {
    '男': '<circle cx="9" cy="15" r="6"/><path d="m13.3 10.7 7-7M15 3h6v6"/>',
    '女': '<circle cx="12" cy="8" r="5"/><path d="M12 13v9m-4-4h8"/>',
    '無': '<circle cx="12" cy="12" r="8"/><path d="M8 12h8"/>'
  };
  const genderIcon = name => genderPaths[name]
    ? `<svg class="inline-symbol" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${genderPaths[name]}</svg>`
    : '';
  const genderLabel = name => `<span class="icon-label" data-gender="${h(name)}">${genderIcon(name)}<span>${h(name)}</span></span>`;
  function itemUseLabel(value) {
    if (['補血', '補TP', '全回復', '回復', '輔助'].includes(value)) return '治療';
    if (value === '能量') return '攻擊';
    if (!defined(value) || ['無', '無作用', '啟動事件'].includes(value)) return '劇情';
    return value;
  }

  function itemCategory(record) {
    return visibleValue(record.fields?.['裝備種類']) || itemUseLabel(record.fields?.['使用屬性']);
  }

  function sceneLink(id) {
    const scene = sceneIndex.get(String(id));
    return scene ? link('maps', id, titleOf(scene)) : '';
  }

  function card(section, record) {
    const title = titleOf(record);
    const image = record.image || record.portrait || record.sprite;
    const rect = spriteData.images?.[image];
    const art = sheetFor(rect) ?
      sprite(rect, '', Math.min(1, 112 / rect[3], 128 / rect[4])) :
      img(image, '', 'loading="lazy" decoding="async"');
    return `<a class="record-card record-card--${section}" href="${href(section, record.id)}">
      <div class="record-visual">
        ${art || recordIcon(section, 29)}
      </div><div class="record-copy"><b>${h(title)}</b>${record.kind && section !== 'enemies' ? `<div class="record-meta">${h(record.kind)}</div>` : ''}</div></a>`;
  }


  function visibleValue(value) {
    return defined(value) && value !== '無' ? value : '';
  }

  function dropCell(record, values) {
    const item = itemIndex.get(String(record.drop));
    if (!item || !(Number(values['得到率']) > 0)) return '';
    return `${link('items', item.id, item.name)}<small class="drop-rate">(${h(values['得到率'])}%)</small>`;
  }

  function enemySkills(record) {
    const links = list(record.skills).map(id => skillIndex.get(String(id))).filter(Boolean)
      .map(skill => link('skills', skill.id, skill.name));
    return links.length ? `<span class="enemy-skill-links">${links.join('')}</span>` : '';
  }

  function signedValue(value) {
    const stat = Number(value);
    return stat > 0 ? '+' + value : stat < 0 ? value : '';
  }

  function isRecruitable(record) {
    return record?.kind === '主角隊伍' || list(record?.recruitment).length > 0;
  }

  const recordColumns = {
    enemies: [
      ['性別', 'gender', (_, values) => values['性別']],
      ['HP', 'number', (_, values) => values.MHP ?? values.HP],
      ['TP', 'number', (_, values) => values.MTP ?? values.TP],
      ['攻擊', 'number', (_, values) => values['攻擊力']],
      ['防禦', 'number', (_, values) => values['防禦力']],
      ['精神', 'number', (_, values) => values['精神力']],
      ['速度', 'number', (_, values) => values['速度']],
      ['經驗', 'number', (_, values) => values['得到經驗']],
      ['掉落物', 'drop', dropCell],
      ['特技', 'skills', enemySkills]
    ],
    items: [
      ['類別', 'text', itemCategory],
      ['攻擊', 'number', (_, values) => signedValue(values['攻擊力'])],
      ['防禦', 'number', (_, values) => signedValue(values['防禦力'])],
      ['精神', 'number', (_, values) => signedValue(values['精神力'])],
      ['速度', 'number', (_, values) => signedValue(values['速度'])],
      ['威力', 'number', (_, values) => values['威力']],
      ['使用時機', 'text', (_, values) => visibleValue(values['使用時機'])],
      ['目標', 'text', record => record.targetLabel],
      ['特效', 'effect', record => list(record.effects).map(effect => effect.kind === '裝備效果' ? effect.name : `${effect.kind === '裝備' ? '攻擊附帶' : effect.kind}：${effect.name}`).join('、')]
    ],
    skills: [
      ['使用方', 'side', record => skillSideLabel(record.userSide)],
      ['屬性', 'attribute', (_, values) => visibleValue(values['必殺技屬性'])],
      ['威力', 'number', (_, values) => skillPower(values['威力'])],
      ['消耗 TP', 'number', (_, values) => values['消耗TP']],
      ['目標', 'text', record => record.targetLabel],
      ['特效', 'effect', (_, values) => visibleValue(values['附加特效'])]
    ]
  };
  const imageHeaders = { enemies: '造型', items: '圖示' };
  const collectionSorts = new Map();
  const originalRows = new WeakMap();
  const tableCollator = new Intl.Collator('zh-TW', { numeric: true });

  function sortableHeading(label, type, column) {
    return `<th class="record-cell-${type}" scope="col" aria-sort="none"><button type="button" class="table-sort" data-sort-column="${column}" data-sort-type="${type}" title="依${h(label)}排序">${h(label)}<span class="table-sort-indicator" aria-hidden="true">↕</span></button></th>`;
  }

  function sortRecordTables(root) {
    for (const table of root.querySelectorAll('.record-table')) {
      const sort = collectionSorts.get(table.dataset.section);
      if (!sort) continue;
      for (const button of table.querySelectorAll('[data-sort-column]')) {
        const active = sort.column === Number(button.dataset.sortColumn);
        button.closest('th').setAttribute('aria-sort', active ? sort.direction : 'none');
        button.querySelector('.table-sort-indicator').textContent = active ? (sort.direction === 'ascending' ? '↑' : '↓') : '↕';
      }
      if (!originalRows.has(table)) originalRows.set(table, [...table.tBodies[0].rows]);
      const value = row => {
        const text = row.cells[sort.column].textContent.trim().replace(/\s+/g, ' ');
        if (!text || /^[—－–-]$/.test(text)) return null;
        if (sort.type !== 'number') return text;
        const number = Number(text.replace(/,/g, ''));
        return Number.isFinite(number) ? number : null;
      };
      const ordered = originalRows.get(table).map(row => ({ row, value: value(row) })).sort((a, b) => {
        if (a.value === null || b.value === null) {
          if (a.value !== b.value) return a.value === null ? 1 : -1;
        } else {
          const compared = sort.type === 'number' ? a.value - b.value : tableCollator.compare(a.value, b.value);
          if (compared) return sort.direction === 'ascending' ? compared : -compared;
        }
        return 0;
      });
      table.tBodies[0].append(...ordered.map(entry => entry.row));
    }
  }

  main.addEventListener('click', event => {
    const button = event.target.closest('.table-sort');
    if (!button) return;
    const table = button.closest('.record-table');
    const column = Number(button.dataset.sortColumn);
    const previous = collectionSorts.get(table.dataset.section);
    collectionSorts.set(table.dataset.section, {
      column, type: button.dataset.sortType,
      direction: previous?.column === column && previous.direction === 'ascending' ? 'descending' : 'ascending'
    });
    sortRecordTables(table.parentElement);
  });

  function tableRow(section, record) {
    const image = section === 'items' ? record.image : record.sprite || record.image || record.portrait;
    const unplaced = section === 'enemies' && ![...list(record.scenes), ...list(record.battles)]
      .some(id => sceneIndex.has(String(id)));
    const storyItem = section === 'items' && itemCategory(record) === '劇情';
    const values = record.fields || {};
    const cells = recordColumns[section].map(([label, type, getValue]) => {
      if (storyItem && label !== '類別') return `<td class="record-cell-${type}"></td>`;
      const value = getValue(record, values);
      return `<td class="record-cell-${type}">${defined(value) ? (type === 'gender' ? genderLabel(value) : ['drop', 'skills'].includes(type) ? value : h(value)) : '—'}</td>`;
    }).join('');
    return `<tr${section === 'skills' ? ` data-side="${h(record.userSide)}"` : ''}>${imageHeaders[section] ? `<td class="record-cell-visual"><a class="record-row-visual" href="${href(section, record.id)}" aria-label="${h(titleOf(record))}">
      ${img(image, '', 'loading="lazy" decoding="async"') || recordIcon(section, 24)}</a></td>` : ''}
      <td class="record-cell-name">${link(section, record.id, titleOf(record), `record-row-name${unplaced ? ' record-row-name--unplaced' : ''}`)}</td>${cells}</tr>`;
  }

  function recordTable(section, records) {
    const firstColumn = imageHeaders[section] ? 1 : 0;
    return `<div class="record-table-wrap" tabindex="0" aria-label="${h(topicNames.get(section))}列表">
      <table class="record-table record-table--${section}" data-section="${section}"><thead><tr>
        ${imageHeaders[section] ? `<th class="record-cell-visual" scope="col" aria-label="${imageHeaders[section]}"></th>` : ''}
        ${sortableHeading('名稱', 'name', firstColumn)}
        ${recordColumns[section].map(([label, type], index) => sortableHeading(label, type, firstColumn + index + 1)).join('')}
      </tr></thead><tbody>${records.map(record => tableRow(section, record)).join('')}</tbody></table>
    </div>`;
  }



  const viewPreferences = new Map();
  function collectionView(section) {
    if (section === 'skills') return 'list';
    if (viewPreferences.has(section)) return viewPreferences.get(section);
    try { return sessionStorage.getItem('school-view-' + section) === 'cards' ? 'cards' : 'list'; }
    catch { return 'list'; }
  }

  function rememberCollectionView(section, view) {
    viewPreferences.set(section, view);
    try { sessionStorage.setItem('school-view-' + section, view); }
    catch { /* Some browsers disable storage for local files. */ }
  }
  const facets = {
    items: [{ key: 'fields.裝備種類', title: '裝備種類' }, { key: 'fields.使用時機', title: '使用時機' }],
    skills: [{ key: 'userSide', title: '使用方', options: ['我方技能', '敵人技能', '雙方共用', '未記載使用者'] },
      { key: 'fields.必殺技屬性', title: '特技屬性' }, { key: 'targetLabel', title: '目標' }]
  };
  const valueAt = (record, key) => key.split('.').reduce((value, part) => value?.[part], record);
  const searchable = new Map();

  function searchIndex(section) {
    if (!searchable.has(section)) searchable.set(section, catalogs[section].map(record => {
      const values = [record.name, titleOf(record), record.fullName, ...list(record.aliases), record.kind, record.category, record.description, record.targetLabel, record.userSide, skillSideLabel(record.userSide),
        ...(section === 'items' ? [itemCategory(record), defined(record.fields?.['使用屬性']) ? itemUseLabel(record.fields['使用屬性']) : ''] : []),
        ...Object.entries(record.fields || {}).map(([label, value]) =>
          label === '性別' && value === '無' ? '無性別' : value),
        ...list(record.expressions).map(expression => expression.name)
      ].filter(value => defined(value) && !/^(?:無|[-—－–]|NULL|EN)$/i.test(String(value).trim()));
      const text = normalize(values.join('\n'));
      return [record, text];
    }));
    return searchable.get(section);
  }

  function renderRoster() {
    const portraits = party.flatMap(person => [person.image || person.portrait, list(person.portraits)[1]])
      .map(src => spriteData.images?.[src]).filter(Boolean);
    const width = Math.max(192, ...portraits.map(rect => rect[3]));
    const height = Math.max(200, ...portraits.map(rect => rect[4]));
    const cards = party.map(person => {
      const name = titleOf(person);
      const portrait = img(person.image || person.portrait, '', 'loading="lazy" decoding="async"');
      const expression = img(list(person.portraits)[1], '', 'loading="lazy" decoding="async"');
      const photo = `<span class="roster-photo${expression ? ' roster-photo--expressive' : ''}"><span class="roster-portrait">${portrait}</span>${expression ? `<span class="roster-expression" aria-hidden="true">${expression}</span>` : ''}</span>`;
      return `<li><a class="roster-entry" href="${href('characters', person.id)}">
        <figure class="person-photo roster-photo-card">${photo}<figcaption class="roster-name">${h(name)}</figcaption></figure>
      </a></li>`;
    }).join('');
    main.innerHTML = `<section class="roster binder-paper"><h1 class="roster-heading">${h(main.dataset.rosterTitle)}</h1>
      <ul class="roster-grid" style="--roster-photo-width:${width}px;--roster-photo-height:${height}px">${cards}</ul></section>`;
  }

  function portraitImages(person) {
    const variants = list(person.portraits).filter(local);
    return [...new Set(variants.length ? variants : [person.image || person.portrait].filter(local))];
  }

  function personDestination(person) {
    if (isRecruitable(person)) return { section: 'characters', id: person.id };
    const enemy = enemyIndex.get(String(person.enemy ?? person.combat)) ||
      enemies.find(record => record.person === person.id);
    return enemy ? { section: 'enemies', id: enemy.id } : null;
  }

  function photoGroups(records) {
    return records.map(person => {
      const name = titleOf(person);
      const destination = personDestination(person);
      const address = destination ? href(destination.section, destination.id) : '';
      const nameMarkup = address ? `<a href="${address}">${h(name)}</a>` : h(name);
      const images = portraitImages(person);
      const width = Math.max(154, ...images.map(src => spriteData.images?.[src]?.[3] || 320)) + 26;
      return `<section class="album-person" aria-label="${h(name)}的圖片" style="--photo-width:${width}px">
        <h2 class="album-person-name">${nameMarkup}<small>${images.length} 張</small></h2>
        <ul class="album-grid">${images.map((src, index) => `<li>${address ? `<a class="album-link" href="${address}">` : '<div class="album-link">'}
          <figure class="album-photo"><div class="album-image">${img(src, `${name}・表情 ${index + 1}`, 'loading="lazy" decoding="async"')}</div>
          <figcaption>${h(name)}<small>${String(index + 1).padStart(2, '0')}</small></figcaption></figure>
        ${address ? '</a>' : '</div>'}</li>`).join('')}</ul></section>`;
    }).join('');
  }

  function renderGallery() {
    main.innerHTML = `<article class="collection-paper binder-paper">
      <div class="collection-toolbar"><h1 class="collection-title">${h(topicNames.get('gallery'))}</h1>
        <form class="album-form filters" role="search"><label><span class="visually-hidden">搜尋角色</span><input type="search" placeholder="搜尋角色"></label></form>
      </div><div class="album-results"></div></article>`;
    const form = main.querySelector('.album-form');
    const input = form.querySelector('input');
    const results = main.querySelector('.album-results');
    function update() {
      const terms = searchTerms(input.value);
      const matches = searchIndex('gallery').filter(([, text]) => terms.every(term => text.includes(term))).map(([record]) => record);
      results.innerHTML = matches.length ? photoGroups(matches) : notice('找不到符合條件的角色。');
    }
    form.addEventListener('submit', event => event.preventDefault());
    form.addEventListener('input', update);
    update();
  }

  function renderCollection(section) {
    const topicName = topicNames.get(section);
    const data = catalogs[section];
    let view = collectionView(section);
    const facetFields = list(facets[section]).map(({ key, title, options: choices }) => {
      const options = choices || [...new Set(data.map(record => valueAt(record, key)).filter(defined))];
      return options.length > 1 ? `<label>${h(title)}<select data-facet="${h(key)}"><option value="">全部</option>${options.map(value =>
        `<option value="${h(value)}">${h(key === 'userSide' ? skillSideLabel(value) : value)}</option>`).join('')}</select></label>` : '';
    }).join('');
    main.innerHTML = `<article class="collection-paper binder-paper"><div class="collection-toolbar">
        <h1 class="collection-title">${h(topicName)}</h1>
        <form class="collection-form filters" aria-label="篩選圖鑑">
          <label class="filter-query"><span class="visually-hidden">搜尋${h(topicName)}</span><input type="search" placeholder="搜尋${h(topicName)}"></label>
          ${facetFields}
        </form>
        ${section !== 'skills' ? `<div class="view-switch" role="group" aria-label="顯示方式">
          <button type="button" class="button" data-view="list" aria-pressed="${view === 'list'}">列表</button>
          <button type="button" class="button" data-view="cards" aria-pressed="${view === 'cards'}">縮圖</button>
        </div>` : ''}
      </div>
      <section class="collection-results" aria-label="篩選結果"></section></article>`;
    const form = main.querySelector('.collection-form');
    const results = main.querySelector('.collection-results');
    const input = form.querySelector('input');
    const filters = [...form.querySelectorAll('select')];
    const switches = [...main.querySelectorAll('[data-view]')];

    function update() {
      const terms = searchTerms(input.value);
      const matches = searchIndex(section).filter(([record, searchableText]) =>
        terms.every(term => searchableText.includes(term)) &&
        filters.every(filter => !filter.value || String(valueAt(record, filter.dataset.facet)) === filter.value ||
          (filter.dataset.facet === 'userSide' && record.userSide === '雙方共用' &&
            ['我方技能', '敵人技能'].includes(filter.value)))
      ).map(([record]) => record);
      if (!matches.length) {
        results.innerHTML = notice('找不到符合條件的資料。');
      } else if (view === 'cards') {
        results.innerHTML = `<div class="cards">${matches.map(record => card(section, record)).join('')}</div>`;
      } else {
        results.innerHTML = recordTable(section, matches);
        sortRecordTables(results);
      }
    }

    form.addEventListener('submit', event => event.preventDefault());
    form.addEventListener('input', update);
    for (const button of switches) {
      button.addEventListener('click', () => {
        if (view === button.dataset.view) return;
        view = button.dataset.view;
        rememberCollectionView(section, view);
        for (const toggle of switches) toggle.setAttribute('aria-pressed', String(toggle.dataset.view === view));
        update();
      });
    }
    update();
  }

  const maps = scenes.filter(scene => local(scene.image));
  const mapAreas = [
    ['校園戶外', /^(?:SCH_[A-F]|OSCH[0-3]A)$/],
    ['行政大樓與禮堂', /^(?:GOV|ASSEM)/],
    ['東校舍', /^(?:ESCH|SCH[1-5])/],
    ['西校舍', /^WSCH/],
    ['文理大樓', /^LITTE/],
    ['社團大樓', /^CLUB/],
    ['學生會館', /^(?:COLL|INST)/],
    ['圖書館與鐘塔', /^(?:LIB|BELL)/],
    ['體育館、游泳池與學生餐廳', /^(?:GYM|SWIM|HALL)/],
    ['舊校舍與焚化爐', /^(?:PASCH|BASCH|BURN)/],
    ['男生宿舍', /^MDORM/],
    ['女生宿舍', /^WDORM/],
    ['商店街與住家', /^(?:TEST|N_SHOP|7_11|HOME|ATTIRE|BOOK|CURIO|GAME|KTV|PHAR|RECE|SHORT|TEA|WAR)/],
    ['後山與天文館', /^(?:MOU|ASTRO|PERI|PILL)/],
    ['樹海與螺旋塔', /^(?:JUNG|TREE|WILD|SCREW)/],
    ['研究基地與地下鐵', /^(?:SPI|PLATL|TUN|POW)/],
    ['別墅、博物館與機場', /^(?:BEAK|MUSE|AIR)/]
  ];
  const sceneGroups = new Map();
  const mapLabels = new Map();
  const groups = new Map(mapAreas.map(([label]) => [label, []]));
  groups.set('其他場景', []);
  for (const scene of maps) {
    const area = mapAreas.find(([, matches]) => matches.test(scene.id))?.[0] || '其他場景';
    groups.get(area).push(scene);
  }
  for (const [area, group] of groups) {
    if (!group.length) continue;
    const sorted = group.sort((a, b) => titleOf(a).localeCompare(titleOf(b), 'zh-TW', { numeric: true }));
    sceneGroups.set(area, sorted);
    const totals = new Map();
    for (const scene of sorted) totals.set(titleOf(scene), (totals.get(titleOf(scene)) || 0) + 1);
    const seen = new Map();
    for (const scene of sorted) {
      const title = titleOf(scene);
      const ordinal = (seen.get(title) || 0) + 1;
      seen.set(title, ordinal);
      mapLabels.set(scene.id, totals.get(title) > 1 ? `${title}（${ordinal}）` : title);
    }
  }

  function mapPicker(scene) {
    const listed = maps.includes(scene);
    return `<label class="atlas-picker"><span class="atlas-control-label">選擇地圖</span>
      <select name="map" data-map-picker>
        ${listed ? '' : '<option value="" selected disabled>選擇地圖</option>'}
        ${[...sceneGroups].map(([area, data]) => `<optgroup label="${h(area)}">
          ${data.map(map => `<option value="${h(map.id)}"${map.id === scene.id ? ' selected' : ''}>${h(mapLabels.get(map.id))}</option>`).join('')}
        </optgroup>`).join('')}
      </select>
    </label>`;
  }

  function entryUrl(route) {
    const [x, y] = list(route.arrival);
    const [cols, rows] = list(sceneIndex.get(route.target)?.grid);
    const target = href('maps', route.target);
    const layer = route.arrivalLayer > 0 ? `&layer=${route.arrivalLayer}` : '';
    return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < cols && y < rows ?
      `${target}&x=${x}&y=${y}${layer}` : target;
  }

  function unpackRoute(route) {
    if (!Array.isArray(route)) return route;
    const [x, y, sourceLayer, points, events, primary, variants = [null]] = route;
    const arrivalRecord = ([target, label, arrival, arrivalLayer, conditions]) => ({ target, label, arrival, arrivalLayer, conditions });
    return { x, y, sourceLayer, points, events, ...arrivalRecord(primary),
      variants: variants.map(option => arrivalRecord(option ?? primary)) };
  }

  function sameMapEntrance(a, b) {
    if (a.target !== b.target || a.label !== b.label || a.sourceLayer !== b.sourceLayer ||
        a.arrivalLayer !== b.arrivalLayer || !a.arrival || !b.arrival) return false;
    if ([a, b].some(route => list(route.variants).length > 1 || list(route.conditions).length ||
        list(route.variants?.[0]?.conditions).length)) return false;

    const dx = b.x - a.x, dy = b.y - a.y;
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    if (distance > 4) return false;
    const [x, y] = a.arrival;
    if (x === b.arrival[0] && y === b.arrival[1]) {
      return distance <= 1 || list(a.events).some(event => list(b.events).includes(event));
    }
    // A wide crossing can be split into parallel lanes by a gap in the trigger tiles.
    return (dx === 0 || dy === 0) && x + dx === b.arrival[0] && y + dy === b.arrival[1] &&
      (list(a.points).length > 1 || list(b.points).length > 1);
  }

  function mapRoutes(scene) {
    const [cols, rows] = list(scene.grid);
    const routes = list(scene.destinations).map(unpackRoute).filter(({ target, x, y }) =>
      target !== scene.id && sceneIndex.get(target)?.image && Number.isFinite(x) && Number.isFinite(y) &&
      x >= 0 && y >= 0 && x < cols && y < rows);
    const entrances = [];
    for (const route of routes) {
      const index = entrances.findIndex(other => sameMapEntrance(route, other));
      if (index < 0) entrances.push(route);
      else if (list(route.points).length > list(entrances[index].points).length) entrances[index] = route;
    }
    return entrances;
  }

  function routeChoices(route) {
    const variants = list(route.variants).filter(choice => sceneIndex.get(choice.target)?.image);
    return variants.length ? variants : [route];
  }

  function routeLabel(route) {
    return route.label || titleOf(sceneIndex.get(route.target));
  }

  function routeConditionText(condition) {
    const flag = condition.match(/^([^（）]+) == (ON|OFF)$/);
    if (flag) return `${flag[1]}${flag[2] === 'ON' ? '已開啟' : '未開啟'}`;
    const inverse = condition.match(/^不符合（([^（）]+) == (ON|OFF)）$/);
    return inverse ? `${inverse[1]}${inverse[2] === 'ON' ? '未開啟' : '已開啟'}` : condition;
  }

  function routeConditions(choice) {
    const paths = list(choice.conditions).map(path => path.map(routeConditionText).join(' 且 '));
    if (!paths.length) return '';
    if (paths.length === 1 && paths[0].length <= 60) return `<small class="atlas-route-condition">${h(paths[0])}</small>`;
    return `<details class="atlas-route-condition"><summary>${paths.length > 1 ? '任一組通行條件' : '通行條件'}</summary>
      <ul>${paths.map(path => `<li>${h(path)}</li>`).join('')}</ul></details>`;
  }

  function routeCenter(route, pickups, [tileWidth, tileHeight]) {
    const points = list(route.points).length ? route.points : [[route.x, route.y]];
    const door = pickups.find(pickup => list(route.events).includes(pickup.event) &&
      points.some(([x, y]) => x === pickup.position[0] && y === pickup.position[1]) &&
      list(pickup.offset).length === 2 && sheetFor(pickup.rect));
    if (door) {
      const [x, y] = door.position;
      const [, , , width, height] = door.rect;
      return [x + (door.offset[0] + width / 2) / tileWidth, y + (door.offset[1] + height / 2) / tileHeight];
    }
    return [0, 1].map(axis => {
      const coordinates = points.map(point => point[axis]);
      return (Math.min(...coordinates) + Math.max(...coordinates)) / 2;
    });
  }

  function routeMarker(routes, index, scene, pickups) {
    const route = routes[index];
    const multi = routeChoices(route).length > 1;
    const label = multi ? `${routeLabel(route)} ▾` : routeLabel(route);
    const [cols, rows] = scene.grid;
    const [x, y] = routeCenter(route, pickups, scene.tile);
    // Keep distinct paths to the same map clickable when their labels would overlap.
    const neighbor = routes.filter(other => other !== route && other.target === route.target && other.y === route.y)
      .sort((a, b) => Math.abs(a.x - route.x) - Math.abs(b.x - route.x))[0];
    const dx = neighbor ? route.x - neighbor.x : 0;
    const spacing = dx ? `;--exit-side:${Math.sign(dx)};--exit-half-gap:${Math.abs(dx) * scene.tile[0] / 2}px` : '';
    const attributes = `class="atlas-hotspot" data-atlas-layer="exits" style="left:${x / cols * 100}%;top:${y / rows * 100}%${spacing}"
      aria-label="${h(multi ? `選擇前往地點，${routeLabel(route)}` : `前往${routeLabel(route)}`)}"`;
    const content = `<span aria-hidden="true">↗</span><span class="atlas-hotspot-label">${h(label)}</span>`;
    return multi ? `<button type="button" ${attributes} data-route-choices="${index}" aria-haspopup="dialog">${content}</button>` :
      `<a ${attributes} href="${entryUrl(route)}">${content}</a>`;
  }

  function bindRouteChoices(routes, markers) {
    const dialog = main.querySelector('#atlas-destinations');
    if (!dialog) return;
    const links = dialog.querySelector('.atlas-links');
    markers.addEventListener('click', event => {
      const button = event.target.closest('[data-route-choices]');
      if (!button) return;
      const choices = routeChoices(routes[Number(button.dataset.routeChoices)]);
      links.innerHTML = choices.map(choice => {
        const name = mapLabels.get(choice.target) || routeLabel(choice);
        const sharedMap = choices.some(other => other !== choice && other.target === choice.target);
        const sharedPosition = sharedMap && choices.some(other => other !== choice && other.target === choice.target &&
          other.arrival[0] === choice.arrival[0] && other.arrival[1] === choice.arrival[1]);
        const position = sharedMap ? `（${choice.arrival.join(', ')}${sharedPosition ? `，圖層 ${choice.arrivalLayer}` : ''}）` : '';
        return `<div class="atlas-destination-choice"><a class="chip" href="${entryUrl(choice)}">${h(name + position)}</a>
          ${routeConditions(choice)}</div>`;
      }).join('');
      dialog.showModal();
    });
  }

  function loadSceneSprites(id) {
    const area = sceneAreas.get(id);
    if (!area) return;
    if (sceneLoads.has(id)) return sceneLoads.get(id);
    const loaded = loadScript(`assets/data/scenes/${area}.js`).then(() => {
      const { strings, scenes } = sceneBundles[area];
      const data = scenes[id];
      const text = value => Number.isInteger(value) ? strings[value] : value;
      const lines = data.lines.map(([speaker, dialogue, portrait, shop]) =>
        ({ speaker: text(speaker), text: text(dialogue), portrait, shop }));
      // Keep these field orders in sync with sprite_data.py.
      const unpack = (row, fields) => Array.isArray(row)
        ? Object.fromEntries(row.map((value, index) => [fields[index], value])) : row;
      const conversations = data.conversations.map(row => {
        const group = unpack(row, ['title', 'group', 'lines', 'periods', 'id']);
        return { ...group, title: text(group.title), group: text(group.group), id: text(group.id),
          lines: group.lines.map(index => lines[index]) };
      });
      const actor = row => ({ ...row, name: text(row.name), conversations: row.conversations.map(index => conversations[index]) });
      const npcs = data.npcs.map(row => actor(unpack(row, ['x', 'y', 'name', 'rect', 'offset', 'conversations', 'periods', 'blocks'])));
      const objects = data.objects.map(row =>
        actor(unpack(row, ['event', 'x', 'y', 'name', 'rect', 'conversations', 'periods', 'offset', 'animation'])));
      if (layoutIds.has(id) && !data.layout) throw new Error(`Missing scene layout: ${id}`);
      if (data.layout) Object.assign(sceneIndex.get(id), data.layout);
      sceneSprites[id] = { conversations, npcs, objects };
    }).catch(error => {
      sceneLoads.delete(id);
      delete sceneSprites[id];
      throw error;
    });
    sceneLoads.set(id, loaded);
    return loaded;
  }

  function matchesPeriod(row, flags) {
    return !list(row.periods).length || row.periods.some(rule => rule.every(([flag, enabled]) => flags.has(flag) === enabled));
  }

  function periodConversations(rows, flags) {
    return list(rows).filter(row => matchesPeriod(row, flags));
  }

  const emptyMapFlags = new Set();

  function mapMomentIndex() {
    return Math.max(0, window.SCHOOL_MAP_PERIODS.moments.findIndex(({ label }) => label === mapMoment));
  }

  function currentMapFlags() {
    return window.SCHOOL_MAP_PERIODS?.moments[mapMomentIndex()]?.flags ?? emptyMapFlags;
  }

  function scenePeriods(scene) {
    const { moments, end } = window.SCHOOL_MAP_PERIODS;
    const options = [];
    let previous;
    for (const [index, moment] of moments.entries()) {
      const { flags } = moment;
      const npcs = mapNpcs(sceneSpriteNpcs(scene, flags)).map(({ x, y, name, rect, offset, blocks, conversations }) =>
        [x, y, name, rect, offset, blocks, conversations.map(row => row.id)]);
      const objects = sceneObjects(scene, flags).map(({ event, conversations }) => [event, conversations.map(row => row.id)]);
      const state = JSON.stringify([mapImage(scene, flags), npcs, objects]);
      if (state !== previous) options.push({ ...moment, index });
      previous = state;
    }
    return options.map((option, index) => {
      const next = options[index + 1];
      const until = next ? `${next.point}前` : end;
      return { ...option, until, range: `${option.point} ～ ${until}` };
    });
  }

  function periodPoint(label, prefix = '') {
    const chapterEnd = label.indexOf(' ') + 1;
    return `<span>${h(prefix + label.slice(0, chapterEnd))}</span><wbr><span>${h(label.slice(chapterEnd))}</span>`;
  }

  function periodSelect(options) {
    if (options.length < 2) return '';
    const moment = mapMomentIndex();
    const current = options.findLastIndex(({ index }) => index <= moment);
    return `<div class="atlas-period-control"><span id="atlas-period-title" class="atlas-control-label">場景時段</span>
      <details class="atlas-dropdown atlas-period-dropdown">
        <summary class="atlas-dropdown-field atlas-period-field" aria-labelledby="atlas-period-title atlas-period-value">
          <span class="atlas-period-value" id="atlas-period-value">${h(options[current].range)}</span>
          <span class="atlas-dropdown-caret" aria-hidden="true">▾</span>
        </summary>
        <div class="atlas-dropdown-panel atlas-period-options" role="group" aria-labelledby="atlas-period-title">
          ${options.map(({ point, until, range }, index) => `<button type="button" class="atlas-period-option" data-map-period="${index}"
            aria-label="${h(range)}"${index === current ? ' aria-current="true"' : ''}>
            <span>${periodPoint(point)}</span><span>${periodPoint(until, '～ ')}</span></button>`).join('')}
        </div>
      </details></div>`;
  }

  function encounterRules(scene) {
    return list(window.SCHOOL_ENCOUNTERS?.scenes[scene.id]);
  }

  function mapImage(scene, flags) {
    const states = list(scene.mapStates);
    return states.find(row => row.period.endsWith(':1') && flags.has(row.period.slice(0, -2)))?.image ||
      states.find(row => row.period.endsWith(':0'))?.image || scene.image;
  }

  function mapEncounters(scene) {
    const rules = encounterRules(scene);
    if (!rules.some(([, , groups]) => groups.length)) return '';
    const periods = { ...spriteData.periods, ...window.SCHOOL_ENCOUNTERS?.periods };
    const tiers = [];
    for (const [flag, rate, groups] of rules) {
      const label = flag === '無' ? (rules.length === 1 ? '一般情況' : '以上條件皆未成立') : periods[flag]?.[0] || flag;
      const previous = tiers.at(-1);
      if (previous?.rate === rate && previous.groups.join('\n') === groups.join('\n')) {
        previous.labels.push(label);
      } else {
        tiers.push({ labels: [label], rate, groups });
      }
      if (flag === '無') break;
    }

    const onlyGroup = tiers.filter(tier => tier.groups.length).length === 1;
    return `<dialog class="map-encounters" id="map-encounters" aria-labelledby="map-encounters-title">
      <header><h2 id="map-encounters-title">隨機遇敵</h2>
        <form method="dialog"><button type="submit" class="close-button" aria-label="關閉" autofocus>✕</button></form></header>
      <div class="encounter-content">
      ${tiers.length > 1 ? '<p class="page-meta">依原作判定順序排列。符合多項條件時，採用最上方符合的一項。</p>' : ''}
      ${tiers.map(tier => {
        const labels = h(tier.labels.join('、'));
        if (!tier.groups.length) return `<p class="encounter-none">${labels} <span class="page-meta">無隨機遇敵</span></p>`;
        return `<details class="encounter-tier"${onlyGroup ? ' open' : ''}>
          <summary><strong>${labels}</strong><span class="page-meta">出現率 ${h(tier.rate)}・${tier.groups.length} 組</span></summary>
          <ul class="encounter-formations">${tier.groups.map(encounterFormation).join('')}</ul>
        </details>`;
      }).join('')}</div>
    </dialog>`;
  }

  function encounterFormation(name) {
    const rows = window.SCHOOL_ENCOUNTERS.groups[name];
    return `<li><h3>${h(name)}</h3><table aria-label="${h(name)}的敵人站位"><tbody>${rows.map(row =>
      `<tr>${row.map(id => {
        const enemy = enemyIndex.get(String(id));
        return enemy ? `<td>${link('enemies', id, titleOf(enemy))}</td>` : '<td class="encounter-empty" aria-label="空位">—</td>';
      }).join('')}</tr>`).join('')}</tbody></table></li>`;
  }

  function sceneSpriteNpcs(scene, flags) {
    const [cols, rows] = list(scene.grid);
    return list(sceneSprites[scene.id]?.npcs).filter(npc =>
      Number.isInteger(npc.x) && Number.isInteger(npc.y) && npc.x >= 0 && npc.y >= 0 &&
      npc.x < cols && npc.y < rows && sheetFor(npc.rect) && matchesPeriod(npc, flags))
      .map(npc => ({ ...npc, conversations: periodConversations(npc.conversations, flags) }));
  }

  function mapNpcs(npcs) {
    const points = new Map();
    for (const npc of npcs) {
      const key = `${npc.x},${npc.y}`;
      const other = points.get(key);
      if (!other) points.set(key, { ...npc });
      else {
        const conversations = new Map([...list(other.conversations), ...list(npc.conversations)].map(row => [row.id, row]));
        const blocks = other.blocks || npc.blocks;
        if (!list(other.conversations).length && list(npc.conversations).length) Object.assign(other, npc);
        other.conversations = [...conversations.values()];
        other.blocks = blocks;
      }
    }
    return [...points.values()];
  }

  function npcMarker(scene, npc, index, tileWidth, tileHeight) {
    const [, , , width, height] = npc.rect;
    const x = npc.x * tileWidth + (npc.offset?.[0] ?? Math.floor(tileWidth / 2) - Math.floor(width / 2));
    const y = npc.y * tileHeight + (npc.offset?.[1] ?? Math.floor(tileHeight / 2) - height);
    const depth = window.schoolMapActorDepth(scene, npc, npc.y * tileHeight);
    const style = `left:calc(${x}px * var(--atlas-zoom, 2));top:calc(${y}px * var(--atlas-zoom, 2));z-index:${depth}`;
    const interactive = npc.conversations.length > 0;
    const passage = npc.blocks === true ? '擋路' : npc.blocks === false ? '可穿越' : '';
    const label = interactive ? `與${npc.name}對話` : npc.name;
    const tag = interactive ? 'button' : 'span';
    const attributes = interactive ? `type="button" data-npc="${index}" aria-haspopup="dialog"` : 'role="img"';
    return `<${tag} ${attributes} class="atlas-npc" data-atlas-layer="people" style="${style}"
      aria-label="${h(passage ? `${label}，${passage}` : label)}">${sprite(npc.rect, '', 1, true)}
      <span class="atlas-npc-label">${h(npc.name)}${passage ? `<small>${passage}</small>` : ''}</span></${tag}>`;
  }

  function sceneObjects(scene, flags) {
    const pickups = new Map(list(scene.pickups).map(row => [row.event, row]));
    const [cols, rows] = list(scene.grid);
    return list(sceneSprites[scene.id]?.objects).filter(row => Number.isInteger(row.x) && Number.isInteger(row.y) &&
      row.x >= 0 && row.y >= 0 && row.x < cols && row.y < rows && matchesPeriod(row, flags)).map(row => {
        const pickup = pickups.get(row.event);
        return { ...row, ...pickup, position: [row.x, row.y],
          conversations: periodConversations(row.conversations, flags),
          records: list(pickup?.items).map(id => itemIndex.get(String(id))).filter(Boolean) };
      }).filter(row => row.rect || row.animation || row.conversations.length || row.records.length);
  }

  function pickupMarker(scene, pickup, index, tileWidth, tileHeight) {
    const [x, y] = pickup.position;
    const first = pickup.records[0];
    const original = sheetFor(pickup.rect);
    const animation = local(pickup.animation?.image) ? pickup.animation : null;
    const art = animation ? img(animation.image, '', `style="width:calc(${animation.width}px * var(--atlas-zoom));height:calc(${animation.height}px * var(--atlas-zoom))"`, false) : original ? sprite(pickup.rect, '', 1, true) : '';
    const vending = pickup.conversations.some(entry => entry.lines.some(line => line.shop?.kind === '販賣機'));
    const label = pickup.records.length > 1 && pickup.name.includes('、') ? `${first.name}等 ${pickup.records.length} 項` :
      vending ? '自動販賣機' : pickup.name;
    const interactive = list(pickup.conversations).length > 0;
    const placed = (original || animation) && list(pickup.offset).length === 2;
    const left = placed ? x * tileWidth + pickup.offset[0] : art ? (x + .5) * tileWidth : x * tileWidth;
    const top = placed ? y * tileHeight + pickup.offset[1] : art ? (y + .5) * tileHeight : y * tileHeight;
    const depth = art ? window.schoolMapActorDepth(scene, pickup, y * tileHeight, pickup.event) : 150000;
    const size = art ? '' : `width:calc(${tileWidth}px * var(--atlas-zoom));height:calc(${tileHeight}px * var(--atlas-zoom))`;
    const style = `left:calc(${left}px * var(--atlas-zoom));top:calc(${top}px * var(--atlas-zoom));z-index:${depth};${size}`;
    return `<${interactive ? `button type="button" data-pickup="${index}" aria-haspopup="dialog"` : 'span role="img"'} class="atlas-pickup${interactive ? '' : ' atlas-object-static'}${placed ? ' atlas-object-original' : ''}${animation ? ' atlas-object-animated' : ''}${art ? '' : ' atlas-object-trigger'}" data-atlas-layer="events"
      aria-label="${h(interactive ? label === '相關對話' ? '調查此處' : `查看${label}` : label)}" style="${style}">
      ${art ? `<span class="atlas-pickup-art">${art}</span>` : ''}<span class="atlas-pickup-label">${h(label === '相關對話' ? '調查此處' : label)}</span></${interactive ? 'button' : 'span'}>`;
  }

  function blockingTile(npc, [cols, rows]) {
    return `<span class="atlas-blocking-tile" data-atlas-layer="blocking" aria-hidden="true"
      style="left:${npc.x / cols * 100}%;top:${npc.y / rows * 100}%;width:${100 / cols}%;height:${100 / rows}%"></span>`;
  }

  function atlasMarkers(scene, routes, flags) {
    const npcs = mapNpcs(sceneSpriteNpcs(scene, flags));
    const pickups = sceneObjects(scene, flags);
    const [tileWidth, tileHeight] = list(scene.tile);
    const html = routes.map((_, index) => routeMarker(routes, index, scene, pickups)).join('') +
      npcs.map((npc, index) => npcMarker(scene.id, npc, index, tileWidth, tileHeight)).join('') +
      pickups.map((pickup, index) => pickupMarker(scene.id, pickup, index, tileWidth, tileHeight)).join('') +
      npcs.filter(npc => npc.blocks).map(npc => blockingTile(npc, scene.grid)).join('');
    return { npcs, pickups, html };
  }

  const mapLayers = [['people', '人物'], ['events', '事件與道具'], ['exits', '出入口'], ['blocking', '人物擋路格']];

  function mapLayerControls() {
    return `<details class="atlas-dropdown atlas-layer-dropdown">
      <summary class="atlas-dropdown-field" id="atlas-layer-title">
        <svg class="inline-symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
          <path d="M12 3 2 8l10 5 10-5Z M2 12l10 5 10-5 M2 16l10 5 10-5"/>
        </svg>
        圖層 <span class="atlas-dropdown-caret" aria-hidden="true">▾</span>
      </summary>
      <div class="atlas-dropdown-panel atlas-layer-panel" role="group" aria-labelledby="atlas-layer-title">
        ${mapLayers.map(([id, label]) => `<label><input type="checkbox" value="${id}"${hiddenMapLayers.has(id) ? '' : ' checked'}>
          ${label}${id === 'blocking' ? '<span class="atlas-blocking-key" aria-hidden="true"></span>' : ''}</label>`).join('')}
      </div>
    </details>`;
  }

  function bindMapLayers(atlas) {
    const layers = atlas.querySelector('.atlas-layer-panel');
    layers.addEventListener('change', ({ target }) => {
      const { value, checked } = target;
      if (checked) hiddenMapLayers.delete(value);
      else hiddenMapLayers.add(value);
      atlas.toggleAttribute(`data-hide-${value}`, !checked);
      try { sessionStorage.setItem(mapLayerKey, JSON.stringify([...hiddenMapLayers])); } catch { /* Optional preference storage. */ }
    });
  }

  let mapEdgeColors = {};

  function mapArtwork(scene, width, height) {
    const grid = window.schoolMapGrid(scene.image);
    const name = titleOf(scene);
    if (!grid) {
      return img(scene.image, name, `class="atlas-map" width="${width}" height="${height}" loading="eager" draggable="false"`, false);
    }
    const tiles = grid.tiles.map(tile =>
      `<img alt="" decoding="async" draggable="false" width="${tile.width}" height="${tile.height}" data-image-src="${h(tile.src)}"
        data-tile-x="${tile.x}" data-tile-y="${tile.y}"
        style="left:${tile.x / width * 100}%;top:${tile.y / height * 100}%;width:${tile.width / width * 100}%;height:${tile.height / height * 100}%">`).join('');
    return `<div class="atlas-map atlas-map--tiles" role="img" aria-label="${h(name)}">
      <canvas width="${width}" height="${height}" aria-hidden="true"></canvas>${tiles}</div>`;
  }

  function atlasGraphic(scene, markers) {
    const [cols, rows] = list(scene.grid);
    const [tileWidth, tileHeight] = list(scene.tile);
    const width = cols * tileWidth;
    const height = rows * tileHeight;
    if (!local(scene.image) || !width || !height) return null;
    const edgeColor = mapEdgeColors[scene.image];
    const backdrop = edgeColor ? ` style="--map-edge-color:${edgeColor}"` : '';
    const foreground = window.schoolForegroundTiles(scene.id, scene.image).map(([depth, mode, power, x, y, w, heightOfTile, id]) =>
      `<img class="atlas-foreground" alt="" width="${w}" height="${heightOfTile}" decoding="async" data-image-src="${h(window.schoolForegroundImage(id))}"
        style="left:${x / width * 100}%;top:${y / height * 100}%;width:${w / width * 100}%;height:${heightOfTile / height * 100}%;${window.schoolForegroundStyle(depth, mode, power)}">`).join('');
    return {
      width, height, tileWidth, tileHeight,
      html: `<div class="atlas-viewport"${backdrop} tabindex="0" aria-label="${h(`${titleOf(scene)}地圖，可捲動查看各處`)}">
        <div class="atlas-canvas" style="width:${width * 2}px;height:${height * 2}px;--atlas-zoom:2">
          ${mapArtwork(scene, width, height)}
          ${foreground}
          <div class="atlas-markers">${markers}</div>
        </div>
      </div>`
    };
  }

  function bindAtlas(scene, graphic, routes) {
    const heading = main.querySelector('.atlas-heading');
    const view = main.querySelector('.atlas-viewport');
    view.addEventListener('dragstart', event => event.preventDefault());
    view.addEventListener('selectstart', event => event.preventDefault());
    const canvas = main.querySelector('.atlas-canvas');
    const mapCanvas = canvas.querySelector('.atlas-map--tiles canvas');
    if (mapCanvas) {
      const context = mapCanvas.getContext('2d');
      for (const tile of mapCanvas.parentElement.querySelectorAll('img')) {
        tile.addEventListener('load', () => {
          context.drawImage(tile, Number(tile.dataset.tileX), Number(tile.dataset.tileY));
          tile.remove();
        }, { once: true });
      }
    }
    const zoomPicker = main.querySelector('[data-map-zoom]');
    const params = new URLSearchParams(location.search);
    const [cols, rows] = list(scene.grid);
    const x = params.has('x') ? Number(params.get('x')) : -1;
    const y = params.has('y') ? Number(params.get('y')) : -1;
    const arrival = Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < cols && y < rows;
    const start = scene.id === campus?.id && routes.find(route => route.target === 'GOV1F');
    let zoom = 2;

    // Leave just enough room to center an edge arrival on each scrollable axis.
    function fitArrival(width, height, visibleHeight) {
      const halfWidth = width > view.clientWidth + 0.5 ? view.clientWidth / 2 : 0;
      const halfHeight = height > visibleHeight ? visibleHeight / 2 : 0;
      const left = width * x / cols, top = height * y / rows;
      view.style.padding = [halfHeight - top, halfWidth - (width - left),
        halfHeight - (height - top), halfWidth - left].map(space => `${Math.max(0, space)}px`).join(' ');
    }

    function resize(mode, center) {
      const centerX = center?.[0] ?? (view.scrollLeft + view.clientWidth / 2 - canvas.offsetLeft) / zoom;
      const rect = canvas.getBoundingClientRect();
      const viewport = view.getBoundingClientRect();
      const headingHeight = heading.offsetHeight;
      const visibleTop = Math.max(headingHeight, viewport.top);
      const visibleBottom = Math.min(window.innerHeight, viewport.bottom);
      const hasArrival = Number.isFinite(center?.[1]);
      const screenY = hasArrival ? (headingHeight + window.innerHeight) / 2 : (visibleTop + visibleBottom) / 2;
      const centerY = hasArrival ? center[1] : (screenY - rect.top) / zoom;
      const followY = hasArrival || (!center && window.scrollY > 0 && visibleBottom > visibleTop);
      const widthZoom = view.clientWidth / graphic.width;
      const minimumHeight = 200;
      view.classList.toggle('atlas-viewport--fit', mode === 'fit' || mode === 'window');
      if (mode === 'fit') {
        zoom = Math.max(widthZoom, minimumHeight / graphic.height);
      } else if (mode === 'window') {
        const spaceBelowHeader = window.innerHeight - (viewport.top + window.scrollY) - 2;
        const availableHeight = Math.max(minimumHeight, spaceBelowHeader);
        zoom = Math.min(widthZoom, availableHeight / graphic.height);
      } else {
        zoom = Number(mode);
      }
      canvas.style.width = `${graphic.width * zoom}px`;
      canvas.style.height = `${graphic.height * zoom}px`;
      canvas.style.setProperty('--atlas-zoom', String(zoom));
      if (arrival) fitArrival(graphic.width * zoom, graphic.height * zoom, window.innerHeight - headingHeight);
      view.scrollLeft = Math.round(centerX * zoom + canvas.offsetLeft - view.clientWidth / 2);
      if (mode === 'window') {
        window.scrollTo({ top: 0, behavior: 'instant' });
      } else if (followY) {
        window.scrollTo({ top: Math.round(window.scrollY + canvas.getBoundingClientRect().top + centerY * zoom - screenY), behavior: 'instant' });
      }
    }

    const initialPoint = arrival ? [x, y] : start ? [start.x, start.y] : null;
    const initialCenter = initialPoint ? [initialPoint[0] * graphic.tileWidth,
      initialPoint[1] * graphic.tileHeight] : [graphic.width / 2];
    resize(zoomPicker.value, initialCenter);
    if (arrival) {
      const marker = document.createElement('span');
      marker.className = 'atlas-arrival';
      marker.style.left = `${x / cols * 100}%`;
      marker.style.top = `${y / rows * 100}%`;
      marker.addEventListener('animationend', () => marker.remove(), { once: true });
      canvas.append(marker);
    }
    zoomPicker.addEventListener('change', () => {
      mapZoom = zoomPicker.value;
      try { sessionStorage.setItem('school-map-zoom', mapZoom); } catch { /* Optional preference storage. */ }
      resize(mapZoom);
    });
    refreshAtlasWidth = () => { if (arrival || ['fit', 'window'].includes(zoomPicker.value)) resize(zoomPicker.value); };
    let observedWidth = view.clientWidth;
    atlasResizeObserver = new ResizeObserver(() => {
      view.style.setProperty('--atlas-heading-height', `${heading.offsetHeight}px`);
      if (view.clientWidth === observedWidth) return;
      observedWidth = view.clientWidth;
      refreshAtlasWidth?.();
    });
    atlasResizeObserver.observe(heading);
    atlasResizeObserver.observe(view);

    let drag;
    view.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.pointerType !== 'mouse' || event.target.closest('a, button')) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: view.scrollLeft, top: window.scrollY };
    });
    view.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id || !event.buttons) return;
      if (Math.abs(drag.x - event.clientX) + Math.abs(drag.y - event.clientY) < 4 && !view.hasPointerCapture(drag.id)) return;
      if (!view.hasPointerCapture(drag.id)) view.setPointerCapture(drag.id);
      view.dataset.dragging = 'true';
      view.scrollLeft = drag.left + drag.x - event.clientX;
      window.scrollTo({ top: drag.top + drag.y - event.clientY, behavior: 'instant' });
    });
    const stopDragging = () => {
      drag = null;
      delete view.dataset.dragging;
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) view.addEventListener(type, stopDragging);
  }

  function bindMapConversations(markers, state) {
    markers.addEventListener('click', event => {
      const button = event.target.closest('[data-npc], [data-pickup]');
      if (!button) return;
      const { npc, pickup } = button.dataset;
      const actor = npc === undefined ? state.pickups[Number(pickup)] : state.npcs[Number(npc)];
      window.showSchoolConversations?.(actor.conversations, actor.name, sprite);
    });
  }

  function bindMapDialog(trigger, dialog) {
    trigger.addEventListener('click', () => dialog.showModal());
    dialog.addEventListener('close', () => {
      if (trigger.isConnected && !dialog.open) trigger.focus({ preventScroll: true });
    });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
    });
  }

  function bindMapDropdown(dropdown) {
    const summary = dropdown.querySelector('summary');
    const panel = dropdown.querySelector('.atlas-dropdown-panel');
    function positionPanel() {
      const { top, bottom, right } = summary.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const below = window.innerHeight - bottom;
      const above = below < Math.min(panel.scrollHeight + 8, 160) && top > below;
      dropdown.toggleAttribute('data-above', above);
      panel.style.setProperty('--atlas-panel-height', `${Math.max(64, (above ? top : below) - 12)}px`);
      const left = right - panel.offsetWidth;
      panel.style.translate = `${Math.max(8 - left, 0) - Math.max(right - viewportWidth + 8, 0)}px`;
    }
    dropdown.addEventListener('focusout', ({ relatedTarget }) => {
      // Clicking a checkbox label can focus main before the checkbox receives the click.
      if (relatedTarget && relatedTarget !== main && !dropdown.contains(relatedTarget)) dropdown.open = false;
    });
    dropdown.addEventListener('toggle', () => {
      if (!dropdown.open) return;
      positionPanel();
      // Only track the toolbar moving to or from the top while this panel is open.
      const events = new AbortController();
      const { signal } = events;
      const stop = () => events.abort();
      dropdown.addEventListener('toggle', stop, { signal });
      window.addEventListener('archive:navigate', stop, { signal });
      window.addEventListener('scroll', positionPanel, { signal, passive: true });
      window.addEventListener('resize', positionPanel, { signal });
    });
    dropdown.addEventListener('keydown', event => {
      if (event.key === 'Escape' && dropdown.open) {
        event.stopPropagation();
        dropdown.open = false;
        summary.focus({ preventScroll: true });
      }
    });
  }

  function bindMapPeriods(scene, options, routes, state) {
    const dropdown = main.querySelector('.atlas-period-dropdown');
    if (!dropdown) return;
    const summary = dropdown.querySelector('summary');
    const value = dropdown.querySelector('.atlas-period-value');
    const menu = dropdown.querySelector('.atlas-period-options');
    const choices = [...menu.querySelectorAll('[data-map-period]')];
    let current = choices.findIndex(choice => choice.hasAttribute('aria-current'));
    const markers = main.querySelector('.atlas-markers');
    dropdown.addEventListener('toggle', () => {
      if (!dropdown.open) return;
      const activeChoice = menu.contains(document.activeElement) ? document.activeElement : choices[current];
      menu.scrollTop = activeChoice.offsetTop - (menu.clientHeight - activeChoice.offsetHeight) / 2;
    });
    dropdown.addEventListener('keydown', event => {
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      dropdown.open = true;
      let next = choices.indexOf(document.activeElement);
      if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = choices.length - 1;
      else if (next === -1) next = current;
      else next += event.key === 'ArrowDown' ? 1 : -1;
      choices[(next + choices.length) % choices.length].focus();
    });
    menu.addEventListener('click', async ({ target }) => {
      const index = Number(target.closest('[data-map-period]')?.dataset.mapPeriod);
      if (!Number.isInteger(index)) return;
      dropdown.open = false;
      summary.focus({ preventScroll: true });
      if (index === current) return;
      choices[current].removeAttribute('aria-current');
      choices[index].setAttribute('aria-current', 'true');
      current = index;
      const { label, range, flags } = options[index];
      mapMoment = label;
      value.textContent = range;
      try { sessionStorage.setItem(mapMomentKey, label); } catch { /* Optional preference storage. */ }
      const image = mapImage(scene, flags);
      if (image === state.background) {
        const updated = atlasMarkers(scene, routes, flags);
        if (markers && state.html !== updated.html) markers.innerHTML = updated.html;
        Object.assign(state, updated);
        if (mapZoom === 'window') refreshAtlasWidth?.();
        return;
      }
      await preloadMap(image);
      if (!dropdown.isConnected || label !== mapMoment) return;
      const scroll = { left: main.querySelector('.atlas-viewport')?.scrollLeft || 0, top: window.scrollY };
      const focused = dropdown.contains(document.activeElement);
      atlasDetail(scene);
      if (mapZoom !== 'window') {
        const view = main.querySelector('.atlas-viewport');
        if (view) view.scrollLeft = scroll.left;
        window.scrollTo({ top: scroll.top, behavior: 'instant' });
      }
      if (focused) main.querySelector('.atlas-period-field')?.focus({ preventScroll: true });
    });
  }

  function atlasDetail(scene) {
    atlasResizeObserver?.disconnect();
    const periods = scenePeriods(scene);
    main.classList.add('content--atlas');
    const routes = mapRoutes(scene);
    const flags = currentMapFlags();
    const background = mapImage(scene, flags);
    const state = { ...atlasMarkers(scene, routes, flags), background };
    const graphic = atlasGraphic({ ...scene, image: background }, state.html);
    const encounters = mapEncounters(scene);
    const hiddenLayers = mapLayers.filter(([id]) => hiddenMapLayers.has(id)).map(([id]) => `data-hide-${id}`).join(' ');
    main.innerHTML = `<article class="atlas" data-scene="${h(scene.id)}" ${hiddenLayers}>
      <header class="atlas-heading">
        <h1>${recordIcon('maps', 24)}${h(titleOf(scene))}</h1>
        ${mapPicker(scene)}
        ${periodSelect(periods)}
        <div class="atlas-controls" role="group" aria-label="地圖檢視">
          ${graphic ? `<label><span class="atlas-control-label">縮放</span>
            <select data-map-zoom>
              ${[['1', '1×'], ['2', '2×'], ['3', '3×'], ['fit', '適合寬度'], ['window', '適合視窗']].map(([value, label]) =>
                `<option value="${value}"${mapZoom === value ? ' selected' : ''}>${label}</option>`).join('')}
            </select>
          </label>` : ''}
          ${graphic ? mapLayerControls() : ''}
          ${encounters ? '<button type="button" class="button" data-map-encounters aria-haspopup="dialog" aria-controls="map-encounters">隨機遇敵</button>' : ''}
        </div>
      </header>
      ${graphic ? graphic.html : notice('這個場景沒有地圖畫面。')}
      ${encounters}
      ${routes.some(route => routeChoices(route).length > 1) ? `<dialog class="atlas-destinations" id="atlas-destinations" aria-labelledby="atlas-destination-title">
        <form method="dialog"><h2 id="atlas-destination-title">選擇前往地點</h2><button type="submit" class="close-button" aria-label="關閉">✕</button></form>
        <div class="atlas-links"></div></dialog>` : ''}
    </article>`;
    const picker = main.querySelector('[data-map-picker]');
    main.querySelectorAll('.atlas-dropdown').forEach(bindMapDropdown);
    bindMapPeriods(scene, periods, routes, state);
    picker.addEventListener('change', () => {
      if (picker.value) navigateArchive(href('maps', picker.value));
    });
    if (encounters) bindMapDialog(main.querySelector('[data-map-encounters]'), main.querySelector('#map-encounters'));
    if (graphic) {
      const markers = main.querySelector('.atlas-markers');
      bindMapLayers(main.querySelector('.atlas'));
      bindMapConversations(markers, state);
      bindRouteChoices(routes, markers);
      bindAtlas(scene, graphic, routes);
    }
  }

  let details;
  let refreshAtlasWidth;
  let atlasResizeObserver;

  function redirect(category, id) {
    const person = category === 'characters' && defined(id) ? personIndex.get(String(id)) : null;
    if (person && !isRecruitable(person)) return personDestination(person) || { section: 'gallery' };
    return null;
  }

  function unpackDetails({ strings, records, itemSources }) {
    const literal = text => text.startsWith('~/') ? `assets/images/combat-preview/${text.slice(2)}.webp`
      : text.startsWith('~~') ? text.slice(1) : text;
    const pool = strings.map(literal);
    function decode(value) {
      if (typeof value === 'string') return /^~[0-9]+$/.test(value) ? pool[Number(value.slice(1))] : literal(value);
      if (Array.isArray(value)) return value.map(decode);
      if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, row]) => [key, decode(row)]));
      }
      return value;
    }
    return { records: decode(records), itemSources: decode(itemSources) };
  }

  let detailData;
  async function loadDetails() {
    if (!detailData) {
      await loadScript('assets/data/details.js');
      detailData ??= unpackDetails(window.SCHOOL_DETAILS);
    }
    return detailData;
  }

  function applyDetail(record, records) {
    if (record?.detailIndex === undefined) return;
    const detail = records[record.detailIndex];
    if (!detail) throw new Error(`Missing archive detail: ${record.id}`);
    Object.assign(record, detail);
    delete record.detailIndex;
  }

  let itemSourcesLoaded = false;
  function applyItemSources(itemSources) {
    if (itemSourcesLoaded) return;
    for (const [id, sources] of Object.entries(itemSources)) {
      const item = itemIndex.get(id);
      if (item) item.sources = sources;
    }
    itemSourcesLoaded = true;
  }

  function preloadMap(image) {
    if (!local(image) || window.schoolMapGrid(image)) return;
    const preview = new Image();
    preview.src = image;
    return preview.decode().catch(() => {});
  }

  async function prepare(category, id) {
    const scene = category === 'maps' ? (id ? sceneIndex.get(String(id)) : campus) : null;
    if (scene) {
      try {
        const sceneReady = Promise.resolve(loadSceneSprites(scene.id)).then(() => preloadMap(mapImage(scene, currentMapFlags())));
        await Promise.all([sceneReady, window.loadSchoolDialogueFont()]);
      } catch {
        return false;
      }
      return;
    }
    const record = indexes[category]?.get(String(id));
    if (!record || !archive.detailBundle) return;
    const { records, itemSources } = await loadDetails();
    applyDetail(record, records);
    if (category === 'items' || category === 'characters') applyItemSources(itemSources);
    if (category === 'characters') {
      const battle = record.combat ?? record.enemy;
      applyDetail(actors.get(String(battle)), records);
    }
  }

  function mount(category, id, prepared) {
    let page = '';
    if (category === 'maps' && (!id || sceneIndex.has(String(id))) && campus) {
      const scene = id ? sceneIndex.get(String(id)) : campus;
      mapEdgeColors = JSON.parse(main.querySelector('[data-map-edge-colors]')?.dataset.mapEdgeColors || '{}');
      if (prepared === false) main.innerHTML = notice('無法讀取場景資料，請重新載入頁面。');
      else atlasDetail(scene);
      page = titleOf(scene);
    } else if (topicNames.has(category) && !defined(id)) {
      if (category === 'characters') renderRoster();
      else if (category === 'gallery') renderGallery();
      else renderCollection(category);
      page = topicNames.get(category);
    } else {
      const record = category === 'maps' ? null : indexes[category]?.get(String(id));
      if (record) {
        details ??= window.renderArchiveDetails({
          archive, main, h, list, defined, local, href, link, notice, img, sheetFor, spriteData, sceneLink, isRecruitable,
          titleOf, genderLabel, itemIndex, skillIndex, personIndex, sceneIndex,
          enemyIndex, actors, people, genderIcon, skillPower, itemUseLabel, itemCategory
        });
        details[category](record);
        page = titleOf(record);
      } else {
        main.innerHTML = `<header class="page-heading"><h1>${h(main.dataset.missingTitle)}</h1></header>
          ${notice('可從地圖或上方分類重新查找。')}
          <div class="actions"><a class="button" href="${href('home')}">返回校園</a></div>`;
        page = '找不到資料';
      }
    }
    return page;
  }

  window.addEventListener('archive:navigate', () => {
    atlasResizeObserver?.disconnect();
    atlasResizeObserver = null;
    refreshAtlasWidth = null;
    main.classList.remove('content--atlas');
  });
  document.addEventListener('click', ({ target }) => {
    if (!main.classList.contains('content--atlas')) return;
    for (const dropdown of main.querySelectorAll('.atlas-dropdown[open]')) {
      if (!dropdown.contains(target)) dropdown.open = false;
    }
  });
  window.addEventListener('resize', () => refreshAtlasWidth?.());

  return { redirect, prepare, mount };
};
