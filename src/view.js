/*
 * The view. Two things at once:
 *
 *   1. a tide curve, right-to-left, with the high waters the model actually found
 *      marked (not drawn from a formula's period -- measured off the same function);
 *   2. a small harbour seen along its length, so the water level has somewhere to be.
 *
 * The harbour is deliberately simple geometry with a fake perspective: a quay on the
 * left, a channel, a far bank, and a few marker posts whose waterline tells you what
 * level the curve is describing. The payoff is that a spring tide visibly reaches the
 * top of the posts and a neap does not, which is the claim the numbers also make.
 *
 * Everything is drawn in CSS pixels, scaled by devicePixelRatio, so it is crisp on a
 * phone instead of pixelated -- the single most common way a canvas page looks cheap.
 */

const MOON = '#f2e8cf';
const SPRING = '#ffb347';
const NEAP = '#6fb3d9';

/** Fit a canvas to its CSS box at the device pixel ratio. Returns the drawing size in
 *  CSS pixels; callers work exclusively in those. */
export function fitCanvas(canvas, ctx) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width));
  const h = Math.max(1, Math.round(rect.height));
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h };
}

function skyGradient(ctx, w, horizon) {
  const g = ctx.createLinearGradient(0, 0, 0, horizon);
  g.addColorStop(0, '#0b2135');
  g.addColorStop(0.7, '#1a405a');
  g.addColorStop(1, '#2a5a76');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, horizon);
}

/**
 * Draw the harbour for `tide` (metres), over the same time window as the curve.
 *
 * `tideRange` is the peak-to-peak span the current constituent set can reach, so the
 * waterline uses the space available instead of a fixed scale that would make a neap
 * look dead flat or clip a spring.
 */
const STARS = Array.from({ length: 70 }, (_, i) => {
  const a = Math.sin(i * 12.9898) * 43758.5453;
  const b = Math.sin(i * 78.233) * 12543.21;
  return { u: a - Math.floor(a), v: b - Math.floor(b), r: 0.6 + ((i * 7) % 5) * 0.22 };
});

/**
 * The cause, drawn: Earth between the Sun and the Moon, whose elongation sets both the
 * illuminated fraction we see and, an hour or so later, the size of the tide. The two
 * arrows show where each body pulls the sea; when they point the same way the bulges
 * add (spring), when they are at right angles they partly cancel (neap).
 *
 * Position and illumination come from the same elongation angle, so the picture and the
 * number the page prints cannot drift apart.
 */
