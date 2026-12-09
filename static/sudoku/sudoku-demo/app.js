/* Real, recorded model runs. No solver or synthetic model outputs run in the browser. */
'use strict';
import { buildReplay, boundedCursor, decisionCursor, positionDelay } from './playback.js';

const $ = (id) => document.getElementById(id);
const state = { manifest: null, trace: null, index: 0, inspected: null, playing: false,
  phase: 'observe', event: null, view: null, replay: null, cursor: 0,
  original: false, loading: false, timer: null, loadToken: 0, cache: new Map() };
const percent = (p) => !Number.isFinite(p) ? '—' : p === 0 ? '0%' : p < .00001 ? '<0.001%' : p > .99999 && p < 1 ? '>99.999%' : `${(p * 100).toLocaleString(undefined, { maximumFractionDigits: p < .01 ? 3 : 2 })}%`;
const coord = (cell) => `r${Math.floor(cell / 9) + 1} · c${cell % 9 + 1}`;
const longCoord = (cell) => `row ${Math.floor(cell / 9) + 1}, column ${cell % 9 + 1}`;
const isCell = (n) => Number.isInteger(n) && n >= 0 && n < 81;
const filled = (grid) => grid.filter(n => n !== 0).length;
const modelFrame = () => state.trace?.frames[state.index];
const isTerminal = (frame = modelFrame()) => !frame?.action;
const largest = (values) => values.reduce((best, value, i) => value > values[best] ? i : best, 0);
const softmax = (values) => { const max = Math.max(...values); const exp = values.map(v => Math.exp(v - max)); const sum = exp.reduce((a, b) => a + b, 0); return exp.map(v => v / sum); };
const knownOrigins = (grid) => grid.map(v => v ? 'clue' : 'empty');

function initialCandidates(grid) {
  return grid.map((value, cell) => {
    if (value) return [];
    const row = Math.floor(cell / 9), col = cell % 9, used = new Set();
    for (let i = 0; i < 81; i++) {
      if (Math.floor(i / 9) === row || i % 9 === col ||
        (Math.floor(i / 27) === Math.floor(row / 3) && Math.floor((i % 9) / 3) === Math.floor(col / 3))) used.add(grid[i]);
    }
    return Array.from({ length: 9 }, (_, i) => i + 1).filter(d => !used.has(d));
  });
}

function boardView() {
  if (state.view) return state.view;
  if (state.original && state.trace) return { grid: state.trace.initial,
    candidates: initialCandidates(state.trace.initial), origins: knownOrigins(state.trace.initial) };
  return modelFrame();
}

function attentionCell(frame = modelFrame()) {
  return frame?.attention?.length === 83 ? largest(frame.attention.slice(1, 82)) : null;
}

function inspectedCell(frame = modelFrame()) {
  if (isCell(state.inspected)) return state.inspected;
  if (isCell(frame?.action?.cell)) return frame.action.cell;
  const attn = attentionCell(frame);
  if (isCell(attn)) return attn;
  return frame?.grid?.findIndex(n => n === 0) >= 0 ? frame.grid.findIndex(n => n === 0) : 0;
}

function makeGrids() {
  for (let cell = 0; cell < 81; cell++) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'cell loading';
    button.dataset.cell = cell; button.setAttribute('aria-label', `${longCoord(cell)}, loading`);
    button.disabled = true; button.addEventListener('click', () => inspect(cell)); $('board').append(button);
    const heat = document.createElement('button'); heat.type = 'button'; heat.className = 'heat-cell';
    heat.dataset.cell = cell; heat.disabled = true; heat.setAttribute('aria-label', `${longCoord(cell)}, no attention available`);
    heat.addEventListener('click', () => inspect(cell)); $('attention-grid').append(heat);
  }
  for (let digit = 1; digit <= 9; digit++) {
    const col = document.createElement('div'); col.className = 'digit-column';
    col.innerHTML = `<div class="bar-area"><div class="bar-fill"><span class="bar-percent"></span></div></div><span class="bar-number">${digit}</span>`;
    $('digit-bars').append(col);
  }
}

