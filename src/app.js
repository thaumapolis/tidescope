/*
 * The app: state, input, and the loop. Everything the page claims is measured from
 * `src/tide.js` at run time, so the UI cannot drift from the model.
 */
import { CONSTITUENTS, PRESETS, activeNames, height, latitudeFactor, periodHours, highWaters, springNeap, lunarAgeDeg, springNeapPeriodHours, synodicMonthHours, spanMetres } from './tide.js';
import { fitCanvas, drawHarbour, drawCurve } from './view.js';

/** How much history and how much future the curve shows. The future half is what
 *  makes a prediction checkable, so the split is a design decision, not a padding
 *  choice: enough past to see a tidal pattern repeat, enough ahead that the next high
 *  water is not already obvious. */
const PAST_HOURS = 30;
const FUTURE_HOURS = 30;
/** Simulated hours per real second at 1x. Fast enough that something is always
 *  happening, slow enough that a high water is watchable rather than a flicker. */
const HOURS_PER_SECOND = 0.75;
/** The largest prediction the guess slider allows. */
const MAX_GUESS_HOURS = 20;

const el = (id) => document.getElementById(id);

/** The earliest time the scrub slider reaches -- day 4, so the slider's whole travel is
 *  the run from a spring-ish tide into a neap one.
 *
 *  It is NOT a floor on where the curve may be sampled. The sum of cosines is defined for
 *  every t, and clamping the sample window here left the entire left quarter of the plot
 *  empty at the initial time -- the state every visitor sees first, and the one the
 *  original comment here claimed would have "history already behind it". */
const T0 = 72;

const state = {
  t: T0,
  playing: false,
  latDeg: 45,
  presetId: 'semidiurnal',
  names: activeNames('semidiurnal'),
  guess: null,
  score: { attempts: 0, hits: 0 },
  frozen: false,
};

/** The curve's samples for the visible window, recomputed when the model changes.
 *  Kept in state so a resize redraws without re-deriving anything. */
let samples = [];
let highs = [];
let range = 0.5;
/** Where the water actually went in the window, in metres, for the gauge's reach lines. */
let reach = { max: 0.05, min: -0.05 };
/**
 * The vertical scale of both panels, in metres, and deliberately not derived from the
 * window. It is the widest range the active constituents can reach at this latitude, so
 * the drawing keeps a fixed relation to height while the spring-neap cycle runs, and the
 * curve visibly flattens at quadrature. It changes when the constituent set or the
 * latitude changes, and both of those are things the user chose.
 */
let scale = 0.6;

function recompute() {
  samples = [];
  const from = state.t - PAST_HOURS;
  const step = 0.02;
  for (let t = from; t <= state.t + FUTURE_HOURS; t += step) {
    samples.push({ t, v: height(t, state.latDeg, state.names) });
  }
  highs = highWaters(from, state.t + FUTURE_HOURS, state.latDeg, state.names, 0.005);
  let mx = 0;
  let mn = 0;
  for (const s of samples) {
    if (s.v > mx) mx = s.v;
    if (s.v < mn) mn = s.v;
  }
  range = Math.max(0.05, mx - mn);
  reach = { max: mx, min: mn };
  scale = spanMetres(state.names, state.latDeg);
}

function nextHighAfter(t) {
  const future = highWaters(t + 0.05, t + MAX_GUESS_HOURS + 6, state.latDeg, state.names, 0.005);
  return future.length === 0 ? null : future[0];
}

/** What the alignment means for the tide, in three states rather than two.
 *
 *  A binary "spring or neap" label has to flip somewhere, and wherever it does the water
 *  is mid-transition. Measured over the visible window with the Moon-and-sun set: 0.79 m
 *  at syzygy, 0.72 m at the 37 deg the page opens on, 0.66 m at 45 deg, 0.31 m at
 *  quadrature. Any single word contradicts the flattening the curve is already showing, so
 *  the middle case says which way it is going instead -- which the model knows, because
 *  |cos(elongation)| rises toward syzygy and falls toward quadrature.
 */
