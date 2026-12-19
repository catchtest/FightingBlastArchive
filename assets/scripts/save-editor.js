(() => {
  'use strict';

  const slotCount = 5;
  const partyLimit = 4;
  const skillLimit = 16;
  const bagSize = 128;
  const stackLimit = 9;
  const moneyLimit = 999999;
  const recordSize = 120;
  const recordsAt = 76;
  const moneyAt = recordsAt + slotCount * recordSize;
  const bagAt = moneyAt + 4;
  const timerAt = bagAt + bagSize * 8 + 64 * 4;
  const sceneAt = timerAt + 12;
  const flagsAt = sceneAt + 13;
  const eventAt = flagsAt + 128;
  const payloadSize = eventAt + 9;
  const fileSize = payloadSize + 4;
  const statWords = [0, 1, 2, 3, 4, 6, 8];
  const statNames = ['攻擊力', '防禦力', '速度', '精神力', '運氣', '最大 HP', '最大 TP'];
  const maskDigits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';

  function unpackMask(width, height, encoded) {
    const size = width * height;
    const blocked = new Uint8Array(Math.ceil(size / 8));
    let cell = 0, run = 0, factor = 1, closed = false;
    function advance(end) {
      if (end > size) throw new Error('無效的地圖通行遮罩。');
      if (closed) for (; cell < end; cell++) blocked[cell >> 3] |= 1 << (cell & 7);
      cell = end;
      closed = !closed;
    }
    for (const char of encoded) {
      const digit = maskDigits.indexOf(char);
      if (digit < 0 || factor > Math.max(1, size)) throw new Error('無效的地圖通行遮罩。');
      run += (digit & 31) * factor;
      if (digit >= 32) {
        factor *= 32;
      } else {
        advance(cell + run);
        run = 0;
        factor = 1;
      }
    }
    if (factor !== 1) throw new Error('無效的地圖通行遮罩。');
    advance(size);
    return { width, height, blocked };
  }

  function number(value, min, max, name) {
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`${name}須為 ${min}–${max} 的整數。`);
    }
    return value;
  }

  function sameValues(first, second) {
    return first.length === second.length && first.every((value, index) => value === second[index]);
  }

  function unpackSaveTables({ sceneLabels, ...data }) {
    if (!sceneLabels) return data;
    const label = value => Number.isInteger(value) ? sceneLabels[value] : value;
    data.flags = data.flags.map(row => typeof row === 'string' ? [row, false, false] : row);
    data.scenes = data.scenes.map(([id, name, category, layers, arrivals, saveable = false]) =>
      [id, label(name), label(category),
        layers.map(layer => Number.isInteger(layer) ? [layer, -1] : layer),
        arrivals.map(([x, y, layer = 0]) => [x, y, layer]), saveable]);
    return data;
  }

  window.createSchoolSaveFormat = tables => {
    const data = unpackSaveTables(tables);
    const scenes = new Map(data.scenes.map(([id, name, category, layers, arrivals, saveable]) =>
      [id, { id, name, category, layers, arrivals, saveable }]));
    const masks = data.masks.map(([width, height, encoded]) => unpackMask(width, height, encoded));
    const levelLimit = data.exp.length;

    const flagOn = (flags, index) => Boolean(flags[index >> 3] & (1 << (index & 7)));
    function setFlag(flags, index, enabled) {
      const mask = 1 << (index & 7);
      const byte = index >> 3;
      flags[byte] = enabled ? flags[byte] | mask : flags[byte] & ~mask;
    }

    function layersFor(state, id) {
      return scenes.get(id).layers.map((layer, index) => {
        if (!layer) return null;
        const [mask, flag] = layer;
        return { ...masks[mask], index, enabled: flag === -1 || flagOn(state.flags, flag) };
      });
    }

    function walkable(layer, x, y) {
      if (!layer?.enabled || !Number.isInteger(x) || !Number.isInteger(y) ||
          x < 0 || x >= layer.width || y < 0 || y >= layer.height) return false;
      const cell = y * layer.width + x;
      return !(layer.blocked[cell >> 3] & (1 << (cell & 7)));
    }

    function arrivalsFor(state, id) {
      const layers = layersFor(state, id);
      return scenes.get(id).arrivals.filter(([x, y, layer]) => walkable(layers[layer], x, y));
    }

    function defaultArrival(state, id) {
      const arrival = arrivalsFor(state, id)[0];
      if (arrival) return arrival;
      for (const layer of layersFor(state, id)) {
        if (!layer?.enabled) continue;
        let best;
        let distance = Infinity;
        for (let y = 0; y < layer.height; y++) {
          for (let x = 0; x < layer.width; x++) {
            const score = (x - layer.width / 2) ** 2 + (y - layer.height / 2) ** 2;
            if (score < distance && walkable(layer, x, y)) {
              best = [x, y, layer.index];
              distance = score;
            }
          }
        }
        if (best) return best;
      }
      throw new Error('這個場景目前沒有可站立的位置。');
    }

    function changeScene(state, id) {
      const flags = state.flags.slice();
      data.flags.forEach(([, initial, regional], index) => {
        if (regional) setFlag(flags, index, initial);
      });
      const [x, y, layer] = defaultArrival({ flags }, id);
      Object.assign(state, { scene: id, flags, x, y, layer });
    }

    function decode(buffer) {
      const bytes = new Uint8Array(buffer).slice();
      if (bytes.length !== fileSize) throw new Error('這不是支援的 Save1.sav–Save8.sav 存檔格式。');
      const view = new DataView(bytes.buffer);
      let sum = 0;
      for (let i = 0; i < payloadSize; i++) {
        sum += bytes[i];
        bytes[i] ^= 0x15;
      }
      if (sum !== view.getUint32(payloadSize, true)) throw new Error('存檔校驗碼不符，檔案可能受損。');
      const int = offset => view.getInt32(offset, true);
      const nameEnd = bytes.indexOf(0, sceneAt);
      if (nameEnd < sceneAt || nameEnd >= flagsAt) throw new Error('存檔的場景名稱格式有誤。');
      const scene = String.fromCharCode(...bytes.subarray(sceneAt, nameEnd)).toUpperCase().replace(/\.TXT$/, '');
      const slotTotal = int(12);
      if (!scenes.has(scene) || slotTotal < 1 || slotTotal > partyLimit) {
        throw new Error('存檔中的場景或隊伍資料不受支援。');
      }
      const slots = Array.from({ length: slotCount }, (_, i) => {
        const header = 16 + 12 * i;
        const words = Array.from({ length: recordSize / 4 }, (_, word) => int(recordsAt + i * recordSize + word * 4));
        return { id: int(header), level: int(header + 4), exp: int(header + 8), words };
      });
      const party = slots.slice(0, slotTotal);
      const ids = party.map(slot => slot.id);
      if (ids[0] !== 0 || new Set(ids).size !== ids.length || slots.some(slot => !data.party[slot.id]) ||
          party.some(slot => slot.level < 1 || slot.level > levelLimit || slot.words[10] < 0 || slot.words[10] > skillLimit)) {
        throw new Error('存檔的隊員、等級或特技資料不符合原版格式。');
      }
      return {
        bytes, slots, party, reserve: slots[4], scene, x: Math.trunc(int(0) / 25), y: Math.trunc(int(4) / 20),
        layer: int(8), money: int(moneyAt), flags: bytes.slice(flagsAt, eventAt),
        bag: Array.from({ length: bagSize }, (_, index) => [int(bagAt + index * 8), int(bagAt + index * 8 + 4)]),
      };
    }

    function statsFor(slot) {
      return statWords.map(word => slot.words[word]);
    }

    function skillsFor(slot) {
      return slot.words.slice(11, 11 + slot.words[10]);
    }

    function setSkills(slot, skills) {
      slot.words[10] = skills.length;
      skills.forEach((id, index) => { slot.words[11 + index] = id; });
    }

    function setStats(slot, stats) {
      statWords.forEach((word, index) => { slot.words[word] = stats[index]; });
      slot.words[5] = Math.min(slot.words[5], slot.words[6]);
      slot.words[7] = Math.min(slot.words[7], slot.words[8]);
    }

    function setLevel(slot, level) {
      number(level, 1, levelLimit, '等級');
      if (level === slot.level) return;
      slot.level = level;
      slot.exp = data.exp[level - 1];
      setStats(slot, statsFor(slot).map((value, i) => Math.min(value, data.party[slot.id].limits[level - 1][i])));
    }

    function newMember(id, level) {
      const person = data.party[id];
      const stats = person.base.slice();
      // The recruit routine uses average growth and the new level in the HP/TP denominators.
      for (let next = 2; next <= level; next++) {
        person.growth.forEach((value, index) => { stats[index] += value + 1; });
        stats[5] += Math.floor(Math.sqrt(Math.floor(100 * (stats[1] + stats[4]) / (next + 4)))) + 3;
        stats[6] += Math.floor(Math.sqrt(Math.floor(100 * (stats[3] + stats[4]) / (next + 128)))) + 1;
      }
      const slot = { id, level, exp: data.exp[level - 1], words: Array(30).fill(0) };
      setStats(slot, stats);
      slot.words[5] = stats[5];
      slot.words[7] = stats[6];
      slot.words[9] = person.critical;
      slot.words.splice(27, 3, ...person.initialGear);
      setSkills(slot, [...new Set([...person.initialSkills,
        ...person.learning.filter(([, spirit]) => level > 1 && stats[3] >= spirit).map(([skill]) => skill)])]);
      return slot;
    }

    function addMember(state, id) {
      if (state.party.length >= partyLimit) throw new Error('隊伍最多可有 4 人。');
      if (!data.party[id] || state.party.some(slot => slot.id === id)) throw new Error('請選擇尚未入隊的角色。');
      const slot = state.reserve.id === id && state.reserve.level >= 1 && state.reserve.level <= levelLimit
        ? { ...state.reserve, words: state.reserve.words.slice() }
        : newMember(id, number(state.party[0].level, 1, levelLimit, '高天翔的等級'));
      state.party.push(slot);
      return slot;
    }

    function removeMember(state, index) {
      number(index, 1, state.party.length - 1, '隊員位置');
      [state.reserve] = state.party.splice(index, 1);
    }

    function validateMember(slot, original) {
      const person = data.party[slot.id];
      const limits = person.limits[number(slot.level, 1, levelLimit, '等級') - 1];
      statsFor(slot).forEach((value, index) =>
        number(value, index === 5 ? 1 : 0, limits[index], `${person.name}的${statNames[index]}`));
      number(slot.words[5], 0, slot.words[6], `${person.name}的目前 HP`);
      number(slot.words[7], 0, slot.words[8], `${person.name}的目前 TP`);
      // At level 60 the native XP routine can still subtract from the stored counter.
      if (slot.level < levelLimit || slot.exp !== original?.exp || slot.level !== original?.level) {
        number(slot.exp, 0, data.exp[slot.level - 1], `${person.name}的升級所需經驗`);
      }
      const skills = skillsFor(slot);
      if (!original || !sameValues(skills, skillsFor(original))) {
        number(slot.words[10], 0, skillLimit, `${person.name}的特技數量`);
        if (new Set(skills).size !== skills.length || skills.some(id => !person.skills.includes(id))) {
          throw new Error(`${person.name}的特技清單含有重複或原版無法取得的特技。`);
        }
      }
      for (let i = 0; i < 3; i++) {
        const gear = slot.words[27 + i];
        if (gear !== -1 && gear !== original?.words[27 + i] && !person.gear[i].includes(gear)) {
          throw new Error(`${person.name}無法裝備選取的物品。`);
        }
      }
    }

    function encode(state, original) {
      const bytes = original.bytes.slice();
      const view = new DataView(bytes.buffer);
      const write = (offset, value) => view.setInt32(offset, value, true);
      number(state.party.length, 1, partyLimit, '隊伍人數');
      if (state.party[0].id !== 0 || new Set(state.party.map(slot => slot.id)).size !== state.party.length) {
        throw new Error('高天翔須保留在首位，隊伍成員不可重複。');
      }
      write(12, state.party.length);
      const slots = [...state.slots];
      state.party.forEach((slot, i) => {
        validateMember(slot, [...original.party, original.reserve].find(row => row.id === slot.id));
        slots[i] = slot;
      });
      slots[4] = state.reserve;
      slots.forEach((slot, i) => {
        const start = 16 + 12 * i;
        write(start, slot.id);
        write(start + 4, slot.level);
        write(start + 8, slot.exp);
        slot.words.forEach((value, word) => write(recordsAt + i * recordSize + word * 4, value));
      });
      const relocated = state.scene !== original.scene ||
        !sameValues([state.x, state.y, state.layer], [original.x, original.y, original.layer]);
      const layer = layersFor(state, state.scene)[state.layer];
      if (!relocated && layersFor(original, original.scene)[original.layer]?.enabled && !layer?.enabled) {
        throw new Error('旗標變更後，目前所在圖層已關閉。請選擇新的位置。');
      }
      if (relocated) {
        if (!walkable(layer, state.x, state.y)) throw new Error('指定座標超出圖層範圍，或位於不可通行的地格。');
        write(0, state.x * 25);
        write(4, state.y * 20);
        write(8, state.layer);
      }
      if (state.scene !== original.scene) {
        bytes.fill(0, sceneAt, flagsAt);
        bytes.set(new TextEncoder().encode(state.scene + '.TXT'), sceneAt);
        bytes.fill(0, timerAt, sceneAt);
        bytes.fill(0, eventAt, payloadSize);
      }
      bytes.set(state.flags, flagsAt);
      write(moneyAt, number(state.money, 0, moneyLimit, '金錢'));
      state.bag.forEach(([id, quantity], index) => {
        if (!sameValues([id, quantity], original.bag[index])) {
          number(id, 0, data.items.length - 1, '道具編號');
          number(quantity, 0, stackLimit, '每格道具數量');
          write(bagAt + index * 8, id);
          write(bagAt + index * 8 + 4, quantity);
        }
      });
      let sum = 0;
      for (let i = 0; i < payloadSize; i++) {
        bytes[i] ^= 0x15;
        sum += bytes[i];
      }
      view.setUint32(payloadSize, sum, true);
      return bytes;
    }

    return { data, scenes, flagOn, setFlag, layersFor, arrivalsFor, changeScene, decode, encode, setLevel, newMember,
      addMember, removeMember, setStats, statsFor, setSkills, skillsFor, walkable, statNames, statWords,
      levelLimit, partyLimit, skillLimit, stackLimit, moneyLimit, fileSize };
  };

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
    format ??= window.createSchoolSaveFormat(window.SCHOOL_SAVE_DATA);
    const { data } = format;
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