function inspect(cell) {
  if (!state.trace || state.loading) return;
  state.inspected = cell; render();
}

function renderBoard() {
  const frame = modelFrame(), view = boardView(); if (!view) return;
  const cellInspected = inspectedCell(frame), attn = state.original ? null : attentionCell(frame);
  const changes = new Set();
  if (state.phase === 'update' && state.event) {
    if (isCell(state.event.cell)) changes.add(state.event.cell);
    if (Array.isArray(state.event.cells)) state.event.cells.forEach(c => { if (isCell(c)) changes.add(c); });
    if (Array.isArray(state.event.updates)) state.event.updates.forEach(update => { if (isCell(update.cell)) changes.add(update.cell); });
    if (state.event.kind === 'restore' && frame) for (let i = 0; i < 81; i++) if (frame.grid[i] !== view.grid[i]) changes.add(i);
  }
  [...$('board').children].forEach((button, cell) => {
    const value = view.grid[cell], origin = view.origins?.[cell] || (state.trace.initial[cell] ? 'clue' : value ? 'environment' : 'empty');
    const candidates = view.candidates?.[cell] || [];
    const choice = !state.original && frame?.action?.kind === 'place' && frame.action.cell === cell;
    button.className = `cell ${origin}`;
    if (choice) button.classList.add('model-choice');
    if (cell === cellInspected && !state.original && !isTerminal(frame)) button.classList.add('inspected');
    if (cell === attn) button.classList.add('attended');
    if (changes.has(cell)) button.classList.add(state.event?.kind === 'restore' ? 'restored' : 'changed');
    if (!value && candidates.length === 0) button.classList.add('dead-end');
    button.disabled = state.loading;
    button.setAttribute('aria-pressed', cell === cellInspected ? 'true' : 'false');
    button.setAttribute('aria-label', `${longCoord(cell)}: ${value ? `digit ${value}, ${origin === 'clue' ? 'given clue' : origin === 'model' ? 'model placement' : 'environment singleton fill'}` : candidates.length ? `empty, candidates ${candidates.join(', ')}` : 'empty, no candidates'}`);
    if (value) button.innerHTML = `<span class="value">${value}</span>`;
    else {
      const pencil = document.createElement('span'); pencil.className = 'pencil-grid'; pencil.setAttribute('aria-hidden', 'true');
      for (let digit = 1; digit <= 9; digit++) { const span = document.createElement('span');
        if (candidates.includes(digit)) span.textContent = digit;
        if (choice && frame.action.digit === digit) span.className = 'chosen-digit';
        pencil.append(span);
      }
      button.replaceChildren(pencil);
    }
  });
}

function modelAvailable() { return !state.original && !isTerminal() && Array.isArray(modelFrame()?.logits); }