function alignmentWords(elongationDeg, springness) {
  const wrap = (x) => ((x % 360) + 360) % 360;
  const diff = (a, b) => {
    const d = wrap(a - b);
    return Math.min(d, 360 - d);
  };
  const toSyzygy = Math.min(diff(elongationDeg, 0), diff(elongationDeg, 180));
  const toQuadrature = Math.min(diff(elongationDeg, 90), diff(elongationDeg, 270));
  if (toSyzygy <= 20) return 'aligned: spring tide';
  if (toQuadrature <= 20) return 'at right angles: neap tide';
  // springness is |cos(elongation)|, so a rising value means the bodies are closing on
  // alignment and the range is growing.
  return springness > 0.707 ? 'drawing toward spring' : 'easing toward neap';
}

/** The Moon's phase by name, from its elongation. Names are ranges, not point values,
 *  because 'waxing gibbous' describes a band of angles; the bands are 45 deg wide and
 *  centred on the eight principal phases. */
function phaseName(elongationDeg) {
  const names = ['new', 'waxing crescent', 'first quarter', 'waxing gibbous',
    'full', 'waning gibbous', 'last quarter', 'waning crescent'];
  const idx = Math.round(elongationDeg / 45) % 8;
  return names[idx];
}

function fmtClock(hours) {
  const h = Math.floor(hours) % 24;
  const m = Math.floor((hours - Math.floor(hours)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function updateReadout() {
  const tide = height(state.t, state.latDeg, state.names);
  el('rLat').textContent = `${state.latDeg}°N`;
  el('rDay').textContent = (state.t / 24 + 1).toFixed(1);
  el('rTide').textContent = tide.toFixed(2);
  el('rPhase').textContent = phaseName(lunarAgeDeg(state.t));
  const nh = nextHighAfter(state.t);
  if (nh === null) {
    el('rNext').textContent = '--:--';
    el('rIn').textContent = '--';
  } else {
    el('rNext').textContent = fmtClock(nh);
    el('rIn').textContent = `${(nh - state.t).toFixed(1)} h`;
  }
}

/** Split the stage: harbour on top, curve below. The curve gets the larger share
 *  because it is what carries the prediction; the harbour is what makes the number
 *  a place. */
function render(ctx, w, h) {
  /*
   * Wipe the frame first. Nothing else in the drawing covers the whole canvas: the sky
   * gradient stops at the harbour's horizon and the curve fills only the polygon under it,
   * so every previous frame stays behind. While the tide ran that left the "now" line and
   * the crest markers trailing across the plot permanently, and after scrubbing the old
   * curve sat on top of the new one -- visible immediately in a capture taken after a state
   * change, and invisible in a capture of the first paint, which is how it survived this
   * long. The stage's own background is a CSS colour, so clearing to transparent is what
   * the canvas wants.
   */
  ctx.clearRect(0, 0, w, h);
  if (samples.length === 0) recompute();
  /*
   * The harbour gets 30% of the stage and never less than 56px. The floor matters in a
   * phone's landscape, where 30% of a 177px stage is 53px -- too thin for a waterline, a
   * tick column and a caption to coexist, which is what made the gauge read as a glitch.
   */
  const split = Math.max(56, h * 0.3);
  const springness = springNeap(state.t);
  drawHarbour(ctx, w, 0, split, height(state.t, state.latDeg, state.names), reach, {
    t: state.t,
    springness,
    elongationDeg: lunarAgeDeg(state.t),
    alignment: alignmentWords(lunarAgeDeg(state.t), springness),
  }, scale);
  // The window is split evenly: 30 h of history, enough to see the pattern repeat, and 30 h
  // of future, which is the part a prediction is about and the reason the plot has a future
  // side at all.
  drawCurve(ctx, w, split, h, samples, highs, state.t, PAST_HOURS, FUTURE_HOURS, state.guess, scale);
}

let ctx = null;
let size = { w: 1, h: 1 };

function frame(nowMs) {
  if (state.frozen) return;
  if (state.playing) {
    const dt = Math.min(0.05, (nowMs - lastMs) / 1000);
    state.t += dt * HOURS_PER_SECOND;
    if (state.t - lastRecompute > 1.5) {
      recompute();
      lastRecompute = state.t;
      el('scrub').value = String(state.t);
      el('scrubOut').textContent = `${state.t.toFixed(1)} h`;
    }
  }
  lastMs = nowMs;
  render(ctx, size.w, size.h);
  updateReadout();
  raf = requestAnimationFrame(frame);
}
let lastMs = 0;
let lastRecompute = 0;
let raf = 0;

/** Stop the clock. Used by the screenshot harness, which needs a deterministic
 *  frame; it is also what "pause" means to a person. */
export function freeze() {
  state.frozen = true;
  if (raf !== 0) cancelAnimationFrame(raf);
  raf = 0;
}
export function resume() {
  if (!state.frozen) return;
  state.frozen = false;
  lastMs = performance.now();
  raf = requestAnimationFrame(frame);
}

function setPreset(id) {
  state.presetId = id;
  state.names = activeNames(id);
  state.guess = null;
  el('verdict').textContent = '';
  el('verdict').className = '';
  for (const btn of el('presets').children) {
    btn.setAttribute('aria-pressed', String(btn.dataset.id === id));
  }
  recompute();
}

function buildPresets() {
  const host = el('presets');
  for (const p of PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = p.label;
    b.dataset.id = p.id;
    b.title = `${p.hint} (${p.names.length} constituent${p.names.length === 1 ? '' : 's'})`;
    b.setAttribute('aria-pressed', String(p.id === state.presetId));
    b.addEventListener('click', () => setPreset(p.id));
    host.appendChild(b);
  }
}

function lockInGuess() {
  const hours = Number(el('guessRange').value);
  const nh = nextHighAfter(state.t);
  if (nh === null) {
    el('verdict').textContent = 'No high water in this model -- try adding the Moon back.';
    el('verdict').className = 'no';
    return;
  }
  const actual = nh - state.t;
  const error = Math.abs(hours - actual);
  state.score.attempts += 1;
  const hit = error <= 0.5;
  if (hit) state.score.hits += 1;
  state.guess = { at: state.t + hours, actual, error, hit };
  el('verdict').className = hit ? 'ok' : 'no';
  el('verdict').textContent = hit
    ? `Spot on: the real gap was ${actual.toFixed(1)} h. ${state.score.hits}/${state.score.attempts} within half an hour.`
    : `The real gap was ${actual.toFixed(1)} h -- you were ${error.toFixed(1)} h out. ${state.score.hits}/${state.score.attempts} within half an hour.`;
}

function wire() {
  el('start').addEventListener('click', () => {
    el('intro').hidden = true;
    state.playing = true;
    el('play').setAttribute('aria-pressed', 'true');
    el('play').innerHTML = '&#10073;&#10073; Pause';
  });
  el('play').addEventListener('click', () => {
    state.playing = !state.playing;
    el('play').setAttribute('aria-pressed', String(state.playing));
    el('play').innerHTML = state.playing ? '&#10073;&#10073; Pause' : '&#9654; Play';
    if (state.playing) lastMs = performance.now();
  });
  el('scrub').addEventListener('input', (e) => {
    state.t = Number(e.target.value);
    el('scrubOut').textContent = `${state.t.toFixed(1)} h`;
    recompute();
  });
  el('lat').addEventListener('input', (e) => {
    state.latDeg = Number(e.target.value);
    el('latOut').textContent = `${state.latDeg}\u00b0N`;
    recompute();
  });
  el('guessRange').addEventListener('input', (e) => {
    el('guessOut').textContent = `${Number(e.target.value).toFixed(1)} h`;
  });
  el('lockIn').addEventListener('click', lockInGuess);

  // Drag the sea to travel. A pointer that starts on the canvas scrubs time; a
  // vertical drag is ignored so the page can still be scrolled on a phone if it ever
  // needs to be.
  let dragging = null;
  const canvas = el('sea');
  canvas.addEventListener('pointerdown', (e) => {
    dragging = { x: e.clientX, t: state.t };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (dragging === null) return;
    const dx = e.clientX - dragging.x;
    const hours = (dx / Math.max(1, canvas.getBoundingClientRect().width)) * (PAST_HOURS + FUTURE_HOURS);
    state.t = dragging.t - hours;
    el('scrub').value = String(state.t);
    el('scrubOut').textContent = `${state.t.toFixed(1)} h`;
    recompute();
  });
  const end = () => { dragging = null; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
}

/** Deterministic setup for tests: no animation, a known model, a known time. */
export function resetForTest(patch) {
  Object.assign(state, patch);
  if (patch.presetId !== undefined) state.names = activeNames(patch.presetId);
  el('intro').hidden = true;
  state.playing = false;
  /*
   * Sync the controls that carry a piece of state, because a screenshot is a claim about the
   * whole page. Setting the model time without the scrub slider left the golden of a day-8
   * neap showing a handle at the far left reading "72.0 h" -- true of nothing on the screen,
   * and invisible to every assertion, which all read the model rather than the widget.
   */
  el('scrub').value = String(state.t);
  el('scrubOut').textContent = `${state.t.toFixed(1)} h`;
  el('lat').value = String(state.latDeg);
  el('latOut').textContent = `${state.latDeg}°N`;
  recompute();
  render(ctx, size.w, size.h);
  updateReadout();
}

/** Facts the browser check asserts on, so a claim on screen has a checked number behind it. */
/** The model's start time, exposed so a test can assert the window has history. */
export const MODEL_T0 = T0;

export function facts() {
  const nh = nextHighAfter(state.t);
  return {
    names: state.names.slice(),
    constituents: CONSTITUENTS.length,
    latDeg: state.latDeg,
    t: state.t,
    range: Number(range.toFixed(4)),
    nextHighIn: nh === null ? null : Number((nh - state.t).toFixed(3)),
    m2Period: Number(periodHours(CONSTITUENTS[0].speed).toFixed(4)),
    // Days only here, at the display boundary; the model works in hours throughout.
    springNeapDays: Number((springNeapPeriodHours() / 24).toFixed(3)),
    synodicMonthDays: Number((synodicMonthHours() / 24).toFixed(3)),
    lunarAgeDeg: Number(lunarAgeDeg(state.t).toFixed(2)),
    diurnalFactor: Number(latitudeFactor('diurnal', state.latDeg).toFixed(4)),
    measuredHighCount: highs.length,
    score: { ...state.score },
  };
}

function main() {
  const canvas = el('sea');
  ctx = canvas.getContext('2d');
  const resize = () => {
    size = fitCanvas(canvas, ctx);
    render(ctx, size.w, size.h);
  };
  /*
   * Watch the box rather than the window. The drawing has to be scaled to the canvas's own
   * CSS box, and that box changes for reasons that are not a window resize: the prediction
   * verdict appears under the controls and took 17px away from the stage, and with only a
   * window listener nothing re-fitted, so the backing store stayed at 2524x1218 while the
   * box had become 592px tall -- the whole plot drawn at the wrong scale, and blurred text.
   * A ResizeObserver sees any of these, including a font loading late and reflowing a panel.
   */
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  window.addEventListener('resize', resize);
  buildPresets();
  wire();
  recompute();
  resize();
  updateReadout();
  lastMs = performance.now();
  raf = requestAnimationFrame(frame);
}

// Announce a broken start instead of leaving a blank canvas, which otherwise reads as
// "the simulation is doing nothing".
try {
  main();
} catch (err) {
  document.title = `RENDER:${err && err.message ? err.message : String(err)}`;
  throw err;
}

// `internals` exposes the pure functions the checks need to re-derive a claim from the
// same code the page uses, so a test cannot drift from the model it is testing.
window.tidescope = { facts, resetForTest, freeze, resume, state, internals: { highWaters, height, springNeap, lunarAgeDeg, synodicMonthHours } };
