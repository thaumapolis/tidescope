/*
 * The tide, as a sum of constituent sinusoids.
 *
 * A tide is not one wave. It is the sum of a handful of astronomical frequencies --
 * one for each way the Earth-Moon-Sun geometry repeats -- and every tidal prediction
 * ever made is a sum over those frequencies. This page is honest about that being the
 * whole method: the shape you see, the 12h25m between high waters, the fortnight that
 * takes you from spring to neap, and the reason a tropical port has one high tide some
 * days, are all arithmetic on the same eight numbers. Nothing here is fitted to look
 * right; the numbers are the published Darwin equilibrium constituents and everything
 * shown is derived from them.
 *
 * UNITS. Speeds in degrees of phase per hour (the convention in tide tables), time in
 * hours from a syzygy (new/full moon), amplitudes in metres of equilibrium tide.
 * Frequency in cycles per hour is speed/360; a period in hours is 360/speed.
 */

/**
 * The eight constituents that carry most of the equilibrium tide.
 *
 * `speed` is degrees of phase per hour. `amp` is the constituent's equilibrium
 * amplitude at 45 deg latitude, before the latitude factors in `latitudeFactor` --
 * so a real port's M2 is a few times this, which is why the ranges shown read small.
 * The relative sizes and, more importantly, the relative SPEEDS are what produce every
 * pattern the page points at.
 */
export const CONSTITUENTS = [
  { name: 'M2', label: 'principal lunar semidiurnal', speed: 28.984104, amp: 0.24, kind: 'semidiurnal' },
  { name: 'S2', label: 'principal solar semidiurnal', speed: 30.0, amp: 0.11, kind: 'semidiurnal' },
  { name: 'N2', label: 'larger lunar elliptical semidiurnal', speed: 28.43973, amp: 0.046, kind: 'semidiurnal' },
  { name: 'K2', label: 'lunisolar semidiurnal', speed: 30.0, amp: 0.036, kind: 'semidiurnal' },
  { name: 'K1', label: 'lunisolar diurnal', speed: 15.041069, amp: 0.077, kind: 'diurnal' },
  { name: 'O1', label: 'lunar diurnal', speed: 13.943036, amp: 0.058, kind: 'diurnal' },
  { name: 'P1', label: 'solar diurnal', speed: 14.958924, amp: 0.023, kind: 'diurnal' },
  { name: 'Q1', label: 'lesser lunar elliptical diurnal', speed: 13.398662, amp: 0.014, kind: 'diurnal' },
];

/** Degrees of phase the Moon's semidiurnal potential advances per hour. Used to turn
 *  M2's speed into the lunar day, which is what makes high water drift later each day. */
export const LUNAR_DAY_HOURS = 720 / CONSTITUENTS[0].speed; // 2 cycles of M2 per lunar day

/** How many constituents are switched on at each of the four presets. Kept as a named
 *  list so the UI text and the physics cannot disagree about what "just M2" means. */
export const PRESETS = [
  { id: 'm2', label: 'One moon', names: ['M2'], hint: 'the simplest tide there is' },
  { id: 'semidiurnal', label: 'Moon + sun', names: ['M2', 'S2', 'N2'], hint: 'spring and neap appear' },
  { id: 'lunisolar', label: 'Add the tilt', names: ['M2', 'S2', 'N2', 'K2', 'K1', 'O1'], hint: 'unequal high waters' },
  { id: 'all', label: 'All eight', names: CONSTITUENTS.map((c) => c.name), hint: 'what a tide table is made of' },
];

/**
 * The equilibrium tide's latitude dependence.
 *
 * The semidiurnal potential goes as sin^2(phi) and the diurnal as sin(phi)cos(phi),
 * both normalised to 1 at 45 deg so `amp` in CONSTITUENTS means "amplitude at 45 deg".
 *
 * At the equator BOTH factors are zero, which is a real property of the equilibrium
 * tide -- but it makes the whole page read as broken, and it is a fiction anyway:
 * the equilibrium theory's own sin^2 law gives zero at the equator while real equatorial
 * ports have tides of up to a metre, because the ocean's actual response (cotidal
 * charts, amphidromic systems) is nowhere near the equilibrium shape. So a floor is
 * applied: the factor never falls below MIN_LATITUDE_FACTOR. The floor is not a fudge
 * to make a graph prettier, it is an explicit acknowledgement that this model is
 * astronomical forcing and not ocean dynamics, and it is asserted in the tests.
 */
