'use strict';

const bar = document.querySelector('.reading-bar');
if (bar) {
  const contents = bar.querySelector('details');
  const label = bar.querySelector('.where');
  const progress = bar.querySelector('.progress');
  const prose = document.querySelector('.prose');
  const chapters = [...prose.querySelectorAll('h2')];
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
