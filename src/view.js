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

/** How much of the panel a full-scale tide fills, leaving headroom at both ends. */
const CURVE_FILL = 0.94;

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
 * `reach` is where the water actually went in the window being plotted; `scaleMetres` is
 * the peak-to-peak span the constituent set can reach at this latitude, which is what the
 * column is graduated against. Scaling by `reach` instead -- as this used to -- cannot
 * show a neap tide, because it makes every window fill the column. The bound is a bound,
 * not an estimate: every term of the sum is at most its own latitude-adjusted amplitude,
 * so nothing is ever clipped, and the tests assert that.
 */
const STARS = Array.from({ length: 70 }, (_, i) => {
  const a = Math.sin(i * 12.9898) * 43758.5453;
  const b = Math.sin(i * 78.233) * 12543.21;
  return { u: a - Math.floor(a), v: b - Math.floor(b), r: 0.6 + ((i * 7) % 5) * 0.22 };
});

/**
 * The cause, drawn: Earth between the Sun and the Moon, whose elongation sets both the
 * phase we see from Earth and, an hour or so later, the size of the tide. The two arrows
 * show where each body pulls the sea; when they point the same way the bulges add (spring),
 * when they are at right angles they partly cancel (neap).
 *
 * The view is from above the orbital plane, and it is drawn as such -- including the Moon,
 * of which exactly half is lit from that angle, the half turned toward the Sun. The familiar
 * crescent is the view from Earth and a different projection of the same body; shading the
 * disc that way here turned the diagram into a near-full Moon sitting next to the words
 * "37 degrees from the Sun", which is a crescent a tenth lit. The Earth view is what the
 * readout row names, in words.
 */