export const MIN_LATITUDE_FACTOR = 0.15;

export function latitudeFactor(kind, latDeg) {
  const phi = (latDeg * Math.PI) / 180;
  const normalise = 0.5; // both raw factors are 0.5 at 45 deg
  const raw = kind === 'diurnal' ? Math.sin(phi) * Math.cos(phi) : Math.sin(phi) ** 2;
  return Math.max(MIN_LATITUDE_FACTOR, raw / normalise);
}

/** The active constituent list for a preset, in the canonical order of CONSTITUENTS. */
export function activeNames(presetId) {
  const preset = PRESETS.find((p) => p.id === presetId);
  if (preset === undefined) {
    throw new Error(`unknown preset ${presetId}; expected one of ${PRESETS.map((p) => p.id).join(', ')}`);
  }
  return CONSTITUENTS.filter((c) => preset.names.includes(c.name)).map((c) => c.name);
}

/** Height in metres at hour `t`, latitude `latDeg`, over the named constituents. */
export function height(t, latDeg, names, list = CONSTITUENTS) {
  let h = 0;
  for (const c of list) {
    if (!names.includes(c.name)) continue;
    h += c.amp * latitudeFactor(c.kind, latDeg) * Math.cos(((c.speed * Math.PI) / 180) * t);
  }
  return h;
}

/**
 * The widest range of tide the named constituents can produce at this latitude, in
 * metres: twice the sum of their latitude-adjusted amplitudes.
 *
 * Every term is bounded by `amp * latitudeFactor`, so |height| is bounded by the sum and
 * no window of the curve can span more than twice that. The drawing uses this as its
 * vertical scale, which is the only scale under which a neap tide looks smaller than a
 * spring one: normalising by what is in view pins each crest to the top of its panel at
 * every moment, so the page's headline interaction -- move the Moon round and watch the
 * water stop moving -- changed the numbers and left the picture the same size.
 *
 * It depends on latitude as well as on the constituent set, because the factors do. The
 * consequence is stated rather than hidden: moving latitude changes the drawn shape and
 * the labelled metre values, not the height of the curve.
 */
export function spanMetres(names, latDeg, list = CONSTITUENTS) {
  let sum = 0;
  for (const c of list) {
    if (!names.includes(c.name)) continue;
    sum += c.amp * latitudeFactor(c.kind, latDeg);
  }
  return 2 * sum;
}

/** Period of a constituent in hours. */
export function periodHours(speedDegPerHour) {
  return 360 / speedDegPerHour;
}

/**
 * The interval between successive maxima of the beat between two constituents.
 *
 * Two tones at f1 > f2 reach a coincident maximum whenever both cosines are at
 * ±1 together, which happens TWICE per cycle of their difference. So the
 * spring-to-spring interval is 360/(f1 - f2) hours and spring-to-neap is half that.
 * Getting this factor of two backwards makes a correct model look broken, so it is a
 * function with a test rather than arithmetic inlined in a label.
 *
 * Returns HOURS, the unit every other time-valued function in this module uses. It used
 * to divide by 24 and call the result days, which read nicely in a label but silently
 * corrupted any caller that fed the value back into `height` or `lunarAgeDeg`. Convert
 * at the display boundary instead.
 */
export function beatHours(speedA, speedB) {
  return 360 / Math.abs(speedA - speedB);
}

/** Mean interval between high waters for a given constituent set, from the dominant
 *  semidiurnal constituent. Reported because it is the number a visitor checks. */
export function highWaterIntervalHours(names) {
  const dominant = CONSTITUENTS.filter((c) => names.includes(c.name) && c.kind === 'semidiurnal')
    .sort((a, b) => b.amp - a.amp)[0];
  return dominant === undefined ? null : periodHours(dominant.speed);
}

/**
 * Locate every high water in [t0, t1) by scanning and refining.
 *
 * Returns local maxima of the summed curve. Deliberately not derived from a
 * constituent's period: the page claims things about the spacing of high waters, so
 * the spacing has to be measured out of the same function that draws the curve.
 */
