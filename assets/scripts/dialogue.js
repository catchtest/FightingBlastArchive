'use strict';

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
  const speaker = stage.querySelector('.school-talk-speaker');
  const text = stage.querySelector('.school-talk-text');
  const lines = text.querySelector('p');
  const button = stage.querySelector('button');
  let page = 0;
  let lastPage = 0;

  function scroll(behavior = 'instant') {
    text.scrollTo({ top: page * parseFloat(getComputedStyle(text).lineHeight) * 4, behavior });
  }

  function resize(toLast = false) {
    if (!stage.clientWidth) return;
    stage.style.setProperty('--sprite-scale', String(stage.clientWidth / 319));
    const lineHeight = parseFloat(getComputedStyle(text).lineHeight);
    if (!lineHeight) return;
    lines.style.paddingBottom = '';
    const count = Math.round(lines.getBoundingClientRect().height / lineHeight);
    lastPage = Math.max(0, Math.ceil(count / 4) - 1);
    lines.style.paddingBottom = `${Math.max(0, (lastPage + 1) * 4 - count) * lineHeight}px`;
    page = toLast ? lastPage : Math.min(page, lastPage);
    scroll();
  }

  button.addEventListener('click', event => { event.stopPropagation(); next(); });
  return {
    stage, button, resize,
    get page() { return stage.hidden ? 0 : page; },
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
      lines.textContent = line.text || '';
      lines.dataset.leadingQuote = String(/^[『「]/u.test(lines.textContent));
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
