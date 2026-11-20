'use strict';

window.loadSchoolForegrounds = function (scene, loadScript) {
  const index = window.SCHOOL_MAP_FOREGROUNDS;
  if (index && index[scene] === null) {
    return loadScript(`assets/data/map-foregrounds/${encodeURIComponent(scene)}.js`);
  }
};

window.schoolForegroundTiles = function (scene, background) {
  const row = window.SCHOOL_MAP_FOREGROUNDS?.[scene];
  return row?.states[background] ?? row?.tiles ?? [];
};

window.schoolForegroundStyle = function (depth, mode, power) {
  const color = mode === 2 ? `;opacity:${(16 - power) / 16}`
    : mode === 4 ? ';mix-blend-mode:plus-lighter' : '';
  return `z-index:${depth * 3}${color}`;
};

window.schoolMapActorDepth = function (scene, actor, y, event) {
  const foreground = window.SCHOOL_MAP_FOREGROUNDS?.[scene];
  const layer = event === undefined ? foreground?.characters[`${actor.x},${actor.y}`] : foreground?.events[event];
  return ((foreground?.depths[layer ?? 0] ?? 10000) + y + 2) * 3 + 2;
};
