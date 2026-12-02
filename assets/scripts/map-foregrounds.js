'use strict';

window.schoolForegroundImage = function (id) {
  return `assets/images/map-foregrounds/${id}.webp`;
};

window.schoolForegroundTiles = function (scene, background) {
  const row = window.SCHOOL_MAP_FOREGROUNDS?.[scene];
  const mapImages = 'assets/images/maps/';
  const state = background?.startsWith(mapImages) ? background.slice(mapImages.length) : '';
  return row?.states[state] ?? row?.tiles ?? [];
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
