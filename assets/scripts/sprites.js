'use strict';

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

  function sprite(rect, label = '', scale = 1) {
    const sheet = sheetFor(rect);
    if (!sheet) return '';
    const [, x, y, width, height] = rect;
    const factor = Number.isFinite(scale) && scale > 0 && scale <= 3 ? scale : 1;
    const url = new URL(sheet.image, document.baseURI).href.replace(/["\\]/g, '\\$&');
    const style = [
      `--sprite-width:${width}px`, `--sprite-height:${height}px`,
      `--sprite-x:${-x}px`, `--sprite-y:${-y}px`,
      `--sheet-width:${sheet.width}px`, `--sheet-height:${sheet.height}px`,
      `--sprite-image:url("${url}")`, `--sprite-default-scale:${factor}`
    ].join(';');
    return `<span class="pixel-sprite"${label ? ` role="img" aria-label="${h(label)}"` : ' aria-hidden="true"'} style="${h(style)}"></span>`;
  }

  function img(src, alt = '', options = '', allowSprite = true) {
    const safe = local(src);
    if (!safe) return '';
    const packed = allowSprite && sprite(spriteData.images?.[safe], alt);
    return packed || `<img src="${h(safe)}" alt="${h(alt)}" ${options}>`;
  }

  return { h, local, sheetFor, sprite, img };
};
