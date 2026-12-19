'use strict';

function unpackTextBundle({ strings, imageDirs, ...data }) {
  function literal(text) {
    const image = /^~([0-9]*)\/(.*)$/.exec(text);
    if (!image) return text.startsWith('~~') ? text.slice(1) : text;
    const folder = image[1] ? imageDirs[image[1]] : 'assets/images/combat-preview';
    return `${folder}/${image[2]}.webp`;
  }
  const pool = strings.map(literal);
  function decode(value) {
    if (typeof value === 'string') return /^~[0-9]+$/.test(value) ? pool[Number(value.slice(1))] : literal(value);
    if (Array.isArray(value)) return value.map(decode);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, row]) => [key, decode(row)]));
    }
    return value;
  }
  return decode(data);
}

function rowUnpacker(columns) {
  return ([index, ...values]) => Object.fromEntries(columns[index].map((key, i) => [key, values[i]]));
}

function unpackDetails(bundle) {
  const { records, itemSources, recordColumns } = unpackTextBundle(bundle);
  if (!recordColumns) return { records, itemSources };
  const unpack = rowUnpacker(recordColumns);
  const details = records.map(row => {
    const record = unpack(row);
    for (const key of ['actions', 'training']) if (record[key]) record[key] = record[key].map(unpack);
    for (const key of ['affinities', 'genderAffinity']) if (record[key]) record[key] = unpack(record[key]);
    return record;
  });
  for (const id in itemSources) itemSources[id] = itemSources[id].map(unpack);
  return { records: details, itemSources };
}

function unpackCatalogRecords(catalog) {
  if (catalog.strings) catalog = unpackTextBundle(catalog);
  const columns = catalog.recordColumns;
  if (!columns) return catalog;
  const unpack = rowUnpacker(columns);
  for (const section of ['scenes', 'people', 'enemies', 'combatRecords', 'items', 'skills']) {
    catalog[section] = catalog[section].map(row => {
      const record = unpack(row);
      if (record.fields) {
        record.fields = unpack(record.fields);
        if (record.fields['名稱'] === null) record.fields['名稱'] = record.name;
      }
      return record;
    });
  }
  delete catalog.recordColumns;
  return catalog;
}

