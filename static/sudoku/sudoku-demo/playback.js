// One navigable position for every recorded environment update and model boundary.
// Entries reference the recorded snapshots; no solver states are synthesized.
export function buildReplay(trace) {
  const steps = [];
  const decisionSteps = [];
  const addEvents = (events, index, original) => {
    const snapshots = (events || []).filter(event => Array.isArray(event.grid));
    const singletonTotal = snapshots.filter(event => event.kind === 'singleton').length;
    let singletonIndex = 0;
    snapshots.forEach((event, updateIndex) => {
      if (event.kind === 'singleton') singletonIndex++;
      steps.push({ index, original, event, updateIndex, updateTotal: snapshots.length,
        singletonIndex, singletonTotal });
    });
  };

  steps.push({ index: 0, original: true, event: null, updateIndex: -1 });
  addEvents(trace.initialEvents, 0, true);
  trace.frames.forEach((frame, index) => {
    decisionSteps.push(steps.length);
    steps.push({ index, original: false, event: null, updateIndex: -1 });
    addEvents(frame.events, index, false);
  });
  return { steps, decisionSteps };
}

export function boundedCursor(replay, cursor) {
  return Math.max(0, Math.min(replay.steps.length - 1, cursor));
}

export function decisionCursor(replay, index) {
  return replay.decisionSteps[Math.max(0, Math.min(replay.decisionSteps.length - 1, index))];
}

export function positionDelay(position) {
  if (!position.event) return 1000;
  if (position.event.kind === 'restore' || position.event.kind === 'dead_end') return 1500;
  if (position.event.kind === 'singleton' || position.event.kind === 'place') return 900;
  return 650;
}
