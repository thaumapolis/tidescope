# Tidescope

<!-- Front page image: docs/thumb.png -->

A tide you can predict. Eight astronomical constituents are summed, and every number on the page — the next high water, how long until it, the Moon's phase, whether this is a spring or a neap — is measured out of that same sum rather than looked up.

**▶ [Play it now](https://thaumapolis.github.io/tidescope/)** — no install, no network, nothing to build.

*About that link: it is served by GitHub Pages from this repository — the same deploy that builds the [org front page](https://thaumapolis.github.io/) copies the committed `index.html` verbatim, so the link and the artifact are one file. That deploy runs on every push to the front page  plus a best-effort scheduled run, so the copy on the wall can lag this repository, usually by hours and occasionally longer. It needs the network to **load**; once loaded the page asks for nothing else. Opening [`index.html`](index.html) from disk behaves identically and needs no network at all.*

![A tide curve crossing the full width of the page under a harbour whose waterline sits near the top, with the Moon drawn as a crescent beside it](docs/thumb.png)

## What you are looking at

The big panel is the water level over sixty hours — thirty behind the orange *now* line, thirty ahead of it. The hollow circles are predicted high waters, the filled ones high waters already passed. Above it, a harbour: the same number, as a waterline against a graduated post.

Both panels share one vertical scale, in metres: the widest range of tide the constituents you have switched on can produce at this latitude. That is what makes the height of the curve a measurement instead of a shape — a neap tide is drawn at the fraction of the panel the water actually occupies, so it looks smaller. Change the constituents or the latitude and the scale changes with them, because the tide's own ceiling does; the gridlines on the plot and the staff in the harbour are labelled, so the scale in force is always on screen.

The curve is not a shape that was drawn and then annotated. It is

```
height(t) = Σ  amplitude · latitudeFactor · cos(speed · t + phase)
```

over the eight **constituents** that carry most of the equilibrium tide — `M2 S2 N2 K2` semidiurnal, `K1 O1 P1 Q1` diurnal — with the published speeds, in degrees of phase per hour. Everything interesting on the page is a consequence of those speeds being *slightly different from each other*.

- **`M2`**, the Moon's principal semidiurnal constituent, runs at 28.984104 deg/h, so its period is **12.4206 h** and two of its cycles make a lunar day of **24.8412 h**. That is why high water comes later every day.
- **`S2`**, the Sun's, is exactly **12 h** — it is defined by the solar day.
- Because the two are not equal, they drift in and out of step. Their beat period is **14.765 d**: that is the spring–neap fortnight. One full turn of the phase difference is **29.5306 d**, which is the synodic month, and matches the published value to four decimals without being told to.

## The thing worth checking

Drag the **time slider** from one end to the other. Nothing about the constituents changes; only the Moon's position does.

- At the left end of the slider — **day 4**, Sun and Moon **37°** apart — the water swings **0.72 m** across the window.
- At the right end — **day 8**, **85°** apart, nearly a quarter turn — the same window holds **0.31 m**.

That 2.3× is not an animation curve; it is what adding two cosines of nearly equal frequency does. And it is in the picture, not only in the readout: the waterline visibly travels 2.3 times less at one end of the slider than the other, and the two dashed reach lines close in around mean level. The test suite measures that travel off the painted pixels, so a drawing that only *claimed* to flatten would fail the build — which is exactly what it did before it was measured.

![Four crests at full height, the Moon a thin crescent](docs/shot-spring.png)
![The same window flattened, the Moon at the quarter](docs/shot-neap.png)

Then try the presets, which add constituents in the order a tide table earns them:

| Preset | What is in the sum | What appears |
| --- | --- | --- |
| **One moon** | `M2` | The simplest tide there is: every high water identical, 12.42 h apart. |
| **Moon + sun** | `+ S2 N2` | Spring and neap, because two frequencies now beat against each other. |
| **Add the tilt** | `+ K2 K1 O1` | **Diurnal inequality** — successive high waters stop being equal, because the Earth's tilt lets the daily constituents in. |
| **All eight** | everything | What a harmonic prediction is actually made of. |

**Latitude** changes the balance between twice-daily and daily, and the size of the tide with it. The semidiurnal terms go as sin²φ, the diurnal ones as sinφ·cosφ, so the daily share measured against the twice-daily one is 3.3 at 15°, 1.0 at 45°, 0.58 at 60° and 0.36 at 70°, where the slider stops. What that does to a single day, with all eight constituents:

| Latitude | The day's two crests | What you see |
| --- | --- | --- |
| **15°** | +0.11 m, −0.01 m | one bulge and a ripple |
| **45°** | +0.46 m, +0.19 m | two clearly unequal crests |
| **70°** | +0.67 m, +0.46 m | nearly equal again, and the biggest tide |

So the inequality between a day's two high waters is largest near the equator and shrinks toward the pole, while the tide as a whole grows. Read the metre labels for this one: the vertical scale follows the latitude, so the drawn *height* of the curve shows the changing balance, not the shrinking size.

## The game

Set **your guess** to the hours until the next high water and press **Predict**. Within half an hour is a hit, and the page says what the real gap was. That is the whole loop, and it is why the plot spends half its width to the right of *now*: that half is what you are being scored on, and the hollow circles on it are the answer you have not seen yet.

![The same instrument on a phone, with a prediction locked in](docs/shot-phone.png)

## What this leaves out

Worth knowing, because the numbers look small and the behaviour is not the whole story.

- **These are equilibrium amplitudes at 45° latitude**, so ranges read in tenths of a metre. A real port's `M2` is several times larger, and the Bay of Fundy is nothing like this page. The relative sizes and, more importantly, the relative *speeds* are what everything here is built from.
- **There is no ocean.** Real tides are set up by basins, shelf resonance and cotidal charts, with amphidromic points where the tide is nearly zero. The equilibrium theory's sin²φ law gives a literally tideless equator; this page floors **both** factors at 0.15 because real equatorial ports do have tides of up to a metre. The floor is asserted in the tests, so it is a stated limit of the model rather than a fudge that quietly makes a graph prettier. It has a consequence worth knowing: below about 15° the twice-daily terms are running on the floor rather than on the law, which is why the daily share *rises* toward the equator instead of vanishing. The equatorial end of the latitude slider is the least trustworthy corner of the model.
- **No weather, no river flow, no bathymetry.** Surge is the reason your local tide table is wrong on the day it matters.
- Time starts at a syzygy and runs in hours from there. There is no date, and no longitude, so the clock's `HH:MM` is harbour-local in the sense that it is the model's own clock.

## Running it

Open [`index.html`](index.html) in any browser. It is one file with the script inlined: no sibling files, no network, no storage, no build step. It works from `file://` and from a sandboxed `srcdoc` iframe.

To change it, edit `src/` and rebuild — `index.html` is generated, and a stale one is a test failure:

```
node tools/build.mjs
```

## Building and testing

Everything is pinned in `flake.nix` and `flake.lock` — node, esbuild, Playwright and Chromium — so no step here needs a network connection or an `npm install`.

```
nix flake check                                   # model + generated-page freshness, no browser
nix develop --command bash tools/check.sh --browser   # also paint the page in headless Chromium
```

`tools/check.sh` runs syntax, the freshness comparison, the model tests, and (with `--browser`) the page checks: that the canvas is painted rather than blank, that the plot has history to the left of *now*, that the printed next-high clock is the one the plotted curve actually produces, that dragging the time slider flattens the tide, that changing preset changes the drawn pixels, that a correct prediction is scored as a hit and a wrong one says by how much, that playing advances time, that nothing overflows and every control is a real touch target at desktop and phone sizes, that repainting a changed state leaves nothing of the previous state behind, and that the painted waterline really does travel less at neap than at spring.

If `nix` is unavailable but its store paths are already on the machine, `bash tools/with-store-toolchain.sh bash tools/check.sh --browser` resolves node, esbuild, Playwright and a browser straight out of `/nix/store`. It can pick different patch versions than the lock, so a green there is not a green in CI.

Baselines live in `tests/golden`, one per viewport. `UPDATE_GOLDEN=1` records them; every new baseline has to be looked at before it is accepted, because a golden that records a regression only makes the regression official. Baselines belong to the engine that painted them — Chromium here, Firefox will not match — and the check names the engine when it fails.

![The onboarding card, which says what the curve is before anything animates](docs/shot-onboarding.png)
