'use strict';

let schoolDialogueFont;
window.loadSchoolDialogueFont = function () {
  if (!schoolDialogueFont) {
    const url = new URL('assets/fonts/SchoolWord.woff2', document.baseURI);
    const font = new FontFace('School Word', `url("${url}") format("woff2")`);
    schoolDialogueFont = font.load().then(() => document.fonts.add(font)).catch(error => {
      schoolDialogueFont = undefined;
      throw error;
    });
  }
  return schoolDialogueFont;
};

window.createSchoolTalk = function (host, portraitMarkup, next) {
  const stage = document.createElement('div');
  stage.className = 'school-talk-stage';
  stage.innerHTML = `
    <div class="school-talk-portrait" hidden></div>
    <div class="school-talk-panel">
      <div class="school-talk-art" aria-hidden="true">
        <span class="school-talk-piece school-talk-fill"></span>
        <span class="school-talk-piece school-talk-tab"></span>
        <span class="school-talk-piece school-talk-outline"></span>
      </div>
      <b class="school-talk-speaker"></b>
      <div class="school-talk-text"><p aria-live="polite"></p></div>
      <button type="button" class="school-talk-next" aria-label="繼續對話">
        <span class="school-talk-piece school-talk-arrow" aria-hidden="true"></span>
      </button>
    </div>`;
  host.append(stage);
  const portrait = stage.querySelector('.school-talk-portrait');
  const panel = stage.querySelector('.school-talk-panel');
  const speaker = stage.querySelector('.school-talk-speaker');
  const text = stage.querySelector('.school-talk-text');
  const lines = text.querySelector('p');
  const button = stage.querySelector('button');
  let page = 0;
  let lastPage = 0;

  function scroll(behavior = 'instant') {
    stage.classList.toggle('school-talk-more', page < lastPage);
    text.scrollTo({ top: page * parseFloat(getComputedStyle(text).lineHeight) * 4, behavior });
  }

  function resize(toLast = false) {
    if (!stage.clientWidth) return;
    stage.style.setProperty('--sprite-scale', String(stage.clientWidth / 319));
    const lineHeight = parseFloat(getComputedStyle(text).lineHeight);
    if (!lineHeight) return;
    lines.style.paddingBottom = '';
    // Measure in layout pixels, before the story screen is scaled to the viewport.
    const count = Math.round(lines.offsetHeight / lineHeight);
    lastPage = Math.max(0, Math.ceil(count / 4) - 1);
    lines.style.paddingBottom = `${Math.max(0, (lastPage + 1) * 4 - count) * lineHeight}px`;
    page = toLast ? lastPage : Math.min(page, lastPage);
    scroll();
  }

  button.addEventListener('click', event => { event.stopPropagation(); next(); });
  return {
    stage, button, resize,
    get page() { return stage.hidden ? 0 : page; },
    get pageCount() { return stage.hidden ? 1 : lastPage + 1; },
    show(line, toLast = false, startPage = 0) {
      stage.hidden = !line;
      if (!line) return;
      speaker.textContent = line.speaker || '';
      stage.classList.toggle('school-talk-anonymous', !line.speaker);
      stage.classList.toggle('school-talk-caption', Number.isInteger(line.captionOffset));
      stage.style.setProperty('--caption-offset', String(line.captionOffset ?? 0));
      const markup = line.portrait ? portraitMarkup(line.portrait) : '';
      portrait.hidden = !markup;
      portrait.innerHTML = markup;
      panel.hidden = !line.text && Number.isInteger(line.captionOffset);
      // Original dialogue draws an ASCII underscore as a blank glyph.
      const displayText = (line.text || '').replaceAll('_', ' ');
      const quoted = /^[『「]/u.test(displayText);
      const caption = Number.isInteger(line.captionOffset);
      const mapDialogue = host.classList.contains('school-talk');
      const alignQuote = quoted && !line.captionIndent?.[0] && !caption;
      // A prose caption can start with a larger inset and use two blank cells on every continuation.
      const indents = line.captionIndent || [];
      const alignCaption = caption && !quoted && indents[0] > 2 && indents.slice(1).every(cells => cells === 2);
      lines.textContent = displayText.split('\n').map((value, i) => {
        const cells = alignCaption ? indents[0] : (indents[i] || 0);
        // Map conversations store the same scripted line breaks without indent metadata.
        const mapContinuation = mapDialogue && value && !/^[\s『「]/u.test(value);
        const hanging = alignQuote && i > 0 && (cells === 2 || (!line.captionIndent && mapContinuation));
        const indent = hanging ? '\t' : (caption ? '\t' : ' ').repeat(cells);
        return indent + value;
      }).join('\n');
      page = startPage;
      resize(toLast);
    },
    turn(direction, instant = false) {
      if (stage.hidden || page + direction < 0 || page + direction > lastPage) return false;
      page += direction;
      scroll(instant || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');
      return true;
    }
  };
};