function renderAttention() {
  const frame = modelFrame(), available = modelAvailable() && frame.attention?.length === 83;
  const top = available ? attentionCell(frame) : null, inspected = inspectedCell(frame);
  [...$('attention-grid').children].forEach((button, cell) => {
    const p = available ? frame.attention[cell + 1] : 0;
    const rgb = [Math.round(237 - 215 * p), Math.round(243 - 109 * p), Math.round(244 - 114 * p)];
    button.style.backgroundColor = available ? `rgb(${rgb.join(',')})` : '#f0f3f6';
    button.style.color = p > .5 ? '#fff' : '#657e87';
    button.className = 'heat-cell';
    if (cell === top) button.classList.add('highest');
    if (available && cell === inspected) button.classList.add('selected');
    button.disabled = !available;
    const count = frame?.candidates?.[cell]?.length || 0;
    button.textContent = '';
    button.title = available ? `${longCoord(cell)} · attention ${percent(p)} · ${frame.grid[cell] ? `filled with ${frame.grid[cell]}` : `${count} candidates`}` : 'No model call at this stage';
    button.setAttribute('aria-label', button.title);
  });
  $('attention-cell').textContent = available ? coord(top) : state.original ? 'Before the model' : 'No further decision';
  $('attention-probability').textContent = available ? percent(frame.attention[top + 1]) : '—';
  $('attention-candidates').textContent = available ? (frame.grid[top] ? `Filled with ${frame.grid[top]}` : `${frame.candidates[top].length} candidate${frame.candidates[top].length === 1 ? '' : 's'}${frame.candidates[top].length ? `: ${frame.candidates[top].join(', ')}` : ' · dead end'}`) : state.original ? 'Initialization is performed by the environment.' : 'The model is not called after the replay ends.';
  $('special-mass').textContent = available ? percent(frame.attention[0] + frame.attention[82]) : '—';
  $('special-mass').title = available ? `BOS: ${percent(frame.attention[0])}; EOS: ${percent(frame.attention[82])}` : '';
  $('attention-inspected').textContent = available ? `Inspected cell: ${longCoord(inspected)} · attention ${percent(frame.attention[inspected + 1])}. Click a different square to compare.` : 'No attention weights are recorded at this stage.';
  $('model-state-note').textContent = state.original ? 'The environment is preparing the puzzle. The model has not been called yet.' : !available ? (frame?.status === 'solved' ? 'The puzzle is solved. There is no next model decision.' : 'The recording has ended. There is no further model output.') : state.phase === 'update' ? `Model outputs for action ${state.index + 1}, before the environment’s current updates.` : `Model outputs for the next action (${state.index + 1}).`;
  const differs = available && isCell(frame.action.cell) && frame.action.cell !== top;
  $('attention-difference').hidden = !differs;
  if (differs) $('attention-difference').textContent = `The action output selects ${coord(frame.action.cell)}. Attention’s largest weight is at another cell.`;
  renderScoreComparison(available ? frame : null);
}

function renderScoreComparison(frame) {
  const host = $('score-comparison'); host.replaceChildren();
  if (!frame?.components?.candidate || !frame.scores) { const p = document.createElement('p'); p.textContent = 'Score contributions are available at model decision states.'; host.append(p); return; }
  const cells = frame.scores.map((score, cell) => ({ score, cell })).sort((a, b) => b.score - a.score).slice(0, 2).map(v => v.cell);
  const table = document.createElement('table'); const head = document.createElement('thead');
  head.innerHTML = `<tr><th scope="col">Score contribution</th><th scope="col">${coord(cells[0])}</th><th scope="col">${coord(cells[1])}</th></tr>`; table.append(head);
  const body = document.createElement('tbody');
  const rows = [['Candidates', 'candidate'], ['Position', 'position'], ['Filled-cell value', 'value']];
  if (Array.isArray(frame.components.roundingResidual)) rows.push(['Inference rounding', 'roundingResidual']);
  rows.forEach(([label, key]) => {
    const row = document.createElement('tr'); row.innerHTML = `<td>${label}</td>${cells.map(c => `<td>${formatScore(frame.components[key]?.[c])}</td>`).join('')}`; body.append(row);
  });
  const total = document.createElement('tr');
  const baseline = typeof frame.components.baseline === 'number' ? frame.components.baseline : 0;
  total.innerHTML = `<td>Score above baseline</td>${cells.map(c => `<td>${formatScore(frame.scores[c] - baseline)}</td>`).join('')}`;
  body.append(total); table.append(body); host.append(table);
}

function formatScore(n) { return Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 }) : '—'; }

