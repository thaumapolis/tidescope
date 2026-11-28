/*
 * The model, against numbers that exist independently of it.
 *
 * A harmonic model can be self-consistent and wrong, so every assertion here is
 * against a value published for reasons unrelated to this code: a constituent period
 * from an almanac, a beat period from tide-analysis texts, or an analytic property of
 * the latitude functions. Where the model deliberately departs from theory -- the
 * equatorial floor -- that departure is asserted too, because an unasserted fudge is
 * indistinguishable from a bug.
 */
import assert from 'node:assert/strict';
import {
  CONSTITUENTS, LUNAR_DAY_HOURS, MIN_LATITUDE_FACTOR, PRESETS, activeNames, beatHours, height,
  highWaters, latitudeFactor, lunarAgeDeg, periodHours, springNeap, spanMetres, synodicMonthHours,
} from '../src/tide.js';

const checks = [];
function check(name, fn) {
  try {
    fn();
    checks.push(`ok   ${name}`);
  } catch (err) {
    checks.push(`FAIL ${name}: ${err.message}`);
  }
}

// --- constituent periods, from almanac values -------------------------------
check('M2 is 12.4206 h', () => {
  assert.ok(Math.abs(periodHours(28.984104) - 12.4206) < 5e-4, periodHours(28.984104));
});
check('S2 is exactly 12 h (it is defined by the solar day)', () => {
  assert.equal(periodHours(30), 12);
});
check('K1 is 23.9345 h', () => {
  assert.ok(Math.abs(periodHours(15.041069) - 23.9345) < 5e-4, periodHours(15.041069));
});
check('a lunar day follows from M2 alone: 720/speed = 24.8412 h', () => {
  const m2 = CONSTITUENTS.find((c) => c.name === 'M2');
  assert.ok(Math.abs(720 / m2.speed - 24.8412) < 5e-4, 720 / m2.speed);
});

// --- the spring/neap beat ---------------------------------------------------
// Two tones reach a coincident maximum twice per cycle of their difference, so the
// beat period is 360/delta hours. For M2/S2 that is the fortnightly cycle.
check('M2/S2 beat is the fortnightly spring-neap cycle, 14.765 d', () => {
  const got = beatHours(28.984104, 30) / 24;
  assert.ok(Math.abs(got - 14.765) < 0.01, got);
});
check('the synodic month is TWICE the spring-neap beat, 29.5306 d', () => {
  // Sun and Moon align twice per synodic month (new AND full), so springs recur at
  // HALF the month. Getting this factor of two backwards is the classic error.
  const got = synodicMonthHours() / 24;
  assert.ok(Math.abs(got - 29.5306) < 0.005, got);
  assert.ok(Math.abs(beatHours(28.984104, 30) * 2 - synodicMonthHours()) < 1e-6);
});
check('every period this module returns is in HOURS, its stated unit', () => {
  // Pinned because a days-returning helper was fed straight back into lunarAgeDeg and
  // produced a phase model that ran 24x slow while every individual formula stayed right.
  const D = synodicMonthHours();
  assert.ok(D > 700 && D < 712, `synodic month should be ~708.7 h, got ${D}`);
  assert.ok(Math.abs(lunarAgeDeg(D) - lunarAgeDeg(0)) < 0.02, lunarAgeDeg(D));
  assert.ok(beatHours(28.984104, 30) > 350, beatHours(28.984104, 30));
});

