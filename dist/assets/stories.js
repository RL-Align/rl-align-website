'use strict';

const bar = document.querySelector('.reading-bar');
if (bar) {
  const contents = bar.querySelector('details');
  const label = bar.querySelector('.where');
  const progress = bar.querySelector('.progress');
  const translation = bar.querySelector('.languages a:not([aria-current])');
  const prose = document.querySelector('.prose');
  const chapters = [...prose.querySelectorAll('h2')];
  const otherEdition = translation?.href;
  const readingLine = () => Math.max(bar.offsetHeight, parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0) + 2;
  function updateReadingPosition() {
    const { top, height } = prose.getBoundingClientRect();
    const fraction = (bar.offsetHeight - top) / Math.max(1, height - innerHeight + bar.offsetHeight);
    progress.style.transform = 'scaleX(' + Math.max(0, Math.min(1, fraction)) + ')';
    const line = readingLine();
    const current = chapters.filter(h => h.getBoundingClientRect().top <= line).pop();
    const title = current ? current.lastChild.textContent : '';
    if (label.textContent !== title) label.textContent = title;
  }
  function linkTranslation() {
    const line = readingLine();
    const first = [...prose.children].find(el => el.getBoundingClientRect().bottom > line);
    translation.href = otherEdition + (bar.getBoundingClientRect().top <= 1 && first ? '#' + first.id : '');
  }
  translation?.addEventListener('focus', linkTranslation);
  translation?.addEventListener('click', linkTranslation);
  document.addEventListener('click', event => {
    if (event.target.closest('a') || !contents.contains(event.target)) contents.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && contents.open) {
      contents.open = false;
      contents.querySelector('summary').focus();
    }
  });
  addEventListener('scroll', updateReadingPosition, { passive: true });
  addEventListener('resize', updateReadingPosition);
  addEventListener('load', updateReadingPosition);
  updateReadingPosition();
}