function renderActions() {
  const frame = modelFrame(), available = modelAvailable(), cell = inspectedCell(frame);
  const probabilities = available ? softmax(frame.logits.slice(cell * 9, cell * 9 + 9)) : Array(9).fill(0);
  const candidates = available ? frame.candidates[cell] : [];
  $('inspected-cell').textContent = available ? coord(cell) : 'No model call';
  $('candidate-text').textContent = available ? `${state.phase === 'update' ? 'Before this action · ' : ''}${frame.grid[cell] ? `Already filled with ${frame.grid[cell]}. All placements here are invalid.` : candidates.length ? `Candidates: ${candidates.join(', ')}` : 'No candidates. Every placement here is invalid.'}` : state.original ? 'The environment initializes the candidate sets.' : 'There is no next action at this state.';
  $('digit-caption').textContent = available ? 'For this cell, the nine bars show the model’s relative preference among digits 1–9. They sum to 100%. Pale digits are currently disallowed. The model chooses a cell and digit together.' : 'Digit probabilities appear when the model is about to choose an action.';
  $('follow-model').hidden = state.inspected === null || !available;
  [...$('digit-bars').children].forEach((col, i) => {
    const p = probabilities[i]; col.className = 'digit-column';
    if (candidates.includes(i + 1)) col.classList.add('candidate');
    if (available && frame.action.cell === cell && frame.action.digit === i + 1) col.classList.add('action-digit');
    const fill = col.querySelector('.bar-fill'); fill.style.height = `${p * 100}%`; fill.style.position = 'relative';
    col.querySelector('.bar-percent').textContent = available && p >= .005 ? percent(p) : '';
    col.title = available ? `Digit ${i + 1}: ${percent(p)} conditional on ${coord(cell)}${candidates.includes(i + 1) ? ', current candidate' : ', not a current candidate'}` : 'No model output';
  });
  $('digit-bars').setAttribute('aria-label', available ? `Conditional digit probabilities at ${longCoord(cell)}: ${probabilities.map((p, i) => `${i + 1}: ${percent(p)}`).join('; ')}` : 'No model probabilities at this stage');
  const all = available ? softmax(frame.logits) : null, revert = all?.[729];
  $('revert-probability').textContent = available ? percent(revert) : '—';
  $('revert-bar').style.width = `${available ? revert * 100 : 0}%`;
}