function drawElongation(ctx, x0, h0, x1, h1, info) {
  if (!info || typeof info.elongationDeg !== 'number') return;
  const band = h1 - h0;
  const boxW = x1 - x0;
  // As large as the smaller of the two available dimensions allows, so the diagram is
  // legible on a phone and does not run off a short landscape band.
  const r = Math.min(band * 0.36, boxW * 0.30);
  const cx = x0 + boxW * 0.5;
  const cy = h0 + band * 0.5;
  const el = (info.elongationDeg * Math.PI) / 180;

  // Sun direction: fixed to the left; the Moon's bearing is the elongation.
  ctx.save();
  ctx.strokeStyle = 'rgba(255,205,120,0.5)';
  ctx.lineWidth = 1;
  for (let i = -1; i <= 1; i += 1) {
    ctx.beginPath();
    ctx.moveTo(cx - r * 1.85, cy + i * r * 0.28);
    ctx.lineTo(cx - r * 1.35, cy + i * r * 0.28);
    ctx.stroke();
  }
  ctx.restore();

  // Earth
  ctx.fillStyle = '#2e6f96';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
  ctx.fill();

  // Pull arrows: solar to the left, lunar along the elongation.
  const arrow = (angle, colour, label) => {
    const x = Math.cos(angle) * r * 0.75;
    const y = Math.sin(angle) * r * 0.75;
    ctx.strokeStyle = colour;
    ctx.fillStyle = colour;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + x, cy + y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + x, cy + y, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '9px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(label, cx + x * 1.25 - ctx.measureText(label).width / 2, cy + y * 1.25 + 3);
  };
  arrow(Math.PI, 'rgba(255,205,120,0.9)', 'sun');
  arrow(el, 'rgba(220,232,244,0.9)', 'moon');

  // The Moon on its orbit, correctly lit: the hemisphere facing the Sun (left) is bright.
  const mx = cx + Math.cos(el) * r;
  const my = cy + Math.sin(el) * r;
  const mr = r * 0.24;
  ctx.fillStyle = '#0e2231';
  ctx.beginPath();
  ctx.arc(mx, my, mr, 0, Math.PI * 2);
  ctx.fill();
  // The Moon, correctly lit. The terminator projects to a half-ellipse whose semi-axis
  // along the Sun direction is mr*|cos(elongation)|, so the lit shape is a semicircle
  // joined to that half-ellipse -- the same construction an almanac phase diagram uses.
  const cosE = Math.cos(el);
  const litRight = cosE <= 0; // Sun is to the left, so cos < 0 means the right limb is dark
  ctx.save();
  ctx.beginPath();
  ctx.arc(mx, my, mr, -Math.PI / 2, Math.PI / 2, !litRight);
  ctx.ellipse(mx, my, Math.abs(mr * cosE), mr, 0, Math.PI / 2, -Math.PI / 2, litRight !== cosE >= 0);
  ctx.closePath();
  ctx.fillStyle = MOON;
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(200,220,235,0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(mx, my, mr, 0, Math.PI * 2);
  ctx.stroke();

  // Orbit ring, so the geometry reads as an orbit rather than two dots.
  ctx.strokeStyle = 'rgba(157,178,192,0.22)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
  ctx.fillStyle = 'rgba(157,178,192,0.85)';
  ctx.fillText('why: the Moon as seen from above', x0 + 8, h0 + 15);

  // Spring and neap are what the angle means, and they are named off the angle itself
  // (elongation 0/180 = aligned = spring; 90/270 = opposed = neap), not off a
  // springness threshold. A threshold near 0.5 mislabels a quarter moon as "adding",
  // because springness is 1 - sin^2(elongation) and so sits at 0.6 for a 39 deg moon.
  const elDeg = info.elongationDeg;
  // Angle to the nearest multiple of 180 (syzygy: new or full moon -> spring) and to
  // the nearest odd multiple of 90 (quadrature -> neap). Spelled out rather than
  // folded into a modulo trick, because the folded version was wrong twice.
  const wrap = (x) => ((x % 360) + 360) % 360;
  const diff = (a, b) => {
    const d = wrap(a - b);
    return Math.min(d, 360 - d);
  };
  const toSyzygy = Math.min(diff(elDeg, 0), diff(elDeg, 180));
  const toQuadrature = Math.min(diff(elDeg, 90), diff(elDeg, 270));
  const kind = toSyzygy <= toQuadrature ? 'aligned: spring tide' : 'at right angles: neap tide';
  const caption = `${Math.round(elDeg)} deg from the Sun  ·  ${kind}`;
  ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
  ctx.fillStyle = 'rgba(210,230,240,0.85)';
  ctx.fillText(caption, cx - ctx.measureText(caption).width / 2, cy + r + 15);
}

export function drawHarbour(ctx, w, h0, h1, tide, tideRange, info) {
  const band = h1 - h0;
  // Two views of the same number, side by side: the cause on the left (where the Sun
  // and Moon are), the effect on the right (how high the water is). Each gets a fixed
  // share so neither can crowd the other out; the orbit in particular was invisible
  // when it shared the band's full height with the gauge.
  const orbitW = Math.min(w * 0.42, band * 1.6);
  const gaugeX = orbitW;
  const gaugeW = w - orbitW;
  drawElongation(ctx, 0, h0, orbitW, h1, info);
  const seaTop = h0 + band * 0.10;
  const amp = Math.max(0.02, tideRange / 2);
  const pxPerMetre = (band * 0.78) / tideRange;
  const level = seaTop + (amp - tide) * pxPerMetre;

  // Water, drawn as the body of water in a dock. The important part is the top edge:
  // that edge is the tide, in metres, and its distance below the top of the band is
  // exactly how far the water has to rise to reach high water.
  const sea = ctx.createLinearGradient(gaugeX, level, gaugeX, h1);
  sea.addColorStop(0, '#1d6b8c');
  sea.addColorStop(0.5, '#0e3d55');
  sea.addColorStop(1, '#04121b');
  ctx.fillStyle = sea;
  ctx.fillRect(gaugeX, level, gaugeW, h1 - level);

  // Sky above the water, so the band reads as an empty volume the tide rises into.
  ctx.fillStyle = 'rgba(9,24,35,0.55)';
  ctx.fillRect(gaugeX, h0, gaugeW, Math.max(0, level - h0));

  // Reach ticks: the highest and lowest water this configuration reaches across the
  // whole window. A spring tide puts the live line on the upper tick; a neap leaves it
  // near the middle. That is the claim the numbers make, shown rather than asserted.
  for (const v of [tideRange / 2, -tideRange / 2]) {
    const y = seaTop + (amp - v) * pxPerMetre;
    ctx.strokeStyle = v > 0 ? SPRING : NEAP;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(gaugeX, y);
    ctx.lineTo(w, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = v > 0 ? SPRING : NEAP;
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    const tag = v > 0 ? 'highest in view' : 'lowest in view';
    ctx.fillText(tag, gaugeX + 6, y - 3);
  }

  // The live waterline, the single brightest line on the page.
  ctx.strokeStyle = 'rgba(232,246,255,0.95)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(gaugeX, level);
  ctx.lineTo(w, level);
  ctx.stroke();

  // A graduated post, so the waterline can be read as a height without a second axis.
  const postX = w - 52;
  ctx.fillStyle = '#3a2b1d';
  ctx.fillRect(postX, seaTop - 4, 7, band * 0.92);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1;
  const tick = tideRange > 0.5 ? 0.25 : tideRange > 0.15 ? 0.1 : 0.05;
  ctx.font = '9px ui-sans-serif, system-ui, sans-serif';
  for (let v = -amp; v <= amp + 1e-9; v += tick) {
    const y = seaTop + (amp - v) * pxPerMetre;
    ctx.beginPath();
    ctx.moveTo(postX, y);
    ctx.lineTo(postX + 7, y);
    ctx.stroke();
    ctx.fillStyle = Math.abs(v) < 1e-9 ? '#e8f6ff' : 'rgba(210,230,240,0.8)';
    ctx.fillText(v.toFixed(2), postX + 10, y + 3);
    if (Math.abs(v) < 1e-9) {
      ctx.fillStyle = 'rgba(232,246,255,0.55)';
      ctx.fillText('mean level', postX - 62, y - 4);
    }
  }

  // Current height, labelled where it is.
  const label = `${tide >= 0 ? '+' : ''}${tide.toFixed(2)} m`;
  ctx.fillStyle = '#e8f6ff';
  ctx.font = '13px ui-sans-serif, system-ui, sans-serif';
  const tw = ctx.measureText(label).width;
  ctx.fillStyle = 'rgba(6,18,27,0.8)';
  ctx.fillRect(postX - tw - 14, level - 9, tw + 12, 18);
  ctx.fillStyle = '#e8f6ff';
  ctx.fillText(label, postX - tw - 8, level + 4);
}

/**
 * The tide curve, filling the bottom band of the stage: past on the left of the
 * centre line, FUTURE on the right. That split is not decoration -- a prediction is
 * only falsifiable if the page can show you both what you guessed and where the water
 * actually went, and a curve that stops at "now" cannot do that.
 *
 * High waters are marked where `highWaters` found them, on both sides of now.
 */
export function drawCurve(ctx, w, y0, y1, samples, highs, t, pastHours, futureHours, guess, nowFraction) {
  const span = pastHours + futureHours;
  const toX = (time) => ((time - (t - pastHours)) / span) * w;

  let mx = 0.02;
  for (const s of samples) mx = Math.max(mx, Math.abs(s.v));
  const mid = (y0 + y1) / 2;
  const toY = (v) => mid - (v / (mx * 1.2)) * ((y1 - y0) / 2);

  const nowX = toX(t);

  // Water under the curve, past and future alike. Translucent so the dimmed history
  // still reads as water rather than as an empty panel.
  const grad = ctx.createLinearGradient(0, y0, 0, y1);
  grad.addColorStop(0, 'rgba(111,179,217,0.26)');
  grad.addColorStop(1, 'rgba(111,179,217,0.05)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(toX(samples[0].t), mid);
  for (const sm of samples) ctx.lineTo(toX(sm.t), toY(sm.v));
  ctx.lineTo(toX(samples[samples.length - 1].t), mid);
  ctx.closePath();
  ctx.fill();

  // zero line: a signed quantity without it is unreadable
  ctx.strokeStyle = 'rgba(157,178,192,0.25)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(0, mid);
  ctx.lineTo(w, mid);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.lineWidth = 2;
  // Two strokes so the past can be dimmer than the future without a second path.
  ctx.strokeStyle = 'rgba(168,216,239,0.5)';
  ctx.beginPath();
  let started = false;
  samples.forEach((sm) => {
    if (sm.t > t) return;
    const x = toX(sm.t);
    const y = toY(sm.v);
    if (!started) { ctx.moveTo(x, y); started = true; }
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.strokeStyle = '#a8d8ef';
  ctx.beginPath();
  started = false;
  samples.forEach((sm) => {
    if (sm.t < t) return;
    const x = toX(sm.t);
    const y = toY(sm.v);
    if (!started) { ctx.moveTo(x, y); started = true; }
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // measured high waters, hollow in the future (a prediction) and filled in the past
  for (const hw of highs) {
    const x = toX(hw);
    if (x < 0 || x > w) continue;
    const y = toY(peakHeight(samples, hw));
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    if (hw > t) {
      ctx.strokeStyle = 'rgba(242,232,207,0.75)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      ctx.fillStyle = MOON;
      ctx.fill();
    }
  }

  // now
  ctx.strokeStyle = 'rgba(255,179,71,0.9)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(nowX, y0);
  ctx.lineTo(nowX, y1);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,179,71,0.9)';
  ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('now', Math.min(nowX + 5, w - 32), y1 - 10);

  // your prediction
  if (guess !== null) {
    const gx = toX(guess.at);
    if (gx >= 0 && gx <= w) {
      ctx.strokeStyle = '#7fd6a1';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(gx, y0 + 4);
      ctx.lineTo(gx, y1);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#7fd6a1';
      ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText('your guess', gx < w - 90 ? gx + 5 : gx - 84, y0 + 28);
    }
  }

  ctx.fillStyle = 'rgba(157,178,192,0.6)';
  ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
  ctx.fillText('past', 6, y0 + 14);
  ctx.fillText('ahead', w - 44, y1 - 10);
}

/**
 * Height of the crest nearest `hw`.
 *
 * Taking the sample closest to `hw` alone is not enough: `highWaters` reports a
 * PARABOLIC refinement of the extremum, and near a maximum the parabola is flat, so
 * the refined time can sit well away from any sample while the curve is at its crest.
 * Every sample within the half-period implied by the fastest constituent is searched,
 * which is guaranteed to contain exactly one crest.
 */
function peakHeight(samples, hw) {
  const halfPeriod = 360 / 30 / 2; // fastest constituent in the set is S2 at 30 deg/h
  let best = -Infinity;
  for (const s of samples) {
    if (Math.abs(s.t - hw) > halfPeriod) continue;
    if (s.v > best) best = s.v;
  }
  return best === -Infinity ? 0 : best;
}
