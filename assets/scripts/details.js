'use strict';

window.renderArchiveDetails = function ({
  archive, main, h, list, defined, local, href, link, notice, img, sheetFor, spriteData, sceneLink, isRecruitable,
  titleOf, genderLabel, itemIndex, skillIndex, personIndex, sceneIndex,
  enemyIndex, actors, people, genderIcon, skillPower, itemUseLabel, itemCategory
}) {
  const battleWidth = 320;
  const battleHeight = 200;
  const technical = ['名稱', '編號', '動畫型態', '影響旗標', '學得特技總數', '人物說明', '可裝備者', '初期武器', '初期防具', '初期飾物', '說明', '姓別', '防禦相性', '姓別相性', '性別相性'];
  const peopleNames = new Map(people.map(person => [person.name, person]));
  const itemNames = new Map(list(archive.items).map(item => [item.name, item]));
  window.addEventListener('resize', () => {
    main.querySelector('.animation-viewer')?.dispatchEvent(new Event('fit-viewer'));
  });

  const formatter = new Intl.NumberFormat('zh-TW');
  const number = value => formatter.format(Number(value) || 0);

  function actorLink(id) {
    const actor = actors.get(String(id));
    if (!actor) return '';
    if (enemyIndex.has(String(id))) return link('enemies', id, actor.name, 'chip');
    if (isRecruitable(personIndex.get(String(actor.person)))) return link('characters', actor.person, actor.name, 'chip');
    return `<span class="tag">${h(actor.name)}</span>`;
  }

  function recordLinks(section, ids, index) {
    return list(ids).map(id => {
      const record = index.get(String(id));
      return record ? link(section, id, titleOf(record), 'chip') : '';
    }).join(' ');
  }

  function restFields(record, omitted = [], renderField) {
    const values = { ...record.fields };
    if (!defined(values['性別']) && defined(values['姓別'])) values['性別'] = values['姓別'];
    const omit = [...technical, ...omitted];
    const entries = Object.entries(values).filter(([label, value]) => !omit.includes(label) && defined(value));
    if (!entries.length) return '';
    return `<dl class="attributes">${entries.map(([label, value]) => {
      const rendered = renderField?.(label);
      if (rendered) return rendered;
      const text = Array.isArray(value) ? value.join('、') : String(value);
      const wide = text.includes('\n') || text.length > 50;
      return `<div class="attribute${wide ? ' attribute-wide' : ''}"><dt><span class="record-label">${h(label)}</span></dt><dd>${label === '性別' ? genderLabel(text) : h(text)}</dd></div>`;
    }).join('')}</dl>`;
  }

  function table(headers, rows, showHeader = true) {
    if (!rows.length) return '';
    const heading = showHeader ? `<thead><tr>${headers.map(name => `<th scope="col">${h(name)}</th>`).join('')}</tr></thead>` :
      `<caption class="visually-hidden">${headers.map(h).join('、')}</caption><colgroup><col class="sheet-label"><col></colgroup>`;
    return `<table class="sheet">${heading}
      <tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }

  function media(src, alt) {
    if (!local(src)) return '';
    const image = img(src, alt, 'loading="lazy" decoding="async"');
    const content = sheetFor(spriteData.images?.[src]) ? image :
      `<a href="${h(src)}" target="_blank" rel="noopener" aria-label="${h(`開啟原圖 ${alt}`)}">${image}</a>`;
    return `<figure><div class="media-frame">${content}</div></figure>`;
  }

  function itemLink(value) {
    const item = itemIndex.get(String(value)) || itemNames.get(value);
    return item ? link('items', item.id, item.name) : h(value);
  }

  function animations(title, entries) {
    const clips = list(entries).filter(entry => local(entry.image));
    if (!clips.length) return '';
    const labels = new Map();
    for (const clip of clips) labels.set(clip.label, (labels.get(clip.label) || 0) + 1);
    const picker = clips.length > 1 ? `<nav class="motion-links" aria-label="選擇${h(title)}">${clips.map((entry, index) => {
      const shared = labels.get(entry.label) > 1;
      const group = shared && entry.group.split('・').at(-1);
      const label = shared ? `${entry.label}（${group === '招式' ? '特技' : group}）` : entry.label;
      return `<a href="${h(entry.image)}" data-action="${index}"${index === 0 ? ' aria-current="true"' : ''}>${h(label)}</a>`;
    }).join('')}</nav>` : '';
    const zoomOptions = [['1', '1×'], ['2', '2×'], ['3', '3×'], ['fit', '適合寬度'], ['window', '適合視窗']];
    return `<section class="record-motion animation-viewer">
      <header class="record-motion-heading"><h2>${h(title)}</h2>
        <label class="animation-scale"><span class="visually-hidden">動畫倍率</span><select data-scale>${zoomOptions.map(([value, label]) => `<option value="${value}"${value === '2' ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
      </header>
      ${picker}
      <div class="battle-stage" tabindex="0" aria-label="戰鬥動畫">${img(clips[0].image, clips[0].label, `width="${battleWidth}" height="${battleHeight}"`, false)}</div>
    </section>`;
  }

  function bindAnimations(entries) {
    const clips = list(entries).filter(entry => local(entry.image));
    const viewer = main.querySelector('.animation-viewer');
    if (!viewer) return;
    const scale = viewer.querySelector('[data-scale]');
    const stage = viewer.querySelector('.battle-stage');
    const image = stage.querySelector('img');
    let selected = viewer.querySelector('[data-action][aria-current]');
    function size() {
      const mode = scale.value;
      const fit = mode === 'fit' || mode === 'window';
      let width = fit ? viewer.clientWidth : battleWidth * Number(mode);
      if (mode === 'window') {
        const controlsHeight = stage.getBoundingClientRect().top - viewer.getBoundingClientRect().top;
        width = Math.min(width, Math.max(1, window.innerHeight - controlsHeight - 16) * battleWidth / battleHeight);
      }
      stage.style.setProperty('--battle-width', `${width}px`);
      stage.classList.toggle('battle-stage--zoomed', mode === '2' || mode === '3');
      stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2;
      stage.scrollTop = (stage.scrollHeight - stage.clientHeight) / 2;
    }

    viewer.addEventListener('click', event => {
      const anchor = event.target.closest('[data-action]');
      if (!anchor) return;
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (selected === anchor) return;
      selected?.removeAttribute('aria-current');
      selected = anchor;
      anchor.setAttribute('aria-current', 'true');
      const clip = clips[Number(anchor.dataset.action)];
      image.src = clip.image;
      image.alt = clip.label;
    });
    scale.addEventListener('change', size);
    viewer.addEventListener('fit-viewer', size);
    size();
  }

  function sourceContent(source, owner) {
    const ownInitial = source.kind === '初始裝備' && owner &&
      (source.person === owner.id || source.character === owner.name);
    const scene = sceneIndex.get(String(source.scene));
    const arrival = list(source.position);
    const at = scene ? (arrival.length === 2 ?
      `<a href="${href('maps', scene.id)}&amp;x=${Number(arrival[0])}&amp;y=${Number(arrival[1])}">${h(scene.name)}</a>` : sceneLink(scene.id)) :
      h(source.location || archive.locations?.[source.scene] || '');
    const dropLocations = recordLinks('maps', source.scenes, sceneIndex);
    const character = source.actor ?? source.enemy ?? source.person;
    const person = personIndex.get(String(character)) || peopleNames.get(source.character);
    const who = ownInitial ? '' : person ? (isRecruitable(person) ? link('characters', person.id, person.name) : h(person.name)) :
      defined(character) && actors.has(String(character)) ? actorLink(character) : h(source.character || '');
    const details = [source.label, source.note, source.condition].filter(defined).map(h);
    if (defined(source.price)) details.push(`${number(source.price)} ${source.currency === '點數' ? '點' : '元'}`);
    if (source.slot && !ownInitial) details.push(h(source.slot));
    if (defined(source.spirit)) details.push(`基礎精神力 ≥ ${number(source.spirit)}`);
    if (defined(source.rate)) details.push(`掉落率 ${h(source.rate)}%`);
    if (defined(source.count) && source.count > 1) details.push(`${number(source.count)} 個`);
    if (defined(source.required)) details.push(`需 ${itemLink(source.required)}`);
    return `<span class="equipment-source"><b class="source-tag" data-kind="${h(source.kind)}">${h(source.kind)}</b> ${at}${source.container ? ` ${h(source.container)}` : ''} ${who}
      ${details.length ? `<small>${details.join(' · ')}</small>` : ''}${dropLocations}</span>`;
  }

  function sourceList(sources, owner) {
    return list(sources).map(source => sourceContent(source, owner)).join('');
  }

  function equipment(person) {
    const entries = Object.entries(person.equipment || {});
    if (!entries.length) return '';
    return recordSection('可裝備物品', '<div class="equipment-columns">' + entries.map(([slot, options]) => {
      const rows = list(options).map(option => {
        const id = typeof option === 'object' ? option.id ?? option.item : option;
        const item = itemIndex.get(String(id)) || itemNames.get(id);
        if (!item) return null;
        const initial = String(person.initialEquipment?.[slot]) === String(item.id);
        const sources = initial ? '<span class="source-tag" data-kind="初始裝備">初始裝備</span>' :
          sourceList(item.sources, person) || notice('遊戲資料未記載取得來源。');
        return [itemLink(item.id), sources];
      }).filter(Boolean);
      return rows.length ? `<section class="equipment-slot"><h3>${h(slot)}</h3>${table(['裝備', '取得方式'], rows, false)}</section>` : '';
    }).join('') + '</div>');
  }

  const combatFields = [
    ['MHP', 'HP'], ['MTP', 'TP'], ['攻擊力', '攻擊'], ['防禦力', '防禦'], ['精神力', '精神'],
    ['速度', '速度'], ['運氣', '運氣'], ['得到經驗', '經驗']
  ];
  const itemFields = [
    ['買值', '價格'], ['使用時機', '使用時機'], ['使用屬性', '屬性'], ['威力', '威力'],
    ['命中率', '命中率'], ['是否消失', '使用後消耗']
  ];
  const itemBonuses = [
    ['攻擊力', '攻擊'], ['防禦力', '防禦'], ['精神力', '精神'],
    ['速度', '速度'], ['運氣', '運氣'], ['必殺率', '普攻暴擊']
  ];
  const skillFields = [
    ['必殺技屬性', '屬性'], ['威力', '威力'], ['消耗TP', '消耗 TP'], ['命中率', '命中率']
  ];
  const battleTypes = ['打擊', '斬擊', '突進', '亂舞', '能量'];
  const statusTypes = ['出血', '麻痺', '震驚', '混亂', '吸血', '輔助'];

  function recordHeading(title, { subtitle = '', visual = '', gender = '' } = {}) {
    return `<header class="record-heading">
      ${visual}<h1>${h(title)}</h1>
      ${gender ? `<span class="record-gender">${genderIcon(gender)}<span>${h(gender)}</span></span>` : ''}
      ${subtitle ? `<p class="record-identity">${h(subtitle)}</p>` : ''}</header>`;
  }

  function recordReturn(category, label) {
    return `<a class="paper-return" href="${href(category)}" aria-label="返回${h(label)}"><span aria-hidden="true">↶</span><span class="paper-return-label">${h(label)}</span></a>`;
  }

  function recordSection(title, content, className = '') {
    return content ? `<section class="record-section ${className}"><h2>${h(title)}</h2>${content}</section>` : '';
  }

  function recordLine(title, content, className = '') {
    return content ? `<div class="record-line${className ? ` ${className}` : ''}"><dt><span class="record-label">${h(title)}</span></dt><dd>${content}</dd></div>` : '';
  }

  function recordProfile(visual, summary) {
    const content = `<div class="record-summary">${summary}</div>`;
    return visual ? `<div class="record-profile"><div class="record-portrait">${visual}</div>${content}</div>` : content;
  }

  function recordNote(text) {
    return text ? `<p class="record-note">${h(text)}</p>` : '';
  }

  function statStrip(title, pairs) {
    const visible = pairs.filter(([, value]) => defined(value) && value !== '無');
    return visible.length ? `<section class="record-stats">${title ? `<h2>${h(title)}</h2>` : ''}
      <dl class="stat-strip">${visible.map(([label, value, columns]) =>
        `<div class="stat-chip${columns === 2 ? ' stat-chip-double' : label === '特效' || String(value).length > 24 ? ' stat-chip-wide' : ''}"><dt><span class="record-label">${h(label)}</span></dt><dd>${h(value)}</dd></div>`).join('')}</dl></section>` : '';
  }

  function percentage(value) {
    if (value === '無') return '—';
    if (!defined(value) || value === '—' || String(value).endsWith('%')) return value;
    return `${value}%`;
  }

  function valuesFor(record, keys) {
    return keys.map(([key, label]) => {
      const value = record.fields?.[key];
      if (key === '買值') return [label, Number(value) > 0 ? `${number(value)} 元` : ''];
      if (key === '命中率') return [label, percentage(value)];
      return [label, value];
    });
  }

  function itemStats(record) {
    const fields = record.fields || {};
    const bonuses = valuesFor(record, itemBonuses).filter(([, value]) => Number(value))
      .map(([label, value]) => {
        const signed = Number(value) > 0 ? `+${value}` : value;
        return [label, label === '普攻暴擊' ? percentage(signed) : signed];
      });
    const values = valuesFor(record, itemFields)
      .map(([label, value]) => [label, label === '屬性' && (defined(value) || fields['裝備種類'] === '無') ? itemUseLabel(value) : value])
      .filter(([label, value]) => label !== '威力' || Number(value));
    const effects = [['使用', '使用特效'], ['裝備', '攻擊附帶'], ['裝備效果', '裝備效果']].map(([kind, label]) => [label, list(record.effects)
      .filter(effect => effect.kind === kind)
      .map(effect => defined(effect.rate) ? `${effect.name}（基礎 ${effect.rate}%）` : effect.name).join('、'), 2]);
    return statStrip('能力與用途', [...bonuses, ...values, ['目標', record.targetLabel], ...effects]);
  }

  function affinitySection(record, hideDefault = false) {
    const defenses = record.affinities || {};
    const gender = record.genderAffinity || {};
    if (hideDefault && [...Object.values(defenses), ...Object.values(gender)]
      .filter(defined).every(value => Number(String(value).replace(/%$/, '')) === 100)) return '';
    const ordered = Object.keys(defenses);
    const statuses = [...statusTypes, ...ordered.filter(type => !battleTypes.includes(type) && !statusTypes.includes(type))];
    const groups = [
      ['戰鬥相性', battleTypes.map(type => [type, defenses[type]])],
      ['狀態相性', statuses.map(type => [type, defenses[type]])],
      ['性別相性', Object.entries(gender)]
    ];
    const body = groups.map(([title, pairs]) => {
      const cells = pairs.filter(([, value]) => defined(value));
      const isGender = title === '性別相性';
      return cells.length ? `<section class="affinity-group${isGender ? ' affinity-group--gender' : ''}" aria-label="${h(title)}"><dl class="affinity-grid">
        ${cells.map(([type, ratio]) => {
          const value = Number(String(ratio).replace(/%$/, ''));
          const level = value > 100 ? 'high' : value < 100 ? 'low' : 'neutral';
          return `<div class="affinity-cell" data-level="${level}"><dt>${isGender ? genderIcon(type) : ''}<span class="record-label">${h(type)}</span></dt>
            <dd>${h(String(ratio).endsWith('%') ? ratio : `${ratio}%`)}</dd></div>`;
        }).join('')}
      </dl></section>` : '';
    }).join('');
    return recordSection('相性', body && `<div class="affinity-groups">${body}</div>`, 'record-affinities');
  }

  function plusRange(min, max) {
    return defined(min) && defined(max) ? min === max ? `+${min}` : `+${min}～${max}` : '—';
  }

  function growthSection(growth) {
    if (!growth || !list(growth.stats).length) return '';
    return recordSection('升級成長',
      statStrip('', growth.stats.map(stat => [stat.name, plusRange(stat.minimum, stat.maximum)])));
  }

  function locationLinks(record) {
    return recordLinks('maps', [...new Set([...list(record.scenes), ...list(record.battles)])], sceneIndex);
  }

  function actorSkills(actor) {
    const rate = percentage(actor?.fields?.['使用機率']);
    const links = recordLinks('skills', actor?.skills, skillIndex);
    const label = defined(rate) ? '特技使用率' : '特技';
    const content = defined(rate)
      ? `${h(rate)}${links ? ` <span class="record-label">特技</span> ${links}` : ''}`
      : links;
    return { label, rate, links, row: recordLine(label, content, links ? 'record-line--skill-rate' : '') };
  }

  function actorSummary(actor) {
    const { 性別, 必殺率, 打擊屬性, 打擊特效, 出現率, ...otherFields } = actor.fields || {};
    const skills = actorSkills(actor);
    const summaryFields = {
      性別,
      ...(skills.row ? { [skills.label]: skills.rate || skills.links } : {}),
      普攻屬性: 打擊屬性,
      普攻暴擊: percentage(必殺率),
      普攻特效: defined(打擊特效) && 打擊特效 !== '無' && defined(出現率) ? `${打擊特效} (${出現率}%)` : 打擊特效,
      ...otherFields
    };
    const fields = Object.fromEntries(Object.entries(summaryFields).map(([key, value]) => [key, value === '無' ? '—' : value]));
    const summary = { fields };
    return statStrip('戰鬥能力', valuesFor(summary, combatFields)) +
      restFields(summary, [...combatFields.map(([key]) => key), '特攻數量', '使用機率', '得到物品', '得到率'],
        label => label === skills.label && skills.links ? skills.row : '');
  }

  function actorRecords(actor, locations = true, related = '', skillRow = '') {
    if (!actor) return '';
    const drop = itemIndex.get(String(actor.drop));
    const rate = actor.fields?.['得到率'];
    const rows = recordLine('掉落物', drop && Number(rate) > 0 ? `${itemLink(drop.id)} · ${h(rate)}%` : '') +
      skillRow +
      (locations ? recordLine('出現地點', locationLinks(actor)) : '') + related;
    return rows ? `<dl class="record-lines">${rows}</dl>` : '';
  }


  function portraitSection(person, portrait, name) {
    const variants = list(person?.portraits).filter(local);
    const images = variants.length ? variants : [portrait].filter(local);
    const content = images.map(src => `<div class="portrait-study">${img(src, name, 'loading="lazy" decoding="async"')}</div>`).join('');
    return recordSection('頭像', content && `<div class="portrait-stack">${content}</div>`);
  }

  function personDetail(person) {
    const battle = actors.get(String(person.combat ?? person.enemy));
    const portrait = person.image || person.portrait;
    const entries = list(list(person.actions).length ? person.actions : battle?.actions);
    const initial = Object.entries(person.initialEquipment || {}).map(([slot, item]) => [h(slot), itemLink(item)]);
    const training = list(person.learnedSkills).flatMap(entry => {
      const skill = skillIndex.get(String(entry.id));
      return skill ? [[link('skills', skill.id, skill.name), h(skill.fields?.['必殺技屬性'] || '—'),
        h(skillPower(skill.fields?.['威力'])), h(skill.targetLabel || '—'), sourceList(entry.sources)]] : [];
    });
    const gender = battle?.fields?.['性別'] || person.fields?.['性別'] || person.fields?.['姓別'] || '';
    const description = person.description || person.fields?.['人物說明'];
    const introduction = description ? `<div class="person-introduction">${recordNote(description)}</div>` : '';
    const summary = growthSection(person.growth) +
      recordSection('初始裝備', table(['類別', '裝備'], initial, false));
    const hasEnemy = enemyIndex.has(String(person.enemy));
    main.innerHTML = `<article class="record-shell record-shell--person binder-paper">${recordReturn('characters', '主要角色')}
      ${recordHeading(person.name, { gender })}
      <div class="person-overview"><div class="record-summary">${introduction}${summary}</div>
        <figure class="person-photo"><div class="person-photo-image">${img(portrait, `${person.name}正常頭像`)}</div>
          <figcaption>${h(person.name)}</figcaption></figure>
      </div>
      ${recordSection('特技習得', `<div class="learning-scroll">${table(['特技', '屬性', '威力', '目標', '習得方式'], training)}</div>`, 'learning-table')}
      ${equipment(person)}
      ${hasEnemy ? recordSection('戰鬥資料', link('enemies', person.enemy, '查看敵人資料')) : `
        ${affinitySection(battle || person, true)}
        ${actorRecords(battle, false, '', training.length ? '' : actorSkills(battle).row)}`}
      ${portraitSection(person, portrait, person.name)}
      ${animations('戰鬥動作', entries)}
    </article>`;
    bindAnimations(entries);
  }

  function enemyDetail(record) {
    const person = personIndex.get(String(record.person));
    const visual = record.portrait || record.image || record.sprite;
    const motion = animations('戰鬥動作', record.actions);
    const related = isRecruitable(person) ? recordLine('人物資料', link('characters', person.id, person.name)) : '';
    main.innerHTML = `<article class="record-shell record-shell--enemy binder-paper">
      ${recordReturn('enemies', '敵人')}
      ${recordHeading(record.name)}
      ${recordProfile(visual && !motion ? media(visual, record.name) : '',
        actorSummary(record) + actorRecords(record, !isRecruitable(person), related))}
      ${affinitySection(record)}
      ${portraitSection(person, record.portrait, record.name)}
      ${motion}
    </article>`;
    bindAnimations(record.actions);
  }

  function itemDetail(record) {
    const category = itemCategory(record);
    const storyItem = category === '劇情';
    const compatible = storyItem ? [] : people.filter(person => isRecruitable(person) && Object.values(person.equipment || {}).some(items =>
      list(items).some(option => String(option?.id ?? option?.item ?? option) === String(record.id))));
    const icon = record.image ? `<div class="item-icon">${media(record.image, record.name)}</div>` : '';
    const kind = record.fields?.['裝備種類'];
    const note = String(record.fields?.['說明'] || '').replace(/(\p{Script=Han})\n(?=\p{Script=Han})/gu, '$1');
    const stats = storyItem ? statStrip('能力與用途', [['類別', category]]) : itemStats(record);
    const actions = storyItem ? [] : record.actions;
    const summary = stats + `<div>
      ${recordSection('取得方式', sourceList(record.sources) || '<p>未記載取得來源。</p>')}
      ${recordSection('可裝備者', compatible.map(person => link('characters', person.id, person.name, 'chip')).join(' '))}
    </div>`;
    main.innerHTML = `<article class="record-shell record-shell--item binder-paper">
      ${recordReturn('items', '道具')}
      ${recordHeading(record.name, { subtitle: kind === '無' ? '' : kind, visual: icon })}
      ${recordNote(note)}
      ${recordProfile('', summary)}
      ${storyItem ? '' : affinitySection(record)}
      ${animations('使用動畫', actions)}
    </article>`;
    bindAnimations(actions);
  }

  function skillDetail(record) {
    const enemies = [...enemyIndex.values()].filter(enemy => list(enemy.skills).some(id => String(id) === String(record.id)));
    const learners = people.filter(isRecruitable).flatMap(person => list(person.learnedSkills)
      .filter(entry => String(entry.id) === String(record.id)).map(entry => ({ person, sources: entry.sources })));
    const rawNote = String(record.fields?.['說明'] || '');
    const note = rawNote.replace(/^屬性\s*[:：][^\n]*(?:\n|$)/, '');
    const learning = recordSection('習得方式', table(['人物', '習得方式'], learners.map(({ person, sources }) =>
      [link('characters', person.id, person.name), sourceList(sources)]), false), 'skill-learning');
    const related = recordSection('使用此特技的敵人', enemies.length ? `<div class="skill-enemies">${enemies.map(enemy => link('enemies', enemy.id, enemy.name)).join(' ')}</div>` : '');
    const summary = statStrip('特技效果', [...valuesFor(record, skillFields).map(([label, value]) =>
      [label, label === '威力' ? skillPower(value) : value]), ['目標', record.targetLabel]]) +
      restFields(record, [...skillFields.map(([key]) => key), '敵我', '範圍']) + affinitySection(record) + learning + related;
    const motion = animations('特技動畫', record.actions);
    main.innerHTML = `<article class="record-shell binder-paper">
      ${recordReturn('skills', '特技')}
      ${recordHeading(record.name)}
      ${recordNote(note)}
      ${recordProfile('', summary)}
      ${motion}
    </article>`;
    bindAnimations(record.actions);
  }

  return { characters: personDetail, enemies: enemyDetail, items: itemDetail, skills: skillDetail };
};