function drawElongation(ctx, x0, h0, x1, h1, info) {
  if (!info || typeof info.elongationDeg !== 'number') return;
  const band = h1 - h0;
  const boxW = x1 - x0;
  /*
   * The caption gets its own strip at the bottom of the band and the orbit takes the rest.
   * Sharing the full height, as this did, left the caption at cy + r + 16 -- which is
   * below the bottom of the band whenever the orbit was sized to the band -- so the text
   * landed on the water gauge next door.
   */
  const CAPTION_H = 32; // two 11px lines with leading
  const r = Math.max(12, Math.min((band - CAPTION_H) * 0.45, boxW * 0.28));
  const cx = x0 + boxW * 0.5;
  const cy = h0 + (band - CAPTION_H) * 0.5;
  const el = (info.elongationDeg * Math.PI) / 180;
  /*
   * The Moon's bearing on the page. Elongation is the Sun-Earth-Moon angle and the Sun is
   * drawn to the left, so the bearing is PI - el: at elongation 0 the Moon sits between
   * Earth and Sun (new moon, dark), at 180 deg it sits opposite the Sun (full, bright).
   * Plotting the bearing as `el` itself -- which this file did -- put a 37 deg waxing
   * crescent on the far side of Earth and rendered it near-full, so the diagram
   * contradicted the phase name printed a few centimetres away. Found by looking at the
   * screenshot; no assertion caught it, because nothing compared the picture to the name.
   */
  const bearing = Math.PI - el;
  /*
   * The Sun, which is where the light in this diagram comes from and therefore has to be
   * visible. It used to be three short parallel strokes in a dark corner, which read as a
   * menu icon -- a thing to tap, not a thing that illuminates -- and the argument the panel
   * is making depends on the reader knowing which way the light goes. Clamped inward so the
   * rays are never cut by the edge of the panel.
   */
  const sunR = Math.max(4, r * 0.15);
  const sunX = Math.max(x0 + sunR * 2.4, cx - r * 1.85);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,205,120,0.55)';
  ctx.lineWidth = 1;
  for (let k = 0; k < 6; k += 1) {
    const a = (k * Math.PI) / 3 + Math.PI / 6;
    ctx.beginPath();
    ctx.moveTo(sunX + Math.cos(a) * sunR * 1.5, cy + Math.sin(a) * sunR * 1.5);
    ctx.lineTo(sunX + Math.cos(a) * sunR * 2.3, cy + Math.sin(a) * sunR * 2.3);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffcd78';
  ctx.beginPath();
  ctx.arc(sunX, cy, sunR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Earth
  ctx.fillStyle = '#2e6f96';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
  ctx.fill();

  // Pull arrows: solar to the left, lunar along the elongation.
  // Words beside the arrows need room the arrows do not. Below about 150px of band the
  // 'sun' and 'moon' labels sit on the Earth disc, so the arrows go out alone.
  // The words beside the arrows sit at 1.25r, so they fit when that plus a glyph of
  // clearance stays inside the panel and clear of the caption strip.
  const labelRoom = r >= 22
    && cx + r * 1.25 + 18 < x1 && cx - r * 1.25 - 18 > x0
    && cy + r * 1.25 + 10 < h0 + band - CAPTION_H;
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
    if (!labelRoom) return;
    ctx.font = '9px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText(label, cx + x * 1.25 - ctx.measureText(label).width / 2, cy + y * 1.25 + 3);
  };
  arrow(Math.PI, 'rgba(255,205,120,0.9)', 'sun');
  arrow(bearing, 'rgba(220,232,244,0.9)', 'moon');

  const mx = cx + Math.cos(bearing) * r;
  const my = cy + Math.sin(bearing) * r;
  const mr = r * 0.24;
  ctx.fillStyle = '#0e2231';
  ctx.beginPath();
  ctx.arc(mx, my, mr, 0, Math.PI * 2);
  ctx.fill();
  /*
   * Lit: the half turned toward the Sun, which the diagram puts off to the left, so the
   * terminator here is a straight line and does not move with elongation. What elongation
   * moves is where the Moon is on its orbit, and that is the fact this panel exists to show
   * -- the angle between the two pull directions, and so the size of the tide.
   */
  ctx.fillStyle = MOON;
  ctx.beginPath();
  ctx.arc(mx, my, mr, Math.PI / 2, Math.PI * 1.5, false); // down, via left, to up
  ctx.closePath();
  ctx.fill();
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

  // The heading goes above the orbit or not at all, decided from the geometry rather than
  // a threshold: in a short band this text landed across the orbit ring and the 'sun'
  // label, turning the explanation into noise over the thing it explains.
  if (cy - r > h0 + 18) {
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(157,178,192,0.85)';
    ctx.fillText('why: the Moon as seen from above', x0 + 8, h0 + 15);
  }

  // The angle, and what it means. The wording comes from the app, which distinguishes
  // aligned / quarter-turned / in-between; naming it again here would put a second,
  // coarser definition of the same fact beside the first, which is how the diagram ended
  // up calling a waxing crescent "aligned: spring tide".
  const elDeg = info.elongationDeg;
  const kind = typeof info.alignment === 'string'
    ? info.alignment
    : (elDeg < 45 || elDeg > 135 ? 'aligned: spring tide' : 'at right angles: neap tide');
  const lines = [`${Math.round(elDeg)}° from the Sun`, kind];
  // Small enough to fit, but no smaller: 9px is where this stops being comfortable to read
  // on a phone, and below that the angle is decoration rather than information.
  let px = 11;
  let widest = 0;
  for (;;) {
    ctx.font = `${px}px ui-sans-serif, system-ui, sans-serif`;
    widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (widest <= boxW - 12 || px <= 9) break;
    px -= 0.5;
  }
  // Centred on the diagram, then clamped inside the panel. The single long line this
  // replaces measured about 200px inside a 158px panel on a 390px phone, so its left half
  // -- including the angle itself -- hung off the left edge of the page.
  const textX = Math.min(Math.max(cx - widest / 2, x0 + 6), Math.max(x0 + 6, x1 - 6 - widest));
  const textY = h0 + band - CAPTION_H + 12;
  ctx.fillStyle = 'rgba(210,230,240,0.85)';
  lines.forEach((line, i) => ctx.fillText(line, textX, textY + i * (px + 3)));
}