function renderCallout() {
  const frame = modelFrame(); if (!frame) return;
  const box = $('action-callout'); box.className = 'action-callout';
  let title = '', description = '', overline = '', symbol = '·';
  if (state.original && state.phase !== 'update') {
    box.classList.add('environment-callout'); overline = 'Before any model decision'; title = 'Start with the original clues'; symbol = '◇';
    description = 'The environment computes candidates and fills singletons. Press Play to watch initialization, or return to the first decision.';
  } else if (state.phase === 'update') {
    box.classList.add('environment-callout'); overline = state.original ? 'Environment initialization' : `Environment · after action ${state.index + 1}`;
    const event = state.event || {};
    if (event.kind === 'restore') { box.classList.add('revert'); title = 'Restore an earlier state'; symbol = '↶'; description = 'The environment undoes the latest model placement and the singleton fills that followed it. The failed candidate is excluded before search resumes.'; }
    else if (event.kind === 'singleton') { title = `Only ${event.digit} remains at ${longCoord(event.cell)}`; symbol = String(event.digit); description = 'With just one candidate left, the environment fills the cell automatically. This singleton fill adds no model action.'; }
    else if (event.kind === 'place') { title = `Place ${event.digit} at ${longCoord(event.cell)}`; symbol = String(event.digit); description = 'The environment applies the model’s assignment. It then removes that digit from the candidates in the same row, column, and box.'; }
    else if (event.kind === 'dead_end') { box.classList.add('revert'); title = 'A cell has no candidates'; symbol = '∅'; description = 'This branch cannot be completed from the current state. The next model decision can request REVERT.'; }
    else if (event.kind === 'invalid') { box.classList.add('revert'); title = 'The assignment is not legal'; symbol = '!'; description = 'The environment leaves the state unchanged. This recorded action is not corrected or replaced.'; }
    else if (event.kind === 'candidates' && event.reason === 'failed_branch') { title = `Exclude ${event.removed?.join(', ') || 'the failed digit'} at ${coord(event.cell)}`; symbol = '↶'; description = 'This choice led to a failed branch, so the environment removes it from the restored candidate set.'; }
    else { title = 'Update the candidate sets'; symbol = '◇'; description = event.removedCount ? `The environment removes ${event.removedCount} candidate${event.removedCount === 1 ? '' : 's'} ruled out by the current assignments.` : 'The environment removes choices ruled out by the current assignments and previous failed branches.'; }
    if (!state.original) description += ' Model charts show the state before this action.';
  } else if (isTerminal(frame)) {
    if (frame.status === 'solved') { box.classList.add('solved'); overline = 'Complete puzzle'; title = 'Solved. Every constraint is satisfied.'; symbol = '✓'; description = `All rows, columns, and 3×3 boxes contain 1–9, with the original clues preserved. This took ${state.index.toLocaleString()} model actions. Drag the timeline back to inspect any decision.`; }
    else { box.classList.add('revert'); overline = 'End of recorded run'; title = frame.status === 'budget' ? 'The action budget was reached' : 'The recorded run stopped'; symbol = '■'; description = 'The puzzle is not marked solved. All recorded model decisions remain available in the timeline.'; }
  } else if (frame.action.kind === 'revert') {
    box.classList.add('revert'); overline = state.phase === 'choose' ? 'The model chooses' : 'Next model action'; title = 'REVERT · request backtracking'; symbol = '↶';
    const hasDeadEnd = frame.grid.some((value, cell) => !value && frame.candidates[cell].length === 0);
    description = (hasDeadEnd ? 'An empty cell has no candidates, so this attempt cannot continue. ' : '') + 'The model asks the environment to undo the latest model placement and its consequences, then exclude the failed candidate.';
  } else if (frame.action.kind === 'invalid') {
    box.classList.add('revert'); overline = 'Next model action'; title = 'An invalid assignment'; symbol = '!'; description = 'The model’s unmasked output is recorded as predicted. The environment will leave the state unchanged.';
  } else {
    overline = state.phase === 'choose' ? 'The model chooses' : 'Next model action'; title = `Try ${frame.action.digit} at ${longCoord(frame.action.cell)}`; symbol = String(frame.action.digit);
    const count = frame.candidates[frame.action.cell]?.length || 0;
    description = `This cell has ${count} candidate${count === 1 ? '' : 's'}. The environment will place the digit, update the remaining candidates, and fill any singletons. This choice may still fail later.`;
  }
  $('action-overline').textContent = overline; $('action-title').textContent = title; $('action-description').textContent = description; $('action-symbol').textContent = symbol;
  $('board-title').textContent = state.original ? 'Original puzzle' : state.phase === 'update' ? 'Environment update' : 'Current state';
  $('step-pill').textContent = state.original ? 'Before action 1' : isTerminal(frame) ? (frame.status === 'solved' ? 'Solved' : 'Run ended') : `${state.phase === 'update' ? 'Applying action' : 'Next action:'} ${state.index + 1} of ${state.trace.frames.length - 1}`;
}

function renderControls() {
  const frame = modelFrame(), ready = !!state.trace && !!state.replay && !state.loading;
  $('reset').disabled = !ready || state.cursor === state.replay.decisionSteps[0];
  $('previous').disabled = !ready || state.cursor === 0;
  $('next').disabled = !ready || state.cursor === state.replay.steps.length - 1;
  $('next-action').disabled = !ready || (!state.original && isTerminal(frame));
  $('play').disabled = !ready;
  $('play-label').textContent = state.playing ? 'Pause' : isTerminal(frame) && !state.original ? 'Replay solve' : state.event ? 'Continue' : 'Play solve';
  $('play-icon').innerHTML = state.playing ? '<path d="M7 5h3v14H7zM14 5h3v14h-3z"/>' : '<path d="m8 5 11 7-11 7z"/>';
  document.querySelectorAll('[data-phase]').forEach(el => el.classList.toggle('active', el.dataset.phase === state.phase));
  $('step-slider').disabled = !ready; $('step-slider').max = ready ? state.trace.frames.length - 1 : 0; $('step-slider').value = state.index;
  $('step-slider').setAttribute('aria-valuetext', state.original ? 'Before model inference' : `${state.index} policy actions completed${isTerminal(frame) ? ', replay ended' : ''}`);
  $('show-original').disabled = !ready; $('show-original').textContent = state.original ? 'Return to model' : 'View original clues';
  const nextBacktrack = ready ? state.trace.frames.findIndex((f, i) => i > state.index && f.action?.kind === 'revert') : -1;
  $('next-revert').disabled = nextBacktrack < 0;
}

