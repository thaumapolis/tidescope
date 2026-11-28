/*
 * Drive the built page in a real browser and assert what a visitor would notice.
 *
 * The checks come from the claims the page makes, not from what is easy to assert:
 * that the canvas is painted rather than blank, that the readout states the next high
 * water as a clock time that the model actually produces, that pulling the slider to
 * the end turns a spring tide into a neap one, that switching presets changes what is
 * drawn, that guessing right is scored as right, and that all of it fits and stays
 * tappable on a phone. A screenshot can look plausible while the numbers behind it are
 * nonsense, so every claim printed on screen gets a measured counterpart here.
 *
 * UPDATE_GOLDEN=1 records frames instead of comparing; view them before accepting.
 *
 * BROWSER=firefox|chromium picks the engine (default chromium, which is what CI runs).
 * A golden recorded on one engine is not valid on another -- text hinting and canvas
 * antialiasing differ -- so the engine is named in every failure message.
 */
import path from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { comparePng, goldenDir, listGoldens, shouldUpdate, writeBaseline } from './golden.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.resolve(root, process.argv[2] ?? '.tmp/shots');
const pagePath = path.resolve(root, process.env.HTML_OUT ?? 'index.html');
const engineName = process.env.BROWSER ?? 'chromium';
mkdirSync(outDir, { recursive: true });

const failures = [];
function check(name, ok, detail = '') {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures.push(name);
}

const entry = process.env.PLAYWRIGHT_ENTRY;
let engine;
{
  const specifier = entry ? (entry.startsWith('/') ? pathToFileURL(entry).href : entry) : 'playwright';
  const pkg = await import(specifier);
  engine = pkg[engineName] ?? pkg.default?.[engineName];
  if (engine === undefined) throw new Error(`${specifier} exposes no ${engineName}`);
}
const browser = await engine.launch({
  executablePath: process.env.BROWSER_PATH || undefined,
  args: engineName === 'chromium' ? ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader'] : [],
});

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone-portrait', width: 390, height: 844, isMobile: true },
  { name: 'phone-landscape', width: 844, height: 390, isMobile: true },
];

/**
 * How far the harbour's waterline travels, in backing pixels, across the sixty hours
 * centred on the model's current time.
 *
 * The waterline is the page's own answer to "where is the water", drawn as the brightest
 * solid horizontal line on the canvas, so its row is found the way a reader finds it rather
 * than by predicting where a guide line lands. The model is then stepped across the window
 * with the same hook the goldens use, which paints synchronously, and the spread of those
 * rows is the range of tide in pixels.
 *
 * Comparing that spread between spring and neap is the claim "a neap tide is smaller" in
 * the only currency a visitor reads. A plot graduated against its own maximum measures the
 * same spread at both ends of the slider and did -- with every other assertion in this file
 * passing, and both goldens the same height -- because the number in `facts()` and the
 * picture are separate code paths.
 *
 * Returns null when the line is missing in too many frames, so a gauge that failed to draw
 * cannot be mistaken for a flat tide.
 */
async function waterReachPx(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('sea');
    const { width, height } = canvas;
    const g = canvas.getContext('2d');
    const rows = Math.round(height * 0.45); // the gauge band; the plot below draws no waterline
    const stride = 4;
    const waterlineRow = () => {
      const data = g.getImageData(0, 0, width, rows).data;
      let best = null;
      let bestLit = 0;
      for (let y = 0; y < rows; y += 1) {
        let lit = 0;
        for (let x = 0; x < width; x += stride) {
          const i = (y * width + x) * 4;
          // #e8f6ff at 0.95 alpha. The curve is a duller blue, the labels are grey, and the
          // Moon is pale but round, so nothing else lights up half a row.
          if (data[i] > 195 && data[i + 1] > 215 && data[i + 2] > 225) lit += 1;
        }
        if (lit > bestLit) { bestLit = lit; best = y; }
      }
      // Two things take bites out of the line before it is drawn: the orbit panel, which on
      // a portrait phone narrows the gauge to just over half the width, and the live-height
      // plate, which sits on top of it. A quarter of a row is what is left in the tightest
      // case, and nothing else on the canvas is that pale across a row -- the curve is a
      // duller blue than the threshold, the axis labels are grey, and the Moon is pale but
      // round. The check is not load-bearing for tag placement: the tags are kept clear of
      // the waterline because a label should not sit on the thing it labels.
      return bestLit * stride > width * 0.25 ? best : null;
    };
    const { state, resetForTest } = window.tidescope;
    const centre = state.t;
    const found = [];
    for (let k = 0; k <= 24; k += 1) {
      resetForTest({ t: centre - 30 + (k * 60) / 24 });
      const y = waterlineRow();
      if (y !== null) found.push(y);
    }
    resetForTest({ t: centre });
    if (found.length < 20) return null;
    return Math.max(...found) - Math.min(...found);
  });
}