// --- springNeap against the tide it claims to describe -----------------------
// These tests are written off MEASURED behaviour of height(), not off the closed form,
// because the closed form was wrong twice while the tide itself was always right.
check('springNeap is 1 at new moon (0 deg) and full moon (180 deg)', () => {
  const D = synodicMonthHours();
  assert.ok(Math.abs(springNeap(0) - 1) < 1e-9, springNeap(0));
  assert.ok(Math.abs(springNeap(D / 2) - 1) < 1e-6, springNeap(D / 2));
});
check('springNeap is 0 at both quarter moons', () => {
  const D = synodicMonthHours();
  assert.ok(springNeap(D / 4) < 1e-6, springNeap(D / 4));
  assert.ok(springNeap((3 * D) / 4) < 1e-6, springNeap((3 * D) / 4));
});
check('springs are separated by half a synodic month, measured off springNeap', () => {
  // Find successive maxima numerically rather than trusting the closed form.
  // |cos| crests sharply, so a strict rise followed by a strict fall identifies it. The
  // previous version tested `prev >= v`, which fires across the whole flat top at 1 and
  // reported no isolated peak at all.
  const step = 1e-3;
  let prev = springNeap(step);
  let prevPrev = springNeap(0);
  const peaks = [];
  for (let t = 2 * step; t <= 40 * 24; t += step) {
    const v = springNeap(t);
    if (prev > prevPrev && prev > v) peaks.push(t - step);
    prevPrev = prev;
    prev = v;
  }
  assert.ok(peaks.length >= 2, `only ${peaks.length} peaks found`);
  const spacing = peaks[1] - peaks[0];
  assert.ok(Math.abs(spacing - synodicMonthHours() / 2) < 0.05, spacing);
});
check('the actual M2+S2 range peaks when springNeap says spring and troughs at neap', () => {
  // The real cross-check: sweep the tidal range over a lunar month and require the
  // extremes to land where springNeap puts them. Measured values: springs at day 0 and
  // 14.77 (range 0.700 m), neaps at day 7.4 (range 0.282 m), so neap/spring = 0.40.
  const names = ['M2', 'S2'];
  const rangeAt = (t) => {
    let mx = -Infinity;
    let mn = Infinity;
    for (let u = 0; u <= LUNAR_DAY_HOURS; u += 0.002) {
      const v = height(t + u, 45, names);
      mx = Math.max(mx, v);
      mn = Math.min(mn, v);
    }
    return mx - mn;
  };
  const D = synodicMonthHours();
  const atElongation = (deg) => (deg / 360) * D; // lunarAgeDeg advances 360 per D
  const spring = rangeAt(atElongation(0));   // new moon: Sun and Moon aligned
  const neap = rangeAt(atElongation(90));    // quarter moon: opposed
  const mid = rangeAt(atElongation(45));     // halfway between the two
  // Measured: spring 0.700 m, neap 0.282 m, so the ratio is 2.48. Requiring the neap to
  // fall below HALF the spring is what distinguishes a real beat from a ripple.
  assert.ok(spring > neap * 2, `no real spring/neap contrast: ${spring} vs ${neap}`);
  // A quarter-month out the alignment is cos(45 deg) = 0.707 and the measured range sits
  // between the extremes, as it must for a monotone dependence on alignment.
  assert.ok(mid < spring && mid > neap, `mid-month range ${mid} not between ${neap} and ${spring}`);
  // And the correlation must hold across the whole month, not just at the two points:
  // sampling every quarter-month, larger springNeap must mean larger range.
  const pairs = [];
  for (const deg of [0, 20, 40, 60, 80]) {
    const t = atElongation(deg); // monotone stretch: alignment only falls over 0-90 deg
    pairs.push([springNeap(t), rangeAt(t)]);
  }
  // Compare only within one half-month, where alignment is monotone. Across a whole
  // month |cos| doubles back on itself, so pairs on opposite slopes legitimately disagree.
  for (let i = 0; i + 1 < pairs.length; i += 1) {
    const [a, b] = [pairs[i], pairs[i + 1]];
    assert.equal(Math.sign(a[0] - b[0]), Math.sign(a[1] - b[1]),
      `alignment and range disagree: (${a}) vs (${b})`);
  }
});
check('lunarAgeDeg advances 360 deg in one synodic month', () => {
  const D = synodicMonthHours();
  assert.ok(Math.abs(lunarAgeDeg(D) - lunarAgeDeg(0)) < 0.05, lunarAgeDeg(D));
  assert.ok(lunarAgeDeg(D / 2) > 170 && lunarAgeDeg(D / 2) < 190, lunarAgeDeg(D / 2));
});
check('lunarAgeDeg hits each quarter phase at the right fraction of the month', () => {
  // Pinning the quarter points is what catches a wrong factor of two or a wrong sign:
  // first quarter at D/4, full at D/2, last quarter at 3D/4, in that ORDER.
  const D = synodicMonthHours();
  const at = (f) => lunarAgeDeg(f * D);
  // f = 1 wraps back to 0 deg by construction -- that wrap is the point, and the test
  // above checks it. Here the quarter points are what must be exact.
  for (const [f, want] of [[0.25, 90], [0.5, 180], [0.75, 270]]) {
    assert.ok(Math.abs(at(f) - want) < 0.02, `at ${f} of the month got ${at(f)} deg, want ${want}`);
  }
  assert.ok(at(0.25) < at(0.5) && at(0.5) < at(0.75), 'phases ran backwards');
});

