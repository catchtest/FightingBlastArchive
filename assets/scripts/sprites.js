'use strict';

const schoolMapGrids = new Map();
window.schoolMapGrid = function (path) {
  if (schoolMapGrids.has(path)) return schoolMapGrids.get(path);
  const entry = window.SCHOOL_MAP_TILES?.maps[path];
  if (!entry) return null;
  const { edge } = window.SCHOOL_MAP_TILES;
  const [width, height, indices] = entry;
  const columns = Math.ceil(width / edge);
  const stem = path.split('/').at(-1).replace(/\.webp$/, '');
  const tiles = indices.map((number, index) => {
    const x = (index % columns) * edge, y = Math.floor(index / columns) * edge;
    return { x, y, width: Math.min(edge, width - x), height: Math.min(edge, height - y),
      src: `assets/images/map-tiles/${stem}/${number}.webp` };
  });
  const grid = { width, height, tiles };
  schoolMapGrids.set(path, grid);
  return grid;
};

window.createSchoolImages = function (spriteData) {
  const h = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const local = value => typeof value === 'string' && value && !/^(?:[A-Za-z][\w+.-]*:|[/\\])|(?:^|[/\\])\.\.(?:[/\\]|$)/.test(value) ? value : '';

  function sheetFor(rect) {
    const [index, x, y, width, height] = Array.isArray(rect) ? rect : [];
    const sheet = spriteData.sheets?.[index];
    if (!sheet || !local(sheet.image) || ![index, x, y, width, height].every(Number.isInteger) ||
        index < 0 || x < 0 || y < 0 || width <= 0 || height <= 0 ||
        x + width > sheet.width || y + height > sheet.height) return null;
    return sheet;
  }

  function sprite(rect, label = '', scale = 1, lazy = false) {
    const sheet = sheetFor(rect);
    if (!sheet) return '';
    const [, x, y, width, height] = rect;
    const factor = Number.isFinite(scale) && scale > 0 && scale <= 3 ? scale : 1;
    const url = new URL(sheet.image, document.baseURI).href.replace(/["\\]/g, '\\$&');
    const style = [
      `--sprite-width:${width}px`, `--sprite-height:${height}px`,
      `--sprite-x:${-x}px`, `--sprite-y:${-y}px`,
      `--sheet-width:${sheet.width}px`, `--sheet-height:${sheet.height}px`,
      `--sprite-default-scale:${factor}`,
      ...(lazy ? [] : [`background-image:url("${url}")`])
    ].join(';');
    const deferred = lazy ? ` data-sprite-src="${h(url)}"` : '';
    return `<span class="pixel-sprite"${label ? ` role="img" aria-label="${h(label)}"` : ' aria-hidden="true"'}${deferred} style="${h(style)}"></span>`;
  }

  function img(src, alt = '', options = '', allowSprite = true) {
    const safe = local(src);
    if (!safe) return '';
    const packed = allowSprite && sprite(spriteData.images?.[safe], alt, 1, options.includes('loading="lazy"'));
    if (packed) return packed;
    const loading = /\bloading=/.test(options) ? '' : ' loading="lazy"';
    const decoding = /\bdecoding=/.test(options) ? '' : ' decoding="async"';
    return `<img src="${h(safe)}" alt="${h(alt)}"${loading}${decoding} ${options}>`;
  }

  return { h, local, sheetFor, sprite, img };
};