/** Count pixels that differ between two snapshots of the canvas, taken as data URLs. */
async function changedPixels(page, before, after) {
  return page.evaluate(async ([a, b]) => {
    const load = (data) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('could not decode canvas snapshot'));
      img.src = data;
    });
    const [ia, ib] = await Promise.all([load(a), load(b)]);
    if (ia.width !== ib.width || ia.height !== ib.height) return -1;
    const grab = (img) => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      return g.getImageData(0, 0, img.width, img.height).data;
    };
    const da = grab(ia); const db = grab(ib);
    let n = 0;
    for (let i = 0; i < da.length; i += 4) {
      if (Math.abs(da[i] - db[i]) > 6 || Math.abs(da[i + 1] - db[i + 1]) > 6
        || Math.abs(da[i + 2] - db[i + 2]) > 6) n += 1;
    }
    return n;
  }, [before, after]);
}

try {
  for (const viewport of VIEWPORTS) {
    console.log(`\n== ${viewport.name} (${viewport.width}x${viewport.height}) ==`);
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: Boolean(viewport.isMobile),
      hasTouch: Boolean(viewport.isMobile),
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

    await page.goto('file://' + pagePath, { waitUntil: 'load' });
    await page.waitForFunction(() => window.tidescope !== undefined, { timeout: 8000 });

    check('no page errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    check('onboarding is visible before any interaction', await page.locator('#intro').isVisible());

    /*
     * The Start button must be on screen without scrolling, at every viewport.
     * `isVisible()` is not enough: Playwright reports a button 500px below the fold as
     * visible, and that is exactly the state this page shipped with before the intro
     * copy was shortened. On a phone that is an app with no visible way in.
     */
    const cta = await page.evaluate(() => {
      const r = document.getElementById('start').getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, vh: window.innerHeight };
    });
    check('the onboarding call to action needs no scrolling to reach',
      cta.top >= 0 && cta.bottom <= cta.vh,
      `button ${Math.round(cta.top)}-${Math.round(cta.bottom)} in a ${Math.round(cta.vh)}px viewport`);

    // The intro has to explain the mechanism in its own words, not just decorate.
    const introText = await page.evaluate(() => document.getElementById('intro').textContent.replace(/\s+/g, ' ').trim());
    check('the onboarding says what the curve is and what to do',
      /constituent/i.test(introText) && /high water/i.test(introText) && /drag|scrub|slider/i.test(introText),
      `${introText.length} chars`);

    const beforeCanvas = await page.locator('#sea').screenshot();
    writeFileSync(path.join(outDir, `${viewport.name}-before-start.png`), beforeCanvas);

    await page.click('#start');
    await page.waitForFunction(() => document.getElementById('intro').hidden);
    check('onboarding dismisses to reveal the instrument', await page.locator('#intro').isHidden());

    const painted = await page.evaluate(() => {
      const c = document.getElementById('sea');
      const r = c.getBoundingClientRect();
      const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      let lit = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) lit += 1;
      return { w: Math.round(r.width), h: Math.round(r.height), lit, cw: c.width, ch: c.height };
    });
    check('the stage has real pixel area', painted.w > 200 && painted.h > 100,
      `${painted.w}x${painted.h} css, ${painted.cw}x${painted.ch} backing`);
    check('the stage is actually painted', painted.lit > 5000, `${painted.lit} lit px`);
    check('the stage is crisp, not upscaled', painted.cw >= painted.w * 2,
      `${painted.cw}/${painted.w} = ${(painted.cw / Math.max(1, painted.w)).toFixed(2)}x`);

    /*
     * The plot must have history, not just future.
     *
     * At the initial time the sample window was clamped to the earliest time the scrub
     * slider reaches, so there was nothing before "now" and the entire left quarter of the
     * stage -- the first thing every visitor sees -- was empty canvas. A pixel count over
     * the whole stage still passed, because the right three quarters were painted.
     */
    const history = await page.evaluate(() => {
      const c = document.getElementById('sea');
      const g = c.getContext('2d');
      const band = Math.round(c.height * 0.3); // the harbour strip; the curve is below it
      const cols = [Math.round(c.width * 0.04), Math.round(c.width * 0.2)];
      return cols.map((x0) => {
        const { data } = g.getImageData(x0, band, 8, c.height - band);
        let lit = 0;
        for (let i = 0; i < data.length; i += 4) {
          // The curve stroke and its fill are the only bright blue things in that region.
          if (data[i + 2] > 90 && data[i + 2] > data[i]) lit += 1;
        }
        return lit;
      });
    });
    check('the curve has history to the left of "now", at every viewport',
      history[0] > 40 && history[1] > 40, `lit px at 4% and 20% width: ${history.join(', ')}`);

    // The readout must state the mechanism in numbers, not marketing copy.
    const readout = await page.evaluate(() => {
      const strip = document.getElementById('readout').getBoundingClientRect();
      const seen = [];
      for (const id of ['rLat', 'rDay', 'rTide', 'rNext', 'rIn', 'rPhase']) {
        const pill = document.getElementById(id).closest('.stat');
        const r = pill.getBoundingClientRect();
        // A pill pushed past the end of a `overflow: hidden` strip is not on the screen no
        // matter how plainly its text reads in the DOM, and a check that reads textContent
        // cannot tell the difference. This one can.
        if (r.width > 0 && r.left >= strip.left - 1 && r.right <= strip.right + 1) seen.push(id);
      }
      return {
        lat: document.getElementById('rLat').textContent,
        day: document.getElementById('rDay').textContent,
        tide: document.getElementById('rTide').textContent,
        next: document.getElementById('rNext').textContent,
        in_: document.getElementById('rIn').textContent,
        phase: document.getElementById('rPhase').textContent,
        seen,
        latSliderShown: document.getElementById('latOut').getBoundingClientRect().width > 0,
      };
    });
    check('the tide, the next high water and the Moon phase are on screen together',
      ['rTide', 'rNext', 'rPhase'].every((id) => readout.seen.includes(id)),
      `visible: ${readout.seen.join(', ') || 'nothing'}`);
    check('latitude is stated either in the readout strip or by its own slider',
      readout.seen.includes('rLat') || readout.latSliderShown,
      `pill ${readout.seen.includes('rLat')}, slider readout ${readout.latSliderShown}`);
    check('the readout names latitude, day and a two-decimal tide height',
      /^\d+°N$/.test(readout.lat) && /^\d+\.\d$/.test(readout.day) && /^-?\d+\.\d\d$/.test(readout.tide),
      `${readout.lat} · day ${readout.day} · ${readout.tide} m`);
    check('the next high water is a clock time and a wait, not a placeholder',
      /^\d\d:\d\d$/.test(readout.next) && /^\d+\.\d h$/.test(readout.in_),
      `${readout.next} (in ${readout.in_})`);
    check('the moon phase is one of the eight named phases',
      /^(new|waxing crescent|first quarter|waxing gibbous|full|waning gibbous|last quarter|waning crescent)$/.test(readout.phase),
      readout.phase);

    /*
     * The page's central promise, checked rather than asserted: the clock time it
     * prints for the next high water is the one its own curve produces. Recomputed
     * here from the exposed model, so the check cannot drift from the code that draws
     * the line. This is the assertion that would fail if the readout and the plot ever
     * used different windows or different constituent sets.
     */
    const agreed = await page.evaluate(() => {
      const { state, internals } = window.tidescope;
      // highWaters returns times, in hours, not objects -- the same numbers the plot marks.
      const highs = internals.highWaters(state.t, state.t + 24, state.latDeg, state.names, 0.005);
      const next = highs.find((hw) => hw > state.t + 0.05);
      if (next === undefined) return null;
      const h = Math.floor(next) % 24;
      const m = Math.floor((next - Math.floor(next)) * 60);
      const clock = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      return { clock, printed: document.getElementById('rNext').textContent, count: highs.length };
    });
    check('the printed next-high clock equals the next high water of the plotted curve',
      agreed !== null && agreed.clock === agreed.printed,
      agreed ? `model ${agreed.clock} vs printed ${agreed.printed}, ${agreed.count} highs in the next 24 h` : 'none found');

    /*
     * The mechanism a visitor can actually reach: the scrub slider spans day 4 to day 8,
     * which for these constituents is the run from a spring-ish tide into a neap one.
     * Pulling it to the end must measurably flatten the curve -- the single claim the
     * page makes about the Moon's position changing the tide.
     */
    const springShot = await page.evaluate(() => document.getElementById('sea').toDataURL('image/png'));
    const springFacts = await page.evaluate(() => window.tidescope.facts());
    await page.locator('#scrub').fill('168');
    await page.locator('#scrub').dispatchEvent('input');
    const neapFacts = await page.evaluate(() => window.tidescope.facts());
    const neapShot = await page.evaluate(() => document.getElementById('sea').toDataURL('image/png'));
    const ratio = springFacts.range / neapFacts.range;
    check('pulling the scrub to the far end turns the spring tide into a neap one',
      ratio > 1.5 && neapFacts.springNeapDays > 14 && neapFacts.springNeapDays < 15,
      `range ${springFacts.range} -> ${neapFacts.range} m (${ratio.toFixed(2)}x), fortnight ${neapFacts.springNeapDays} d`);
    const scrubChanged = await changedPixels(page, springShot, neapShot);
    check('scrubbing repaints the stage, not only the numbers', scrubChanged > 2000,
      `${scrubChanged} px changed`);

    // Presets are the other lever: adding the tilt must change the drawing, not just the label.
    const presetShots = await page.evaluate(async () => {
      const before = document.getElementById('sea').toDataURL('image/png');
      const btn = [...document.querySelectorAll('#presets button')].find((b) => b.dataset.id === 'lunisolar');
      btn.click();
      await new Promise((r) => requestAnimationFrame(r));
      const after = document.getElementById('sea').toDataURL('image/png');
      return {
        before, after,
        names: window.tidescope.state.names.slice(),
        inequality: (() => {
          const highs = window.tidescope.internals.highWaters(
            window.tidescope.state.t, window.tidescope.state.t + 26,
            window.tidescope.state.latDeg, window.tidescope.state.names, 0.005);
          return highs.length;
        })(),
      };
    });
    const presetChanged = await changedPixels(page, presetShots.before, presetShots.after);
    check('switching preset redraws the curve', presetChanged > 2000, `${presetChanged} px changed`);
    check('the "Add the tilt" preset engages the diurnal constituents',
      presetShots.names.includes('K1') && presetShots.names.includes('O1'),
      `${presetShots.names.join(',')} · ${presetShots.inequality} high waters in 26 h`);

    /*
     * The reward loop, end to end through the DOM. Guessing the true gap must be scored
     * as a hit; guessing two hours late must say so and quote the real number. A page
     * that always says "Spot on" would pass a screenshot and fail this.
     */
    const trueGap = await page.evaluate(() => {
      const { state, internals } = window.tidescope;
      const highs = internals.highWaters(state.t, state.t + 24, state.latDeg, state.names, 0.005);
      const next = highs.find((hw) => hw > state.t + 0.05);
      return Number((next - state.t).toFixed(1));
    });
    await page.locator('#guessRange').fill(String(trueGap));
    await page.locator('#guessRange').dispatchEvent('input');
    await page.click('#lockIn');
    const hitVerdict = await page.evaluate(() => ({
      text: document.getElementById('verdict').textContent,
      cls: document.getElementById('verdict').className,
    }));
    check('a correct prediction is scored as a hit',
      hitVerdict.cls === 'ok' && /Spot on/.test(hitVerdict.text), hitVerdict.text);

    await page.evaluate(() => { window.tidescope.state.score = { attempts: 0, hits: 0 }; });
    await page.locator('#guessRange').fill(String(Math.min(20, trueGap + 2)));
    await page.locator('#guessRange').dispatchEvent('input');
    await page.click('#lockIn');
    const missVerdict = await page.evaluate(() => ({
      text: document.getElementById('verdict').textContent,
      cls: document.getElementById('verdict').className,
    }));
    check('a two-hour-late prediction is scored as a miss and quotes the real gap',
      missVerdict.cls === 'no' && /you were \d+\.\d h out/.test(missVerdict.text), missVerdict.text);

    // Latitude is the other dial a visitor will try; it must move the model.
    const latShift = await page.evaluate(() => {
      const before = window.tidescope.facts().diurnalFactor;
      const slider = document.getElementById('lat');
      slider.value = '5';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      return { before, after: window.tidescope.facts().diurnalFactor };
    });
    check('the latitude slider changes the diurnal share',
      Math.abs(latShift.after - latShift.before) > 0.05,
      `${latShift.before} -> ${latShift.after}`);

    // Time must actually run, or the whole thing is a static plot.
    const running = await page.evaluate(async () => {
      const { state, resume, freeze } = window.tidescope;
      resume();
      state.playing = true;
      const t0 = state.t;
      await new Promise((r) => setTimeout(r, 260));
      const t1 = state.t;
      state.playing = false;
      freeze();
      return { advanced: t1 - t0 };
    });
    check('playing advances model time', running.advanced > 0.05, `${running.advanced.toFixed(3)} h in 260 ms`);

    // Layout: no horizontal overflow, and every control is a real touch target.
    const layout = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const controls = [...document.querySelectorAll('button, select, input[type=range]')];
      const small = controls.filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (r.height < 40 || r.width < 24);
      });
      return { overflow, count: controls.length, small: small.map((e) => `${e.id || e.tagName}:${Math.round(e.getBoundingClientRect().height)}`) };
    });
    check('the app fits its viewport without horizontal scrolling', layout.overflow <= 1,
      `overflow ${layout.overflow}px`);
    check('every visible control is big enough to hit on a touch screen',
      layout.small.length === 0, layout.small.join(' '));
    check('the controls are present after onboarding', layout.count >= 6, `${layout.count} controls`);

    /*
     * Goldens.
     *
     * Both frames are driven from `resetForTest`, which recomputes and paints
     * synchronously, and `freeze` cancels the animation frame, so the pixels are the
     * state rather than a race with the loop. Two states, not one: the first look a
     * visitor gets, and the same instrument with the Moon a quarter turn round. The
     * pair is what documents the mechanism -- a single frame would show a wiggly line
     * and nothing about why it changes.
     */
    const goldenState = (t) => page.evaluate((time) => {
      const { freeze, resetForTest } = window.tidescope;
      freeze();
      resetForTest({ t: time, latDeg: 45, presetId: 'semidiurnal', guess: null });
    }, t);

    const shots = [];
    await goldenState(72);
    shots.push(['firstlook', await page.locator('#sea').screenshot()]);
    if (viewport.name === 'desktop') {
      await goldenState(168);
      shots.push(['neap', await page.locator('#sea').screenshot()]);
    }

    const names = shots.map(([label]) => `${viewport.name}-${label}.png`);
    if (shouldUpdate()) {
      const goldens = goldenDir(root);
      for (const [label, buffer] of shots) {
        writeBaseline(goldens, `${viewport.name}-${label}.png`, buffer);
      }
      console.log(`       recorded ${names.join(', ')}`);
    } else {
      const existing = listGoldens(goldenDir(root));
      for (const [label, buffer] of shots) {
        const file = path.join(outDir, `${viewport.name}-${label}.png`);
        writeFileSync(file, buffer);
        const baselineName = `${viewport.name}-${label}.png`;
        if (!existing.includes(baselineName)) {
          check(`golden ${baselineName}`, false, 'no baseline committed');
          continue;
        }
        const diff = await comparePng(page, file, path.join(goldenDir(root), baselineName));
        check(`golden ${baselineName} (${engineName})`, diff === null, diff ?? '');
      }
      const stale = existing.filter((f) => f.startsWith(`${viewport.name}-`) && !names.includes(f));
      check(`${viewport.name} has no baselines for views it no longer renders`,
        stale.length === 0, stale.join(' '));
    }

    /*
     * Repainting after the state changed must produce the same pixels as painting that
     * state once.
     *
     * This is the check for a frame that is composited rather than drawn. Nothing in the
     * drawing covers the whole canvas, so without an explicit clear the previous frame
     * stays behind: the "now" line and the crest markers trail across the plot while the
     * tide runs, and after scrubbing the old curve sits on top of the new one. Every
     * capture of a first paint looks perfect, which is exactly why this needs a page that
     * has been driven through presets, the sliders, and a prediction first.
     */
    {
      // Back to exactly the state the fresh page will be put in. Two things have to match,
      // not one: the model state, and the layout the canvas is fitted into. The golden block
      // above leaves the canvas on the neap frame, and the prediction checks left a verdict
      // message that takes 17px away from the stage -- so the canvas is legitimately a
      // different height, and comparing that against a first paint would fail for reasons
      // that have nothing to do with stale pixels.
      const settle = (target) => target.evaluate(() => {
        const { freeze, resetForTest } = window.tidescope;
        freeze();
        resetForTest({ t: 72, latDeg: 45, presetId: 'semidiurnal', guess: null });
        document.getElementById('verdict').textContent = '';
      });
      await settle(page);
      const drivenBox = await page.evaluate(() => document.getElementById('sea').height);
      const driven = await page.locator('#sea').screenshot();
      const freshPage = await context.newPage();
      await freshPage.goto('file://' + pagePath, { waitUntil: 'load' });
      await freshPage.waitForFunction(() => window.tidescope !== undefined, { timeout: 8000 });
      await settle(freshPage);
      const fresh = await freshPage.locator('#sea').screenshot();
      const freshBox = await freshPage.evaluate(() => document.getElementById('sea').height);
      await freshPage.close();
      check('repainting a changed state leaves nothing of the previous state behind',
        Buffer.compare(driven, fresh) === 0,
        `driven ${drivenBox}px backing, ${driven.length} B vs first paint ${freshBox}px, ${fresh.length} B`);
    }

    /*
     * The flattening has to be in the pixels, not only in the reported numbers.
     *
     * facts() reports a range ratio of 2.3 between the ends of the slider and it is true --
     * of the model. The drawing is a separate code path, and for most of this project's life
     * it divided by whatever was largest in view, so the curve and the waterline filled the
     * same space at spring and at neap: the page's one headline interaction moved the numbers
     * and left the picture alone. Last in the block because stepping the model disturbs state
     * that every check above reads.
     */
    const springReach = await waterReachPx(page); // settle() above left the page on the spring frame
    await page.evaluate(() => window.tidescope.resetForTest({ t: 168 }));
    const neapReach = await waterReachPx(page);
    check('the waterline travels visibly less at neap than at spring',
      springReach !== null && neapReach !== null && neapReach / springReach < 0.66,
      `waterline travels ${springReach}px across a spring window vs ${neapReach}px at neap`);

    await context.close();
  }
} finally {
  await browser.close().catch(() => {});
}

console.log(`\nbrowser: ${engineName} via ${entry ?? 'Playwright default resolution'}`);
console.log(`screenshots: ${outDir}`);
if (failures.length) {
  console.log(`\n${failures.length} browser check(s) failed`);
  process.exit(1);
}
console.log('\nbrowser checks passed');
