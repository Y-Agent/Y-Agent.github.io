// The adapter only sizes the iframe and pauses playback when it is out of view.
// No model data, recorded decisions, or environment transitions are changed.
const embedded = window.parent !== window;
const targetOrigin = location.origin === 'null' ? '*' : location.origin;
let pendingFrame = 0;
let previousHeight = 0;

function sendHeight(force = false) {
  if (!embedded) return;
  const height = Math.ceil(document.body.getBoundingClientRect().height);
  if (height < 1 || (!force && height === previousHeight)) return;
  previousHeight = height;
  window.parent.postMessage({ type: 'sudoku-demo-resize', height }, targetOrigin);
}

function scheduleHeight() {
  if (pendingFrame) return;
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = 0;
    sendHeight();
  });
}

function pausePlayback() {
  const play = document.getElementById('play');
  const label = document.getElementById('play-label');
  if (play && !play.disabled && label?.textContent.trim() === 'Pause') {
    play.click();
  }
}

if (embedded) {
  const observer = new ResizeObserver(scheduleHeight);
  observer.observe(document.body);
  window.addEventListener('resize', scheduleHeight);
  window.addEventListener('load', () => sendHeight(true));
  document.fonts?.ready.then(scheduleHeight);
  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== location.origin) return;
    if (event.data?.type === 'sudoku-demo-measure') sendHeight(true);
    if (event.data?.type === 'sudoku-demo-visibility' && event.data.visible === false) {
      pausePlayback();
    }
  });
  sendHeight(true);
}