window.createArchiveReader = function ({ main, href, navigateArchive, loadScript }) {

  const archive = window.ARCHIVE = unpackCatalogRecords(window.ARCHIVE);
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
      const { strings, values = strings, scenes } = sceneBundles[area];
      const data = scenes[id];
      const resolve = value => Number.isInteger(value) ? values[value] : value;
      // Only coordinates and event numbers are literal integers in these rows.
      const unpack = (row, fields) => {
        const record = Array.isArray(row) ? Object.fromEntries(row.map((value, i) => [fields[i], value])) : row;
        for (const key of fields) {
          if (key in record && !['x', 'y', 'event'].includes(key)) record[key] = resolve(record[key]);
        }
        return record;
      };
      const lines = data.lines.map(row => unpack(row, ['speaker', 'text', 'portrait', 'shop']));
      const conversations = data.conversations.map(row => {
        const group = unpack(row, ['title', 'group', 'lines', 'periods', 'id']);
        return { ...group, lines: group.lines.map(index => lines[index]) };
      });
      const actor = row => ({ ...row, conversations: row.conversations.map(index => conversations[index]) });
      const npcs = data.npcs.map(row => actor(unpack(row, ['x', 'y', 'name', 'rect', 'offset', 'conversations', 'periods', 'blocks'])));
      const objects = data.objects.map(row =>
        actor(unpack(row, ['event', 'x', 'y', 'name', 'rect', 'conversations', 'periods', 'offset', 'animation'])));
      if (layoutIds.has(id) && !data.layout) throw new Error(`Missing scene layout: ${id}`);
      for (const route of data.layout?.destinations ?? []) {
        for (const option of route[6] ?? []) {
          if (option?.[4]) option[4] = option[4].map(path => path.map(resolve));
        }
      }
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
    const { rules, scenes } = window.SCHOOL_MAPS.encounters;
    return list(rules[scenes[scene.id]]);
  }

  function mapImage(scene, flags) {
    const states = list(scene.mapStates);
    return states.find(row => row.period.endsWith(':1') && flags.has(row.period.slice(0, -2)))?.image ||
      states.find(row => row.period.endsWith(':0'))?.image || scene.image;
  }

  function mapEncounters(scene) {
    const rules = encounterRules(scene);
    if (!rules.some(([, , groups]) => groups.length)) return '';
    const periods = { ...spriteData.periods, ...window.SCHOOL_MAPS.encounters.periods };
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
    const rows = window.SCHOOL_MAPS.encounters.groups[name];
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
      return img(window.schoolMapSource(scene.image), name, `class="atlas-map" width="${width}" height="${height}" loading="eager" draggable="false"`, false);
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
    const edgeColor = mapEdgeColors[scene.image.split('/').at(-1).replace(/\.webp$/, '')];
    const backdrop = edgeColor ? ` style="--map-edge-color:${edgeColor}"` : '';
    const foreground = window.schoolForegroundTiles(scene.id, scene.image).map(tile => {
      const [, , , x, y, , , crop] = tile;
      return `<span class="atlas-foreground pixel-sprite" aria-hidden="true" data-sprite-src="${h(window.schoolForegroundImage(crop))}"
        style="left:${x / width * 100}%;top:${y / height * 100}%;${window.schoolForegroundStyle(tile)}"></span>`;
    }).join('');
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
    preview.src = window.schoolMapSource(image);
    return preview.decode().catch(() => {});
  }

  async function prepare(category, id) {
    const scene = category === 'maps' ? (id ? sceneIndex.get(String(id)) : campus) : null;
    if (scene) {
      try {
        await loadSceneSprites(scene.id);
        await preloadMap(mapImage(scene, currentMapFlags()));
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

// Archive data
schoolData({"strings":["單體","不可","對敵","敵人技能","敵方單體","校園與社團","對我","打擊","場景人物","集體","其他場景","我方單體","輔助","我方技能","校舍","敵人","敵方全體","升級習得","SCH_A","補血","校外","使用","能量","SCH_D","戰鬥","HALL1","SCH_C","武器","出血","SCH_B","混亂","兩方","飾物","SCH_E","COLL3F","SPI10","劇情人物","震驚","斬擊","OSCH0A","亂舞","防具","OSCH2A","WDORM2F","麻痺","SCH_F","我方全體","BELL3F","CURIO","OSCH1A","WDORM9","BASCH4","ATTIRE","CLUB3F","GYM12","SHORT","SPI_A","突進","未記載使用者","BELL12F","BELL23F","COLL2F","JUNG5","SCREW5","高天翔 EN","裝備","沈麗 EN","辛格 EN","COLL1F","SPI26","加速度","艾琳 EN","治癒","detailIndex","CLUB2F","CLUB3","GYM10","MOU22","N_SHOP","WDORM8","加防禦力","加攻擊力","移動","image","scenes","BASCH7","BASCH9","BEAK1","CLUB1F","男用廁所","~0/club1fm","女用廁所","~0/club1fw","ESCH4F","MDORM4","MOU21","PERI2","WSCH4F","白芸雁 EN","裝備效果","加精神力","CLUB10","SCREW3","SPI_B","SPI_C","降防禦力","sprite","BELL2","CLUB18","LITTE2F","LITTE3F","LITTELF","SPI25","WILD1","初始習得","~2/icon-0325-000","100\n0","自己","自身","AIRP1","AIRP3","BASCH1","BEAK3","CLUB1","CLUB11","CLUB19","CLUB22","CLUB5","ESCH3FB","JUNG9","SPI11","SPI12","WDORM41","WILD2","~2/icon-0298-000","加命中率","管萍香 EN","補TP","fields","BASCH6","CLUB9","樹海","JUNG7","LITTE2","PASCH1G","~0/spi21","aliases","BASCH5","CLUB12","CLUB13","CLUB14","CLUB15","CLUB21","GOV3F","HOME1","~0/mdorm22","SCH2D","劇情取得","~2/icon-0300-000","狂亂彈","ASTRO","BURN1","CLUB1FN","ESCH1F","GOV1F","INST7","LITTE3","MDORM26","MDORM27","MDORM28","~0/sch1a","WSCH2F","混亂\n無","ＨＰ吸收","全回復","降攻擊力","降命中率","recruitment","portraits","名稱","BASCH8","CLUB4","ESCH3F","INST1","INST2","INST5","JUNG6","LITTE5","MDORM25","MDORM31","MDORM32","MDORM36","PASCH1B","PLATL1","SCH1B","SCH1C","SCH2C","SCH2E","SCH3A","SCH3D","SPI13","SPI21","SPI22","SPI23","SPI24","SPI27","SPI28","SPI29","SPI_1B","SPI_2B","SWIM1","WDORM22","WDORM24","WDORM25","WDORM26","WDORM27","WDORM28","WDORM33","WSCH1F","WSCH3F","主角隊伍","隊員","弱點觀察","祝福","enemy","出現率","ASSEM2","BASCH2","BEAK2","BURN1F","CLUB17","ESCH2F","INST6","JUNG8","MDORM21","MDORM22","MDORM23","MDORM34","MDORM37","MDORM38","PASCH2F","PASCH3F","~0/sch2b","~0/sch3a","SCH3E","SWIM3","牛乳","無\n無","battles","skills","說明","附加特效","AIRP2","BELL1","CLUB1FW","CLUB2","CLUB20","CLUB2FW","CLUB3FW","CLUB6","CLUB7","CLUB8","GOV2F","HOME2","INST3","JUNG1","JUNG2","JUNG3","JUNG4","KTV_1","KTV_2","LITTE11","LITTE13","LITTE15","LITTE4","LITTE8","MDORM1F","~0/mdorm21","MDORM24","~0/mdorm24","MDORM2F","MDORM33","MDORM35","MDORM3F","OSCH3A","PERI3","SCH1E","SCH2B","SCH2F","SCH3B","SCH3C","SCREW1","螺旋塔","SCREW2","SCREW4","SWIM4","WDORM12","WDORM1F","WDORM3F","WDORM4F","WILD3","START","制服","~2/icon-0302-000","~2/icon-0351-000","10000","咖啡","礦泉水","烏龍茶","青黴素","魚子醬","20000","全部","弱點觀察\n無","降精神力","解震驚","解混亂","降速度","combatIds","combat","買值","使用時機","裝備種類","威力","命中率","敵我","範圍","土木研究社","電玩研究社","BASCH3","BELL4","CLUB1FM","CLUB2FM","CLUB3FM","GYM11","HOME3","INST4","LIB1F","LIBGF","LITTE1","LITTE12","LITTE14","LITTE16","LITTE9","後山","MUSE1","SCH1A","SCH1D","SCH1F","研究基地B區","地下鐵廢線","ENMY01","千香","千香病服","千香暴走","校長","教務主任","Krsnik","聖殿騎士團主教","Paros二世","剪刀手","明良","老爸","德拉丘拉","吸血伯爵","~2/icon-0409-000","~2/icon-0411-000","~2/icon-0063-000","~2/icon-0318-000","針灸絆","玉米濃湯","鎮定劑","泡麵","維他命Ａ","機能飲料γ","敵我任一單體","fullName","攻擊力","防禦力","精神力","速度","運氣","必殺率","person","機場","ASSEM1","倉庫","電機研究社","BEAKR","卡漫研究社","超自然研究社","ESCH1FM","ESCH1FW","ESCH2FM","ESCH2FW","東校舍3F","ESCH3FM","ESCH3FW","GOV10","浴室","學生會長室","LITTE6","LITTE7","2-2室","2-4室","2-5室","2-6室","2-7室","2-8室","3-3室","管理室","MDORM5","MDORM6","MUSE2","PERI1","天體展望室","動力室","錄音室","SCH2A","拷問室","游泳池","SWIM1F","~0/tun3","TUN31","第一隧道","~0/tun6","TUN61","第二隧道","~0/wdorm12","~0/wdorm28","WSCH1FM","WSCH1FW","WSCH2FM","WSCH2FW","WSCH3FM","WSCH3FW","PLAR01","高天翔","~1/event-0106-000","格鬥手套","運動夾克","無想亂鬥流的繼承人。\n個性率直但無耐心，極好武術的熱血高中生。","PLAR02","白芸雁","~1/event-0107-000","路標","吉祥玉","傳說武神流的繼承人，亦是白氏財閥次期當主。\n思慮沈靜並富智慧，是個\"不\"普通的女高中生。","PLAR03","沈麗","~1/event-0108-000","大拍賣高跟鞋","護士服","Cartier項鍊","兩年前就任綠原高校的保健暨心理輔導老師。\n雖然外貌冷豔，但對學生\"非常\"愛護照顧。","PLAR04","辛格","~1/event-0109-000","國文課本","軍服","貞氏年鑑","現役綠原高校國文教師。\n出身、經歷完全是謎，僅知道酷愛軍事與國文。","PLAR06","艾琳","Erin Romanov","~1/event-0111-000","水晶球","家傳戒指","來自羅馬尼亞的金髮留學生。\n全名是—Erin_Romanov，家族為吸血鬼後裔。","PLAR05","管萍香","~1/event-0110-000","法王用過的御鞭","淑女髮箍","綠原高校學生會會長。\n才色兼備、容姿端麗，頗受多數學妹的\"愛慕\"。","ENMY02","~1/event-0066-000","ENMY03","~1/event-0067-000","ENMY04","~1/event-0068-000","ENMY05","~1/event-0069-000","ENMY06","~1/event-0070-000","ENMY08-A","風紀隊長","劇情身分","~1/event-0072-000","~2/icon-0060-000","STOG02","修一","~1/event-0160-000","STOG04","柯特","~1/event-0162-000","STOG11","翔的老爸","~1/event-0168-000","STOG12","~2/icon-0294-000","希成","陵浦","蒔蘿","菊月","~2/icon-0105-000","~2/icon-0310-000","~2/icon-0355-000","~2/icon-0326-000","~2/icon-0104-000","排球社員","~2/icon-0362-000","~2/icon-0013-000","男學生甲","~2/icon-0312-000","~2/icon-0319-000","~2/icon-0311-000","~2/icon-0313-000","網球社員","餅乾","~4/combat-0555-000","隨手包","~4/combat-0591-000","罐頭","~4/combat-0590-000","~/colt","~4/combat-0600-000","~4/combat-0616-000","~4/combat-0587-000","~4/combat-0588-000","~4/combat-0589-000","止血棉","~4/combat-0592-000","~4/combat-0597-000","~4/combat-0604-000","紅茶","~4/combat-0596-000","~4/combat-0593-000","~4/combat-0594-000","~4/combat-0595-000","蘋果派","~4/combat-0562-000","~4/combat-0558-000","納豆","~4/combat-0574-000","~4/combat-0575-000","~4/combat-0556-000","~4/combat-0557-000","~4/combat-0559-000","空手道社長","3  老虎龍捲風 黑洞大壓殺 麻雀亂舞","~4/combat-0571-000","~4/combat-0566-000","~4/combat-0560-000","三明治","~4/combat-0598-000","~4/combat-0599-000","猛毒彈","~4/combat-0570-000","味噌湯","~4/combat-0563-000","~4/combat-0565-000","~4/combat-0568-000","~4/combat-0601-000","~4/combat-0564-000","維他命Ｂ1","~4/combat-0602-000","~4/combat-0572-000","維他命Ｃ","~4/combat-0573-000","鰻魚飯","~4/combat-0607-000","~4/combat-0606-000","~4/combat-0605-000","~4/combat-0578-000","~4/combat-0576-000","機能飲料α","~4/combat-0577-000","~4/combat-0603-000","~4/combat-0608-000","~4/combat-0609-000","~4/combat-0581-000","~4/combat-0582-000","~4/combat-0610-000","~4/combat-0611-000","神酒SOMA","~4/combat-0583-000","~4/combat-0614-000","~4/combat-0612-000","~4/combat-0613-000","~4/combat-0579-000","~4/combat-0580-000","~4/combat-0584-000","音響閃光彈","~4/combat-0615-000","~4/combat-0618-000","~4/combat-0585-000","~4/combat-0586-000","~4/combat-0561-000","果汁","~4/combat-0567-000","~4/combat-0569-000","~4/combat-0549-000","~4/combat-0550-000","~4/combat-0551-000","~4/combat-0552-000","~4/combat-0553-000","~4/combat-0554-000","白芸雁 管萍香 EN","ＴＰ吸收","解出血","解麻痺","99999","啟動事件","雙方共用","攻擊精神","沒寫","description","equipment","learnedSkills","portrait","drops","locations","effects","可裝備者","使用屬性","是否消失","targetLabel","必殺技屬性","消耗TP","非戰鬥使用"],"stats":{"maps":295,"people":128,"enemies":64,"items":178,"skills":200,"motions":1620},"featured":{"scene":"~18"},"locations":{"ANA":"樹海墜落","START":"開場"},"scenes":[[0,"7_11","便利商店","~20",[20,21],[25,20],"~0/7_11"],[0,"AIR1","機庫","~20",[37,35],[25,20],"~0/air1"],[0,"~119","~384","~20",[107,39],[25,20],"~0/airp1"],[0,"~252","~384","~20",[77,35],[25,20],"~0/airp2"],[0,"~120","機場入口","~20",[31,16],[25,20],"~0/airp3"],[0,"~385","~386","~14",[11,18],[25,20],"~0/assem1"],[0,"~226","禮堂","~14",[21,37],[25,20],"~0/assem2"],[0,"~160","天文館","~10",[86,77],[25,20],"~0/astro"],[0,"~52","服飾店","~14",[19,19],[25,20],"~0/attire"],[0,"~121","~327","~14",[17,19],[25,20],"~0/basch1"],[0,"~227","~328","~14",[18,22],[25,20],"~0/basch2"],[0,"~329","~387","~14",[18,21],[25,20],"~0/basch3"],[0,"~51","生存遊戲社","~14",[17,20],[25,20],"~0/basch4"],[0,"~147","高爾夫球社","~14",[18,19],[25,20],"~0/basch5"],[0,"~139","新新體操社","~14",[18,18],[25,20],"~0/basch6"],[0,"~85","情報室","~14",[16,18],[25,20],"~0/basch7"],[0,"~180","會議室","~14",[16,19],[25,20],"~0/basch8"],[0,"~86","救護室","~14",[16,19],[25,20],"~0/basch9"],[0,"BEAK","校長別墅","~10",[82,78],[25,20],"~0/beak"],[0,"~87","千香寢室","~10",[19,19],[25,20],"~0/beak1"],[0,"~228","寢室","~10",[21,24],[25,20],"~0/beak2"],[0,"~122","別墅大廳","~10",[18,29],[25,20],"~0/beak3"],[0,"~388","走廊","~10",[20,13],[25,20],"~0/beakr"],[0,"~253","反省室","~5",[13,18],[25,20],"~0/bell1"],[0,"~59","鐘塔1F","~5",[15,18],[25,20],"~0/bell12f"],[0,"~107","播音室","~5",[20,21],[25,20],"~0/bell2"],[0,"~60","鐘塔2F","~5",[12,17],[25,20],"~0/bell23f"],[0,"~47","鐘塔3F","~5",[23,15],[25,20],"~0/bell3f"],[0,"~330","秘密房間","~5",[13,17],[25,20],"~0/bell4"],[0,"BOOK","龍軒書局","~10",[14,18],[25,20],"~0/book"],[0,"~161","控制室","~10",[19,17],[25,20],"~0/burn1"],[0,"~229","焚化爐入口","~10",[15,23],[25,20],"~0/burn1f"],[0,"~123","~328","~5",[15,19],[25,20],"~0/club1"],[0,"~101","料理研究社","~5",[17,20],[25,20],"~0/club10"],[0,"~124","動物研究社","~5",[17,20],[25,20],"~0/club11"],[0,"~148","棋藝社","~5",[17,20],[25,20],"~0/club12"],[0,"~149","園藝社","~5",[17,20],[25,20],"~0/club13"],[0,"~150","文藝社","~5",[17,20],[25,20],"~0/club14"],[0,"~151","~389","~5",[17,19],[25,20],"~0/club15"],[0,"CLUB16","~389","~5",[17,20],[25,20],"~0/club16"],[0,"~230","新聞社","~5",[17,19],[25,20],"~0/club17"],[0,"~108","演藝社","~5",[16,20],[25,20],"~0/club18"],[0,"~125","廣播社","~5",[17,20],[25,20],"~0/club19"],[0,"~88","社團大樓1F","~5",[41,26],[25,20],"~0/club1f"],[0,"~331","~89","~5",[19,17],[25,20],"~90"],[0,"~162","社團大樓1F夜","~5",[41,26],[25,20],"~0/club1fn"],[0,"~254","~91","~5",[19,19],[25,20],"~92"],[0,"~255","~327","~5",[16,18],[25,20],"~0/club2"],[0,"~256","攝影社","~5",[16,19],[25,20],"~0/club20"],[0,"~152","~328","~5",[17,20],[25,20],"~0/club21"],[0,"~126","~387","~5",[18,21],[25,20],"~0/club22"],[0,"~74","社團大樓2F","~5",[41,26],[25,20],"~0/club2f"],[0,"~332","~89","~5",[19,17],[25,20],"~90"],[0,"~257","~91","~5",[19,19],[25,20],"~92"],[0,"~75","化學社","~5",[18,21],[25,20],"~0/club3"],[0,"~53","社團大樓3F","~5",[41,27],[25,20],"~0/club3f"],[0,"~333","~89","~5",[19,17],[25,20],"~90"],[0,"~258","~91","~5",[19,19],[25,20],"~92"],[0,"~181","物理研究社","~5",[16,19],[25,20],"~0/club4"],[0,"~127","~390","~5",[17,20],[25,20],"~0/club5"],[0,"~259","~390","~5",[17,20],[25,20],"~0/club6"],[0,"~260","~327","~5",[17,19],[25,20],"~0/club7"],[0,"~261","電機社","~5",[16,20],[25,20],"~0/club8"],[0,"~140","考古研究社","~5",[16,19],[25,20],"~0/club9"],[0,"~68","學生會館1F","~5",[22,26],[25,20],"~0/coll1f"],[0,"~61","學生會館2F","~5",[22,26],[25,20],"~0/coll2f"],[0,"~34","學生會館3F","~5",[22,26],[25,20],"~0/coll3f"],[0,"~48","異珍堂","~10",[14,14],[25,20],"~0/curio"],[0,"~163","東校舍1F","~14",[65,16],[25,20],"~0/esch1f"],[0,"~391","~89","~14",[19,17],[25,20],"~90"],[0,"~392","~91","~14",[19,19],[25,20],"~92"],[0,"~231","東校舍2F","~14",[65,17],[25,20],"~0/esch2f"],[0,"~393","~89","~14",[19,17],[25,20],"~90"],[0,"~394","~91","~14",[19,19],[25,20],"~92"],[0,"~182","~395","~14",[45,17],[25,20],"~0/esch3f"],[0,"~128","~395","~14",[45,17],[25,20],"~0/esch3fb"],[0,"~396","~89","~14",[19,17],[25,20],"~90"],[0,"~397","~91","~14",[19,19],[25,20],"~92"],[0,"~93","東校舍屋頂","~14",[22,47],[25,20],"~0/esch4f"],[0,"GAME","電動玩具店","~10",[15,22],[25,20],"~0/game"],[0,"GOV1","保健室","~20",[15,17],[25,20],"~0/gov1"],[0,"~398","~89","~20",[19,17],[25,20],"~90"],[0,"~164","行政大樓1F","~20",[38,48],[25,20],"~0/gov1f"],[0,"GOV2","教職員室","~20",[25,18],[25,20],"~0/gov2"],[0,"~262","行政大樓2F","~20",[41,26],[25,20],"~0/gov2f"],[0,"GOV3","指導室","~20",[19,42],[25,20],"~0/gov3"],[0,"~153","行政大樓3F","~20",[40,21],[25,20],"~0/gov3f"],[0,"GOV4","訓導處","~20",[19,23],[25,20],"~0/gov4"],[0,"GOV5","教務處","~20",[18,22],[25,20],"~0/gov5"],[0,"GOV6","校長室","~20",[16,22],[25,20],"~0/gov6"],[0,"GOV7","理事長室","~20",[18,19],[25,20],"~0/gov7"],[0,"GOV8","電腦室","~20",[18,19],[25,20],"~0/gov8"],[0,"GOV9","~91","~20",[19,19],[25,20],"~92"],[0,"GYM1","田徑社","~5",[16,19],[25,20],"~0/gym1"],[0,"~76","體育館1F","~5",[42,36],[25,20],"~0/gym10"],[0,"~334","體育用品室","~5",[18,18],[25,20],"~0/gym11"],[0,"~54","體育館2F","~5",[44,37],[25,20],"~0/gym12"],[0,"GYM2","足球社","~5",[15,19],[25,20],"~0/gym2"],[0,"GYM3","空手道社","~5",[19,19],[25,20],"~0/gym3"],[0,"GYM4","拳擊社","~5",[17,20],[25,20],"~0/gym4"],[0,"GYM5","排球社","~5",[16,18],[25,20],"~0/gym5"],[0,"GYM6","新體操社","~5",[19,20],[25,20],"~0/gym6"],[0,"GYM7","網球社","~5",[15,18],[25,20],"~0/gym7"],[0,"GYM8","劍道社","~5",[19,19],[25,20],"~0/gym8"],[0,"GYM9","籃球社","~5",[16,20],[25,20],"~0/gym9"],[0,"~25","學生餐廳","~5",[31,24],[25,20],"~0/hall1"],[0,"~154","高天翔的家","~20",[12,15],[25,20],"~0/home1"],[0,"~263","臥室","~20",[9,12],[25,20],"~0/home2"],[0,"~335","~399","~20",[7,12],[25,20],"~0/home3"],[0,"~183","外務委員會","~10",[18,19],[25,20],"~0/inst1"],[0,"~184","福利委員會","~10",[16,21],[25,20],"~0/inst2"],[0,"~264","風紀委員會","~10",[15,21],[25,20],"~0/inst3"],[0,"~336","預算委員會","~10",[15,21],[25,20],"~0/inst4"],[0,"~185","禁閉室","~10",[17,20],[25,20],"~0/inst5"],[0,"~232","~400","~10",[18,22],[25,20],"~0/inst6"],[0,"~165","~400","~10",[18,22],[25,20],"~0/inst7"],[0,"~265","~141","~20",[66,81],[25,20],"~0/jung1"],[0,"~266","~141","~20",[60,82],[25,20],"~0/jung2"],[0,"~267","~141","~20",[60,82],[25,20],"~0/jung3"],[0,"~268","~141","~20",[70,80],[25,20],"~0/jung4"],[0,"~62","~141","~20",[69,84],[25,20],"~0/jung5"],[0,"~186","~141","~20",[65,78],[25,20],"~0/jung6"],[0,"~142","~141","~20",[69,84],[25,20],"~0/jung7"],[0,"~233","~141","~20",[69,87],[25,20],"~0/jung8"],[0,"~129","~141","~20",[62,83],[25,20],"~0/jung9"],[0,"~269","KTV","~20",[19,19],[25,20],"~0/ktv_1"],[0,"~270","KTV包廂","~20",[9,14],[25,20],"~0/ktv_2"],[0,"LIB1","閱覽室","~5",[23,42],[25,20],"~0/lib1"],[0,"~337","圖書館大廳","~5",[35,30],[25,20],"~0/lib1f"],[0,"LIB2","藏書室","~5",[18,20],[25,20],"~0/lib2"],[0,"LIB3","託管書室","~5",[19,19],[25,20],"~0/lib3"],[0,"~338","圖書館B1F","~5",[17,20],[25,20],"~0/libgf"],[0,"~339","工藝教室","~10",[26,23],[25,20],"~0/litte1"],[0,"~271","~91","~10",[19,19],[25,20],"~92"],[0,"~340","~89","~10",[19,17],[25,20],"~90"],[0,"~272","~91","~10",[19,19],[25,20],"~92"],[0,"~341","~89","~10",[19,17],[25,20],"~90"],[0,"~273","~91","~10",[19,19],[25,20],"~92"],[0,"~342","~89","~10",[19,17],[25,20],"~90"],[0,"~143","烹飪教室","~10",[23,22],[25,20],"~0/litte2"],[0,"~109","文理大樓2F","~10",[56,26],[25,20],"~0/litte2f"],[0,"~166","縫紉教室","~10",[23,22],[25,20],"~0/litte3"],[0,"~110","文理大樓3F","~10",[56,26],[25,20],"~0/litte3f"],[0,"~274","美術教室","~10",[22,20],[25,20],"~0/litte4"],[0,"~187","音樂教室","~10",[19,23],[25,20],"~0/litte5"],[0,"~401","視聽教室","~10",[22,22],[25,20],"~0/litte6"],[0,"~402","化學實驗室","~10",[23,22],[25,20],"~0/litte7"],[0,"~275","物理實驗室","~10",[25,22],[25,20],"~0/litte8"],[0,"~343","生物實驗室","~10",[23,22],[25,20],"~0/litte9"],[0,"~111","文理大樓1F","~10",[56,26],[25,20],"~0/littelf"],[0,"~276","男生宿舍1F","~5",[28,51],[25,20],"~0/mdorm1f"],[0,"~234","2-1室","~5",[15,16],[25,20],"~277"],[0,"~235","~403","~5",[15,16],[25,20],"~155"],[0,"~236","2-3室","~5",[15,16],[25,20],"~155"],[0,"~278","~404","~5",[15,16],[25,20],"~279"],[0,"~188","~405","~5",[15,16],[25,20],"~279"],[0,"~167","~406","~5",[15,16],[25,20],"~155"],[0,"~168","~407","~5",[15,16],[25,20],"~277"],[0,"~169","~408","~5",[15,16],[25,20],"~155"],[0,"~280","男生宿舍2F","~5",[26,52],[25,20],"~0/mdorm2f"],[0,"~189","3-1室","~5",[15,16],[25,20],"~277"],[0,"~190","3-2室","~5",[15,16],[25,20],"~155"],[0,"~281","~409","~5",[15,16],[25,20],"~155"],[0,"~237","3-4室","~5",[15,16],[25,20],"~279"],[0,"~282","3-5室","~5",[15,16],[25,20],"~279"],[0,"~191","3-6室","~5",[15,16],[25,20],"~155"],[0,"~238","3-7室","~5",[15,16],[25,20],"~277"],[0,"~239","3-8室","~5",[15,16],[25,20],"~155"],[0,"~283","男生宿舍3F","~5",[26,51],[25,20],"~0/mdorm3f"],[0,"~94","~410","~5",[15,17],[25,20],"~0/mdorm4"],[0,"~411","大浴室","~5",[21,20],[25,20],"~0/mdorm5"],[0,"~412","男子廁所","~5",[19,16],[25,20],"~0/mdorm6"],[0,"MOU1","~344","~20",[82,100],[25,20],"~0/mou1"],[0,"~95","~344","~20",[67,67],[25,20],"~0/mou21"],[0,"~77","~344","~20",[67,67],[25,20],"~0/mou22"],[0,"~345","博物館1F","~20",[23,32],[25,20],"~0/muse1"],[0,"~413","博物館2F","~20",[22,31],[25,20],"~0/muse2"],[0,"~78","商店街道・夜晚","~20",[61,72],[25,20],"~0/n_shop"],[0,"~39","北校區","~14",[98,73],[25,20],"~0/osch0a"],[0,"~49","男生宿舍前","~14",[40,76],[25,20],"~0/osch1a"],[0,"~42","女生宿舍前","~14",[69,45],[25,20],"~0/osch2a"],[0,"~284","舊校舍","~14",[70,61],[25,20],"~0/osch3a"],[0,"~192","舊校舍1F","~14",[44,38],[25,20],"~0/pasch1b"],[0,"~144","舊校舍地下室","~14",[25,31],[25,20],"~0/pasch1g"],[0,"~240","舊校舍2F","~14",[44,38],[25,20],"~0/pasch2f"],[0,"~241","舊校舍3F","~14",[44,38],[25,20],"~0/pasch3f"],[0,"~414","~415","~10",[19,31],[25,20],"~0/peri1"],[0,"~96","~415","~10",[19,32],[25,20],"~0/peri2"],[0,"~285","天文望遠鏡","~10",[32,31],[25,20],"~0/peri3"],[0,"PHAR","藥局","~10",[15,20],[25,20],"~0/phar"],[0,"PILL","碉堡","~20",[15,17],[25,20],"~0/pill"],[0,"~193","地下鐵月台","~10",[13,26],[25,20],"~0/platl1"],[0,"POW1","~416","~10",[18,20],[25,20],"~0/pow1"],[0,"RECE","~417","~14",[12,13],[25,20],"~0/rece"],[0,"~346","1-A教室","~14",[23,21],[25,20],"~170"],[0,"~194","1-B教室","~14",[23,21],[25,20],"~170"],[0,"~195","1-C教室","~14",[23,21],[25,20],"~170"],[0,"~347","1-D教室","~14",[23,21],[25,20],"~170"],[0,"~286","1-E教室","~14",[23,21],[25,20],"~170"],[0,"~348","1-F教室","~14",[23,21],[25,20],"~170"],[0,"~418","2-A教室","~14",[23,21],[25,20],"~170"],[0,"~287","2-B教室","~14",[23,21],[25,20],"~242"],[0,"~196","2-C教室","~14",[23,21],[25,20],"~242"],[0,"~156","2-D教室","~14",[23,21],[25,20],"~242"],[0,"~197","2-E教室","~14",[23,21],[25,20],"~242"],[0,"~288","2-F教室","~14",[23,21],[25,20],"~242"],[0,"~198","3-A教室","~14",[23,21],[25,20],"~243"],[0,"~289","3-B教室","~14",[23,21],[25,20],"~243"],[0,"~290","3-C教室","~14",[23,21],[25,20],"~243"],[0,"~199","3-D教室","~14",[23,21],[25,20],"~243"],[0,"~244","3-E教室","~14",[23,21],[25,20],"~243"],[0,"SCH4","~419","~14",[17,22],[25,20],"~0/sch4"],[0,"SCH5","~419","~14",[17,22],[25,20],"~0/sch5"],[0,"~18","校園・校門一帶","~14",[141,53],[25,20],"~0/sch_a"],[0,"~29","校園・中庭","~14",[102,98],[25,20],"~0/sch_b"],[0,"~26","校園・圖書館一帶","~14",[53,107],[25,20],"~0/sch_c"],[0,"~23","校園・操場一帶","~14",[105,80],[25,20],"~0/sch_d"],[0,"~33","校園・天橋一帶","~14",[44,55],[25,20],"~0/sch_e"],[0,"~45","校園・北側通道","~14",[43,18],[25,20],"~0/sch_f"],[0,"~291","~292","~10",[15,19],[25,20],"~0/screw1"],[0,"~293","~292","~10",[16,19],[25,20],"~0/screw2"],[0,"~102","~292","~10",[29,34],[25,20],"~0/screw3"],[0,"~294","~292","~10",[32,25],[25,20],"~0/screw4"],[0,"~63","螺旋塔頂","~10",[32,27],[25,20],"~0/screw5"],[0,"~55","速食店","~10",[21,22],[25,20],"~0/short"],[0,"SPI1","~386","~10",[20,25],[25,20],"~0/spi1"],[0,"~35","實驗室Ⅰ","~10",[23,23],[25,20],"~0/spi10"],[0,"~130","實驗室Ⅱ","~10",[23,23],[25,20],"~0/spi11"],[0,"~131","~417","~10",[23,23],[25,20],"~0/spi12"],[0,"~200","焚化爐","~10",[20,24],[25,20],"~0/spi13"],[0,"~201","基地宿舍A-1","~10",[20,21],[25,20],"~145"],[0,"~202","基地宿舍A-2","~10",[20,21],[25,20],"~145"],[0,"~203","基地宿舍A-3","~10",[20,21],[25,20],"~145"],[0,"~204","基地宿舍A-4","~10",[20,21],[25,20],"~145"],[0,"~112","基地宿舍A-5","~10",[20,21],[25,20],"~145"],[0,"~69","基地宿舍A-6","~10",[20,21],[25,20],"~145"],[0,"~205","基地宿舍A-7","~10",[20,21],[25,20],"~145"],[0,"~206","基地宿舍A-8","~10",[20,21],[25,20],"~145"],[0,"~207","基地宿舍A-9","~10",[20,21],[25,20],"~145"],[0,"SPI3","冷凍室","~10",[24,44],[25,20],"~0/spi3"],[0,"SPI4","消毒室","~10",[24,25],[25,20],"~0/spi4"],[0,"SPI5","管制室","~10",[23,23],[25,20],"~0/spi5"],[0,"SPI6","警衛室","~10",[24,25],[25,20],"~0/spi6"],[0,"SPI7","~416","~10",[20,25],[25,20],"~0/spi7"],[0,"SPI8","隔離觀察室","~10",[23,23],[25,20],"~0/spi8"],[0,"~208","~349","~10",[22,30],[25,20],"~0/spi_1b"],[0,"~209","~349","~10",[22,30],[25,20],"~0/spi_2b"],[0,"~56","研究基地A區","~10",[73,62],[25,20],"~0/spi_a"],[0,"~103","~349","~10",[46,47],[25,20],"~0/spi_b"],[0,"~104","研究基地C區","~10",[86,62],[25,20],"~0/spi_c"],[0,"~210","~420","~5",[39,27],[25,20],"~0/swim1"],[0,"~421","休息室","~5",[27,21],[25,20],"~0/swim1f"],[0,"SWIM2","~420","~5",[39,27],[25,20],"~0/swim2"],[0,"~245","更衣室","~5",[12,15],[25,20],"~0/swim3"],[0,"~295","游泳社","~5",[18,20],[25,20],"~0/swim4"],[0,"TEA","茶苑","~14",[21,20],[25,20],"~0/tea"],[0,"TEST","商店街道・白天","~20",[61,72],[25,20],"~0/test"],[0,"TREE","巨妖樹","~10",[22,144],[25,20],"~0/tree"],[0,"TUN1","~350","~10",[23,33],[25,20],"~0/tun1"],[0,"TUN3","~350","~10",[10,20],[25,20],"~422"],[0,"~423","~350","~10",[10,20],[25,20],"~422"],[0,"TUN5","~424","~10",[10,28],[25,20],"~0/tun5"],[0,"TUN6","~424","~10",[10,28],[25,20],"~425"],[0,"~426","~427","~10",[10,28],[25,20],"~425"],[0,"TUN7","~427","~10",[10,28],[25,20],"~0/tun7"],[0,"TUN8","隧道出口","~10",[19,17],[25,20],"~0/tun8"],[0,"WAR","野戰用品店","~5",[12,16],[25,20],"~0/war"],[0,"~296","女生宿舍入口","~5",[15,23],[25,20],"~428"],[0,"~297","女生宿舍1F","~5",[15,23],[25,20],"~428"],[0,"~211","~403","~5",[15,17],[25,20],"~0/wdorm22"],[0,"~212","~404","~5",[16,17],[25,20],"~0/wdorm24"],[0,"~213","~405","~5",[15,17],[25,20],"~0/wdorm25"],[0,"~214","~406","~5",[15,17],[25,20],"~0/wdorm26"],[0,"~215","~407","~5",[15,17],[25,20],"~0/wdorm27"],[0,"~216","~408","~5",[15,17],[25,20],"~429"],[0,"~43","女生宿舍2F","~5",[30,24],[25,20],"~0/wdorm2f"],[0,"~217","~409","~5",[15,17],[25,20],"~429"],[0,"~298","女生宿舍2F樓梯間","~5",[16,19],[25,20],"~0/wdorm3f"],[0,"~132","4-1室","~5",[15,17],[25,20],"~0/wdorm41"],[0,"~299","女生宿舍4F樓梯間","~5",[12,15],[25,20],"~0/wdorm4f"],[0,"~79","~410","~5",[18,21],[25,20],"~0/wdorm8"],[0,"~50","~399","~5",[22,21],[25,20],"~0/wdorm9"],[0,"~113","沼澤區","~20",[89,100],[25,20],"~0/wild1"],[0,"~133","驟雨區","~20",[69,100],[25,20],"~0/wild2"],[0,"~300","落穴區","~20",[89,100],[25,20],"~0/wild3"],[0,"~218","西校舍1F","~14",[65,16],[25,20],"~0/wsch1f"],[0,"~430","~89","~14",[19,17],[25,20],"~90"],[0,"~431","~91","~14",[19,19],[25,20],"~92"],[0,"~171","西校舍2F","~14",[65,17],[25,20],"~0/wsch2f"],[0,"~432","~89","~14",[19,17],[25,20],"~90"],[0,"~433","~91","~14",[19,19],[25,20],"~92"],[0,"~219","西校舍3F","~14",[65,17],[25,20],"~0/wsch3f"],[0,"~434","~89","~14",[19,17],[25,20],"~90"],[0,"~435","~91","~14",[19,19],[25,20],"~92"],[0,"~97","西校舍頂樓","~14",[22,48],[25,20],"~0/wsch4f"]],"people":[[2,"~436","~437","~220",["7_11","~119","~252","~120","ANA","~226","~160","~121","~227","~51","~147","~139","~85","~86","~122","~253","~107","~47","BOOK","~161","~229","~123","~101","~124","~148","~149","~150","~151","~230","~108","~125","~88","~331","~162","~254","~255","~256","~152","~126","~74","~332","~257","~75","~53","~333","~258","~181","~127","~260","~261","~140","~68","~61","~34","~48","~163","~231","~182","~128","~93","GAME","GOV1","~164","GOV2","~262","~153","GOV4","GOV5","GOV6","GOV7","GOV8","GYM1","~76","~54","GYM2","GYM3","GYM4","GYM5","GYM6","GYM7","GYM8","GYM9","~25","~154","~263","~335","~183","~184","~264","~185","~232","~165","~62","~186","~142","~129","~269","~270","LIB1","LIB2","LIB3","~338","~339","~271","~340","~272","~341","~273","~342","~143","~109","~166","~110","~274","~187","~275","~343","~111","~276","~280","~283","~94","MOU1","~95","~77","~345","~78","~39","~49","~42","~192","~144","~240","~241","~96","~285","PHAR","PILL","~193","POW1","~194","~195","~287","~196","~156","~197","~288","~198","~289","~290","~199","~244","SCH5","~18","~29","~26","~23","~33","~102","~63","~55","SPI1","~35","~130","~131","~112","~69","SPI3","SPI5","SPI6","SPI8","~56","~103","~104","~301","~210","~245","~295","TEST","TREE","TUN5","TUN7","TUN8","WAR","~211","~212","~213","~214","~215","~216","~43","~217","~132","~79","~50","~113","~133","~300","~218","~171","~219","~97"],["阿翔"],"~438","~2/icon-0126-000",null,[1,"~439","~440","無","~441"],"~441",[0],0,{"武器":[1,2,3,4,5,6],"防具":[36,37,38,39,40],"飾物":[61,62,63,64,65]},[],[{"id":92,"sources":[{"kind":"~114"}]},{"id":1,"sources":[{"kind":"~17","spirit":40}]},{"id":170,"sources":[{"kind":"~17","spirit":65}]},{"id":0,"sources":[{"kind":"~17","spirit":90}]},{"id":173,"sources":[{"kind":"~17","spirit":115}]},{"id":181,"sources":[{"kind":"~17","spirit":135}]},{"id":172,"sources":[{"kind":"~17","spirit":155}]},{"id":179,"sources":[{"kind":"~17","spirit":170}]},{"id":177,"sources":[{"kind":"~17","spirit":185}]},{"id":7,"sources":[{"kind":"~17","spirit":200}]},{"id":180,"sources":[{"kind":"~17","spirit":220}]},{"id":178,"sources":[{"kind":"~17","spirit":240}]},{"id":196,"sources":[{"kind":"~157","scene":"~154","note":"白芸雁在隊時先觸發禮堂和操場的演說劇情，集齊五枚徽章後調查高天翔房門"}]}],["~3/event-0106-000-000","~3/event-0106-001-001","~3/event-0106-002-002","~3/event-0106-003-003","~3/event-0106-004-004","~3/event-0106-005-005","~3/event-0106-007-007","~3/event-0106-006-006","~3/event-0106-008-008","~3/event-0106-009-009","~3/event-0106-010-010"],0],[2,"~442","~443","~220",["~119","~252","~120","~226","~160","~121","~227","~51","~147","~139","~85","~86","~87","~228","~122","~107","~47","~161","~229","~123","~124","~148","~149","~150","~151","~230","~108","~125","~88","~162","~254","~255","~152","~126","~74","~257","~75","~53","~258","~181","~127","~260","~261","~140","~61","~34","~48","~163","~231","~182","~128","~93","GOV1","~164","GOV2","~262","~153","GOV4","GOV5","GOV6","~54","GYM6","GYM8","~25","~154","~185","~165","~62","~186","~142","~129","LIB1","LIB2","LIB3","~271","~272","~273","~143","~109","~166","~110","~274","~187","~111","MOU1","~95","~77","~78","~39","~49","~42","~192","~144","~241","~96","PILL","~193","POW1","~194","~195","~287","~196","~156","~197","~199","SCH5","~18","~29","~26","~23","~33","~102","~63","SPI1","~35","~130","~131","~112","~69","SPI5","SPI6","SPI8","~56","~103","~104","~210","~245","TEST","TREE","TUN5","TUN7","WAR","~211","~212","~213","~214","~215","~216","~43","~217","~132","~79","~50","~113","~133","~300","~218","~171","~219","~97"],["小芸"],"~444","~2/icon-0152-000",null,[1,"~445","~302","~446","~447"],"~447",[1],1,{"武器":[7,8,9,10,11,12],"防具":[41,42,43,44,45],"飾物":[66,67,68,69,70]},["TEST"],[{"id":81,"sources":[{"kind":"~114"}]},{"id":101,"sources":[{"kind":"~17","spirit":65},{"kind":"~157","scene":"~18","note":"保健室劇情後，白芸雁打壞銅像","position":[48,26]}]},{"id":78,"sources":[{"kind":"~17","spirit":85}]},{"id":80,"sources":[{"kind":"~17","spirit":100}]},{"id":82,"sources":[{"kind":"~17","spirit":126}]},{"id":77,"sources":[{"kind":"~17","spirit":138}]},{"id":79,"sources":[{"kind":"~17","spirit":170}]},{"id":102,"sources":[{"kind":"~17","spirit":180}]},{"id":83,"sources":[{"kind":"~17","spirit":220}]},{"id":103,"sources":[{"kind":"~17","spirit":250}]},{"id":197,"sources":[{"kind":"~157","scene":"~150","note":"觸發音樂教室的鋼琴劇情後，在校園復興前帶白芸雁與小芸的手機調查文藝社"}]},{"id":198,"sources":[{"kind":"~157","scene":"~18","note":"在保健室與正治會合後，出發尋找校長","position":[82,22]}]},{"id":34,"sources":[{"kind":"~157","scene":"TEST","note":"夜間商店街事件後，阿福在白天的商店街答應幫忙"}]}],["~3/event-0107-000-000","~3/event-0107-001-001","~3/event-0107-002-002","~3/event-0107-003-003","~3/event-0107-004-004","~3/event-0107-005-005","~3/event-0107-006-006","~3/event-0107-007-007","~3/event-0107-008-008","~3/event-0107-009-009","~3/event-0107-010-010","~3/event-0107-011-011"],1],[2,"~448","~449","~220",["~85","~86","~87","~123","~125","GOV1","~153","GOV7","~185","~144","~18","~26","~102","~35","~69","SPI8","~56","~103","~104","TUN7"],[],"~450","~2/icon-0175-000",null,[1,"~451","~452","~453","~454"],"~454",[2],2,{"武器":[13,14,15,16,17,18],"防具":[46,47,48,49,50],"飾物":[71,72,73,74,75]},["GOV1"],[{"id":1,"sources":[{"kind":"~114"}]},{"id":38,"sources":[{"kind":"~114"}]},{"id":42,"sources":[{"kind":"~17","spirit":30}]},{"id":7,"sources":[{"kind":"~17","spirit":50}]},{"id":171,"sources":[{"kind":"~17","spirit":70}]},{"id":172,"sources":[{"kind":"~17","spirit":90}]},{"id":39,"sources":[{"kind":"~17","spirit":100}]},{"id":175,"sources":[{"kind":"~17","spirit":110}]},{"id":90,"sources":[{"kind":"~17","spirit":130}]},{"id":37,"sources":[{"kind":"~17","spirit":150}]},{"id":174,"sources":[{"kind":"~17","spirit":170}]},{"id":40,"sources":[{"kind":"~17","spirit":190}]},{"id":43,"sources":[{"kind":"~17","spirit":210}]},{"id":176,"sources":[{"kind":"~17","spirit":230}]}],["~3/event-0108-000-000","~3/event-0108-001-001","~3/event-0108-002-002","~3/event-0108-003-003","~3/event-0108-004-004","~3/event-0108-005-005"],2],[2,"~455","~456","~220",["~51","~85","~180","~86","~107","~123","~93","GOV1","~164","GOV2","~165","LIB3","PILL","~156","~18","~26","~102","~35","SPI8","~56","TEST","TREE","WAR","~97"],[],"~457","~2/icon-0179-000",null,[1,"~458","~459","~460","~461"],"~461",[3],3,{"武器":[19,20,21,22,23,24],"防具":[51,52,53,54,55],"飾物":[76,77,78,79,80]},["GOV1"],[{"id":45,"sources":[{"kind":"~114"}]},{"id":60,"sources":[{"kind":"~114"}]},{"id":46,"sources":[{"kind":"~17","spirit":160}]},{"id":62,"sources":[{"kind":"~157","scene":"PILL","note":"在螺旋塔頂救出艾琳後，帶辛格回碉堡找貝瑞塔領取改裝裝備"}]},{"id":64,"sources":[{"kind":"~157","scene":"WAR","note":"答應讓辛格同行前往禁閉室後，與野戰用品店老闆交談"}]},{"id":98,"sources":[{"kind":"~157","scene":"WAR","note":"校園復興後，前往野戰用品店領取到貨的裝備"}]}],["~3/event-0109-000-000","~3/event-0109-001-001"],3],[3,"~462","~463","~220",["~85","~180","~86","~123","~148","~108","~162","~127","~259","~140","GOV1","~153","GOV7","~129","~143","~166","~144","PILL","~198","~18","~26","~102","~63","~35","SPI8","~56","~103","~104","TUN7","~132"],["~464"],"~465","~2/icon-0185-000",null,[1,"~466","~302","~467","~468"],"~468","~464",[4],4,{"武器":[25,26,27,28,29,30],"防具":[41,56,57,58,59],"飾物":[81,82,83,84,85]},["GOV1"],[{"id":84,"sources":[{"kind":"~114"}]},{"id":74,"sources":[{"kind":"~114"}]},{"id":72,"sources":[{"kind":"~114"}]},{"id":87,"sources":[{"kind":"~114"}]},{"id":70,"sources":[{"kind":"~17","spirit":80}]},{"id":89,"sources":[{"kind":"~17","spirit":85}]},{"id":95,"sources":[{"kind":"~17","spirit":105}]},{"id":85,"sources":[{"kind":"~17","spirit":120}]},{"id":69,"sources":[{"kind":"~17","spirit":145}]},{"id":75,"sources":[{"kind":"~17","spirit":170}]},{"id":93,"sources":[{"kind":"~17","spirit":195}]},{"id":88,"sources":[{"kind":"~17","spirit":210}]},{"id":94,"sources":[{"kind":"~17","spirit":225}]},{"id":73,"sources":[{"kind":"~17","spirit":235}]},{"id":86,"sources":[{"kind":"~17","spirit":250}]},{"id":68,"sources":[{"kind":"~17","spirit":280}]}],["~3/event-0111-000-000","~3/event-0111-001-001","~3/event-0111-002-002","~3/event-0111-003-003","~3/event-0111-004-004","~3/event-0111-005-005","~3/event-0111-006-006","~3/event-0111-007-007"],4],[2,"~469","~470","~220",["~139","~85","~86","~87","~123","~150","~34","GOV1","~153","GOV7","~232","~144","SCH4","SCH5","~18","~29","~26","~102","~35","~112","SPI8","~56","~103","~104","TUN7","~113"],[],"~471","~2/icon-0198-000",null,[1,"~472","~302","~473","~474"],"~474",[5],5,{"武器":[31,32,33,34,35],"防具":[41,44,45,60],"飾物":[86,87,88,89]},["~86"],[{"id":47,"sources":[{"kind":"~114"}]},{"id":61,"sources":[{"kind":"~17","spirit":20}]},{"id":49,"sources":[{"kind":"~17","spirit":50}]},{"id":199,"sources":[{"kind":"~17","spirit":70}]},{"id":51,"sources":[{"kind":"~17","spirit":85}]},{"id":55,"sources":[{"kind":"~17","spirit":110}]},{"id":52,"sources":[{"kind":"~17","spirit":125}]},{"id":48,"sources":[{"kind":"~17","spirit":150}]},{"id":54,"sources":[{"kind":"~17","spirit":175}]},{"id":50,"sources":[{"kind":"~17","spirit":200}]},{"id":53,"sources":[{"kind":"~17","spirit":220}]},{"id":63,"sources":[{"kind":"~17","spirit":240}]}],["~3/event-0110-000-000","~3/event-0110-001-001","~3/event-0110-002-002","~3/event-0110-003-003","~3/event-0110-004-004","~3/event-0110-005-005"],5],[4,"~351","~352","~36",["~119","~35","SPI8"],["~353","~354"],"~1/event-0065-000","~2/icon-0033-000",40,[40,41],40,[],["~3/event-0073-000-000","~3/event-0065-000-000","~3/event-0065-001-001","~3/event-0065-002-002"],6],[4,"~475","~355","~36",["~119","~228","~122"],["~355"],"~476","~2/icon-0039-000",39,[39],39,[],["~3/event-0066-000-000","~3/event-0066-001-001","~3/event-0066-002-002","~3/event-0066-003-003","~3/event-0066-004-004"],7],[5,"~477","VEDA","~36",["~119","~122","~107","~35","SPI8","~104"],["~356","主任"],"~478","~2/icon-0044-000",38,"VEDA",[38],38,[],["~3/event-0067-000-000","~3/event-0067-001-001","~3/event-0067-002-003","~3/event-0067-004-004"],8],[5,"~479","~357","~36",["LIB2","SCH4","SCH5","~29","~63"],["~358","主教","世界史教師"],"~480","~2/icon-0047-000",58,"~357",[58],58,[],["~3/event-0068-000-000","~3/event-0068-001-001","~3/event-0068-002-002","~3/event-0068-003-003","~3/event-0068-004-004","~3/event-0068-005-005"],9],[5,"~481","~359","~36",["~107","~56"],["~360","冰島惡夢的兒子"],"~482","~2/icon-0051-000",50,"~359",[50],50,[],["~3/event-0069-000-000","~3/event-0069-001-001","~3/event-0069-002-002","~3/event-0069-003-003","~3/event-0069-004-004"],10],[4,"~483","~361","~36",["~120","~47"],[],"~484","~2/icon-0054-000",73,[73],73,[],["~3/event-0070-000-000","~3/event-0070-001-001","~3/event-0070-002-002"],11],[6,"ENMY07","宏美","~36",["~108","~53","~96"],[],"~1/event-0071-000","~2/icon-0056-000",null,[],["~3/event-0071-000-000","~3/event-0071-001-001","~3/event-0071-002-002","~3/event-0071-003-003"],12],[4,"~485","~486","~487",["~34","~93","GOV1","TEST","~97"],[],"~488","~489",47,[47],47,[],["~3/event-0072-000-000","~3/event-0072-001-001"],13],[6,"ENMY08-B","風紀委員","~487",["~153","~42","~18"],[],"~1/event-0072-002","~489",null,[],["~3/event-0072-002-002","~3/event-0072-003-003"],12],[6,"STOG01","正治","~36",["~85","~86","~253","~47","~123","~152","GOV1","~164","~144"],[],"~1/event-0159-000","~2/icon-0246-000",null,[],["~3/event-0159-000-000","~3/event-0159-001-001","~3/event-0159-002-002","~3/event-0159-003-003","~3/event-0159-004-004","~3/event-0159-005-005"],12],[4,"~490","~491","~36",["~85","~163","GOV1","GYM8","~156","~18"],[],"~492","~2/icon-0255-000",7,[7],7,[],["~3/event-0160-000-000","~3/event-0160-001-001","~3/event-0160-002-002"],14],[6,"STOG03","大龍","~36",["~121","~39","~192","~56","TUN5","TUN8"],[],"~1/event-0161-000","~2/icon-0258-000",null,[],["~3/event-0161-000-000","~3/event-0161-001-001"],12],[4,"~493","~494","~36",["~51","~85","~229","~34","~39","~192","~240","~241","~18","~26"],[],"~495","~2/icon-0259-000",72,[72],72,[],["~3/event-0162-000-000","~3/event-0162-001-001","~3/event-0162-002-002","~3/event-0162-003-003","~3/event-0162-004-004"],15],[6,"STOG05","貝瑞塔","~36",["~51","~86","~142","~233","~129","~240","PILL","~56","TREE","TUN8","~113","~133"],[],"~1/event-0163-000","~2/icon-0261-000",null,[],["~3/event-0163-000-000","~3/event-0163-001-001","~3/event-0163-002-002","~3/event-0163-003-003","~3/event-0163-004-004"],12],[6,"STOG06","敏敏","~36",["~85","~180","~86","~107","~330","~123","~126","GOV1","~164","~144","POW1","~18"],[],"~1/event-0164-000","~2/icon-0265-000",null,[],["~3/event-0164-000-000","~3/event-0164-001-001","~3/event-0164-002-002","~3/event-0164-003-003","~3/event-0164-004-004","~3/event-0164-005-005"],12],[6,"STOG07","蕙","~36",["~334","~96","RECE","~18"],[],"~1/event-0165-000","~2/icon-0269-000",null,[],["~3/event-0165-000-000","~3/event-0165-001-001","~3/event-0165-002-002","~3/event-0165-003-003","~3/event-0165-004-004","~3/event-0165-005-005","~3/event-0165-006-006","~3/event-0165-007-007","~3/event-0165-008-008"],12],[6,"STOG09","安妮","~36",["~119","~228","~122","GOV1"],["安妮夫人"],"~1/event-0166-000","~2/icon-0277-000",null,[],["~3/event-0166-000-000","~3/event-0166-001-001","~3/event-0166-002-002","~3/event-0166-003-003","~3/event-0166-004-004","~3/event-0166-005-005"],12],[6,"STOG10","阿福","~36",["~93","TEST","~97"],["阿福伯"],"~1/event-0167-000","~2/icon-0282-000",null,[],["~3/event-0167-000-000","~3/event-0167-001-001","~3/event-0167-002-002","~3/event-0167-003-003","~3/event-0167-004-004"],12],[4,"~496","~497","~36",["~154","~263","~78"],["~362"],"~498","~2/icon-0285-000",71,[71],71,[],["~3/event-0168-000-000","~3/event-0168-001-001","~3/event-0168-002-002","~3/event-0168-003-003","~3/event-0168-004-004","~3/event-0168-005-005"],16],[5,"~499","羅曼諾夫","~36",["~85","~162","~127","~259","~39","~42","~63","~132"],["Romanov","~363","~364","蝙蝠","小蝙蝠"],"~1/event-0169-000","~2/icon-0287-000",55,"~363",[55],55,[],["~3/event-0169-000-000"],17],[6,"npc-kochi","寇奇","~36",["~51","PILL","TREE"],[],null,"~500",null,[],[],12],[6,"npc-hank","漢克","~36",["~51","PILL","TREE"],[],null,"~500",null,[],[],12],[6,"npc-shizuka","Shizuka","~36",["~151","~196","~301"],["孟芳","孟芳制服"],null,"~2/icon-0116-000",null,[],[],12],[6,"npc-yenyi","Yenyi","~36",["~196"],[],null,"~2/icon-0328-000",null,[],[],12],[7,"npc-hsicheng","~501","~36",["~232"],["希成副會長"],null,null,null,"~501",[],[],18],[7,"npc-lingpu","~502","~36",["~75"],["化學研社長"],null,"~134",null,"~502",[],[],19],[7,"npc-shiluo","~503","~36",["~143"],["料理研社長"],null,"~2/icon-0363-000",null,"~503",[],[],20],[7,"npc-kikuzuki","~504","~36",["~336"],[],null,"~2/icon-0364-000",null,"~504",[],[],21],[8,"role-7611e73e00","收銀員","~8",["7_11"],"~2/icon-0016-000",[],[],22],[8,"role-0d3ad5702f","中年男性","~8",["7_11"],"~365",[],[],22],[8,"role-c98f993d34","精明的OL","~8",["7_11"],"~505",[],[],22],[8,"role-5f8d927fca","蹙眉的男性","~8",["7_11"],"~506",[],[],22],[8,"role-ba738bc6c5","女學生","~8",["~226","~180","~86","~74","~53","~54","GYM6","~25","~183","~184","LIB1","~337","~39","~194","~195","~286","~348","~156","~197","~198","~199","~244","~18","~29","~26","~55"],"~115",[],[],22],[8,"role-aeda342a3f","服裝店老闆","~8",["~52"],"~2/icon-0017-000",[],[],22],[8,"role-979071b313","焦急的OL","~8",["~52"],"~2/icon-0410-000",[],[],22],[8,"role-f0d9dd1851","土木研社員","~8",["~121","TUN5"],"~158",[],[],22],[8,"role-fb3a1d2392","電玩研社員","~8",["~227","~152"],"~134",[],[],22],[8,"role-71674d2e40","電機研社員","~8",["~329","~126","~193"],"~134",[],[],22],[8,"role-82c60f2f79","聖戰隊員","~8",["~51","~264","~185","~284","~193"],"~2/icon-0291-000",[],[],22],[8,"role-f42a494088","高爾夫社長","~8",["~147"],"~134",[],[],22],[8,"role-241d0c0b09","高爾夫社員","~8",["~147"],"~158",[],[],22],[8,"role-93ea616f44","新新體操社長","~8",["~139"],"~507",[],[],22],[8,"role-a3fe2e4ebf","新新體操社員","~8",["~139"],"~507",[],[],22],[8,"role-1f20683f40","書店老闆","~8",["BOOK"],"~2/icon-0015-000",[],[],22],[8,"role-71d4472c87","重考生","~8",["BOOK"],"~2/icon-0072-000",[],[],22],[8,"role-ad1696b41a","男顧客","~8",["BOOK"],"~365",[],[],22],[8,"role-23580fb13d","管理員","~8",["~161"],"~366",[],[],22],[8,"role-d3be0c7390","料理研社員","~8",["~101","~143"],"~2/icon-0354-000",[],[],22],[8,"role-67ccbbf0bf","動物研社長","~8",["~124"],"~134",[],[],22],[8,"role-90bec718c5","棋藝研社員","~8",["~148"],"~115",[],[],22],[8,"role-d35e1b1877","園藝社長","~8",["~149"],"~134",[],[],22],[8,"role-ac16988ff9","園藝社員","~8",["~149"],"~115",[],[],22],[8,"role-511c01c6f1","卡漫研社員","~8",["~151"],"~158",[],[],22],[8,"role-80b45f88b7","新聞社員","~8",["~230"],"~303",[],[],22],[8,"role-6ecb55372b","演劇社員","~8",["~108"],"~508",[],[],22],[8,"role-657835eec0","廣播社員","~8",["~125"],"~508",[],[],22],[8,"role-1011f671cd","攝影社員","~8",["~256"],"~158",[],[],22],[8,"role-4d2085189b","物理研社員上","~8",["~181"],"~158",[],[],22],[8,"role-f837b8d53e","物理研社員下","~8",["~181"],"~303",[],[],22],[8,"role-ce964ddca4","考古研社員上","~8",["~140"],"~158",[],[],22],[8,"role-c15643703c","考古研社員下","~8",["~140"],"~303",[],[],22],[8,"role-6b2a9a0598","男學生","~8",["~34","~25","~183","~184","LIB1","~280","~283","~39","~284","~346","~194","~195","~347","~286","~156","~197","~288","~198","~289","~290","~199","~244","~29","~26","~23","~33"],"~158",[],[],22],[8,"role-ebbf15e756","異珍堂老闆","~8",["~48"],"~2/icon-0012-000",[],[],22],[8,"role-ce19e10121","狂熱的男性","~8",["~48"],"~2/icon-0073-000",[],[],22],[8,"role-e35c1d0958","沈蘊的中年男性","~8",["~48"],"~366",[],[],22],[8,"role-9be5ec318d","男服務生","~8",["GAME"],"~2/icon-0019-000",[],[],22],[8,"role-400bce0bd6","電機社員","~8",["GOV1"],"~134",[],[],22],[8,"role-513bf05718","受傷學生","~8",["GOV1"],"~2/icon-0314-000",[],[],22],[8,"role-534fc1a48f","男教師","~8",["GOV2","~285"],"~509",[],[],22],[8,"role-95a11a073e","女教師","~8",["GOV3"],"~505",[],[],22],[8,"role-ff84ac680e","學生委員","~8",["GOV4","GOV5"],"~367",[],[],22],[8,"role-e8a47d19c1","教務處小姐","~8",["GOV5"],"~2/icon-0107-000",[],[],22],[8,"role-b4400a9e66","~510","~8",["~76","GYM5"],"~2/icon-0331-000",[],[],22],[8,"role-207656b9e2","排球社經紀人","~8",["~76"],"~115",[],[],22],[8,"role-ed43990c58","拳擊社員","~8",["GYM4"],"~2/icon-0350-000",[],[],22],[8,"role-16c992a9aa","拳擊社經紀人","~8",["GYM4"],"~115",[],[],22],[8,"role-fbb79ed3cf","新體操社員—黃","~8",["GYM6"],"~304",[],[],22],[8,"role-9ae1d95f29","新體操社員—藍","~8",["GYM6"],"~304",[],[],22],[8,"role-3885f1b258","新體操社員—綠","~8",["GYM6"],"~304",[],[],22],[8,"role-1529853ebd","新體操社員—紫","~8",["GYM6"],"~304",[],[],22],[8,"role-eac6e7f8b5","新體操社經紀人","~8",["GYM6"],"~115",[],[],22],[8,"role-fd6ec42582","劍道社員","~8",["GYM8"],"~511",[],[],22],[8,"role-73287c5969","臉紅的劍道社員","~8",["GYM8"],"~511",[],[],22],[8,"role-cff4def253","阿婆","~8",["~25"],"~2/icon-0290-000",[],[],22],[8,"role-05c22dd32f","外務委員","~8",["~183"],"~134",[],[],22],[8,"role-018b46131a","福利委員","~8",["~184"],"~367",[],[],22],[8,"role-b818ff0c60","女服務生","~8",["~269","~270"],"~2/icon-0020-000",[],[],22],[8,"role-7009686590","圖書委員","~8",["LIB1","LIB3"],"~367",[],[],22],[8,"role-fbc1c13b12","像是老師的人","~8",["~275"],"~512",[],[],22],[8,"role-73bbb146c9","男住宿生","~8",["~276","~49"],"~134",[],[],22],[8,"role-f44e25af6b","~513","~8",["~78","TEST"],"~134",[],[],22],[8,"role-96b7ef702e","男學生乙","~8",["~78","TEST"],"~158",[],[],22],[8,"role-2d41496d54","男學生丙","~8",["~78","TEST"],"~303",[],[],22],[8,"role-c6d7cfd21f","女同學","~8",["~42"],"~115",[],[],22],[8,"role-1ab9874afd","藥店老闆","~8",["PHAR"],"~512",[],[],22],[8,"role-4a13b8959e","禿頭的男性","~8",["PHAR"],"~366",[],[],22],[8,"role-37c3cb0d36","頗在意體重的女性","~8",["PHAR","~55"],"~2/icon-0412-000",[],[],22],[8,"role-ea46ab68ba","男老師","~8",["~29"],"~509",[],[],22],[8,"role-15d040e63d","女老師","~8",["~29"],"~2/icon-0106-000",[],[],22],[8,"role-80af5b7b06","籃球社員","~8",["~23"],"~506",[],[],22],[8,"role-c85ec4a6ac","籃球社經紀人","~8",["~23"],"~115",[],[],22],[8,"role-4b17cd255e","足球社員DF1","~8",["~23"],"~514",[],[],22],[8,"role-b38187dd9f","足球社員DF2","~8",["~23"],"~368",[],[],22],[8,"role-2d8e3591d0","足球社員DF3","~8",["~23"],"~515",[],[],22],[8,"role-1eb7da050d","足球社員DF4","~8",["~23"],"~516",[],[],22],[8,"role-383528f553","足球社員MF1","~8",["~23"],"~517",[],[],22],[8,"role-311f3b76d3","足球社員MF2","~8",["~23"],"~514",[],[],22],[8,"role-dfb44f66fe","足球社員MF3","~8",["~23"],"~368",[],[],22],[8,"role-103cc97345","足球社員MF4","~8",["~23"],"~515",[],[],22],[8,"role-0873cb858d","足球社員FW1","~8",["~23"],"~516",[],[],22],[8,"role-6afce2abbd","足球社員FW2","~8",["~23"],"~517",[],[],22],[8,"role-506226d49c","足球社經紀人","~8",["~23"],"~115",[],[],22],[8,"role-b211e0a575","田徑社經紀人","~8",["~23"],"~115",[],[],22],[8,"role-1999556ea4","~518","~8",["~33"],"~368",[],[],22],[8,"role-e6bfede33d","網球社經紀人","~8",["~33"],"~115",[],[],22],[8,"role-ef12550d26","速食店員工","~8",["~55"],"~2/icon-0010-000",[],[],22],[8,"role-8a3b353b86","游泳社長","~8",["~210"],"~2/icon-0329-000",[],[],22],[8,"role-b6c9d12d15","游泳社員","~8",["~210","~245","~295"],"~2/icon-0352-000",[],[],22],[8,"role-5f75343786","紅茶店小姐","~8",["TEA"],"~2/icon-0014-000",[],[],22],[8,"role-ab814cc106","生存店老闆","~8",["WAR"],"~2/icon-0009-000",[],[],22],[8,"role-7d99f5c711","愁眉苦臉的男性","~8",["WAR"],"~365",[],[],22],[8,"role-28e937bcbb","沒精神的男性","~8",["WAR"],"~2/icon-0413-000",[],[],22]],"enemies":[[10,6,"風紀委員男",[9,null,"男","135","0","125","50","40","10","10","5","~7","無","0","0","0","7","~519","50"],"~520","~520",["~107","~93","GOV1","SCH5","TEST","~97"],["~59","~60","~47","~88","~74","~53","~68","~61","~34","~76","~54","~234","~18","~29","~26","~23","~33","~45"],"~15",95,[],23],[10,46,"風紀委員女",[9,null,"女","120","40","110","30","50","20","10","5","~22","無","0","1  回復活力","50","5","~521","50"],"~522","~522",["~93","GOV1","~97"],["~59","~60","~47","~88","~74","~53","~68","~61","~34","~76","~54","~234","~18","~29","~26","~23","~33","~45"],"~15",96,[136],24],[10,45,"綠原集團",[9,null,"男","300","0","120","50","40","40","30","0","~7","無","0","0","30","10","~523","100"],"~524","~524",["~34"],[],"~15",98,[],25],[11,72,"~494",[9,null,"無","500","300","140","70","40","50","30","0","~7","~37","10","2 冷凍彈  強化彈藥","50","30","無","0"],"~525","~525",["~34"],[],"~15",null,[183,182],"~493","~495",26],[12,55,"~363",[9,"~364","男","800","~305","140","65","65","40","30","0","~7","無","0","2   魔光衝   吸血攻擊","100","60","~306","100"],"~526","~526",["~162"],[],"~15",121,[150,151],"~499",["~364","德拉丘拉（吸血伯爵）"],27],[13,71,"~497",[9,"~362","男","1000","900","160","70","70","100","30","5","~7","無","0","1 老爸亂舞","50","100","無","100"],"~527","~527",["~78"],[],"~15",null,[33],"~496","~498",["~362","翔的老爸（老爸）"],28],[10,42,"小混混甲",[9,null,"男","300","0","160","30","40","10","10","10","~7","無","0","0","30","10","無","100"],"~528","~528",[],["~235","~78","TEST"],"~15",null,[],29],[10,43,"小混混乙",[9,null,"男","220","30","150","30","60","100","30","0","~38","無","0","3 DANGER1 DANGER2 DANGER3","20","10","無","100"],"~529","~529",[],["~235","~78","TEST"],"~15",null,[133,134,135],30],[10,44,"小混混頭目",[9,null,"男","350","150","160","40","50","50","20","5","~7","無","0","1 流氓拳","30","20","無","100"],"~530","~530",[],["~235","~78","TEST"],"~15",null,[26],31],[11,47,"~486",[9,null,"男","400","120","170","50","80","30","40","10","~7","無","0","1 十字斬","60","24","~531","60"],"~532","~532",["~107","SCH5"],["~59","~60","~47","~234","~18","~29","~26","~23","~33","~45"],"~15",132,[2],"~485","~488",32],[10,52,"女學生甲",[9,null,"女","450","50","200","60","40","30","30","0","~7","無","0","1   身體撞擊","40","40","~369","40"],"~533","~533",["~53","~132"],["~278","~42","~296","~297","~211","~212","~213","~214","~215","~216","~43","~217","~298","~132","~299"],"~15",133,[145],33],[10,59,"~513",[9,null,"男","300","200","170","50","120","30","30","0","~38","無","0","4  速度速升  速度速降  書報夾攻擊1  書報夾攻擊2","70","42","~369","40"],"~534","~534",["~53","~163","~231","~182","~128","~218","~171","~219"],["~59","~60","~47","~88","~74","~53","~76","~54","~109","~110","~111","~236","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",133,[162,163,160,161],34],[10,51,"女學生乙",[9,null,"女","350","100","180","50","40","70","70","0","~7","無","0","4   體力回復  命中提升  精神提高  攻擊提高","50","40","~535","50"],"~536","~536",["~124","~163","~128","~132","~218","~171","~219"],["~59","~60","~47","~68","~61","~34","~278","~188","MOU1","~39","~49","~42","~18","~29","~26","~23","~33","~45","~296","~297","~211","~212","~213","~214","~215","~216","~43","~217","~298","~132","~299"],"~15",119,[141,142,143,144],35],[10,48,"歌迷甲",[9,null,"男","480","50","180","60","50","40","20","0","~7","無","0","1  加油!加油!加油!","40","30","~246","100"],"~537","~537",["~18"],[],"~15",122,[137],36],[10,49,"歌迷乙",[9,null,"男","540","150","160","50","50","40","30","0","~7","無","0","1   愛的一擊","40","30","~370","100"],"~538","~538",["~18"],[],"~15",126,[138],37],[13,50,"~359",[9,"~360","男","1600","600","190","70","120","80","0","0","~38","無","0","2  圓月斬  會心一擊","70","180","~159","100"],"~539","~539",["~107"],[],"~15",149,[139,140],"~481","~482",["~360","Paros二世（剪刀手）"],38],[10,15,"烹飪社員甲",[9,null,"女","420","0","180","50","40","60","60","0","~7","無","0","0","0","46","~540","40"],"~541","~541",[],["~59","~60","~47","~88","~74","~53","~76","~54","~109","~110","~111","~236","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",104,[],39],[10,9,"~510",[9,null,"無","350","120","190","80","120","60","50","0","~57","無","0","1   爆炎殺","30","44","~307","30"],"~542","~542",[],["~59","~60","~47","~88","~74","~53","~76","~54","~109","~110","~111","~236","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",120,[109],40],[10,27,"動物社員甲",[9,null,"男","480","80","220","50","60","50","60","0","~7","無","0","2 抓狂  飆肚皮","50","78","~543","50"],"~544","~544",["~124"],["~59","~60","~47","~68","~61","~34","~188","~167","MOU1","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",106,[117,118],41],[10,28,"動物社員乙",[9,null,"男","800","120","550","250","190","140","120","0","~7","無","0","2 狂暴1 狂暴2","40","400","~308","40"],"~545","~545",["~124"],["~190","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",118,[91,121],42],[11,7,"~491",[9,null,"男","2000","300","200","80","120","80","40","0","~38","無","0","1 細雪","40","150","~308","100"],"~546","~546",["~18"],[],"~15",118,[35],"~490","~492",43],[10,8,"~518",[9,null,"男","450","90","200","60","20","60","40","0","~7","無","0","1   高速必殺","30","88","~308","50"],"~547","~547",[],["~59","~60","~47","~68","~61","~34","~188","~167","MOU1","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",118,[108],44],[10,10,"新體操社員",[9,null,"女","400","200","190","50","100","100","50","10","~7","無","0","4  全速攻擊 力量上升 集中精神 命中提高","40","82","~371","40"],"~548","~548",["~54"],["~59","~60","~47","~68","~61","~34","~188","~167","~168","MOU1","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",135,[110,111,112,113],45],[14,24,"明良（第一次）",[9,"~549","男","3000","600","250","120","100","170","70","50","~7","無","0","~550","80","800","~159","100"],"~551","~551",["~47"],[],"~15",149,[107,12,11],["~549"],46],[10,19,"化學社女",[9,null,"女","420","300","220","60","40","80","80","5","~22","無","0","4 自我回復2  霧氣防禦2  霧氣攻擊2 霧氣速度2","50","80","~306","40"],"~552","~552",[],["~68","~61","~34","~167","~168","~169","MOU1","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",121,[189,190,191,192],47],[10,12,"土木研究社員A",[9,null,"男","600","0","230","80","0","10","70","20","~7","無","0","0","0","120","~307","50"],"~553","~553",[],["~68","~61","~34","~167","~168","~169","MOU1","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",120,[],48],[10,53,"演藝社員男",[9,null,"無","520","140","235","85","120","80","75","5","~7","無","0","3 馬力全開 鬼上身(降攻擊力) 鬼上身(降防御力)","50","150","~554","50"],"~555","~555",["~96"],["~160","~168","~169","MOU1","~18","~29","~26","~23","~33","~45"],"~15",91,[146,147,148],49],[10,54,"演藝社員女",[9,null,"女","480","230","210","70","200","105","90","5","~40","~30","10","1  芭蕾式颱風延髓斬","50","170","~246","60"],"~556","~556",["~96"],["~160","~168","~169","MOU1","~18","~29","~26","~23","~33","~45"],"~15",122,[149],50],[10,23,"演藝社長",[9,null,"女","4000","2000","280","100","180","140","130","0","~7","~44","10","3  裙底的賤狗  愛之歌 生命之歌","70","1000","~557","100"],"~558","~558",["~96"],[],"~15",146,[193,195,194],51],[10,16,"烹飪社員乙",[9,null,"女","550","300","290","90","150","60","90","0","~7","無","0","2 緊急醫療 集體初步醫療","50","220","~559","40"],"~560","~560",[],["~59","~60","~47","~88","~74","~53","~68","~61","~34","~128","~76","~54","~109","~110","~111","~169","~189","~190","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",123,[7,172],52],[10,18,"化學社男",[9,null,"男","640","250","290","85","180","100","90","5","~7","~37","15","5 定時炸彈 自我回復 霧氣防禦  霧氣攻擊 霧氣速度","60","280","~372","40"],"~561","~561",[],["~59","~60","~47","~88","~74","~53","~68","~61","~34","~128","~76","~54","~109","~110","~111","~189","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",125,[188,184,185,186,187],53],[10,21,"攝影社員乙",[9,null,"男","520","160","300","80","150","70","100","0","~7","無","0","2 極閃光  能爆光","60","220","~373","30"],"~562","~562",[],["~59","~60","~47","~88","~74","~53","~68","~61","~34","~128","~76","~54","~109","~110","~111","~189","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",137,[115,116],54],[10,56,"棒球社員",[9,null,"男","600","0","320","100","120","120","100","30","~7","無","0","0","0","260","~371","40"],"~563","~563",[],["~59","~60","~47","~88","~74","~53","~68","~61","~34","~128","~76","~54","~109","~110","~111","~189","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",135,[],55],[10,17,"空手道社員",[9,null,"男","700","0","500","200","200","200","90","50","~7","~37","10","0","0","380","~309","30"],"~564","~564",[],["~190","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",136,[],56],[10,57,"女學生丙",[9,null,"女","580","500","320","90","250","160","120","5","~7","無","0","1  高轉速攻擊","50","340","~565","40"],"~566","~566",["~182","~171"],["~190","~39","~49","~42","~18","~29","~26","~23","~33","~45"],"~15",138,[153],57],[10,25,"變態男子甲",[9,null,"無","900","300","450","150","180","220","100","0","~7","無","0","2   重點攻擊 連環屁","50","480","~373","30"],"~567","~567",[],["~281","TEST"],"~15",137,[119,120],58],[10,26,"變態男子乙",[9,null,"男","850","250","400","280","260","190","75","0","~7","~30","15","2 人間有愛 愛的擁抱","50","540","~568","30"],"~569","~569",[],["~281","TEST"],"~15",139,[32,31],59],[10,62,"大蟒蛇",[9,null,"無","900","260","650","200","300","50","180","0","~7","~44","50","1 猛毒飛沫","40","850","~570","50"],"~571","~571",["ANA"],["~265","~266","~267","~268","~62","~186","~142","~233","~129","~237","~113","~133"],"~15",113,[30],60],[10,61,"大蜈蚣",[9,null,"無","780","200","700","195","40","130","200","0","~7","~37","50","1   爆裂咬","30","760","~309","30"],"~572","~572",["ANA"],["~265","~266","~267","~268","~62","~186","~142","~233","~129","~237","~113","~133"],"~15",136,[164],61],[10,60,"大蠍子",[9,null,"無","950","220","500","200","250","150","170","5","~7","~28","50","1 蠍斯底里","30","800","~307","30"],"~573","~573",["ANA"],["~237","~113","~133"],"~15",120,[67],62],[10,31,"食人花",[9,null,"女","8500","2000","700","220","200","280","290","0","~7","無","0","2  渦輪葉殺  吸血榨","70","8000","~310","100"],"~574","~574",["TREE"],[],"~15",130,[129,128],63],[10,29,"聖殿騎士男",[9,null,"男","1800","540","600","220","250","130","220","25","~7","無","0","3   訃雲咒 聖光現祥 聖光集神","70","1020","~159","20"],"~575","~575",["~63"],["~282","~291","~293","~102","~294"],"~15",149,[122,123,124],64],[10,30,"聖殿騎士女",[9,null,"女","1400","700","500","250","350","150","240","0","~7","無","0","3 聖光擊落 聖光回復 聖光壁","70","880","~576","50"],"~577","~577",["~63"],["~282","~291","~293","~102","~294"],"~15",140,[125,126,127],65],[13,58,"~357",[9,"~358","男","12000","2000","700","250","300","200","250","0","~7","~37","10","3 天罰 神擊 聖冰結","70","~305","~310","100"],"~578","~578",["~63"],[],"~15",130,[24,22,20],"~479","~480",["~358","Krsnik（聖殿騎士團主教）"],66],[10,63,"守衛甲",[9,null,"男","1700","320","700","200","330","190","235","20","~7","無","0","2 連拐擊 音波拐","80","1480","~306","40"],"~579","~579",[],["~191","SPI1","~35","~130","~131","~200","~201","~202","~203","~204","~112","~69","~205","~206","~207","SPI3","SPI4","SPI5","SPI6","SPI7","SPI8","~208","~209","~56","~103","~104"],"~15",121,[27,28],67],[10,64,"守衛乙",[9,null,"無","2000","400","800","250","200","10","230","0","~7","無","0","1 地雷震","50","1260","~246","30"],"~580","~580",[],["~191","SPI1","~35","~130","~131","~200","~201","~202","~203","~204","~112","~69","~205","~206","~207","SPI3","SPI4","SPI5","SPI6","SPI7","SPI8","~208","~209","~56","~103","~104"],"~15",122,[9],68],[10,34,"戰鬥機械A",[9,null,"無","2000","400","700","100","200","180","250","0","~7","無","0","1  氣爆攻擊","50","2200","~374","100"],"~581","~581",[],["~191","SPI1","~35","~130","~131","~200","~201","~202","~203","~204","~112","~69","~205","~206","~207","SPI3","SPI4","SPI5","SPI6","SPI7","SPI8","~208","~209","~56","~103","~104"],"~15",142,[130],69],[10,35,"戰鬥機械B",[9,null,"無","1500","0","800","200","200","250","250","0","~7","~44","20","0","0","1650","~374","20"],"~582","~582",["SPI6","~103"],["~191","SPI1","~35","~130","~131","~200","~201","~202","~203","~204","~112","~69","~205","~206","~207","SPI3","SPI4","SPI5","SPI6","SPI7","SPI8","~208","~209","~56","~103","~104"],"~15",142,[],70],[10,65,"親衛隊男",[9,null,"男","2600","300","900","350","400","170","220","0","~7","無","0","1 螳螂戲蟬","50","3060","~370","40"],"~583","~583",["~120","~160","~77","~35"],["BEAK","~238","~95","~77"],"~15",126,[25],71],[10,66,"親衛隊女",[9,null,"女","2100","400","800","300","400","190","260","0","~7","無","0","1 潛發勁","60","3160","~246","40"],"~584","~584",[],["BEAK","~238","~95","~77"],"~15",122,[6],72],[13,38,"VEDA",[9,"~356","男","17000","2400","900","350","500","300","300","0","~7","無","0","5 奧義-能量釋放波 百光斬 衝爆破碎擊 分身百光斬 究極必殺","80","40000","~585","100"],"~586","~586",["~35"],[],"~15",131,[56,57,58,59,41],"~477","~478",["~356","VEDA（教務主任）"],73],[10,69,"強化人間女",[9,null,"無","4000","500","1000","250","500","250","260","5","~7","無","0","1 鳳凰腳","60","4840","~159","30"],"~587","~587",["~120","~35"],["~239","~95","~77"],"~15",149,[19],74],[10,67,"強化人間甲",[9,null,"男","4500","400","1100","350","550","200","280","0","~7","無","0","6 蜂蜜果菜汁  茄落(降命中率)  茄落(降精神力)  茄落(降速度)\n茄落(降防禦力)  茄落(降攻擊力)","70","4960","~159","30"],"~588","~588",["~120","~35"],["~239","~95","~77"],"~15",149,[13,154,155,156,157,158],75],[10,68,"強化人間乙",[9,null,"無","6000","0","1200","400","200","50","220","100","~7","無","0","0","0","4620","~159","30"],"~589","~589",["~120","~35"],["~239","~95","~77"],"~15",149,[],76],[10,32,"鬥犬",[9,null,"男","2800","0","800","300","200","300","300","0","~7","無","0","0","30","4800","無","100"],"~590","~590",["~26"],["BEAK","~238","~95","~77"],"~15",null,[],77],[10,33,"豪犬",[9,null,"無","14000","3000","800","400","300","320","300","5","~57","無","0","1 瞬犬殺","70","~311","~309","100"],"~591","~591",["~26"],[],"~15",136,[8],78],[11,39,"~355",[9,null,"男","~311","4800","1000","400","500","400","300","50","~7","無","0","4 BlackWorld Out VirusTornado What","80","100000","~310","100"],"~592","~592",["~122"],[],"~15",130,[71,65,66,76],"~475","~476",79],[10,70,"強化人間頭目",[9,null,"男","4000","4000","1200","400","400","400","400","0","~7","無","0","4  葡萄燃燒時 焰流衝擊波 快樂元宵節 火焰挑戰者","70","~311","~593","100"],"~594","~594",[],["~95","~77"],"~15",148,[21,23,29,44],80],[13,73,"明良（第二次）",[9,"~361","男","18000","6000","1000","600","200","400","350","60","~7","~37","30","~550","80","38000","~159","100"],"~595","~595",["~120"],[],"~15",149,[107,12,11],"~483","~484",["~361"],81],[13,40,"~352",[9,"~353","女","26200","5600","900","500","500","350","350","0","~7","無","0","4  日輪斬 大日輪斬 魔神擊 旋風衝","80","120000","無","100"],"~596","~596",["~119","~35"],[],"~15",null,[96,97,99,100],"~351","~1/event-0073-000",["~353","千香（千香病服）"],82],[12,41,"~352",[9,"~354","女","55000","~305","1000","500","500","400","350","100","~7","無","0","4  武神流-黑漩渦  武神流-血引絲 武神流-明王爆  武神流-戰神鎚","80","0","無","0"],"~597","~597",["~119"],[],"~15",null,[132,131,105,106],"~351",["~354","千香（千香暴走）"],83],[10,13,"土木研究社員B",[9,null,"男","700","0","270","80","40","20","50","5","~7","~44","10","0","0","320","~372","50"],"~598","~598",[],[],"~15",125,[],84],[10,20,"攝影社員甲",[9,null,"男","350","120","220","80","70","20","40","0","~7","無","0","1  衝擊光","30","76","~599","40"],"~600","~600",[],[],"~15",117,[114],85],[10,22,"雅典娜",[9,null,"女","1900","900","99","299","198","198","198","4","~7","無","0","1 雅典娜一級棒","31","100","無","100"],"~601","~601",[],[],"~15",null,[36],86]],"combatRecords":[[11,0,"~437",[9,null,"男","370","80","25","20","25","5","4","5","~7","無","0","1 無想流快速拳","0","0","無","0"],"~602","~602",[],[],"~221",null,[92],"~436","~438",394],[11,1,"~443",[9,null,"女","300","60","30","30","25","4","4","5","~7","無","0","1 奧義-日輪斬","0","0","無","0"],"~603","~603",[],[],"~221",null,[81],"~442","~444",395],[11,2,"~449",[9,null,"女","380","120","35","20","20","4","5","0","~7","無","0","2 初步醫療 百烈腳","0","0","無","0"],"~604","~604",[],[],"~221",null,[1,38],"~448","~450",396],[11,3,"~456",[9,null,"男","450","50","55","25","18","4","5","0","~7","無","0","2 軍事醫療 手榴彈","0","0","無","0"],"~605","~605",[],[],"~221",null,[45,60],"~455","~457",397],[11,4,"~463",[9,null,"女","300","120","20","20","25","4","4","5","~7","無","0","4 FireBall ImpactWave VaccumBlade BloodInhaust","0","0","無","0"],"~606","~606",[],[],"~221",null,[84,74,72,87],"~462","~465",398],[11,5,"~470",[9,null,"女","300","0","30","20","30","20","4","15","~7","無","0","1 蛇鞭","30","0","無","0"],"~607","~607",[],[],"~221",null,[47],"~469","~471",399]],"items":[[16,0,"小芸的手機",[15,null,"0","SAVE、LOAD，劇情進行用之重要道具。\n使用超小型核能電池，待機時間1000年。","無","無"],"~5/data-0008-000",["~75","~93","~56","TEST","~133","~97"],[],["~75","~93","~56","TEST","~133","~97"],[],87],[16,1,"~439",[17,null,"400","以羊毛皮製成的無指運動用手套。","無","~27","~64","55","0","0","0","0","0","無","0"],"~5/data-0008-001",[],[],[],[],88],[16,2,"鋼製手指虎",[17,null,"1000","老爸拳頭能打穿牆壁的真相。\n....這卑劣老頭！！！","無","~27","~64","100","10","0","0","0","5","無","0"],"~5/data-0008-002",["~78"],[],["~78"],[],88],[16,3,"穿甲手套",[17,null,"800","號稱能擊穿8釐米鋁合金鋼板的穿甲拳套。","無","~27","~64","240","0","0","0","0","20","無","0"],"~5/data-0008-003",["PILL"],[],["PILL","WAR"],[],88],[16,4,"碎顱手套",[17,null,"1200","握力達220磅的拳套，能輕易捏碎蘋果與人頭。","無","~27","~64","380","0","0","0","0","0","~44","10"],"~5/data-0008-004",["~35"],[],["~35"],[{"kind":"~65","name":"~44","rate":10}],88],[19,5,"百萬噸拳套",[18,null,"100","相當於百萬噸ＴＮＴ之爆炸威力的拳套。\nＴＮＴ即為三硝基甲苯，俗稱黃色炸藥。","~24","~22","1000000","98","~312","~9","~172","~116","是","~27","~64","460","0","0","0","0","5"],"~5/data-0008-005",["~122"],[],["~122"],[{"kind":"~21","name":"~30","rate":100}],"雙方全體",89],[16,6,"詛咒拳套",[17,null,"0","為求精進拳技，不惜拋棄妻兒家產，最後慘死\n擂臺上的拳手所留下之拳套。有性別歧視。","無","~27","~64","340","0","0","10","0","5","~105","5"],"~5/data-0008-006",[],[],["GAME"],[{"kind":"~65","name":"~105","rate":5}],90],[16,7,"~445",[17,null,"10","「綠原高中校區—減速慢行」","無","~27","~98","70","0","0","-2","0","5","~37","8"],"~5/data-0008-007",[],[],[],[{"kind":"~65","name":"~37","rate":8}],88],[16,8,"鋁球棒",[17,null,"450","棒球運動中用來擊球的鋁製棒子。\n好孩子不可以拿球棒對人揮喔！","無","~27","~98","120","0","0","0","0","5","~37","5"],"~5/data-0008-008",["~18"],[],["~18"],[{"kind":"~65","name":"~37","rate":5}],88],[16,9,"７號鐵桿",[17,null,"1400","高爾夫球中用來擊球的鐵製棒子。７號的特色\n是球桿面成39度，最佳擊出距離約為130碼。","無","~27","~98","220","0","0","0","0","5","~37","5"],"~5/data-0008-009",["~147"],[],["~147"],[{"kind":"~65","name":"~37","rate":5}],88],[16,10,"75mmＬ24_GUN",[17,null,"500","24倍徑75釐米步兵砲。原是貝瑞塔學長使用來\n防禦碉堡，在遭巨妖樹襲擊後，現僅剩砲管。","無","~27","~98","390","0","0","-20","0","5","~37","20"],"~5/data-0008-010",["PILL"],[],["PILL"],[{"kind":"~65","name":"~37","rate":20}],88],[16,11,"Beam_Saber",[17,null,"2200","仿某著名機器人動畫中登場的格鬥用光線武器\n製成之1:10玩具。(偉大的敏敏使它夢想成真)","無","~27","~98","490","0","0","5","0","0","無","0"],"~5/data-0008-011",["~126"],[],["~126"],[{"kind":"~99","name":"~80"}],88],[19,12,"三叉戟",[18,null,"0","傳說中希臘神話的海神所使用的兵器。","~24","~57","0","100","~2","~0","~247","0\n0","否","~27","~98","400","0","20","0","0","0"],"~5/data-0008-012",[],[],["GAME"],[],"~4",91],[16,13,"~451",[17,null,"1000","連續戰勝28名歐巴桑才搶購得的大拍賣高跟鞋。","無","~27","~66","100","0","0","0","0","0","~28","5"],"~5/data-0008-013",[],[],[],[{"kind":"~65","name":"~28","rate":5}],88],[16,14,"Fendi高跟鞋",[17,null,"3000","Fendi製的高跟鞋。\n來自義大利的流行品牌。","無","~27","~66","180","0","0","5","0","0","~28","5"],"~5/data-0008-014",["~125"],[],["~52","~125"],[{"kind":"~65","name":"~28","rate":5}],88],[16,15,"Ferragamo鞋",[17,null,"4000","Ferragamo製的套鞋。\n設計頗受好萊塢女星們喜愛的義大利品牌。","無","~27","~66","240","0","0","8","0","0","~28","5"],"~5/data-0008-015",[],[],["~52"],[{"kind":"~65","name":"~28","rate":5}],88],[16,16,"Celine高跟鞋",[17,null,"7000","Celine製的高跟鞋。\n大戰後於巴黎創業，採上品傳統的設計主流。","無","~27","~66","340","0","0","10","0","0","~28","5"],"~5/data-0008-016",["~69"],[],["~52","~69"],[{"kind":"~65","name":"~28","rate":5}],88],[16,17,"Gucci高跟鞋",[17,null,"8000","Gucci製的高跟鞋。\n商品以皮包、鞋類為中心的義大利品牌。","無","~27","~66","440","0","0","12","0","0","~28","5"],"~5/data-0008-017",["~87"],[],["~87"],[{"kind":"~65","name":"~28","rate":5}],88],[16,18,"Chanel高跟鞋",[17,null,"12500","Chanel製的高跟鞋。\n領導全法服飾界，據說其商標已成為一種信仰。","無","~27","~66","445","0","0","10","0","0","~28","5"],"~5/data-0008-018",[],[],["GAME"],[{"kind":"~65","name":"~28","rate":5},{"kind":"~99","name":"~70"}],88],[19,19,"~458",[18,null,"80","現行編制配合高中二年級學生程度使用的中國\n語言文學教材。","~24","~12","0","50","~2","~0","~172","~116","否","~27","~67","120","0","0","0","0","0"],"~5/data-0008-019",[],[],[],[{"kind":"~21","name":"~30","rate":100}],"~4",92],[19,20,"史記",[18,null,"110","漢朝司馬遷所作，分本紀、世家、書、表、列傳\n，記事起於皇帝，至漢武帝止。","~24","~12","0","100","~2","~0","~172","8\n0","否","~27","~67","220","0","0","0","0","0"],"~5/data-0008-020",["GOV2"],[],["BOOK","GOV2"],[{"kind":"~21","name":"~30","rate":8}],"~4",93],[19,21,"道德經",[18,null,"200","相傳為李耳所作，闡揚老子清心寡欲的無為之學\n，內容字字珠璣，潛藏無比智慧。","~24","~12","0","100","~2","~0","~172","10\n0","否","~27","~67","350","0","0","0","0","0"],"~5/data-0008-021",[],[],["BOOK"],[{"kind":"~21","name":"~30","rate":10}],"~4",94],[19,22,"孫子兵法",[18,null,"150","周朝孫武著，僅一卷，凡十三篇，為中國最早之\n兵書。","~24","~12","0","100","~312","~0","加攻擊力\n無","~116","否","~27","~67","450","0","0","0","0","0"],"~5/data-0008-022",["PILL"],[],["BOOK","PILL"],[{"kind":"~21","name":"~81","rate":100}],"~375",95],[19,23,"禮記",[18,null,"240","中國古時討論禮法制度的著作，原有214篇，經\n戴德刪除餘85篇，後復經戴聖整理成49篇。","~24","~12","0","100","~2","~0","~172","12\n0","否","~27","~67","550","0","0","0","0","0"],"~5/data-0008-023",["LIB3"],[],["LIB3"],[{"kind":"~21","name":"~30","rate":12}],"~4",96],[19,24,"周易",[18,null,"0","十三經之一，相傳為伏羲、文王、周公、孔子等\n人所作，是中國最古的哲學著作。","~24","~12","0","100","~2","~9","~172","8\n0","否","~27","~67","700","0","0","0","0","0"],"~5/data-0008-024",[],[],["GAME"],[{"kind":"~21","name":"~30","rate":8}],"~16",97],[19,25,"~466",[18,null,"180","石英的一種，為六角柱狀結晶體，無色透明。\n占卜者的謀生必要工具。","~24","~12","0","100","~2","~0","~313","~116","否","~27","~71","65","0","5","0","0","0"],"~5/data-0008-025",[],[],[],[{"kind":"~21","name":"~222","rate":100}],"~4",98],[19,26,"紫水晶",[18,null,"300","含有錳質的水晶。","~24","~12","0","100","~2","~0","~313","~116","否","~27","~71","90","0","8","0","0","0"],"~5/data-0008-026",["~127"],[],["~127","~48"],[{"kind":"~21","name":"~222","rate":100}],"~4",99],[19,27,"夜明珠",[18,null,"3000","古稱夜光之珠，能在夜間發光的珍珠。","~24","~12","0","100","~6","~9","加命中率\n無","~116","否","~27","~71","170","0","5","0","0","0"],"~5/data-0008-027",[],[],["~48"],[{"kind":"~21","name":"~135","rate":100},{"kind":"~99","name":"~135"}],"~46",100],[19,28,"琥珀",[18,null,"400","一種由松樹脂變化成的黃褐色，似透明而非透明\n的礦物質，摩擦後可發電。","~24","~12","0","100","~6","~0","治癒\n無","~116","否","~27","~71","260","0","5","0","0","0"],"~5/data-0008-028",["~129"],[],["~48","~129"],[{"kind":"~21","name":"~72","rate":100}],"~11",101],[19,29,"賢者之石",[18,null,"0","原名—〝Elixir〞。\n傳說是能創造生命、構成萬物的第五元素。","~24","~19","0","100","~312","~0","~247","0\n0","否","~27","~71","380","0","50","0","0","0"],"~5/data-0008-029",["~143"],[],["~143"],[{"kind":"~99","name":"~223"}],"~375",102],[19,30,"鷹眼",[18,null,"0","The eye of Horus。\n有興趣的人請查閱古埃及文獻—死者之書。","~24","~40","100","100","~2","~9","~247","0\n0","否","~27","~71","400","0","20","0","0","0"],"~5/data-0008-030",[],[],["GAME"],[],"~16",103],[16,31,"~472",[17,null,"0","演劇社的榮耀—法王路易14可能用過的御鞭。\n不知道有多少人相信這回事。","無","~27","~136","120","0","0","0","0","5","~44","5"],"~5/data-0008-031",["~96"],[],["~96"],[{"kind":"~65","name":"~44","rate":5}],88],[16,32,"強化彩帶",[17,null,"0","因男女體型差異之故，由新新體操社員自行研發\n改良的強化彩帶。","無","~27","~136","230","0","0","0","0","5","~44","5"],"~5/data-0008-032",["~139"],[],["~139"],[{"kind":"~65","name":"~44","rate":5}],88],[19,33,"響尾蛇",[18,null,"1100","毒蛇的一種，尾端有皮膚變化的角質輪，每年\n脫皮一次即增生一輪，振動時會發出聲響。","~24","~12","0","100","~2","~0","出血\n麻痺","80\n5","否","~27","~136","310","0","0","0","0","0"],"~5/data-0008-033",["~113"],[],["~113"],[{"kind":"~21","name":"~28","rate":80},{"kind":"~65","name":"~44","rate":5}],"~4",104],[16,34,"皇家馬鞭",[17,null,"30","贏得全英Derby大賞的騎師所持用的馬鞭。\n不知道有多少人相信這回事。","無","~27","~136","430","0","0","0","0","0","~44","5"],"~5/data-0008-034",["~108"],[],["~108"],[{"kind":"~65","name":"~44","rate":5}],88],[16,35,"超金屬纖維斬絲",[17,null,"0","以金屬化處理過的合成纖維細絲。\n外表似鋼琴線，但其威力連水泥都能切開。","無","~27","~136","460","0","0","10","0","5","無","0"],"~5/data-0008-035",[],[],["GAME"],[],88],[16,36,"~440",[17,null,"200","雖稱為運動夾克，奇怪的是和運動毫不相干。\n人們總是在運動前、運動後才會穿。","無","~41","~64","0","60","0","0","0","0","無","0"],"~5/data-0008-036",[],[],[],[],88],[16,37,"生存背心",[17,null,"350","進行野外求生或訓練時所著用的防護背心。","無","~41","~64","0","90","0","0","0","0","無","0"],"~5/data-0008-037",["~34"],[],["~34","WAR"],[],88],[16,38,"FRP夾克",[17,null,"900","混合〝玻璃纖維強化塑膠〞縫製成的夾克。\nFRP原理是將纖維玻璃崁入熱固性樹脂而成。","無","~41","~64","0","150","0","0","0","0","無","0"],"~5/data-0008-038",["~51"],[],["~51","WAR"],[],105],[16,39,"陶瓷胸甲",[17,null,"1800","以陶瓷燒製而成的胸甲。\n具有良好的耐磨、耐燒、與抗壓性等特點。","無","~41","~64","0","300","0","-5","0","0","無","0"],"~5/data-0008-039",["PILL"],[],["PILL"],[],106],[16,40,"塑鋼護具",[17,null,"3200","主成分為不飽和聚酯，在熱塑過程中添加金屬\n化合物，可獲得驚人的高強度—重量比。","無","~41","~64","0","420","0","-10","0","0","無","0"],"~5/data-0008-040",["GOV6"],[],["GOV6"],[],107],[16,41,"~302",[17,null,"1200","綠原高中女生制服。\n以紅色緞帶繫成的領結是設計的重點。","無","~41","白芸雁 管萍香 艾琳 EN","0","40","0","0","0","0","無","0"],"~5/data-0008-041",[],[],[],[],88],[16,42,"擊劍劍服",[17,null,"990","進行擊劍運動時所著用的一種護身衣。\n一般規定為白色且堅的質料，多以帆布製成。","無","~41","~98","0","70","0","0","0","0","無","0"],"~5/data-0008-042",["GYM8"],[],["GYM8"],[],108],[16,43,"防火內衣",[17,null,"2300","以石綿纖維製成的防火內衣。\n尚具抗酸、耐熱、非導電、與抗摩擦等特性。","無","~41","~98","0","170","0","0","0","0","無","0"],"~5/data-0008-043",["~121"],[],["~121"],[],109],[16,44,"聚合纖維服",[17,null,"6000","以聚合纖維NOMEX製成的工業用防護衣。\n擁有極佳的耐高溫、耐燒等特性。","無","~41","~608","0","250","0","0","0","0","無","0"],"~5/data-0008-044",["SPI6"],[],["SPI6","WAR"],[],110],[16,45,"碳纖維防護衣",[17,null,"0","擁有接近鑽石硬度的超級防護衣。\n敏敏的傑作之二。","無","~41","~608","0","320","0","0","0","0","無","0"],"~5/data-0008-045",["~126"],[],["~126"],[],111],[16,46,"~452",[17,null,"1800","護士或護理助手在進行護理工作時所穿著的制服\n，亦是沈麗在校內的標準服裝。","無","~41","~66","0","50","0","0","0","0","無","0"],"~5/data-0008-046",[],[],[],[],88],[16,47,"角力裝",[17,null,"2200","沈麗在從摔角界退休前所愛用的角力裝。\n『老師，為什麼有血！？』___(沈麗微笑不答)","無","~41","~66","0","80","0","0","0","0","無","0"],"~5/data-0008-047",["GOV1"],[],["GOV1"],[{"kind":"~99","name":"~81"}],88],[16,48,"Givenchy長衫",[17,null,"7200","Givenchy製的長衫。\n影星—奧黛麗赫本極喜愛的巴黎服飾品牌。","無","~41","~66","0","180","0","0","0","0","無","0"],"~5/data-0008-048",[],[],["~52"],[],112],[16,49,"YSL外套",[17,null,"9000","YSL製的外套。\nYSL的全名是—〝Yves Saint-Laurent〞。","無","~41","~66","0","280","0","0","0","0","無","0"],"~5/data-0008-049",["~69"],[],["~52","~69"],[],113],[16,50,"Armani大衣",[17,null,"27000","Giorgio Armani製的大衣。\n義大利著名的〝３Ｇ〞之一。","無","~41","~66","0","380","0","0","0","0","無","0"],"~5/data-0008-050",["~87"],[],["~87"],[],114],[16,51,"~459",[17,null,"1850","正規軍服功能，在提供保護免於戰鬥傷害；區別\n敵、友軍；及滿足無形的士氣與團隊精神。","無","~41","~67","5","70","0","0","0","0","無","0"],"~5/data-0008-051",[],[],[],[],88],[16,52,"光學迷彩服",[17,null,"3400","運用光線折射、繞射原理所設計的迷彩服，能\n反映周遭環境，具有極良好的隱蔽性。","無","~41","~67","0","100","0","0","10","0","無","0"],"~5/data-0008-052",["GOV2"],[],["GOV2","WAR"],[],88],[16,53,"防彈背心",[17,null,"11000","使用在美國法務省防彈規格下指定的新型〝制式\n防彈素材〞所製造的防彈背心。","無","~41","~67","0","170","0","0","0","0","無","0"],"~5/data-0008-053",["~51"],[],["~51","WAR"],[],115],[16,54,"鈦合金裝甲",[17,null,"12340","以鈦金屬打造製成的優秀裝甲。\n具有與鋼同等級的強度，但重量只有一半。","無","~41","~67","0","270","0","-5","0","0","無","0"],"~5/data-0008-054",["PILL"],[],["PILL"],[],116],[16,55,"複合裝甲",[17,null,"~311","由英國研發，目前最先進的軍用裝甲，能完全\n防禦傳統對戰車砲的攻擊。","無","~41","~67","0","370","0","-20","0","0","無","0"],"~5/data-0008-055",["~51"],[],["~51"],[],117],[16,56,"聖靈法衣",[17,null,"100","得到聖父、聖子的祝福，能引出自我潛在聖靈\n能力的法衣。","無","~41","~71","0","70","0","0","0","0","無","0"],"~5/data-0008-056",["~166"],[],["~48","~166"],[{"kind":"~99","name":"~81"},{"kind":"~99","name":"~80"},{"kind":"~99","name":"~70"},{"kind":"~99","name":"~100"}],118],[19,57,"愚者之袍",[18,null,"444","17世紀前，弄臣魅惑宮廷貴族們的神秘服飾。\n史詩中，愚者常代表智慧與嘲辱的一體兩面。","~24","~12","0","100","~2","~0","~172","80\n0","否","~41","~71","0","120","5","0","0","0"],"~5/data-0008-057",[],[],["~48"],[{"kind":"~21","name":"~30","rate":80}],"~4",119],[16,58,"魔道披風",[17,null,"800","繪有Slovenia一族家徽的披風。\n儘管品味很糟，奇怪的是能獲得破魔的力量。","無","~41","~71","0","170","20","0","0","0","無","0"],"~5/data-0008-058",["~63"],[],["~63"],[],120],[16,59,"全知的斗篷",[17,null,"2000","傳說光之神曾披過的斗篷，擁有全知的力量。\n不知耶穌的裹屍布是否也有這種效果？","無","~41","~71","10","220","30","10","5","5","無","0"],"~5/data-0008-059",["GOV7"],[],["GOV7"],[],88],[16,60,"體操服",[17,null,"420","進行體操運動時所著用的一種緊身衣。\n女性體操服乍看下很涼快，其實穿起來很熱。","無","~41","~136","0","80","0","0","0","0","無","0"],"~5/data-0008-060",["~54"],[],["~52","~54"],[],88],[16,61,"隼鷹徽章",[17,null,"450","繪有隼鷹圖案的徽章。","無","~32","~64","10","0","0","0","0","5","無","0"],"~5/data-0008-061",["~154"],[],["~154","WAR"],[],88],[16,62,"鍾馗臂章",[17,null,"500","繪有鍾馗圖案的臂章。","無","~32","~64","5","15","0","0","0","0","無","0"],"~5/data-0008-062",[],[],["~48"],[],88],[16,63,"飛燕紋章",[17,null,"550","繪有飛燕圖案的紋章。","無","~32","~64","5","0","20","0","0","0","無","0"],"~5/data-0008-063",["~102"],[],["~102","WAR"],[],88],[16,64,"疾風胸章",[17,null,"600","繪有疾風圖案的胸章。","無","~32","~64","10","0","0","25","0","0","無","0"],"~5/data-0008-064",["~35"],[],["~35"],[],88],[16,65,"五式背章",[17,null,"650","繪有五式圖案的背章。\n............五式？","無","~32","~64","20","0","0","0","20","5","無","0"],"~5/data-0008-065",["~152"],[],["~152"],[],88],[16,66,"~446",[17,null,"180","小芸自有記憶以來，就一直配在身上的輝玉。\n常言玉有靈性，活玉甚至有護身的效果。","無","~32","~98","0","0","0","0","10","0","無","0"],"~5/data-0008-066",[],[],[],[],121],[16,67,"兔腳",[17,null,"250","作為幸運象徵而保存的兔之後腿。\n(PS：本遊戲絕無鼓勵殘害好動物之意圖。)","無","~32","~98","0","0","0","0","20","0","無","0"],"~5/data-0008-067",["~124"],[],["~124","~48"],[],88],[16,68,"四葉紫苜蓿",[17,null,"10","為豆科車軸草屬植物一種，特徵是三出複葉。\n能發現四葉種的是VERY LUCK的。","無","~32","~98","0","0","0","0","30","0","無","0"],"~5/data-0008-068",["~142"],[],["~48","~142"],[],88],[16,69,"拜占庭金幣",[17,null,"1300","原為6～13世紀，通行於歐洲地區的古拜占庭\n金幣。","無","~32","~98","0","0","5","0","25","0","無","0"],"~5/data-0008-069",["~63"],[],["~63"],[],88],[16,70,"鯨鬚",[17,null,"2460","鯨魚最有價值的產物之一。\n質地柔軟強韌，用途極廣，傳統亦作為建材。","無","~32","~98","0","15","5","0","20","5","無","0"],"~5/data-0008-070",["~187"],[],["~187"],[],88],[16,71,"~453",[17,null,"2700","Cartier製的項鍊。\n法國高級寶飾品牌。","無","~32","~66","0","0","10","0","0","0","無","0"],"~5/data-0008-071",[],[],["~52"],[],122],[16,72,"Vuitton絲巾",[17,null,"1000","Louis Vuitton製的絲巾。\n以提包類皮革商品為主的法國品牌。","無","~32","~66","0","0","10","0","0","0","無","0"],"~5/data-0008-072",["~125"],[],["~52","~125"],[],123],[16,73,"Bulgari胸針",[17,null,"1500","Bulgari製的胸針。\n其寶石設計以古羅馬、希臘的雕刻風格為主。","無","~32","~66","0","0","12","0","0","0","無","0"],"~5/data-0008-073",[],[],["~52"],[],124],[16,74,"Prada耳環",[17,null,"1000","Prada製的耳環。\n在米蘭以皮革製品開業，與Gucci齊名。","無","~32","~66","0","0","15","0","0","0","無","0"],"~5/data-0008-074",["~69"],[],["~52","~69"],[],125],[16,75,"Hermes皮帶",[17,null,"22000","Hermes製的皮帶。\n法國頂尖服飾品牌，原本是以馬具店創業。","無","~32","~66","0","10","10","0","0","0","無","0"],"~5/data-0008-075",["~87"],[],["~87"],[],126],[19,76,"~460",[18,null,"180","由英人—Jane, Frederick Thomas創刊，\n是當今全球最具權威性的軍事書籍之一。","~24","~12","0","100","~2","~0","~313","~116","否","~32","~67","0","5","0","0","0","0"],"~5/data-0008-076",[],[],[],[{"kind":"~21","name":"~222","rate":100}],"~4",127],[16,77,"9mm彈殼",[17,null,"50","以9mm手槍彈彈殼製成的項鍊。","無","~32","~67","10","0","0","0","0","0","無","0"],"~5/data-0008-077",["~165"],[],["~165","WAR"],[],88],[16,78,"5.56mm彈殼",[17,null,"100","以5.56mm自動步槍彈彈殼製成的項鍊。","無","~32","~67","15","0","0","0","0","0","無","0"],"~5/data-0008-078",["~26"],[],["~26","WAR"],[],88],[16,79,"7.62mm彈殼",[17,null,"100","以7.62mm輕機槍彈彈殼製成的項鍊。","無","~32","~67","20","0","0","0","0","0","無","0"],"~5/data-0008-079",["TREE"],[],["TREE","WAR"],[],88],[16,80,"12.7mm彈殼",[17,null,"500","以12.7mm重機槍彈彈殼製成的項鍊。","無","~32","~67","30","0","0","0","0","0","無","0"],"~5/data-0008-080",["~51"],[],["~51"],[],88],[19,81,"~467",[18,null,"0","Romanov家族代代相傳的戒指。","~24","~173","200","100","~2","~0","~247","~116","否","~32","~71","0","0","10","0","0","0"],"~5/data-0008-081",[],[],[],[],"~4",128],[19,82,"月桂冠",[18,null,"200","希臘神殿中，仕奉Olympus諸神的巫女們在拜求\n神喻時所戴的月桂樹冠。","~24","~12","0","100","~6","~0","加精神力\n無","~116","否","~32","~71","0","0","5","0","0","0"],"~5/data-0008-082",["~127"],[],["~127","~48"],[{"kind":"~21","name":"~100","rate":100}],"~11",129],[19,83,"偽典",[18,null,"666","泛指古希臘文明時期的猶太教文書，是研究\n天使學的重要寶典。","~24","~12","0","100","~2","~0","降精神力\n無","80\n0","否","~32","~71","0","0","10","0","0","0"],"~5/data-0008-083",[],[],["BOOK"],[{"kind":"~21","name":"~314","rate":80}],"~4",130],[19,84,"Krsnik十字架",[18,null,"2800","Krsnik在狩獵吸血鬼時常利用的十字架項鍊。\n還好艾琳學姊不怕這玩意兒。","~24","~609","0","100","~2","~0","~247","0\n0","否","~32","~71","0","0","20","0","0","0"],"~5/data-0008-084",["~63"],[],["~63"],[],"~4",131],[19,85,"所羅門王的戒指",[18,null,"8800","最近挖掘出土的所羅門王寶藏之一，傳說是\n所羅門王智慧的來源。","~24","~12","0","100","~2","~0","~313","~116","否","~32","~71","0","0","50","0","0","0"],"~5/data-0008-085",["~140"],[],["~140"],[{"kind":"~21","name":"~222","rate":100}],"~4",132],[16,86,"~473",[17,null,"1600","最高雅的淑女用以束髮的髮飾。\n與寺○武一先生筆下眼鏡蛇的蕾蒂沒有關係。","無","~32","~136","0","0","0","0","0","0","無","0"],"~5/data-0008-086",[],[],["~52"],[{"kind":"~99","name":"~70"}],88],[16,87,"王女蓖櫛",[17,null,"700","最尊貴的公主用以梳髮的髮飾。\n與武內直○先生筆下的月光公主沒有關係。","無","~32","~136","0","0","0","0","0","0","無","0"],"~5/data-0008-087",["~150"],[],["~52","~150"],[{"kind":"~99","name":"~80"}],88],[16,88,"天使髮夾",[17,null,"900","最純潔的天使用以夾髮的髮飾。\n與○貴香織里先生筆下的天使沒有關係。","無","~32","~136","0","0","0","0","0","0","無","0"],"~5/data-0008-088",["~112"],[],["~52","~112"],[{"kind":"~99","name":"~100"}],88],[16,89,"女神髮簪",[17,null,"450","最慈愛的女神用以繫髮的髮飾。\n與藤島○介先生筆下的命運三女神沒有關係。","無","~32","~136","0","0","0","0","0","0","無","0"],"~5/data-0008-089",["~87"],[],["~87"],[{"kind":"~99","name":"~223"}],88],[19,90,"麵包",[20,null,"15","早在西元前6500年，人類便已開始製作麵包。\n麵包對基督教尚具深遠的意義。(HP+)","~31","~19","150","100","~6","~0","無","0","是","無"],"~5/data-0008-090",[],[],["7_11"],[],"~11",133],[19,91,"~554",[20,null,"25","不一定非用土司夾層才叫三明治。___(HP+)\n歐美家庭多是自己烘焙麵包來做，風味更佳。","~31","~19","300","100","~6","~0","無","0","是","無"],"~5/data-0008-091",[],[53],["7_11"],[],"~11",134],[19,92,"包子",[20,null,"15","何謂至福？\n至福就是在冷冷的冬天吃熱熱的包子。(HP+)","~31","~19","170","100","~6","~0","無","0","是","無"],"~5/data-0008-092",[],[],["7_11"],[],"~11",135],[19,93,"茶葉蛋",[20,null,"7","洋人們稱為Black Egg。_________(HP+)\n欣賞被強迫吃茶葉蛋的洋人表情是一大樂趣。","~31","~19","50","100","~6","~0","無","0","是","無"],"~5/data-0008-093",[],[],["7_11"],[],"~11",136],[19,94,"關東煮",[20,null,"10","常見使用材料多為魚板、貢丸、蘿蔔、蛋等。\n不同地域會增添一些地方名物特產。(HP+)","~31","~19","70","100","~6","~0","無","0","是","無"],"~5/data-0008-094",[],[],["7_11"],[],"~11",137],[19,95,"~519",[20,null,"22","用麵粉加工而成的食品，質乾、鬆脆，種類、\n形狀、口味皆有不同。(HP+)","~31","~19","250","100","~6","~0","無","0","是","無"],"~5/data-0008-095",[],[6],["7_11"],[],"~11",138],[19,96,"~521",[20,null,"20","注意！本品食用時請搭配娛樂，像看電視或玩\nGAME等。如此樂趣倍增，體重也倍增。(HP+)","~31","~19","220","100","~6","~0","無","0","是","無"],"~5/data-0008-096",[],[46],["7_11"],[],"~11",139],[19,97,"冰淇淋",[20,null,"15","夏天的消暑聖品。\n最近也出現不少喜愛在冬天消暑的人。(HP+)","~31","~19","110","100","~6","~0","無","0","是","無"],"~5/data-0008-097",[],[],["7_11"],[],"~11",140],[19,98,"~523",[20,null,"27","長期保存食物的一種方式。以白鐵罐盛裝後，\n抽掉空氣密封。(HP+)","~31","~19","350","100","~6","~0","無","0","是","無"],"~5/data-0008-098",[],[45],["7_11"],[],"~11",141],[19,99,"牛肉漢堡",[20,null,"55","精選牛肉煎製，抹上獨特的醬汁後，灑滿新鮮\n生菜，蓋上。(HP++)","~31","~19","1000","100","~6","~0","無","0","是","無"],"~5/data-0008-099",["~43"],[],["~55","~43"],[],"~11",142],[19,100,"豬肉漢堡",[20,null,"45","在份量十足的炸黑豬排上點綴洋蔥片，再鋪一層\n調合肉汁的厚煎蛋，蓋上。(HP++)","~31","~19","1000","100","~6","~0","無","0","是","無"],"~5/data-0008-100",["~43"],[],["~55","~43"],[],"~11",143],[19,101,"雞肉漢堡",[20,null,"45","包著鮮嫩雞胸肉的香脆炸衣上，搭配是絕妙辣味\n的醬汁，蓋上。(HP++)","~31","~19","1000","100","~6","~0","無","0","是","無"],"~5/data-0008-101",["~43"],[],["~55","~43"],[],"~11",144],[19,102,"薯條",[20,null,"30","『需不需要加一份薯條呢？』_______(HP+)\n要拒絕可愛女服務生的誘惑，需要很大決心。","~31","~19","600","100","~6","~0","無","0","是","無"],"~5/data-0008-102",["~43"],[],["~55","~43"],[],"~11",145],[19,103,"炸雞",[20,null,"43","速食店常見供應的是雞胸肉、雞腿、雞翅等。\n不知有沒有人吃到炸雞屁股的？(HP+)","~31","~19","800","100","~6","~0","無","0","是","無"],"~5/data-0008-103",["~43"],[],["~55","~43"],[],"~11",146],[19,104,"~540",[20,null,"35","將蘋果肉或果醬摻入麵粉內烤成的一種餡餅。\n可口，但太甜是個問題。(HP+)","~31","~19","600","100","~6","~0","無","0","是","無"],"~5/data-0008-104",["~43"],[15],["~55","~43"],[],"~11",147],[19,105,"雲丹",[20,null,"100","狀似蟹卵，色黃，美味。 (HP+)","~31","~19","777","100","~6","~0","無","0","是","無"],"~5/data-0008-105",[],[],["~101"],[],"~11",148],[19,106,"~543",[20,null,"80","一種大豆發酵食品，味道〝強烈〞是其特徵。\n富含蛋白質、低脂肪，養顏美容助消化。(HP+)","~31","~19","666","10","~6","~0","~37","100","是","無"],"~5/data-0008-106",[],[27],["~101"],[{"kind":"~21","name":"~37","rate":100}],"~11",149],[19,107,"涼麵",[20,null,"80","『一定要用蕎麥麵與柴魚汁！此外皆為邪道。』\n(HP+)____摘自「阿婆的美食」_讀買新聞社刊","~82","~19","999","100","~6","~0","無","0","是","無"],"~5/data-0008-107",[],[],["~25"],[],"~11",150],[19,108,"水餃",[20,null,"60","號稱能讓最挑剔的美食家都拜倒的魔性餃子！\n秘訣是：一次捏兩個。___(奇妙微笑的阿婆談) (HP+)","~82","~19","999","100","~6","~0","無","0","是","無"],"~5/data-0008-108",[],[],["~25"],[],"~11",151],[19,109,"牛肉飯",[20,null,"200","選用高級牛肉，以炭火烤過後，淋上濃厚的滷汁\n....嗚嗚。 (HP+)","~82","~19","2000","100","~6","~0","無","0","是","無"],"~5/data-0008-109",["~25"],[],["~25"],[],"~11",152],[19,110,"豬排飯",[20,null,"200","在呈金黃色的炸衣上，鋪上一層半熟的蛋汁，\n完美引出豬肉的美味....喔喔。 (HP+)","~82","~19","1800","100","~6","~0","無","0","是","無"],"~5/data-0008-110",["~25"],[],["~25"],[],"~11",153],[19,111,"雞腿飯",[20,null,"140","從深紅色略帶焦的烤皮上湧出撲鼻的香味，以及\n期待大口撕咬的快感....哇哇。 (HP+)","~82","~19","1500","100","~6","~0","無","0","是","無"],"~5/data-0008-111",["~25"],[],["~25"],[],"~11",154],[19,112,"炸蝦飯",[20,null,"220","將熱呼呼的炸衣稍略浸潤沾汁，微微飄散鮮蝦\n獨特淡雅的香氣....嗯嗯。 (HP+)","~82","~19","2000","100","~6","~0","無","0","是","無"],"~5/data-0008-112",["~25"],[],["~25"],[],"~11",155],[19,113,"~570",[20,null,"250","入口時，鰻魚上質的脂肪像奶油一般擴散至嘴中\n....啊啊。 (HP+)","~82","~19","2500","100","~6","~0","無","0","是","無"],"~5/data-0008-113",["~25"],[62],["~25"],[],"~11",156],[19,114,"咖哩飯",[20,null,"120","咖哩該不該辣？....一直是饕客爭論的話題。\n你（妳）覺得呢？ (HP+)","~82","~19","1200","100","~6","~0","無","0","是","無"],"~5/data-0008-114",["~25"],[],["~25"],[],"~11",157],[19,115,"可樂",[20,null,"18","時下最受年輕人喜愛的清涼飲料之一。_(TP+)","~31","~137","140","100","~6","~0","無","0","是","無"],"~5/data-0008-115",["~43"],[],["7_11","~25","~62","~94","~55","~43","~79"],[],"~11",158],[19,116,"汽水",[20,null,"18","也稱為蘇打水，曾被60年代的孩子們視為最神聖\n的飲料。(TP+)","~31","~137","120","100","~6","~0","無","0","是","無"],"~5/data-0008-116",[],[],["7_11","~25","~62","~94","~55","~79"],[],"~11",159],[19,117,"~599",[20,null,"15","花內的子房成熟後即為果實。_______(TP+)\n據聞有人喝果汁的理由，是因吃水果很麻煩。","~31","~137","80","100","~6","~0","無","0","是","無"],"~5/data-0008-117",[],[20],["7_11","~25","~62","~94","~55","~79"],[],"~11",160],[19,118,"~308",[20,null,"15","一般是在飯後飲用，以消除油膩或口氣。\n現代人也多利用其為休閒飲料。(TP+)","~31","~137","180","100","~6","~0","無","0","是","無"],"~5/data-0008-118",[],[7,8,28],["7_11","~25","~62","~94","~79"],[],"~11",161],[19,119,"~535",[20,null,"15","指經發酵後呈紅褐色的茶葉。_______(TP+)\n傳統喝法是沖泡後加糖，也有加奶或水果等。","~31","~137","200","100","~6","~0","無","0","是","無"],"~5/data-0008-119",["~43"],[51],["7_11","~25","~62","~94","~55","~43","~79"],[],"~11",162],[19,120,"~307",[20,null,"20","含多量礦物質的泉水。利用礦泉水歷史可追溯\n到希臘、羅馬時代，當時是以藥用為主。(TP+)","~31","~137","240","100","~6","~0","無","0","是","無"],"~5/data-0008-120",[],[9,12,60],["7_11","~25","~62","~94","~79"],[],"~11",163],[19,121,"~306",[20,null,"25","13世紀由阿拉伯人成功焙製成提神飲料，傳入\n歐洲。(TP+,解震驚)","~31","~137","320","100","~6","~0","~315","100","是","無"],"~5/data-0008-121",[],[19,55,63],["7_11","~25","~62","~94","~79"],[{"kind":"~21","name":"~315","rate":100}],"~11",164],[19,122,"~246",[20,null,"22","天然乳為自然界最完美的食品。(TP+,解混亂)\n各式動物乳中，人類利用最廣泛的便是牛乳。","~31","~137","350","100","~6","~0","~316","100","是","無"],"~5/data-0008-122",[],[48,54,64,66],["7_11"],[{"kind":"~21","name":"~316","rate":100}],"~11",165],[19,123,"~559",[20,null,"20","一般味噌分兩大類，即紅味噌與白味噌。\n真正高級的味噌，直接生吃就是美味！(TP+)","~82","~137","400","100","~6","~0","無","0","是","無"],"~5/data-0008-123",["~25"],[16],["~25"],[],"~11",166],[19,124,"紫菜湯",[20,null,"20","紫菜學名—Porphyra，屬紅藻綱頭髮菜亞綱。\n人類培養、食用紫菜已經有400年歷史。(TP+)","~82","~137","350","100","~6","~0","無","0","是","無"],"~5/data-0008-124",["~25"],[],["~25"],[],"~11",167],[19,125,"~372",[20,null,"17","「你們之中有誰是沒吃過泡麵的，請拿石頭丟\n他。」(THP+)______（單身漢福音第八章）","~82","~174","200","100","~6","~0","無","0","是","無"],"~5/data-0008-125",[],[13,18],["7_11"],[],"~11",168],[19,126,"~370",[20,null,"30","俗稱玉蜀黍，是西半球最重要的穀類作物。\n黑胡椒粉非常適合引出玉米濃湯美味。(THP+)","~31","~174","500","100","~6","~0","無","0","是","無"],"~5/data-0008-126",["~43"],[49,65],["~55","~43"],[],"~11",169],[19,127,"龍舌湯",[20,null,"0","使用不明生物之舌調理成的濃湯。 (THP+)","~82","~174","3000","100","~6","~0","無","0","是","無"],"~5/data-0008-127",["~101"],[],["~101"],[],"~11",170],[19,128,"松露",[20,null,"1800","又稱塊菌，生長在地下，世界三大珍味之一。\n利用能辨識香味的狗或豬來幫忙採收。(THP+)","~31","~174","1000","100","~6","~0","~100","100","是","無"],"~5/data-0008-128",["MOU1","~95","~77"],[],["~101","MOU1","~95","~77"],[{"kind":"~21","name":"~100","rate":100}],"~11",171],[19,129,"鵝肝",[20,null,"2000","世界三大珍味之一。 (THP+)\n肥鵝之肝臟料理，法式料理中最高級的美味。","~31","~174","2500","100","~6","~9","~72","100","是","無"],"~5/data-0008-129",[],[],["~101"],[{"kind":"~21","name":"~72","rate":100}],"~46",172],[19,130,"~310",[20,null,"2500","世界三大珍味之一。\n一般是取鱘魚卵，也有選用鮭魚卵的種類。","~31","~174","5000","100","~6","~0","~72","100","是","無"],"~5/data-0008-130",[],[31,39,58],["~101"],[{"kind":"~21","name":"~72","rate":100}],"~11",173],[19,131,"~585",[20,null,"~305","以野生的大黃為材料，壓縮過濾後發酵而成。\n據說飲用此酒後能獲得勇氣與不死的靈力。","~31","~174","9999","100","~6","~9","~72","100","是","無"],"~5/data-0008-131",[],[38],["~101"],[{"kind":"~21","name":"~72","rate":100}],"~46",174],[19,132,"~531",[20,null,"20","將棉花浸在氧化二鐵與酒精的混和液中，具有\n極佳的止血效果。(治出血)","~24","~12","0","100","~6","~0","~610","100","是","無"],"~5/data-0008-132",["~50"],[47],["PHAR","~50"],[{"kind":"~21","name":"~610","rate":100}],"~11",175],[19,133,"~369",[20,null,"60","刺激人體穴道，舒筋活血的一種中醫療法。\n針灸是針刺與艾灸的合稱。(治麻痺)","~24","~12","0","100","~6","~0","~611","100","是","無"],"~5/data-0008-133",["~50"],[52,59],["PHAR","~50"],[{"kind":"~21","name":"~611","rate":100}],"~11",176],[19,134,"萬金油",[20,null,"30","不同於西方的內服式提神劑，這種中式傳統的\n外塗油較不具副作用。(治震驚)","~24","~12","0","100","~6","~0","~315","100","是","無"],"~5/data-0008-134",["~50"],[],["PHAR","~50"],[{"kind":"~21","name":"~315","rate":100}],"~11",177],[19,135,"~371",[20,null,"120","即為中樞神經抑制劑，通常用來緩和焦慮、安定\n情緒用。(治混亂)","~24","~12","0","100","~6","~0","~316","100","是","無"],"~5/data-0008-135",["~50"],[10,56],["PHAR","~50"],[{"kind":"~21","name":"~316","rate":100}],"~11",178],[19,136,"~309",[20,null,"800","亦稱盤尼西林，抗生素的一種，可由黴菌中純化\n而得。特技是破壞細菌細胞壁的合成。(全治癒)","~24","~12","0","100","~6","~0","~72","100","是","無"],"~5/data-0008-136",["~50"],[17,33,61],["PHAR","~50"],[{"kind":"~21","name":"~72","rate":100}],"~11",179],[19,137,"~373",[20,null,"200","主要作用是維持正常表皮組織，並形成視網膜\n色素。缺乏時易得夜盲症與乾眼病。(加命中)","~24","~19","100","100","~6","~0","~135","100","是","無"],"~5/data-0008-137",["~50"],[21,25],["PHAR","~50"],[{"kind":"~21","name":"~135","rate":100}],"~11",180],[19,138,"~565",[20,null,"200","亦稱硫胺素，主要是作為輔酵素，促進許多重要\n的新陳代謝反應。缺乏時易得腳氣病。(加速度)","~24","~19","100","100","~6","~0","~70","100","是","無"],"~5/data-0008-138",["~50"],[57],["PHAR","~50"],[{"kind":"~21","name":"~70","rate":100}],"~11",181],[19,139,"~568",[20,null,"200","又稱抗壞血酸，能維持微血管的完整和助於正常\n牙齒與骨骼形成。缺乏時易得壞血病。(加防禦)","~24","~19","100","100","~6","~0","~80","100","是","無"],"~5/data-0008-139",["~50"],[26],["PHAR","~50"],[{"kind":"~21","name":"~80","rate":100}],"~11",182],[19,140,"~576",[20,null,"20","可一時激發出體能的飲品，長期使用頗傷身。\nα for OFFENSE. (加攻擊)","~24","~12","0","100","~6","~0","~81","100","是","無"],"~5/data-0008-140",[],[30],["7_11","~25","~62","~94","~79"],[{"kind":"~21","name":"~81","rate":100}],"~11",183],[19,141,"機能飲料β",[20,null,"20","可一時激發出體能的飲品，長期使用頗傷身。\nβ for DEFENSE. (加防禦)","~24","~12","0","100","~6","~0","~80","100","是","無"],"~5/data-0008-141",[],[],["7_11","~25","~62","~94","~79"],[{"kind":"~21","name":"~80","rate":100}],"~11",184],[19,142,"~374",[20,null,"20","可一時激發出體能的飲品，長期使用頗傷身。\nγ for SPEED. (加速度)","~24","~12","0","100","~6","~0","~70","100","是","無"],"~5/data-0008-142",[],[34,35],["7_11","~25","~62","~94","~79"],[{"kind":"~21","name":"~70","rate":100}],"~11",185],[19,143,"雞精",[20,null,"77","單價高、腥味重、效果見仁見智的滋養食品。\n主消費群多為學生，尤其是近大考時。(祝福)","~24","~12","50","100","~6","~0","~223","100","是","無"],"~5/data-0008-143",[],[],["7_11"],[{"kind":"~21","name":"~223","rate":100}],"~11",186],[19,144,"殺蟲劑",[20,null,"80","防治害蟲的藥劑。常用的有噴霧式、毒餌式、\n燃煙式等。","~24","~22","500","100","~2","~9","~44","50","是","無"],"~5/data-0008-144",[],[],["7_11"],[{"kind":"~21","name":"~44","rate":50}],"~16",187],[19,145,"三重水素融合彈",[20,null,"~612","成分不明；原理不詳；價格不低；威力極大的\n攻擊用道具，化學研專售。","~24","~22","~612","100","~2","~9","~30","100","是","無"],"~5/data-0008-145",[],[],["~75"],[{"kind":"~21","name":"~30","rate":100}],"~16",188],[19,146,"~557",[20,null,"500","含抗凝血劑的毒液彈。主成分是檸酸二鈉、\n檸檬酸、右旋糖、滅菌水的ACD溶液。","~24","~22","500","100","~2","~0","~28","50","是","無"],"~5/data-0008-146",[],[23],["~75","GAME"],[{"kind":"~21","name":"~28","rate":50}],"~4",189],[19,147,"麻醉彈",[20,null,"500","含嗎啡成分的麻醉彈。","~24","~22","500","100","~2","~0","~44","50","是","無"],"~5/data-0008-147",[],[],["~75","GAME"],[{"kind":"~21","name":"~44","rate":50}],"~4",190],[19,148,"~593",[20,null,"500","瞬間發出強光、強音，造成敵人震驚的壓制彈。\n對恐怖份子的SWAT部隊經常使用。","~24","~22","500","100","~2","~0","~37","50","是","無"],"~5/data-0008-148",[],[70],["~75","GAME"],[{"kind":"~21","name":"~37","rate":50}],"~4",191],[19,149,"~159",[20,null,"500","使敵人產生興奮、混亂現象的LSD彈。\nLSD即為幻覺劑，成分是麥角酸二乙基酉先胺。","~24","~22","500","100","~2","~0","~30","50","是","無"],"~5/data-0008-149",[],[24,29,50,67,68,69,73],["~75","GAME"],[{"kind":"~21","name":"~30","rate":50}],"~4",192],[16,150,"入學申請書",[15,null,"0","申請入學用。","無","無"],"~5/data-0008-150",["~301"],[],["~301"],[],87],[16,151,"磁氣項鍊",[15,null,"0","保健老師提供，據稱能治療不明頭痛。","無","無"],"~5/data-0008-151",["GOV1"],[],["GOV1"],[],87],[16,152,"鮪魚麵包",[15,null,"0","伴有鮪魚碎肉的沙拉麵包。\n校舍屋頂是個不錯的用餐地點。","無","無"],"~5/data-0008-152",["~25"],[],["~25"],[],87],[16,153,"命令狀",[15,null,"0","學生會長下令風紀委員調查高天翔與白芸雁，\n並帶至學生會處做偵訊的命令狀。","無","無"],"~5/data-0008-153",["~93","~97"],[],["~93","~97"],[],87],[16,154,"柯特的證件",[15,null,"0","柯特等人撤退時遺落的身份證件。\n....該不該還他呢？","無","無"],"~5/data-0008-154",["~34"],[],["~34"],[],87],[16,155,"蕙的手機",[15,null,"0","承諾當蕙的BODY_GUARD後，蕙用來召喚高天翔\n的專用攜帶電話。","無","無"],"~5/data-0008-155",["~18"],[],["~18"],[],87],[16,156,"播音室鑰匙",[15,null,"0","進入播音室必須之鑰匙。","無","無"],"~5/data-0008-156",["~18"],[],["~18"],[],87],[16,157,"萬能開鎖器",[15,null,"0","敏敏的傑作之一，可打開任何〝鑰匙鎖〞。","無","無"],"~5/data-0008-157",["GOV1"],[],["GOV1"],[],87],[16,158,"筆記型PC",[15,null,"0","與正治聯絡、尋求協助的重要道具。","無","無"],"~5/data-0008-158",["GOV1"],[],["GOV1"],[],87],[16,159,"筆記型PC改",[15,null,"0","加裝增幅器後的強化版筆記型PC。","無","無"],"~5/data-0008-159",["PILL"],[],["PILL"],[],87],[19,160,"蕙的新歌MD",[20,null,"0","錄有蕙最新單曲的試聽MD。\nMD的全名是—Recordable MiniDisc。","~82","~613","0","100","~6","~0","無","0","否","無"],"~5/data-0008-160",["~96"],[],["~96"],[],"~11",87],[16,161,"手電筒",[15,null,"0","探索黑暗區的必要道具。","無","無"],"~5/data-0008-161",["~121"],[],["~121"],[],87],[16,162,"異珍堂地址",[15,null,"0","購買電容器的必要道具。","無","無"],"~5/data-0008-162",["POW1"],[],["POW1"],[],87],[16,163,"電容器",[15,null,"0","恢復地下鐵電力的必要道具。","無","無"],"~5/data-0008-163",["~48"],[],["~48"],[],87],[19,164,"空白MO",[20,null,"0","即大容量磁片。\n有〝需要〞時，備份檔案頗方便。","~82","~613","0","100","~6","~0","無","0","否","無"],"~5/data-0008-164",["~35"],[],["~35"],[],"~11",87],[16,165,"解毒音樂MD",[15,null,"0","用蕙的新歌MD錄製而成。","無","無"],"~5/data-0008-165",["~131"],[],["~131"],[],87],[16,166,"備用卡片鎖",[15,null,"0","攻略研究基地Ｃ區的必要道具。","無","無"],"~5/data-0008-166",["SPI6"],[],["SPI6"],[],87],[16,167,"證據MO",[15,null,"0","利用空白MO作成，教務主任進行陰謀實驗的證據\n。","無","無"],"~5/data-0008-167",["~130"],[],["~130"],[],87],[16,168,"解毒音樂CD",[15,null,"0","利用解毒音樂MD轉錄而成。","無","無"],"~5/data-0008-168",["~18"],[],["~18"],[],87],[16,169,"莫名其妙結晶體",[15,null,"0","混和硫磺粉、水銀、胡椒鹽後隔水加熱生成的\n不明十面結晶體。","無","無"],"~5/data-0008-169",["~75"],[],["~75"],[],193],[16,170,"妖精之淚",[15,null,"0","毆打某扮成妖精的演劇社員後獲得，用途不明。","無","無"],"~5/data-0008-170",["~108"],[],["~108"],[],193],[16,171,"日見草",[15,null,"0","為柳葉菜科日見草屬。\n園藝社長贈與，用途不明。","無","無"],"~5/data-0008-171",["~149"],[],["~149"],[],193],[16,172,"十顆骰子",[15,null,"0","透過某棋藝社員獲得，用途不明。","無","無"],"~5/data-0008-172",["~148"],[],["~148"],[],193],[16,173,"Beam_Saber(t)",[15,null,"2200","仿某著名機器人動畫中登場的格鬥用光線武器\n製成之1:10玩具。","無","無"],"~5/data-0008-173",["~151"],[],["~151"],[],193],[16,174,"壞掉的小提琴",[15,null,"0","現代弦樂器中最重要的高音樂器。\n與高天翔無緣的東西。","無","無"],"~5/data-0008-174",["~161"],[],["~161"],[],193],[16,175,"毆打老闆的機會",[15,null,"0","....別鬧了。","無","無"],"~5/data-0008-175",[],[],["~48"],[],193],[16,176,"ＰＳ２",[15,null,"0","好評予約中。\n售價未定。","無","無"],"~5/data-0008-176",[],[],["~48"],[],193],[16,177,"觀用少女",[15,null,"0","少女的眼睛一直閉著....","無","無"],"~5/data-0008-177",[],[],["~48"],[],193]],"skills":[[22,0,"無想流亂舞",[21,null,"~40","230","100","~2","~0","~30","10","25","~1","屬性:亂舞 威力:230 消耗TP:25 單體\n無想亂鬥流基礎的亂舞技"],"~13","~4",194],[22,1,"初步醫療",[21,null,"~19","150","100","~6","~0","無","0","25","可","屬性:醫療 威力:150 消耗TP:25 單體\n最初級的醫療，有點醫學常識的人都會使用"],"~13","~11",195],[22,2,"十字斬",[23,null,"~38","130","90","~2","~0","~28","30","20","~1"],"~3","~4",196],[22,3,"太陽水晶光球",[21,null,"~22","300","100","~2","~9","~44","10","50","~1","屬性:能量 威力:300 消耗TP:50 集體\n麻宮亞典娜的漂亮大絕招"],"~58","~16",197],[22,4,"蒼蠅八稚女",[21,null,"~38","150","80","~2","~0","~28","10","85","~1","只對蒼蠅有效"],"~58","~4",198],[22,5,"龍虎老母",[21,null,"~38","150","80","~2","~0","~28","10","85","~1","需要老母來加油才行"],"~58","~4",199],[22,6,"潛發勁",[23,null,"~22","130","100","~2","~9","~105","50","150","~1"],"~3","~16",200],[22,7,"緊急醫療",[21,null,"~19","250","100","~6","~0","無","0","35","可","屬性:醫療 威力:250 消耗TP:35 單體\n快速的醫療術，可對傷者作有效的醫療"],"~614","~11",201],[22,8,"瞬犬殺",[23,null,"~40","170","200","~2","~0","~30","10","50","~1"],"~3","~4",202],[22,9,"地雷震",[23,null,"~7","150","80","~2","~9","~44","20","150","~1"],"~3","~16",203],[22,10,"旋風拳",[23,null,"~38","250","100","~2","~0","無","0","30","~1"],"~58","~4",204],[22,11,"麻雀亂舞",[23,null,"~40","200","100","~2","~0","無","0","80","~1"],"~3","~4",205],[22,12,"黑洞大壓殺",[23,null,"~40","180","100","~2","~0","~44","30","40","~1"],"~3","~4",206],[22,13,"蜂蜜果菜汁",[23,null,"~40","100","100","~2","~9","~30","50","120","~1"],"~3","~16",207],[22,14,"~81",[23,null,"~12","250","100","~6","~9","~81","100","30","~1"],"~58","~46",208],[22,15,"~80",[23,null,"~12","250","100","~6","~9","~80","100","30","~1"],"~58","~46",209],[22,16,"~135",[23,null,"~12","250","100","~6","~9","~135","100","30","~1"],"~58","~46",210],[22,17,"~70",[23,null,"~12","250","100","~6","~9","~70","100","30","~1"],"~58","~46",211],[22,18,"~100",[23,null,"~12","250","100","~6","~9","~100","100","30","~1"],"~58","~46",212],[22,19,"鳳凰腳",[23,null,"~40","120","80","~2","~9","~30","30","100","~1"],"~3","~16",213],[22,20,"聖冰結",[23,null,"~22","150","100","~2","~0","~44","20","50","~1"],"~3","~4",214],[22,21,"葡萄燃燒時",[23,null,"~7","130","100","~2","~9","無","0","30","~1"],"~3","~16",215],[22,22,"神擊",[23,null,"~7","120","100","~2","~9","無","10","70","~1"],"~3","~16",216],[22,23,"焰流衝擊波",[23,null,"~57","130","100","~2","~9","無","0","30","~1"],"~3","~16",217],[22,24,"天罰",[23,null,"~22","120","80","~2","~9","無","0","120","~1"],"~3","~16",218],[22,25,"螳螂戲蟬",[23,null,"~7","120","80","~2","~9","無","0","120","~1"],"~3","~16",219],[22,26,"流氓拳",[23,null,"~40","150","100","~2","~0","~30","5","30","~1"],"~3","~4",220],[22,27,"連拐擊",[23,null,"~57","130","100","~2","~0","~30","50","35","~1"],"~3","~4",221],[22,28,"音波拐",[23,null,"~38","120","70","~2","~9","~28","40","100","~1"],"~3","~16",222],[22,29,"快樂元宵節",[23,null,"~40","130","120","~2","~9","無","0","30","~1"],"~3","~16",223],[22,30,"猛毒飛沫",[23,null,"~22","130","60","~2","~9","~28","40","30","~1"],"~3","~16",224],[22,31,"愛的擁抱",[23,null,"~173","200","70","~2","~0","~37","10","60","~1"],"~3","~4",225],[22,32,"人間有愛",[23,null,"~12","110","50","~2","~9","~175","50","70","~1"],"~3","~16",226],[22,33,"老爸亂舞",[23,null,"~40","200","100","~2","~0","~30","10","30","~1"],"~3","~4",227],[22,34,"管家阿福",[21,null,"~57","160","150","~2","~9","無","0","60","~1","屬性:突進 威力:160 消耗TP:60 集體\n召喚!_阿福來嘍!"],"~13","~16",228],[22,35,"細雪",[23,null,"~38","180","100","~2","~0","~175","20","50","~1"],"~3","~4",229],[22,36,"雅典娜一級棒",[23,null,"~12","182","99","~2","~9","~175","13","150","~1"],"~3","~16",230],[22,37,"千烈腳",[21,null,"~40","350","100","~2","~0","~30","10","60","~1","屬性:亂舞 威力:350 消耗TP:60 單體\n百烈腳的加強版"],"~13","~4",231],[22,38,"百烈腳",[21,null,"~40","220","100","~2","~0","無","0","45","~1","屬性:亂舞 威力:220 消耗TP:45 單體\n泰國拳的基本腳技"],"~13","~4",232],[22,39,"旋風上勾拳",[21,null,"~38","220","100","~2","~0","無","0","45","~1","屬性:斬擊 威力:220 消耗TP:45 單體\n泰國拳的基本拳技"],"~13","~4",233],[22,40,"螺旋上勾拳",[21,null,"~38","350","100","~2","~0","無","0","70","~1","屬性:斬擊 威力:350 消耗TP:70 單體\n旋風上勾拳的加強版"],"~13","~4",234],[22,41,"究極必殺",[23,null,"~57","140","500","~2","~0","~105","100","50","~1"],"~3","~4",235],[22,42,"老虎踢",[21,null,"~57","220","100","~2","~0","無","0","45","~1","屬性:突進 威力:220 消耗TP:45 單體\n泰國拳的腳技"],"~13","~4",236],[22,43,"威力老虎踢",[21,null,"~57","320","100","~2","~0","無","0","70","~1","屬性:亂舞 威力:320 消耗TP:70 單體\n老虎踢的加強版"],"~13","~4",237],[22,44,"火焰挑戰者",[23,null,"~22","130","100","~2","~9","無","0","130","~1"],"~3","~16",238],[22,45,"軍事醫療",[21,null,"~19","140","100","~6","~0","無","0","40","可","屬性:醫療 威力:140 消耗TP:40 單體\n一般的軍事醫療"],"~13","~11",239],[22,46,"高級軍事醫療",[21,null,"~19","200","100","~6","~0","~72","100","60","可","屬性:醫療 威力:200 消耗TP:60 單體\n高級的軍事醫療,可醫治任何狀況"],"~13","~11",240],[22,47,"蛇鞭",[21,null,"~7","180","100","~2","~0","~37","40","30","~1","屬性:打擊 威力:180 消耗TP:30 單體\n揮鞭如蛇一般纏住對手"],"~13","~4",241],[22,48,"雙頭蛇鞭",[21,null,"~7","250","90","~2","~9","~37","40","60","~1","屬性:打擊 威力:250 消耗TP:60 集體\n同時對複數的對手揮出蛇鞭"],"~13","~16",242],[22,49,"音速鞭",[21,null,"~38","180","130","~2","~0","~28","40","30","~1","屬性:斬擊 威力:180 消耗TP:30 單體\n快速揮動鞭子,使對手彷如刀割一般"],"~13","~4",243],[22,50,"光速鞭",[21,null,"~38","250","90","~2","~9","~28","40","60","~1","屬性:斬擊 威力:250 消耗TP:60 集體\n音速鞭的加強版"],"~13","~16",244],[22,51,"百裂鞭",[21,null,"~40","180","130","~2","~0","~30","40","30","~1","屬性:亂舞 威力:180 消耗TP:30 單體\n隨意亂揮鞭子,讓對手無法抵檔"],"~13","~4",245],[22,52,"挑釁",[21,null,"~12","0","50","~2","~9","~105","100","50","~1","屬性:輔助(降防禦) 消耗TP:50 集體\n對敵人挑釁,讓對方忘記防禦"],"~13","~16",246],[22,53,"飛吻",[21,null,"~12","0","50","~2","~9","~314","100","50","~1","屬性:輔助(降精神) 消耗TP:50 集體\n愛的飛吻!!!精神力下降!!!"],"~13","~16",247],[22,54,"鼓勵",[21,null,"~12","0","100","~6","~9","~70","100","50","~1","屬性:輔助(加速度) 消耗TP:50 集體\n愛的鼓勵!!!_加油!加油!加油!"],"~13","~46",248],[22,55,"微笑",[21,null,"~12","0","100","~6","~9","~135","100","50","~1","屬性:輔助(加命中率) 消耗TP:50 集體\n喔~~喔~~喔~~"],"~13","~46",249],[22,56,"奧義-能量釋放波",[23,null,"~22","140","50","~2","~9","無","0","100","~1"],"~3","~16",250],[22,57,"百光斬",[23,null,"~38","100","100","~2","~0","~28","100","60","~1"],"~3","~4",251],[22,58,"衝爆破碎擊",[23,null,"~57","100","100","~2","~0","~44","100","70","~1"],"~3","~4",252],[22,59,"分身百光斬",[23,null,"~38","120","100","~2","~0","~317","100","80","~1"],"~3","~4",253],[22,60,"手榴彈",[21,null,"~7","200","100","~2","~9","無","0","70","~1","屬性:打擊 威力:200 消耗TP:70 集體\n用手榴彈攻擊對方"],"~13","~16",254],[22,61,"高笑",[21,null,"~12","0","50","~2","~9","~175","100","35","~1","屬性:輔助(降攻擊力) 消耗TP:35 集體\n發出令人受不了的笑聲,降低攻擊力"],"~13","~16",255],[22,62,"野戰砲",[21,null,"~7","400","100","~2","~9","無","0","140","~1","屬性:打擊 威力:400 消耗TP:140 集體\n比迫擊砲威力還大的武器"],"~13","~16",256],[22,63,"幻影鞭",[21,null,"~40","250","90","~2","~9","~30","40","60","~1","屬性:亂舞 威力:250 消耗TP:60 集體\n百裂鞭的高級技巧"],"~13","~16",257],[22,64,"迫擊砲",[21,null,"~7","300","100","~2","~9","無","0","100","~1","屬性:打擊 威力:300 消耗TP:100 集體\n比比手榴彈砲威力還大的武器"],"~13","~16",258],[22,65,"Out",[23,null,"~40","130","500","~2","~0","~30","100","80","~1"],"~3","~4",259],[22,66,"VirusTornado",[23,null,"~22","130","500","~2","~0","~105","100","100","~1"],"~3","~4",260],[22,67,"蠍斯底里",[23,null,"~22","140","60","~2","~9","~105","50","55","~1"],"~3","~16",261],[22,68,"Judgement",[21,null,"~22","450","120","~2","~9","無","0","80","~1","屬性:能量 威力:450 消耗TP:80 集體\n召喚雷的風暴,宛如神的審判一般"],"~13","~16",262],[22,69,"Thunder",[21,null,"~22","250","90","~2","~9","無","1","50","~1","屬性:能量 威力:250 消耗TP:50 集體\n落雷的魔法,閃電的魔法的加強版"],"~13","~16",263],[22,70,"Lighting",[21,null,"~22","150","90","~2","~9","無","0","30","~1","屬性:能量 威力:150 消耗TP:30 集體\n閃電的魔法,一次可攻擊所有的人"],"~13","~16",264],[22,71,"BlackWorld",[23,null,"~7","150","500","~2","~0","無","0","50","~1"],"~3","~4",265],[22,72,"VaccumBlade",[21,null,"~38","170","100","~2","~0","無","0","15","~1","屬性:斬擊 威力:170 消耗TP:15 單體\n風的咒文,發出真空刃斬切對手"],"~13","~4",266],[22,73,"ShockWave",[21,null,"~22","300","120","~2","~9","無","0","55","~1","屬性:打擊 威力:300 消耗TP:55 集體\n對所有敵人發出衝擊波的咒文"],"~13","~16",267],[22,74,"ImpactWave",[21,null,"~7","170","120","~2","~0","無","0","15","~1","屬性:打擊 威力:170 消耗TP:15 單體\n從手中發出衝擊波攻擊敵人的咒文"],"~13","~4",268],[22,75,"AirSlash",[21,null,"~38","300","130","~2","~9","無","0","55","~1","屬性:斬擊 威力:300 消耗TP:55 集體\n對全部的對手發出真空刃斬的魔法"],"~13","~16",269],[22,76,"What",[23,null,"~57","130","500","~2","~0","~314","100","120","~1"],"~3","~4",270],[22,77,"加油!",[21,null,"~12","0","100","~6","~0","~81","10","18","~1","屬性:輔助(加攻擊力) 消耗TP:18 單體\n年輕女孩的加油聲,總是能讓人充滿幹勁"],"~13","~11",271],[22,78,"好棒!",[21,null,"~12","0","100","~6","~0","~100","10","18","~1","屬性:輔助(加精神力) 消耗TP:18 單體\n年輕女孩的鼓勵,總是能讓人精神一振"],"~13","~11",272],[22,79,"覺醒",[21,null,"~19","50","100","~117","~0","~615","100","30","~1","屬性:輔助(加攻擊,精神力)_消耗TP:30_本身\n激發武神流潛在的能力!"],"~13","~118",273],[22,80,"冥想",[21,null,"~19","300","100","~117","~0","~72","50","40","~1","屬性:醫療(50%_治癒)_威力:300_消耗TP:40 本身\n武神流的潛在能力,可快速恢復自己的體力"],"~13","~118",274],[22,81,"奧義-日輪斬",[21,null,"~38","250","100","~2","~0","無","0","40","~1","屬性:斬擊 威力:250 消耗TP:40  單體\n武神流奧義,揮動武器如日輪一般斬切敵人"],"~13","~4",275],[22,82,"奧義-大日輪斬",[21,null,"~38","350","100","~2","~0","無","10","60","~1","屬性:斬擊 威力:350 消耗TP:60  單體\n武神流奧義,日輪斬的加強版"],"~13","~4",276],[22,83,"奧義-超日輪斬",[21,null,"~22","500","100","~2","~0","無","0","90","~1","屬性:斬擊 威力:500 消耗TP:90  單體\n武神流奧義,大日輪斬的加強版"],"~13","~4",277],[22,84,"FireBall",[21,null,"~22","170","120","~2","~0","無","10","15","~1","屬性:能量 威力:170 消耗TP:15 單體\n火球的咒文,是火炎魔法中的基礎"],"~13","~4",278],[22,85,"FlameStrike",[21,null,"~22","300","120","~2","~0","無","0","22","~1","屬性:能量 威力:300 消耗TP:22 單體\n火柱的咒文,是火球的進化型"],"~13","~4",279],[22,86,"Explosion",[21,null,"~22","500","120","~2","~0","無","0","40","~1","屬性:能量 威力:500 消耗TP:40 單體\n爆裂的咒文,火炎魔法的最高等級"],"~13","~4",280],[22,87,"BloodInhaust",[21,null,"~173","150","100","~2","~0","~28","10","25","~1","屬性:ＨＰ吸收 威力:150 消耗TP:25 單體\n吸收對方的生命能量成為自己的"],"~13","~4",281],[22,88,"SoulInhaust",[21,null,"~609","150","100","~2","~0","無","0","10","~1","屬性:ＴＰ吸收 威力:150 消耗TP:10 單體\n吸收對方的靈魂能量成為自己的"],"~13","~4",282],[22,89,"Flash",[21,null,"~12","0","80","~2","~9","~176","100","20","~1","屬性:輔助 消耗TP:20 集體\n閃光的魔法,奪取對手的視力(降命中率)"],"~13","~16",283],[22,90,"集體狀況回復",[21,null,"~12","0","100","~6","~9","~72","100","50","~1","屬性:輔助 消耗TP:50 集體\n醫學院的不傳密技,可恢復所有人的不良狀況"],"~13","~46",284],[22,91,"狂暴1",[21,null,"~38","200","120","~2","~0","~28","40","60","~1","無"],"~3","~4",285],[22,92,"無想流快速拳",[21,null,"~7","220","100","~2","~0","無","0","20","~1","屬性:打擊 威力:220 消耗TP:20 單體\n無想流的基礎武技,以快速揮動拳頭的打擊敵人"],"~13","~4",286],[22,93,"Barrier",[21,null,"~12","0","100","~6","~9","~80","100","50","~1","屬性:輔助(加防禦力) 消耗TP:50 集體\n產生神聖的防壁,可減輕敵人的攻擊"],"~13","~46",287],[22,94,"Bless",[21,null,"~19","30","100","~6","~9","~223","100","50","~1","屬性:輔助(祝福) 消耗TP:50 集體\n對同伴施以神的祝福,可在戰鬥中持續回復"],"~13","~46",288],[22,95,"Curse",[21,null,"~22","80","50","~2","~9","降攻防","100","50","~1","屬性:能量 威力:80 消耗TP:50 集體\n對敵人下詛咒,已降低攻擊與防禦力"],"~13","~16",289],[22,96,"日輪斬",[23,null,"~38","100","500","~2","~0","~28","100","30","~1"],"~3","~4",290],[22,97,"大日輪斬",[23,null,"~38","150","500","~2","~0","無","0","30","~1"],"~3","~4",291],[22,98,"戰車砲",[21,null,"~7","500","120","~2","~9","無","0","180","~1","屬性:打擊 威力:500 消耗TP:180 集體\n比野戰砲威力還大的武器"],"~13","~16",292],[22,99,"魔神擊",[23,null,"~7","100","500","~2","~0","~37","100","30","~1"],"~3","~4",293],[22,100,"旋風衝",[23,null,"~57","130","500","~2","~0","無","0","30","~1"],"~3","~4",294],[22,101,"奧義-氣合彈",[21,null,"~22","230","130","~2","~0","無","0","45","~1","屬性:能量 威力:230 消耗TP:45 單體\n武神流奧義,把氣集中在雙手之間一瞬間發出"],"~13","~4",295],[22,102,"奧義-真氣合彈",[21,null,"~22","350","150","~2","~0","無","0","75","~1","屬性:能量 威力:350 消耗TP:75 單體\n武神流奧義,氣合彈的加強版"],"~13","~4",296],[22,103,"奧義-絕氣合彈",[21,null,"~22","650","150","~2","~9","無","0","100","~1","屬性:能量 威力:650 消耗TP:100 單體\n武神流奧義,真氣合彈的加強版"],"~13","~16",297],[22,104,"靠妖",[21,null,"~22","200","100","~2","~0","~105","20","10","~1","打到人很爽，被打到很不爽的有趣招式"],"~58","~4",298],[22,105,"武神流-明王爆",[23,null,"~22","140","300","~2","~9","~30","20","100","~1"],"~3","~16",299],[22,106,"武神流-戰神鎚",[23,null,"~57","150","300","~2","~0","~44","20","60","~1"],"~3","~4",300],[22,107,"老虎龍捲風",[23,null,"~40","200","100","~2","~0","無","0","40","~1"],"~3","~4",301],[22,108,"高速必殺",[23,null,"~57","180","120","~2","~0","無","0","15","~1"],"~3","~4",302],[22,109,"爆炎殺",[23,null,"~7","120","100","~2","~0","無","0","30","~1"],"~3","~4",303],[22,110,"全速攻擊",[23,null,"~12","0","100","~6","~0","~70","100","20","~1"],"~3","~11",304],[22,111,"力量上升",[23,null,"~12","0","100","~6","~0","~81","100","40","~1"],"~3","~11",305],[22,112,"集中精神",[23,null,"~12","0","100","~6","~0","~100","100","20","~1"],"~3","~11",306],[22,113,"命中提高",[23,null,"~12","250","100","~6","~0","~135","100","20","~1"],"~3","~11",307],[22,114,"衝擊光",[23,null,"~22","120","100","~2","~0","~176","70","25","~1"],"~3","~4",308],[22,115,"極閃光",[23,null,"~22","150","80","~2","~0","~176","50","40","~1"],"~3","~4",309],[22,116,"能爆光",[23,null,"~22","200","80","~2","~0","無","0","55","~1"],"~3","~4",310],[22,117,"抓狂",[23,null,"~40","200","100","~2","~0","~30","10","50","~1"],"~3","~4",311],[22,118,"飆肚皮",[23,null,"~7","180","100","~2","~0","無","0","20","~1"],"~3","~4",312],[22,119,"重點攻擊",[23,null,"~7","180","80","~2","~0","無","0","45","~1"],"~3","~4",313],[22,120,"連環屁",[23,null,"~22","110","70","~2","~0","~176","50","40","~1"],"~3","~4",314],[22,121,"狂暴2",[23,null,"~40","200","100","~2","~0","無","0","30","~1"],"~3","~4",315],[22,122,"訃雲咒",[23,null,"~7","100","100","~2","~0","~30","70","45","~1"],"~3","~4",316],[22,123,"聖光現祥",[23,null,"~19","100","100","~6","~0","~223","100","60","~1"],"~3","~11",317],[22,124,"聖光集神",[23,null,"~12","0","100","~6","~0","~100","100","50","~1"],"~3","~11",318],[22,125,"聖光擊落",[23,null,"~22","140","100","~2","~0","無","0","35","~1"],"~3","~4",319],[22,126,"聖光回復",[23,null,"~19","200","100","~6","~9","無","0","80","可"],"~3","~46",320],[22,127,"聖光壁",[23,null,"~12","0","100","~6","~0","~80","100","45","~1"],"~3","~11",321],[22,128,"吸血榨",[23,null,"~173","200","100","~2","~0","~28","10","50","~1"],"~3","~4",322],[22,129,"渦輪葉殺",[23,null,"~7","200","100","~2","~0","~30","30","40","~1"],"~3","~4",323],[22,130,"氣爆攻擊",[23,null,"~7","150","100","~2","~0","~37","70","60","~1"],"~3","~4",324],[22,131,"武神流-血引絲",[23,null,"~173","120","300","~2","~9","~28","20","100","~1"],"~3","~16",325],[22,132,"武神流-黑漩渦",[23,null,"~38","130","500","~2","~9","~37","50","100","~1"],"~3","~16",326],[22,133,"DANGER1",[23,null,"~12","250","50","~2","~9","~176","100","30","~1"],"~3","~16",327],[22,134,"DANGER2",[23,null,"~12","250","50","~2","~9","~175","100","30","~1"],"~3","~16",328],[22,135,"DANGER3",[23,null,"~12","250","50","~2","~9","~105","100","30","~1"],"~3","~16",329],[22,136,"回復活力",[23,null,"~19","150","100","~6","~0","無","0","20","可"],"~3","~11",330],[22,137,"加油!加油!加油!",[23,null,"~12","250","100","~6","~9","~100","100","25","~1"],"~3","~46",331],[22,138,"愛的一擊",[23,null,"~7","200","100","~2","~0","無","0","30","~1"],"~3","~4",332],[22,139,"圓月斬",[23,null,"~38","100","100","~2","~0","~44","30","50","~1"],"~3","~4",333],[22,140,"會心一擊",[23,null,"~7","150","100","~2","~0","無","0","70","~1"],"~3","~4",334],[22,141,"體力回復",[23,null,"~19","200","100","~6","~0","無","0","30","可"],"~3","~11",335],[22,142,"命中提升",[23,null,"~12","0","100","~6","~0","~135","100","15","~1"],"~3","~11",336],[22,143,"精神提高",[23,null,"~12","0","100","~6","~0","~100","100","15","~1"],"~3","~11",337],[22,144,"攻擊提高",[23,null,"~12","0","100","~6","~0","~81","100","40","~1"],"~3","~11",338],[22,145,"身體撞擊",[23,null,"~57","200","100","~2","~0","無","0","50","~1"],"~3","~4",339],[22,146,"馬力全開",[23,null,"~7","180","100","~2","~0","無","0","50","~1"],"~3","~4",340],[22,147,"鬼上身(降攻擊力)",[23,null,"~12","0","50","~2","~9","~175","50","60","~1"],"~3","~16",341],[22,148,"鬼上身(降防御力)",[23,null,"~12","0","50","~2","~9","~105","50","60","~1"],"~3","~16",342],[22,149,"芭蕾式颱風延髓斬",[23,null,"~40","150","100","~2","~0","無","0","30","~1"],"~3","~4",343],[22,150,"魔光衝",[23,null,"~7","140","100","~2","~9","無","0","1","~1"],"~3","~16",344],[22,151,"吸血攻擊",[23,null,"~173","130","80","~2","~0","~28","30","1","~1"],"~3","~4",345],[22,152,"體力上升",[23,null,"~19","200","100","~6","~0","無","0","50","可"],"~58","~11",346],[22,153,"高轉速攻擊",[23,null,"~38","170","100","~2","~0","~28","10","70","~1"],"~3","~4",347],[22,154,"茄落(降命中率)",[23,null,"~7","100","100","~2","~0","~176","100","30","~1"],"~3","~4",348],[22,155,"茄落(降精神力)",[23,null,"~7","100","100","~2","~0","~314","100","30","~1"],"~3","~4",349],[22,156,"茄落(降速度)",[23,null,"~7","100","100","~2","~0","~317","100","30","~1"],"~3","~4",350],[22,157,"茄落(降防禦力)",[23,null,"~7","100","100","~2","~0","~105","100","30","~1"],"~3","~4",351],[22,158,"茄落(降攻擊力)",[23,null,"~7","100","100","~2","~0","~175","100","30","~1"],"~3","~4",352],[22,159,"閉月羞花擊",[23,null,"~173","333","100","~2","~9","無","10","30","~1"],"~58","~16",353],[22,160,"書報夾攻擊1",[23,null,"~7","120","100","~2","~0","無","0","30","~1"],"~3","~4",354],[22,161,"書報夾攻擊2",[23,null,"~7","180","70","~2","~0","無","0","80","~1"],"~3","~4",355],[22,162,"速度速升",[23,null,"~12","0","100","~6","~0","~70","100","15","~1"],"~3","~11",356],[22,163,"速度速降",[23,null,"~12","0","70","~2","~0","~317","100","15","~1"],"~3","~4",357],[22,164,"爆裂咬",[23,null,"~40","200","100","~2","~0","~37","10","60","~1"],"~3","~4",358],[22,165,"強化攻擊",[23,null,"~12","250","100","~6","~9","~81","100","30","~1"],"~58","~46",359],[22,166,"強化防禦",[23,null,"~12","0","100","~6","~9","~80","10","30","~1"],"~58","~46",360],[22,167,"強化命中",[23,null,"~12","0","100","~6","~9","~135","100","30","~1"],"~58","~46",361],[22,168,"強化速度",[21,null,"~12","250","100","~6","~9","~70","100","30","~1","~616"],"~58","~46",362],[22,169,"強化精神",[23,null,"~12","250","100","~6","~9","~100","100","30","~1"],"~58","~46",363],[22,170,"~222",[21,null,"~12","0","500","~312","~0","~222","100","5","~1","屬性:輔助 消耗TP:5 ____________單體\n無想亂鬥流奧義,從對方的舉止之中看出弱點"],"~13","~375",364],[22,171,"狀況回復",[21,null,"~12","0","100","~6","~0","~72","100","20","~1","屬性:輔助 消耗TP:20 單體\n簡單的醫學常識,可恢復一個人不良狀況"],"~13","~11",365],[22,172,"集體初步醫療",[21,null,"~19","150","100","~6","~9","無","0","45","可","屬性:醫療 威力:150 消耗TP:45 集體\n入門的醫學，可以同時恢復許多人的體力"],"~614","~46",366],[22,173,"無想流白鷺亂舞",[21,null,"~40","350","100","~2","~0","~30","10","40","~1","屬性:亂舞 威力:350 消耗TP:40 單體\n無想流亂舞的加強版"],"~13","~4",367],[22,174,"特殊醫療",[21,null,"~19","500","100","~6","~0","~72","100","60","可","屬性:醫療 威力:500 消耗TP:60 單體\n最高級的醫療，可醫治任何狀況"],"~13","~11",368],[22,175,"集體緊急醫療",[21,null,"~19","250","100","~6","~9","無","0","70","可","屬性:醫療 威力:250 消耗TP:70 集體\n高級的醫學，可以同時恢復許多人的體力"],"~13","~46",369],[22,176,"集體特殊醫療",[21,null,"~19","500","100","~6","~9","~72","100","100","可","屬性:醫療 威力:500 消耗TP:100 集體\n最高級的集體醫療，可醫治任何狀況"],"~13","~46",370],[22,177,"無想流鳳凰亂舞",[21,null,"~40","400","100","~2","~0","~30","10","60","~1","屬性:亂舞 威力:400 消耗TP:60 單體\n無想流白鷺亂舞的加強版"],"~13","~4",371],[22,178,"無想流天龍亂舞",[21,null,"~40","700","100","~2","~0","~30","10","80","~1","屬性:亂舞 威力:700 消耗TP:80 單體\n無想流最強的亂舞技"],"~13","~4",372],[22,179,"無想流流星拳",[21,null,"~7","300","100","~2","~0","~37","10","45","~1","屬性:打擊 威力:300 消耗TP:45 單體\n無想流快速拳的加強版"],"~13","~4",373],[22,180,"無想流慧星拳",[21,null,"~7","500","100","~2","~0","無","0","60","~1","屬性:打擊 威力:500 消耗TP:60 單體\n無想流流星拳的加強版"],"~13","~4",374],[22,181,"精神統一",[21,null,"~19","80","100","~117","~0","~615","100","30","~1","屬性:輔助 消耗TP:30 單體\n統一精神,增加攻擊力及精神力"],"~13","~118",375],[22,182,"強化彈藥",[23,null,"~12","0","100","~6","~0","~81","100","20","~1"],"~3","~11",376],[22,183,"冷凍彈",[23,null,"~7","120","100","~2","~0","無","0","10","~1"],"~3","~4",377],[22,184,"自我回復",[23,null,"~19","200","100","~117","~0","無","0","30","可"],"~3","~118",378],[22,185,"霧氣防禦",[23,null,"~12","0","100","~117","~0","~80","10","30","~1"],"~3","~118",379],[22,186,"霧氣攻擊",[23,null,"~12","0","100","~117","~0","~81","100","30","~1"],"~3","~118",380],[22,187,"霧氣速度",[23,null,"~12","0","100","~117","~9","~70","100","30","~1"],"~3","~118",381],[22,188,"定時炸彈",[23,null,"~22","150","300","~2","~9","~28","10","50","~1"],"~3","~16",382],[22,189,"自我回復2",[23,null,"~19","200","100","~117","~0","無","0","30","可"],"~3","~118",383],[22,190,"霧氣防禦2",[23,null,"~12","333","100","~117","~0","~80","10","30","~1"],"~3","~118",384],[22,191,"霧氣攻擊2",[23,null,"~12","0","100","~117","~0","~81","100","30","~1"],"~3","~118",385],[22,192,"霧氣速度2",[21,null,"~12","0","100","~117","~9","~70","100","30","~1","~616"],"~3","~118",386],[22,193,"裙底的賤狗",[23,null,"~40","180","100","~2","~0","無","0","30","~1"],"~3","~4",387],[22,194,"生命之歌",[23,null,"~22","80","100","~2","~9","~105","70","60","~1"],"~3","~16",388],[22,195,"愛之歌",[23,null,"~22","80","100","~2","~9","~176","70","60","~1"],"~3","~16",389],[22,196,"無想煉獄破",[21,null,"~22","1000","500","~2","~9","無","0","200","~1","屬性:能量 威力:1000 消耗TP:200 集體\n小心硬碟....不予置評..."],"~13","~16",390],[22,197,"親衛隊",[21,null,"~57","280","200","~2","~9","無","0","70","~1","屬性:突進 威力:280 消耗TP:70 集體\n召喚!_親衛隊參上!!!"],"~13","~16",391],[22,198,"白氏坦克",[21,null,"~57","400","250","~2","~9","無","0","140","~1","屬性:突進 威力:400 消耗TP:140 集體\n召喚!_最強坦克參上!!!"],"~13","~16",392],[22,199,"誘惑",[21,null,"~12","0","50","~2","~9","~317","100","35","~1","屬性:輔助(降速度) 消耗TP:35 集體\n愛的誘惑...呼!呼!呼!"],"~13","~16",393]],"detailBundle":true,"layoutIds":["7_11","AIR1","~119","~252","~120","~385","~226","~160","~52","~121","~227","~329","~51","~147","~139","~85","~180","~86","BEAK","~87","~228","~122","~388","~253","~59","~107","~60","~47","~330","BOOK","~161","~229","~123","~101","~124","~148","~149","~150","~151","~230","~108","~125","~88","~331","~162","~254","~255","~256","~152","~126","~74","~332","~257","~75","~53","~333","~258","~181","~127","~259","~260","~261","~140","~68","~61","~34","~48","~163","~391","~392","~231","~393","~394","~182","~128","~396","~397","~93","GAME","GOV1","~398","~164","GOV2","~262","GOV3","~153","GOV4","GOV5","GOV6","GOV7","GOV8","GOV9","GYM1","~76","~334","~54","GYM2","GYM3","GYM4","GYM5","GYM6","GYM7","GYM8","GYM9","~25","~154","~263","~335","~183","~184","~264","~336","~185","~232","~165","~265","~266","~267","~268","~62","~186","~142","~233","~129","~269","~270","LIB1","~337","LIB2","LIB3","~338","~339","~271","~340","~272","~341","~273","~342","~143","~109","~166","~110","~274","~187","~401","~402","~275","~343","~111","~276","~234","~235","~236","~278","~188","~167","~168","~169","~280","~189","~190","~281","~237","~282","~191","~238","~239","~283","~94","~411","~412","MOU1","~95","~77","~345","~413","~78","~39","~49","~42","~284","~192","~144","~240","~241","~414","~96","~285","PHAR","PILL","~193","POW1","~346","~194","~195","~347","~286","~348","~418","~287","~196","~156","~197","~288","~198","~289","~290","~199","~244","SCH5","~18","~29","~26","~23","~33","~45","~291","~293","~102","~294","~63","~55","SPI1","~35","~130","~131","~200","~201","~202","~203","~204","~112","~69","~205","~206","~207","SPI3","SPI4","SPI5","SPI6","SPI7","SPI8","~208","~209","~56","~103","~104","~210","~421","~245","~295","TEA","TEST","TREE","TUN1","TUN3","~423","TUN5","TUN6","~426","TUN7","TUN8","WAR","~296","~297","~211","~212","~213","~214","~215","~216","~43","~217","~298","~132","~299","~79","~50","~113","~133","~300","~218","~430","~431","~171","~432","~433","~219","~434","~435","~97"],"recordColumns":[["id","name","category","grid","tile","~83"],["初期武器","初期防具","初期飾物","人物說明"],["id","name","kind","~84","~146","~83","~106","~224","~138","~617","~318","~319","~618","~177","~619","~178","~73"],["id","name","kind","~84","~146","~83","~106","~224","~138","~617","~376","~318","~319","~618","~177","~619","~178","~73"],["id","name","kind","~84","~146","~83","~106","~224","~318","~319","~177","~178","~73"],["id","name","kind","~84","~146","~83","~106","~224","~376","~318","~319","~177","~178","~73"],["id","name","kind","~84","~146","~83","~106","~224","~177","~178","~73"],["id","name","kind","~84","~146","~83","~106","~224","~376","~177","~178","~73"],["id","name","kind","~84","~106","~177","~178","~73"],["~179","性別","MHP","MTP","~377","~378","~379","~380","~381","~382","打擊屬性","打擊特效","~225","特攻數量","使用機率","得到經驗","得到物品","得到率"],["id","name","~138","~106","~83","~248","~84","kind","drop","~249","~73"],["id","name","~138","~106","~83","~248","~84","kind","drop","~249","~383","~620","~73"],["id","name","~138","~106","~83","~248","~84","kind","drop","~249","~383","~146","~73"],["id","name","~138","~106","~83","~248","~84","kind","drop","~249","~383","~620","~146","~73"],["id","name","~138","~106","~83","~248","~84","kind","drop","~249","~146","~73"],["~179","~320","~250","~321","~322"],["id","name","~138","~83","~84","~621","~622","~623","~73"],["~179","~320","~250","~321","~322","~624","~377","~378","~379","~380","~381","~382","~251","~225"],["~179","~320","~250","~321","~625","~323","~324","~325","~326","~251","~225","~626","~322","~624","~377","~378","~379","~380","~381","~382"],["id","name","~138","~83","~84","~621","~622","~623","~627","~73"],["~179","~320","~250","~321","~625","~323","~324","~325","~326","~251","~225","~626","~322"],["~179","~628","~323","~324","~325","~326","~251","~225","~629","~630","~250"],["id","name","~138","userSide","~627","~73"],["~179","~628","~323","~324","~325","~326","~251","~225","~629","~630"]],"imageDirs":["assets/images/maps","assets/images/portraits","assets/images/walking","assets/images/motion","assets/images/combat","assets/images/items"]});