function renderStats() {
  const frame = modelFrame(), view = boardView(); if (!frame || !view) return;
  const n = state.trace.frames.length - 1;
  $('stat-actions').textContent = `${state.original ? 0 : state.index.toLocaleString()} / ${n.toLocaleString()}`;
  $('stat-filled').textContent = `${filled(view.grid)} / 81`;
  $('stat-reverts').textContent = state.trace.frames.slice(0, state.original ? 0 : state.index).filter(f => f.action?.kind === 'revert').length.toLocaleString();
  $('stat-depth').textContent = String(view.origins.filter(origin => origin === 'model').length);
  $('timeline-cursor').style.left = `${n ? state.index / n * 100 : 0}%`;
}

function renderTimeline() {
  if (!state.trace) return;
  const frames = state.trace.frames, n = frames.length - 1;
  const points = frames.map((f, i) => `${n ? i / n * 1000 : 0},${85 - filled(f.grid) / 81 * 78}`);
  const markers = frames.flatMap((f, i) => f.action?.kind === 'revert' ? [`<line x1="${(i + 1) / n * 1000}" x2="${(i + 1) / n * 1000}" y1="2" y2="16" stroke="#bd641f" stroke-width="2" vector-effect="non-scaling-stroke"><title>Model action ${i + 1}: REVERT</title></line>`] : []).join('');
  $('trajectory').innerHTML = `<line x1="0" x2="1000" y1="85" y2="85" stroke="#e0e8ed"/><path d="M${points[0]} ${points.slice(1).map(p => `L${p}`).join(' ')} L1000,90 L0,90Z" fill="#168682" fill-opacity=".05"/><polyline points="${points.join(' ')}" stroke="#168682" stroke-width="2" fill="none" vector-effect="non-scaling-stroke"/>`;
  $('trajectory').setAttribute('aria-label', `Filled cells after each of ${n} completed model actions.`);
  $('revert-markers').innerHTML = markers;
  $('revert-markers').setAttribute('aria-label', `${frames.filter(f => f.action?.kind === 'revert').length} REVERT actions. Each orange vertical mark shows one backtracking request at its completed model action.`);
  $('timeline-end').textContent = frames[n].status === 'solved' ? 'Solved' : 'End of run';
}

function render() {
  renderControls(); if (!state.trace) return;
  renderBoard(); renderAttention(); renderActions(); renderCallout(); renderStats(); renderUpdateProgress();
}

function renderUpdateProgress() {
  const position = state.replay?.steps[state.cursor]; if (!position) return;
  let text;
  if (position.event) {
    const heading = position.original ? 'Before model action 1' : `Model action ${position.index + 1}`;
    text = `${heading} · environment update ${position.updateIndex + 1} of ${position.updateTotal}`;
    if (position.event.kind === 'singleton') text += ` · singleton fill ${position.singletonIndex} of ${position.singletonTotal}`;
    else if (position.event.kind === 'restore') text += ' · restore the saved state';
    else if (position.event.kind === 'place') text += ' · apply the model’s placement';
    else if (position.event.kind === 'candidates') text += ' · update candidates';
    else if (position.event.kind === 'dead_end') text += ' · dead end';
  } else if (position.original) text = 'Original clues · Next update begins environment initialization.';
  else if (isTerminal()) text = `${state.index} model actions completed · end of the recorded solve.`;
  else text = `Ready for model action ${state.index + 1} · Next update applies its first environment update.`;
  $('update-progress').textContent = text;
}

