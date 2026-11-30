'use strict';

function storyStorageKey(name) {
  return `school-story-${name}:${new URL(document.baseURI).pathname}`;
}

function readStoryPreference(name) {
  try { return localStorage.getItem(storyStorageKey(name)); } catch { return null; }
}

window.mountSchoolStoryIndex = function (main) {
  const index = main.querySelector('.story-index');
  let saved;
  try { saved = JSON.parse(readStoryPreference('position')); } catch { return; }
  if (!index || !saved || !Number.isInteger(saved.frame) || saved.frame < 0) return;
  const chapter = [...index.querySelectorAll('.page-index a')]
    .find(link => new URL(link.href).searchParams.get('id') === saved.chapter);
  if (!chapter) return;
  const target = new URL(chapter.href);
  target.searchParams.set('frame', saved.frame);
  target.searchParams.set('page', Number.isInteger(saved.page) && saved.page > 0 ? saved.page : 0);
  if (saved.timeline) target.searchParams.set('timeline', saved.timeline);
  const resume = document.createElement('a');
  resume.className = 'button story-resume';
  resume.href = target.href;
  resume.textContent = `繼續上次觀看・${chapter.textContent}`;
  index.querySelector('h1').after(resume);
};