// --- latitude factors -------------------------------------------------------
check('both latitude laws equal 1 at 45 deg (that is where amp is quoted)', () => {
  assert.ok(Math.abs(latitudeFactor('semidiurnal', 45) - 1) < 1e-12);
  assert.ok(Math.abs(latitudeFactor('diurnal', 45) - 1) < 1e-12);
});
check('the diurnal factor falls faster with latitude than the semidiurnal one', () => {
  // sin*cos peaks at 45 and decays to 0 at the pole; sin^2 keeps rising past 45.
  assert.ok(latitudeFactor('diurnal', 70) < latitudeFactor('diurnal', 46));
  assert.ok(latitudeFactor('semidiurnal', 70) > latitudeFactor('semidiurnal', 46));
});
check('neither factor can reach zero: the equilibrium sin^2 law would give a tideless equator', () => {
  // Real equatorial ports have tides up to ~1 m. The equilibrium theory's zero is an
  // artefact of ignoring the ocean's response, so the model floors the factor and this
  // test pins the floor, which is what distinguishes it from an accidental clamp.
  assert.ok(latitudeFactor('semidiurnal', 0) === MIN_LATITUDE_FACTOR);
  assert.ok(latitudeFactor('diurnal', 0) === MIN_LATITUDE_FACTOR);
  assert.ok(MIN_LATITUDE_FACTOR > 0 && MIN_LATITUDE_FACTOR < 1);
});
check('with the floor, the equator still has a measurable tide', () => {
  const names = CONSTITUENTS.map((c) => c.name);
  let mx = -Infinity;
  let mn = Infinity;
  for (let t = 0; t <= 24 * 3; t += 0.01) {
    const v = height(t, 0, names);
    mx = Math.max(mx, v);
    mn = Math.min(mn, v);
  }
  assert.ok(mx - mn > 0.05, `equatorial range ${mx - mn} m is indistinguishable from flat`);
});

// --- the vertical scale the drawing uses ------------------------------------
/*
 * Both panels are graduated against spanMetres rather than against the water in view, so
 * that a neap tide is drawn smaller than a spring one. That is only honest if the bound is
 * real (nothing is ever clipped) and tight (the panel is not mostly empty headroom), and
 * if a quadrature window genuinely occupies a small fraction of it.
 */
const windowRange = (t, latDeg, names, hours = 30) => {
  let mx = -Infinity;
  let mn = Infinity;
  for (let u = t - hours; u <= t + hours; u += 0.02) {
    const v = height(u, latDeg, names);
    mx = Math.max(mx, v);
    mn = Math.min(mn, v);
  }
  return { mx, mn, range: mx - mn };
};
check('spanMetres is a bound the water never crosses, at every preset and latitude', () => {
  for (const preset of PRESETS) {
    for (const latDeg of [0, 23, 45, 70]) {
      const names = activeNames(preset.id);
      const half = spanMetres(names, latDeg) / 2;
      for (let t = 0; t <= 24 * 15; t += 0.02) {
        const v = height(t, latDeg, names);
        assert.ok(Math.abs(v) <= half + 1e-12,
          `${preset.id} at ${latDeg} deg reached ${v} m, bound is ${half} m`);
      }
    }
  }
});
check('the bound is reached, not padded: at t = 0 every term is in phase', () => {
  for (const preset of PRESETS) {
    const names = activeNames(preset.id);
    for (const latDeg of [0, 45, 70]) {
      assert.ok(Math.abs(height(0, latDeg, names) - spanMetres(names, latDeg) / 2) < 1e-12,
        `${preset.id} at ${latDeg} deg`);
    }
  }
});
check('a quadrature window fills under half the scale, a spring window almost all of it', () => {
  const names = activeNames('semidiurnal');
  const scale = spanMetres(names, 45);
  // Elongation runs at (S2 - M2)/2 deg per hour, so these are the two ends of the slider.
  const spring = windowRange(72, 45, names);
  const neap = windowRange(168, 45, names);
  assert.ok(spring.range / scale > 0.85, `spring fills ${(spring.range / scale).toFixed(3)}`);
  assert.ok(neap.range / scale < 0.5, `neap fills ${(neap.range / scale).toFixed(3)}`);
});