export function drawHarbour(ctx, w, h0, h1, tide, reach, info, scaleMetres) {
  const band = h1 - h0;
  // Two views of the same number, side by side: the cause on the left (where the Sun
  // and Moon are), the effect on the right (how high the water is). Each gets a fixed
  // share so neither can crowd the other out; the orbit in particular was invisible
  // when it shared the band's full height with the gauge.
  /*
   * The diagram needs real space. At a phone's landscape height the band is under 70px,
   * and the orbit was being drawn about 33px across with its caption on top of the water
   -- which explained nothing while occupying 40% of the band. Below the threshold the
   * whole band becomes the gauge and the alignment is stated in words in the sky above the
   * waterline, where the level it explains is drawn. The phase itself stays in the readout
   * row either way, so the layout change drops no information -- only an unreadable picture.
   */
  const MIN_ORBIT_BAND = 96;
  const showOrbit = band >= MIN_ORBIT_BAND && Boolean(info) && typeof info.elongationDeg === 'number';
  const orbitW = showOrbit ? Math.min(w * 0.46, band * 1.7) : 0;
  const gaugeX = orbitW;
  if (showOrbit) drawElongation(ctx, 0, h0, orbitW, h1, info);
  const gaugeW = w - orbitW;
  const seaTop = h0 + band * 0.10;
  /*
   * Graduated against `scaleMetres` -- the widest range this constituent set can make at
   * this latitude -- rather than against the water currently in view. Scaling by the
   * window squashed every state to the same height, so the gauge could not show a neap
   * being smaller than a spring; `reach` still marks where the water actually went, and
   * now it moves inside a column that does not.
   */
  const half = Math.max(0.02, scaleMetres / 2);
  const pxPerMetre = (band * 0.78) / (2 * half);
  const level = seaTop + (half - tide) * pxPerMetre;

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

  // Where the alignment sentence goes when the orbit diagram has been dropped for want of
  // height. Drawn with the tags, after the lines, because at this band height the upper reach
  // line runs through it: on a spring it sits within a few pixels of the top of the column,
  // which is exactly where these words are.
  const heading = showOrbit || typeof info?.alignment !== 'string'
    ? null
    : `${Math.round(info.elongationDeg)}° from the Sun · ${info.alignment}`;

  /*
   * Reach lines: the highest and the lowest water in the window, placed on the fixed
   * scale. Under a spring they nearly fill the column; under a neap they close in around
   * mean level, which is the whole claim about the Moon's position, shown rather than
   * asserted. Each carries its own height because the column is a measurement and the
   * numbers change with latitude while the drawn height does not.
   */
  const tags = [];
  for (const v of [reach.max, reach.min]) {
    const y = seaTop + (half - v) * pxPerMetre;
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
    // The tag belongs to its own line, and is drawn after everything else in the band.
    tags.push({
      y,
      // The high tag rides above its line and the low one below it: the live waterline
      // always runs between the two, so this puts every tag on the side away from the
      // brightest line in the band instead of across it.
      above: v > 0,
      text: `${v > 0 ? 'highest' : 'lowest'} in view ${v >= 0 ? '+' : ''}${v.toFixed(2)} m`,
      colour: v > 0 ? SPRING : NEAP,
    });
  }
  const drawTags = () => {
    /*
     * Each tag sits at the middle of its own dashed line, on a backing plate. Tags used to be
     * left-aligned at the start of the gauge, which is the one column every other label in
     * the band also wants: the heading, then the 'why' words that replace the heading when
     * the band is too short for the diagram. Centred, a tag belongs to its line and to
     * nothing else, at every viewport instead of at most of them.
     *
     * And they are drawn last, above the waterline rather than under it: the waterline is the
     * brightest line in the band, and at neap it passes within two pixels of the lower reach
     * line, which cut 'lowest in view' in half. A label must not be struck through by the
     * thing it labels.
     */
    if (heading !== null) {
      ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
      const hw = ctx.measureText(heading).width;
      const hx = Math.min(gaugeX + 8, w - hw - 6);
      ctx.fillStyle = 'rgba(6,18,27,0.72)';
      ctx.fillRect(hx - 4, h0 + 3, hw + 8, 15);
      ctx.fillStyle = 'rgba(210,230,240,0.9)';
      ctx.fillText(heading, hx, h0 + 14);
    }
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    for (const tag of tags) {
      const tw = ctx.measureText(tag.text).width;
      // Centred on its own line, but never off the canvas: with the metre value in the tag,
      // a portrait phone's gauge -- half the width, taken by the orbit panel -- is narrower
      // than the words, and centring then pushed the tail of "highest in view +0.36 m" past
      // the right edge and cut the unit in half. Better to slide it over the orbit panel,
      // where at this height there is nothing to collide with, than to lose a character.
      const tx = Math.min(Math.max(gaugeX + (gaugeW - tw) / 2, 6), w - tw - 6);
      // Both sides are conditional on the band having room: a spring tide puts the upper
      // line within a line-height of the top of the column, and a phone's landscape band is
      // 56px tall, which puts the lower line within one of the bottom. Half a label outside
      // the canvas is a word cut in half, so the tag crosses to the other side of its line.
      const ty = (tag.above && tag.y - 12 > h0 + 2) || tag.y + 15 > h1 ? tag.y - 3 : tag.y + 11;
      ctx.fillStyle = 'rgba(6,18,27,0.72)';
      ctx.fillRect(tx - 4, ty - 9, tw + 8, 13);
      ctx.fillStyle = tag.colour;
      ctx.fillText(tag.text, tx, ty);
    }
  };

  // The live waterline, the single brightest line on the page.
  ctx.strokeStyle = 'rgba(232,246,255,0.95)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(gaugeX, level);
  ctx.lineTo(w, level);
  ctx.stroke();

  // A graduated post, so the waterline can be read as a height without a second axis.
  const postX = w - 52;
  // A pale rule rather than a brown pole. The brown was the only warm dark on the page and
  // read as an artefact rather than as an object, in a band with no room for scenery.
  ctx.fillStyle = 'rgba(232,246,255,0.12)';
  ctx.fillRect(postX, seaTop - 4, 7, band * 0.92);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1;
  const tick = half > 0.25 ? 0.25 : half > 0.1 ? 0.1 : 0.05;
  ctx.font = '9px ui-sans-serif, system-ui, sans-serif';
  /*
   * Counted in whole steps away from zero, not accumulated up from -half. Accumulating
   * from the bottom of the column puts the labels wherever it happens to fall -- 0.14, -0.11, -0.36 for a
   * spring -- so no label is a round number and the `abs(v) < 1e-9` case that prints
   * 'mean level' can never fire. Counting from zero makes every label a multiple of the
   * step and always draws mean level, which is the datum the height is signed against.
   */
  const steps = Math.floor(half / tick + 1e-9);
  for (let k = -steps; k <= steps; k += 1) {
    const v = k * tick;
    const y = seaTop + (half - v) * pxPerMetre;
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

  drawTags();
}

/**
 * The tide curve, filling the bottom band of the stage: past on the left of the
 * centre line, FUTURE on the right. That split is not decoration -- a prediction is
 * only falsifiable if the page can show you both what you guessed and where the water
 * actually went, and a curve that stops at "now" cannot do that.
 *
 * High waters are marked where `highWaters` found them, on both sides of now.
 */
export function drawCurve(ctx, w, y0, y1, samples, highs, t, pastHours, futureHours, guess, scaleMetres) {
  const span = pastHours + futureHours;
  const toX = (time) => ((time - (t - pastHours)) / span) * w;

  /*
   * One fixed vertical scale, shared with the gauge above: `scaleMetres` is the widest
   * range the active constituents can make at this latitude, so the curve is drawn at the
   * fraction of the panel it genuinely occupies. Dividing by the largest value in view --
   * what this did -- made every tide fill the panel, which turns the plot into a shape
   * rather than a measurement and hides the flattening that the time slider exists to
   * show. `CURVE_FILL` is headroom so a crest never touches the panel's edge.
   */
  const half = Math.max(0.02, scaleMetres / 2);
  const mid = (y0 + y1) / 2;
  const toY = (v) => mid - (v / half) * ((y1 - y0) / 2) * CURVE_FILL;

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

  /*
   * Metre gridlines, so a fixed scale can be read rather than trusted. Drawn over the
   * water and under the curve: they belong to the panel, not to the tide, and the curve
   * stays the brightest thing in the plot. Labels only where the panel is tall enough --
   * in a phone's landscape it is about 110px, and text there would sit on the crest
   * markers -- and never in the top strip, which the axis words already own. The gauge
   * above carries the same scale in metres at every viewport, so dropping the labels
   * costs no information, only convenience.
   */
  const labelled = y1 - y0 >= 140;
  const step = _gridStep(half);
  const axisLabels = [];
  ctx.lineWidth = 1;
  for (let k = 1; k * step <= half + 1e-9; k += 1) {
    for (const v of [k * step, -k * step]) {
      const y = toY(v);
      ctx.strokeStyle = 'rgba(157,178,192,0.13)';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      if (!labelled || y < y0 + 18 || y > y1 - 8) continue;
      axisLabels.push({ y, text: `${v >= 0 ? '+' : ''}${v.toFixed(2)}` });
    }
  }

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
  // The three axis words share one line at the top of the plot. They used to sit at the
  // bottom, which is where the readout row is pinned over the canvas, so on a phone
  // 'now' was struck through by the 'next high' pill and 'ahead' by the 'in' pill.
  ctx.fillText('now', Math.min(nowX + 5, w - 32), y0 + 14);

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
  ctx.fillText('ahead', w - 44, y0 + 14);

  /*
   * The metre labels go on top of the curve, on plates, for the same reason the gauge's tags
   * do: the curve crosses the right-hand column twice a period, and drawn underneath the
   * label simply vanished twice a tide. They are the only way to read the fixed scale off the
   * plot, so they are worth the small plate over the water.
   */
  ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
  for (const one of axisLabels) {
    const tw = ctx.measureText(one.text).width;
    const tx = w - tw - 4;
    ctx.fillStyle = 'rgba(6,18,27,0.66)';
    ctx.fillRect(tx - 3, one.y - 13, tw + 6, 13);
    ctx.fillStyle = 'rgba(157,178,192,0.85)';
    ctx.fillText(one.text, tx, one.y - 4);
  }
}

/** Metre spacing for the curve's gridlines: at most four above the mean line, and always
 *  a value a reader would say out loud. */
function _gridStep(halfMetres) {
  for (const step of [0.02, 0.05, 0.1, 0.2, 0.25, 0.5]) {
    if (halfMetres / step <= 4) return step;
  }
  return 1;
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
