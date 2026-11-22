(() => {
  'use strict';

  let session;
  let format;
  let nextLabel = 0;
  const element = (tag, text = '', attributes = {}) => {
    const node = document.createElement(tag);
    node.textContent = text;
    Object.assign(node, attributes);
    return node;
  };
  const button = (text, action) => element('button', text, { type: 'button', onclick: action });
  const hint = text => element('p', text, { className: 'save-help' });

  function select(options, value, change) {
    const input = element('select');
    for (const [id, name] of options) input.add(new Option(name, id));
    input.value = value;
    input.onchange = () => change(input.value);
    return input;
  }

  function field(label, input) {
    const wrapper = element('label', '', { className: 'save-field' });
    const caption = element('span', label, { id: `save-field-label-${++nextLabel}` });
    input.setAttribute('aria-labelledby', caption.id);
    wrapper.append(caption, input);
    return wrapper;
  }

  function group(...children) {
    const layout = element('div', '', { className: 'save-fields' });
    layout.append(...children);
    return layout;
  }

  function panel(title, ...children) {
    const section = element('section', '', { className: 'save-panel' });
    section.append(element('h2', title), ...children);
    return section;
  }

  function mount(main, href) {
    const data = window.SCHOOL_SAVE_DATA;
    format ??= window.createSchoolSaveFormat(data);
    const root = main.querySelector('.save-editor');
    const file = root.querySelector('[data-save-file]');
    const name = root.querySelector('[data-save-name]');
    const download = root.querySelector('[data-save-download]');
    const reset = root.querySelector('[data-save-reset]');
    const status = root.querySelector('[data-save-status]');
    const workspace = root.querySelector('[data-save-workspace]');
    const content = root.querySelector('[data-save-panel]');
    const tabs = [...root.querySelectorAll('[data-save-tab]')];
    let importRevision = 0;

    function message(text = '', error = false) {
      status.textContent = text;
      status.classList.toggle('save-error', error);
    }

    function edit(callback) {
      try {
        message();
        callback();
        session.dirty = true;
        reset.hidden = false;
      } catch (error) {
        message(error.message, true);
      }
    }

    function numeric(label, value, min, max, commit, showLimit = false) {
      const input = element('input', '', { type: 'number', value, min, max, step: 1, required: true });
      input.onchange = () => {
        if (!input.validity.valid) {
          message(`${label}須為 ${input.min}–${input.max} 的整數。`, true);
          return;
        }
        edit(() => commit(input.valueAsNumber));
      };
      const wrapper = field(label, input);
      if (showLimit) wrapper.append(element('small', `上限 ${max}`, { className: 'save-limit' }));
      return wrapper;
    }

    function renderLocation(state) {
      const scene = format.scenes.get(state.scene);
      const destinations = element('select');
      for (const category of new Set([...format.scenes.values()].map(row => row.category))) {
        const options = element('optgroup', '', { label: category });
        for (const row of format.scenes.values()) {
          if (row.category === category) options.append(new Option(`${row.name}（${row.id}）`, row.id));
        }
        destinations.append(options);
      }
      destinations.value = scene.id;
      destinations.onchange = () => edit(() => {
        const destination = destinations.value;
        destinations.value = state.scene;
        format.changeScene(state, destination);
        repaint();
      });
      const layers = format.layersFor(state, scene.id);
      const layerChoices = layers.filter(row => row?.enabled || row?.index === state.layer).map(row =>
        [row.index, `${row.index}（${row.width} × ${row.height}）${row.enabled ? '' : '・目前關閉'}`]);
      if (!layerChoices.some(([index]) => index === state.layer)) layerChoices.push([state.layer, String(state.layer)]);
      const layer = select(layerChoices, state.layer, value => edit(() => {
        state.layer = Number(value);
        repaint();
      }));
      const bounds = layers[state.layer];
      const mapLink = element('a', '查看目前地圖', { className: 'save-map-link' });
      const positionStatus = hint('');
      function showPosition() {
        mapLink.href = `${href('maps', scene.id)}&x=${state.x}&y=${state.y}`;
        positionStatus.textContent = format.walkable(bounds, state.x, state.y)
          ? (scene.saveable ? '' : '原版在這個場景限制存檔，換場景後請確認劇情可繼續。')
          : '目前位置不在可通行的地格。若要更改位置，請選擇可通行的圖層或原版入場點。';
      }
      showPosition();
      const coordinates = group(field('圖層', layer),
        numeric('X 座標', state.x, 0, Math.max(0, (bounds?.width ?? 1) - 1), value => {
          state.x = value;
          showPosition();
        }),
        numeric('Y 座標', state.y, 0, Math.max(0, (bounds?.height ?? 1) - 1), value => {
          state.y = value;
          showPosition();
        }));
      const arrivals = format.arrivalsFor(state, scene.id);
      const location = panel('角色位置', field('場景', destinations), coordinates, positionStatus);
      const locationLinks = element('div', '', { className: 'save-location-links' });
      if (arrivals.length) locationLinks.append(field('原版入場點', select([
        ['', '選擇原版入場點'],
        ...arrivals.map(([x, y, index], key) => [key, `(${x}, ${y})・圖層 ${index}`]),
      ], '', value => {
        if (value === '') return;
        edit(() => {
          [state.x, state.y, state.layer] = arrivals[Number(value)];
          repaint();
        });
      })));
      locationLinks.append(mapLink);
      location.append(locationLinks);
      return location;
    }

    function renderFlags(state) {
      const search = element('input', '', { type: 'search', placeholder: '例如 主事件11、文藝社事件',
        value: session.flagSearch });
      const type = select([['main', '主線'], ['side', '支線與物件'], ['regional', '區域'], ['all', '全部']],
        session.flagType, value => { session.flagType = value; update(); });
      const matches = element('div', '', { className: 'save-checklist' });

      function update() {
        const query = session.flagSearch.trim().toLowerCase();
        const rows = data.flags.map(([name, , regional], index) => {
          const group = regional ? 'regional' : /^(主事件|社團活動$|洗腦電波播放$|解毒音樂播放$|校園復興$|機場事件$)/.test(name)
            ? 'main' : 'side';
          if ((session.flagType !== 'all' && group !== session.flagType) || !name.toLowerCase().includes(query)) return null;
          const box = element('input', '', { type: 'checkbox', checked: format.flagOn(state.flags, index) });
          box.onchange = () => edit(() => {
            format.setFlag(state.flags, index, box.checked);
            const oldLocation = content.querySelector('.save-location');
            const newLocation = renderLocation(state);
            newLocation.classList.add('save-location');
            oldLocation.replaceWith(newLocation);
          });
          const label = element('label');
          label.append(box, name);
          return label;
        }).filter(Boolean);
        matches.replaceChildren(...(rows.length ? rows : [hint('沒有符合的旗標。')]));
      }

      search.oninput = () => { session.flagSearch = search.value; update(); };
      update();
      const intro = hint('勾選表示原版旗標為 ON。各旗標可獨立修改，事件所需的隊員、道具和位置請依流程核對。切換場景會將區域旗標設回預設值。');
      intro.append(' ', element('a', '查閱流程', { href: href('walkthrough') }));
      return panel('主線與支線旗標', intro, group(field('旗標類別', type), field('搜尋旗標', search)), matches);
    }

    function renderParty(state) {
      const roster = element('div', '', { className: 'save-roster' });
      for (const slot of state.party) {
        const member = button(data.party[slot.id].name, () => { session.member = slot.id; repaint(); });
        member.setAttribute('aria-pressed', String(session.member === slot.id));
        roster.append(member);
      }
      const remaining = data.party.map(({ name }, id) => [id, name]).filter(([id]) => !state.party.some(row => row.id === id));
      const candidates = select(remaining, remaining[0]?.[0], () => {});
      candidates.disabled = state.party.length >= format.partyLimit;
      const add = button('加入隊員', () => edit(() => {
        const slot = format.addMember(state, Number(candidates.value));
        session.member = slot.id;
        repaint();
      }));
      add.disabled = candidates.disabled;
      const tools = element('div', '', { className: 'save-location-links' });
      tools.append(field('可加入角色', candidates), add);
      const party = panel(`隊伍（${state.party.length}／${format.partyLimit}）`, roster, tools);
      const index = state.party.findIndex(row => row.id === session.member);
      const slot = state.party[index];
      const person = data.party[slot.id];
      const heading = element('div', '', { className: 'save-member-heading' });
      heading.append(element('h2', person.name));
      if (index > 0) heading.append(button('離隊', () => edit(() => {
        format.removeMember(state, index);
        session.member = state.party[0].id;
        repaint();
      })));
      const member = element('section', '', { className: 'save-panel' });
      member.append(heading);
      const level = numeric('等級', slot.level, 1, format.levelLimit, value => {
        format.setLevel(slot, value);
        updateStats();
      }, true);
      const exp = numeric('升級所需經驗', Math.max(slot.exp, 0), 0, data.exp[slot.level - 1], value => { slot.exp = value; });
      const fields = format.statNames.map((label, index) => {
        const word = format.statWords[index];
        return numeric(label, slot.words[word], index === 5 ? 1 : 0, person.limits[slot.level - 1][index], value => {
          slot.words[word] = value;
          if (index >= 5) {
            format.setStats(slot, format.statsFor(slot));
            updateStats();
          }
        }, true);
      });
      const hp = numeric('目前 HP', slot.words[5], 0, slot.words[6], value => { slot.words[5] = value; });
      const tp = numeric('目前 TP', slot.words[7], 0, slot.words[8], value => { slot.words[7] = value; });
      function updateStats() {
        const limits = person.limits[slot.level - 1];
        fields.forEach((field, index) => {
          const input = field.querySelector('input');
          input.max = limits[index];
          input.value = slot.words[format.statWords[index]];
          field.querySelector('.save-limit').textContent = `上限 ${limits[index]}`;
        });
        for (const [field, value, max] of [[hp, slot.words[5], slot.words[6]], [tp, slot.words[7], slot.words[8]],
          [exp, Math.max(slot.exp, 0), data.exp[slot.level - 1]]]) {
          const input = field.querySelector('input');
          input.value = value;
          input.max = max;
        }
        exp.querySelector('input').disabled = slot.level === format.levelLimit;
      }
      updateStats();
      const maximize = button('填入本級能力上限', () => edit(() => {
        const limits = person.limits[slot.level - 1];
        format.setStats(slot, limits);
        slot.words[5] = limits[5];
        slot.words[7] = limits[6];
        updateStats();
      }));
      member.append(group(level, exp), hint('基礎能力與 HP／TP 上限依角色、等級及原版最高成長計算。'),
        group(...fields, hp, tp), maximize);
      const equipment = panel('裝備', group(...['武器', '防具', '飾物'].map((kind, index) => {
        const word = 27 + index;
        const options = [-1, ...new Set([...person.gear[index], slot.words[word]].filter(id => id >= 0))];
        return field(kind, select(options.map(id => [id, data.items[id] || '無']), slot.words[word],
          value => edit(() => { slot.words[word] = Number(value); })));
      })));
      const known = format.skillsFor(slot);
      const checks = element('div', '', { className: 'save-checklist' });
      for (const id of new Set([...person.skills, ...known])) {
        const box = element('input', '', { type: 'checkbox', checked: known.includes(id) });
        box.onchange = () => edit(() => {
          const chosen = format.skillsFor(slot);
          if (box.checked && chosen.length >= format.skillLimit) {
            box.checked = false;
            throw new Error(`每名角色最多可有 ${format.skillLimit} 項特技。`);
          }
          format.setSkills(slot, box.checked ? [...chosen, id] : chosen.filter(skill => skill !== id));
        });
        const label = element('label');
        label.append(box, data.skills[id] || `特技 ${id}`);
        checks.append(label);
      }
      return [party, member, equipment, panel('已習得特技', checks)];
    }

    function renderBag(state) {
      const cash = panel('金錢', group(numeric('持有金錢', state.money, 0, format.moneyLimit, value => { state.money = value; })));
      const items = data.items.map((name, id) => [id, name]);
      const item = select(items, session.item, value => { session.item = Number(value); });
      const add = button('新增一格', () => edit(() => {
        const index = state.bag.findIndex(([, count]) => count === 0);
        if (index === -1) throw new Error('道具欄已滿。');
        state.bag[index] = [Number(item.value), 1];
        repaint();
      }));
      const tools = element('div', '', { className: 'save-location-links' });
      tools.append(field('選擇道具', item), add);
      const bag = element('div', '', { className: 'save-bag' });
      state.bag.forEach(([id, count], index) => {
        if (count <= 0) return;
        const row = element('div', '', { className: 'save-bag-row' });
        const label = data.items[id] || `道具 ${id}`;
        const remove = button('移除', () => edit(() => {
          state.bag[index] = [id, 0];
          repaint();
        }));
        remove.setAttribute('aria-label', `移除第 ${index + 1} 格的${label}`);
        row.append(element('span', `${index + 1}. ${label}`),
          numeric('數量', count, 1, format.stackLimit, value => { state.bag[index][1] = value; }), remove);
        bag.append(row);
      });
      return [cash, panel('道具欄', hint(`共 ${state.bag.length} 格，每格最多 ${format.stackLimit} 個。`), tools, bag)];
    }

    function repaint() {
      if (!session) return;
      const { state } = session;
      name.textContent = session.name;
      download.disabled = false;
      reset.hidden = !session.dirty;
      workspace.hidden = false;
      for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.saveTab === session.tab));
      if (session.tab === 'party') content.replaceChildren(...renderParty(state));
      else if (session.tab === 'bag') content.replaceChildren(...renderBag(state));
      else {
        const location = renderLocation(state);
        location.classList.add('save-location');
        content.replaceChildren(location, renderFlags(state));
      }
    }

    file.onchange = async () => {
      const selected = file.files[0];
      file.value = '';
      if (!selected) return;
      const revision = ++importRevision;
      try {
        if (selected.size !== format.fileSize) throw new Error('檔案大小與原版存檔格式不符。');
        const buffer = await selected.arrayBuffer();
        if (!root.isConnected || revision !== importRevision) return;
        const original = format.decode(buffer);
        session = { name: selected.name, buffer, original, state: format.decode(buffer), tab: 'location',
          member: original.party[0].id, flagType: 'main', flagSearch: '', item: 0, dirty: false };
        repaint();
        message('存檔已讀取。');
      } catch (error) {
        if (revision === importRevision) message(error.message, true);
      }
    };
    for (const tab of tabs) tab.onclick = () => {
      session.tab = tab.dataset.saveTab;
      message();
      repaint();
    };
    reset.onclick = () => {
      session.state = format.decode(session.buffer);
      session.member = session.state.party[0].id;
      session.dirty = false;
      repaint();
      message('已還原為匯入時的存檔。');
    };
    download.onclick = () => {
      if (content.querySelector('input[type="number"]:invalid')?.reportValidity() === false) return;
      try {
        const bytes = format.encode(session.state, session.original);
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
        const link = element('a', '', { href: url, download: session.name });
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        message('存檔已匯出。');
      } catch (error) {
        message(error.message, true);
      }
    };
    repaint();
  }

  window.mountSchoolSaveEditor = mount;
})();