// --- peak finding -----------------------------------------------------------
check('high waters of pure M2 are spaced by exactly its period', () => {
  const hw = highWaters(0, 100, 45, ['M2'], 0.005);
  assert.ok(hw.length >= 6, `found ${hw.length}`);
  for (let i = 1; i < hw.length; i += 1) {
    assert.ok(Math.abs(hw[i] - hw[i - 1] - 12.4206) < 0.01, hw[i] - hw[i - 1]);
  }
});
check('the refined peak lands on the analytic crest, not merely near a sample', () => {
  // K1 alone has crests exactly at multiples of its period. highWaters scans at
  // stepHours then refines parabolically, so the result should be far closer to the
  // true crest than the scan step -- this is what justifies printing a clock time.
  const k1 = CONSTITUENTS.find((c) => c.name === 'K1');
  const T = periodHours(k1.speed);
  const hw = highWaters(0, 4 * T, 60, ['K1'], 0.01);
  assert.ok(hw.length >= 3, `found ${hw.length} peaks`);
  for (const t of hw) {
    const err = Math.abs(t / T - Math.round(t / T)) * T;
    assert.ok(err < 1e-4, `peak ${t} is ${err} h from the analytic crest`);
  }
});
check('adding the diurnals makes successive high waters unequal (diurnal inequality)', () => {
  const semidiurnal = ['M2', 'S2'];
  const withDiurnal = ['M2', 'S2', 'K1', 'O1'];
  const spreadOfHighs = (names) => {
    const list = highWaters(0, 120, 55, names, 0.005);
    const hs = list.map((t) => height(t, 55, names));
    return Math.max(...hs) - Math.min(...hs);
  };
  const plain = spreadOfHighs(semidiurnal);
  const tilted = spreadOfHighs(withDiurnal);
  assert.ok(tilted > plain * 1.5, `inequality did not grow: ${plain} -> ${tilted}`);
});
check('the daily-to-half-daily share peaks at 45 deg and falls off toward the pole', () => {
  // The share is tan(phi): diurnal sin*cos over semidiurnal sin^2. It rises from the
  // floor, crests at 45, then decays -- and the equatorial floor makes the near-equator
  // behaviour non-monotone, which is worth pinning explicitly rather than glossing:
  //   ratio(0)=1 (both floored)  ratio(15)=3.33 (semidiurnal still floored, diurnal free)
  //   ratio(45)=1  ratio(60)=0.577  ratio(80)=0.176
  const ratio = (lat) => latitudeFactor('diurnal', lat) / latitudeFactor('semidiurnal', lat);
  assert.equal(ratio(0), 1); // both clamped, so no preference at all
  assert.ok(Math.abs(ratio(45) - 1) < 1e-12);
  assert.ok(ratio(15) > 1, `floor frees the diurnal term first, got ${ratio(15)}`);
  assert.ok(ratio(60) < 1, `semidiurnal should dominate past 45, got ${ratio(60)}`);
  assert.ok(ratio(80) < ratio(60), 'the daily share should decay toward the pole');
  // 45 is the crest among UNFLOORED latitudes. Near the equator the floor lifts the
  // diurnal term first, so ratio(30) = 1.73 > ratio(45) = 1; asserting a global maximum
  // at 45 would assert something the floor deliberately prevents.
  assert.ok(ratio(44) > ratio(45) && ratio(45) > ratio(46), '45 deg should be the local crest');
});

// --- presets ----------------------------------------------------------------
check('every preset names real constituents and resolves in canonical order', () => {
  const known = new Set(CONSTITUENTS.map((c) => c.name));
  for (const p of PRESETS) {
    const names = activeNames(p.id);
    assert.ok(names.length > 0, `${p.id} resolved to nothing`);
    for (const n of names) assert.ok(known.has(n), `${p.id} names unknown constituent ${n}`);
    const idx = names.map((n) => CONSTITUENTS.findIndex((c) => c.name === n));
    assert.deepEqual(idx, [...idx].sort((a, b) => a - b), `${p.id} is not in canonical order`);
  }
});
check('an unknown preset fails loudly instead of returning an empty sum', () => {
  assert.throws(() => activeNames('no-such-preset'), /unknown preset/);
});
check('more constituents never reduces the tidal range', () => {
  const range = (id) => {
    const names = activeNames(id);
    let mx = -Infinity;
    let mn = Infinity;
    for (let t = 0; t <= 24 * 14; t += 0.02) {
      const v = height(t, 45, names);
      mx = Math.max(mx, v);
      mn = Math.min(mn, v);
    }
    return mx - mn;
  };
  assert.ok(range('semidiurnal') > range('m2'));
  assert.ok(range('all') > range('semidiurnal'));
});

const failed = checks.filter((c) => c.startsWith('FAIL'));
for (const line of checks) console.log(line);
if (failed.length > 0) {
  console.log(`\n${failed.length}/${checks.length} FAILED`);
  process.exit(1);
}
console.log(`all ${checks.length} tide-model checks pass`);