function clearTimer() { if (state.timer !== null) clearTimeout(state.timer); state.timer = null; }
function pause() { state.playing = false; clearTimer(); renderControls(); }

function applyCursor(cursor, announce = false) {
  if (!state.replay) return;
  state.cursor = boundedCursor(state.replay, cursor);
  const position = state.replay.steps[state.cursor];
  state.index = position.index; state.original = position.original;
  state.event = position.event; state.view = position.event;
  state.phase = position.event ? 'update' : position.original || isTerminal() ? 'observe' : 'choose';
  render();
  if (announce) $('live-announcement').textContent = `${$('update-progress').textContent} ${$('action-title').textContent}`;
}

function seek(index, announce = false) {
  pause();
  if (state.replay) applyCursor(decisionCursor(state.replay, index), announce);
}

function moveUpdate(direction) {
  if (!state.replay || state.loading) return;
  pause(); applyCursor(state.cursor + direction, true);
}

function scheduleAdvance() {
  clearTimer();
  if (!state.playing || !state.replay) return;
  const delay = positionDelay(state.replay.steps[state.cursor]) / Number($('speed').value);
  state.timer = setTimeout(() => {
    state.timer = null;
    if (!state.playing) return;
    applyCursor(state.cursor + 1);
    if (state.cursor === state.replay.steps.length - 1) {
      pause(); $('live-announcement').textContent = $('action-title').textContent;
    } else scheduleAdvance();
  }, delay);
}

function togglePlay() {
  if (!state.trace || !state.replay || state.loading) return;
  if (state.playing) { pause(); return; }
  if (state.cursor === state.replay.steps.length - 1) seek(0);
  state.playing = true; renderControls(); scheduleAdvance();
}