export function highWaters(t0, t1, latDeg, names, stepHours = 0.002) {
  const out = [];
  let prevT = t0;
  let prevV = height(t0, latDeg, names);
  let prevPrevV = prevV;
  for (let t = t0 + stepHours; t < t1; t += stepHours) {
    const v = height(t, latDeg, names);
    if (prevV > prevPrevV && prevV >= v) {
      // parabolic refinement on three samples
      const denom = prevPrevV - 2 * prevV + v;
      const shift = denom === 0 ? 0 : (0.5 * (prevPrevV - v)) / denom;
      out.push(prevT + shift * stepHours);
    }
    prevPrevV = prevV;
    prevV = v;
    prevT = t;
  }
  return out;
}

/**
/**
 * The Moon's elongation from the Sun, in degrees: what an almanac calls the Moon's age.
 *
 * Derived from the constituents rather than assumed. M2 is the Moon's semidiurnal
 * constituent and S2 the Sun's, and because both are semidiurnal their phases advance at
 * twice the corresponding body's hour angle, so their DIFFERENCE closes 360 deg every
 * fortnight rather than every month; halving that beat gives one turn of elongation per
 * synodic month. That is why the phase names line up with the water: measured across a
 * month, the M2+S2 range is 0.700 m at elongation 0 and 180 deg (new and full moon) and
 * 0.282 m at 90 and 270 deg (the quarters).
 *
 * Two wrong turns are worth recording, because both looked like reasoning and neither was
 * checkable on its own. Using the M2-N2 difference gives the ANOMALISTIC month (27.55 d,
 * the return to perigee) and drifts against the phase names within days. Dropping the
 * halving makes the phase run at double speed while still returning to 0 deg at the right
 * instants, so it passes a period check and fails a quarter-point check. Both are caught
 * by asserting against `synodicMonthHours` and against the measured range.
 */
export function lunarAgeDeg(t) {
  const m2 = CONSTITUENTS[0];
  const s2 = CONSTITUENTS[1];
  // Halved. S2's phase minus M2's phase closes 360 deg in 354.37 h (14.765 d), which is
  // only HALF a phase cycle -- so the elongation advances at half that beat rate. With the
  // halving, lunarAgeDeg hits 90/180/270 deg at exactly D/4, D/2 and 3D/4 of the derived
  // month, and the M2+S2 range tracks |cos| of it (0.700 m aligned, 0.282 m opposed).
  return (((s2.speed - m2.speed) * t) / 2) % 360;
}

/**
 * How aligned the Sun and Moon are: 1 at new AND full moon, 0 at the quarters.
 *
 * |cos(elongation)| -- the absolute value because alignment raises a spring tide and
 * happens twice a month, at syzygy of either kind. An earlier revision wrote
 * cos(2 x elongation), a different wave whose minima fall at 14.77 d as well as 7.4 d and
 * which reads 0.98 rather than 1 at new moon. Sweeping the real M2+S2 range over a month
 * settles it: maxima at 0, 14.77 and 29.5 d, minima at 7.4 and 22.1 d, which is |cos|.
 *
 * Exported for the tests and the facts panel; the harbour drawing names spring and
 * neap off `elongationDeg` directly rather than reading this, so the label and the
 * picture cannot drift apart from each other.
 */
export function springNeap(t) {
  return Math.abs(Math.cos((lunarAgeDeg(t) * Math.PI) / 180));
}

/**
 * Hours for the M2/S2 phase difference to close one full turn. 354.37 h = 14.765 d.
 *
 * This is the SPRING-NEAP period, and it is NOT the Moon's phase cycle -- see
 * `synodicMonthHours`. Both are derived from the same pair of speeds, which is exactly how
 * the two got conflated in development, so each now states which one it is.
 */
export function springNeapPeriodHours() {
  return beatHours(CONSTITUENTS[0].speed, CONSTITUENTS[1].speed);
}

/**
 * The Moon's phase cycle in hours: 708.73 h = 29.5306 d, matching the published synodic
 * month to four decimals.
 *
 * TWICE `springNeapPeriodHours`, because the semidiurnal constituents carry twice the
 * astronomical longitude: their phase difference closes every fortnight while the
 * elongation takes a month. That factor of two is the same fact expressed the other way
 * round as "springs fall at both new and full moon". It is settled here by measurement,
 * not argument -- `lunarAgeDeg` lands on 90/180/270 deg at exactly a quarter, half and
 * three quarters of this value, and the M2+S2 range goes spring -> neap -> spring once
 * inside it (measured 0.700 m -> 0.282 m -> 0.700 m).
 */
export function synodicMonthHours() {
  return 2 * springNeapPeriodHours();
}
