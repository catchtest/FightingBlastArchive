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

  window.createSchoolSaveFormat = data => {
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

    return { scenes, flagOn, setFlag, layersFor, arrivalsFor, changeScene, decode, encode, setLevel, newMember,
      addMember, removeMember, setStats, statsFor, setSkills, skillsFor, walkable, statNames, statWords,
      levelLimit, partyLimit, skillLimit, stackLimit, moneyLimit, fileSize };
  };
})();
