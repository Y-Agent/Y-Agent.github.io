'use strict';

const root = document.documentElement;
const themeButton = document.querySelector('#theme-toggle');
function setTheme(theme) {
  root.dataset.theme = theme;
  themeButton.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`);
  document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#191919' : '#ffffff';
}
try { if (localStorage.getItem('sudoku-blog-theme') === 'dark') setTheme('dark'); } catch {}
themeButton.addEventListener('click', () => {
  const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(theme);
  try { localStorage.setItem('sudoku-blog-theme', theme); } catch {}
});

const sections = [...document.querySelectorAll('.article-section')];
const tocLinks = [...document.querySelectorAll('.contents nav a')];
let scrollQueued = false;
function updateContents() {
  const current = [...sections].reverse().find(section => section.getBoundingClientRect().top <= 160);
  for (const link of tocLinks) {
    if (current && link.hash === `#${current.id}`) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  scrollQueued = false;
}
window.addEventListener('scroll', () => { if (!scrollQueued) { scrollQueued = true; requestAnimationFrame(updateContents); } }, { passive: true });
updateContents();
document.querySelectorAll('.mobile-toc a').forEach(link => link.addEventListener('click', () => { document.querySelector('.mobile-toc').open = false; }));

const dialog = document.querySelector('#figure-dialog');
const dialogImage = document.querySelector('#dialog-image');
const imageWrap = document.querySelector('.dialog-image-wrap');
const zoom = document.querySelector('#figure-zoom');
function resetZoom() { imageWrap.classList.remove('zoomed'); zoom.textContent = 'Zoom in'; zoom.setAttribute('aria-pressed', 'false'); }
document.querySelectorAll('.figure-open').forEach(button => button.addEventListener('click', () => {
  dialogImage.src = button.dataset.image;
  dialogImage.alt = button.querySelector('img').alt;
  document.querySelector('#figure-dialog-title').textContent = button.dataset.title;
  resetZoom();
  dialog.showModal();
}));
document.querySelector('#figure-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
zoom.addEventListener('click', () => {
  const zoomed = imageWrap.classList.toggle('zoomed');
  zoom.textContent = zoomed ? 'Fit to screen' : 'Zoom in';
  zoom.setAttribute('aria-pressed', String(zoomed));
});

const frame = document.querySelector('#sudoku-demo');
const childOrigin = new URL(frame.src, location.href).origin;
const send = message => frame.contentWindow?.postMessage(message, childOrigin === 'null' ? '*' : childOrigin);
window.addEventListener('message', event => {
  if (event.source !== frame.contentWindow || event.origin !== childOrigin) return;
  if (event.data?.type !== 'sudoku-demo-resize' || typeof event.data.height !== 'number' || !Number.isFinite(event.data.height)) return;
  const height = Math.ceil(Math.max(300, Math.min(12000, event.data.height)));
  if (Math.abs(frame.getBoundingClientRect().height - height) > 1) frame.style.height = `${height}px`;
});
let demoVisible = false;
frame.addEventListener('load', () => { send({ type: 'sudoku-demo-measure' }); send({ type: 'sudoku-demo-visibility', visible: demoVisible && !document.hidden }); });
new IntersectionObserver(entries => {
  demoVisible = entries[0].isIntersecting;
  send({ type: 'sudoku-demo-visibility', visible: demoVisible && !document.hidden });
}, { threshold: 0 }).observe(frame);
document.addEventListener('visibilitychange', () => send({ type: 'sudoku-demo-visibility', visible: demoVisible && !document.hidden }));