function bindControls() {
  $('play').addEventListener('click', togglePlay);
  $('previous').addEventListener('click', () => moveUpdate(-1));
  $('next').addEventListener('click', () => moveUpdate(1));
  $('next-action').addEventListener('click', () => seek(state.original ? 0 : state.index + 1, true));
  $('speed').addEventListener('change', () => { if (state.playing) scheduleAdvance(); });
  $('reset').addEventListener('click', () => { state.inspected = null; seek(0, true); });
  $('step-slider').addEventListener('input', e => seek(Number(e.target.value)));
  $('step-slider').addEventListener('change', () => { $('live-announcement').textContent = `${state.index} policy actions completed. ${$('action-title').textContent}`; });
  $('follow-model').addEventListener('click', () => { state.inspected = null; render(); });
  $('next-revert').addEventListener('click', () => { const next = state.trace.frames.findIndex((f, i) => i > state.index && f.action?.kind === 'revert'); if (next >= 0) { state.inspected = null; seek(next, true); } });
  $('show-original').addEventListener('click', () => { const show = !state.original; state.inspected = null; pause(); applyCursor(show ? 0 : state.replay.decisionSteps[0], true); });
  $('retry').addEventListener('click', () => loadManifest());
  document.addEventListener('keydown', e => {
    if (!state.trace || state.loading || e.altKey || e.ctrlKey || e.metaKey || /INPUT|SELECT|TEXTAREA|BUTTON|SUMMARY|A/.test(e.target.tagName)) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    if (e.key === 'ArrowRight') { e.preventDefault(); moveUpdate(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); moveUpdate(-1); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
}

function renderPuzzleTabs() {
  const host = $('puzzle-tabs'); host.replaceChildren();
  state.manifest.puzzles.forEach(puzzle => { const button = document.createElement('button');
    button.type = 'button'; button.className = 'puzzle-tab'; button.textContent = puzzle.title;
    button.dataset.id = puzzle.id; button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => loadPuzzle(puzzle)); host.append(button);
  });
}

function showError(error) {
  console.error('Replay loading failed:', error); $('error').hidden = false;
  $('error-message').textContent = 'Check your connection and try again. The demo only displays verified, recorded model data.';
}

async function fetchJSON(url) { const response = await fetch(url); if (!response.ok) throw new Error(`Could not load ${url}: ${response.status}`); return response.json(); }

async function loadPuzzle(puzzle) {
  pause(); const token = ++state.loadToken; state.loading = true; state.trace = null; state.index = 0;
  state.phase = 'observe'; state.original = false; state.view = null; state.event = null; state.replay = null; state.cursor = 0; state.inspected = null;
  $('demo').classList.add('is-loading'); $('error').hidden = true; $('puzzle-description').textContent = `Loading ${puzzle.title.toLowerCase()}…`;
  [...$('puzzle-tabs').children].forEach(button => { const active = button.dataset.id === puzzle.id; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active)); }); renderControls();
  try {
    let trace = state.cache.get(puzzle.id);
    if (!trace) { const file = puzzle.file || `${puzzle.id}.json`; trace = await fetchJSON(file.startsWith('traces/') ? file : `traces/${file}`); state.cache.set(puzzle.id, trace); }
    if (token !== state.loadToken) return;
    if (!Array.isArray(trace.frames) || trace.frames.length < 2 || trace.initial?.length !== 81) throw new Error('Incomplete replay');
    state.trace = trace; state.replay = buildReplay(trace); state.loading = false; $('demo').classList.remove('is-loading');
    $('puzzle-description').textContent = puzzle.description || trace.description;
    $('puzzle-difficulty').textContent = `Difficulty: ${puzzle.difficulty || trace.difficulty}`;
    const initialFills = trace.frames[0].grid.filter((v, i) => v && !trace.initial[i]).length;
    $('initialization-text').textContent = (initialFills ? `Before the first model decision, the environment computed candidates and filled ${initialFills} singleton${initialFills === 1 ? '' : 's'}.` : 'Before the first model decision, the environment computed the candidate sets.') + ' “View original clues” shows the puzzle before these updates.';
    const model = trace.model || state.manifest.model || {};
    const checkpoint = model.checkpoint || model.name || model.checkpointName || 'L1H1model_final.pt';
    const hash = model.sha256 || model.checkpointSha256 || '';
    $('provenance').textContent = `Recorded checkpoint: ${checkpoint}. ${model.precision ? `Inference precision: ${model.precision}. ` : ''}${hash ? `Checkpoint SHA-256: ${hash}.` : ''}`;
    const source = trace.source; $('source-description').textContent = typeof source === 'string' ? `Puzzle source: ${source}` : source ? `Puzzle source: ${source.description || source.dataset || source.name || 'held-out Sudoku evaluation set'}${source.puzzleIndex !== undefined ? `, puzzle ${source.puzzleIndex}` : ''}. These examples illustrate individual searches, not an aggregate benchmark.` : 'These examples illustrate individual recorded searches, not an aggregate benchmark.';
    renderTimeline(); applyCursor(state.replay.decisionSteps[0]);
  } catch (error) { if (token !== state.loadToken) return; state.loading = false; $('demo').classList.remove('is-loading'); $('puzzle-description').textContent = 'Replay unavailable'; showError(error); renderControls(); }
}

async function loadManifest() {
  $('error').hidden = true; state.loading = true; $('demo').classList.add('is-loading'); renderControls();
  try {
    state.manifest = await fetchJSON('traces/index.json');
    if (!Array.isArray(state.manifest.puzzles) || !state.manifest.puzzles.length) throw new Error('No recorded examples');
    renderPuzzleTabs(); const puzzle = state.manifest.puzzles.find(p => p.id === 'quick-start') || state.manifest.puzzles.find(p => p.id === state.manifest.defaultPuzzle) || state.manifest.puzzles[0];
    await loadPuzzle(puzzle);
  } catch (error) { state.loading = false; $('demo').classList.remove('is-loading'); $('puzzle-description').textContent = 'Replay unavailable'; showError(error); renderControls(); }
}

makeGrids(); bindControls(); loadManifest();
