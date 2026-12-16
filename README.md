# String Simulator

Open `app/index.html` in a browser to play the string. No installation or server is required.

Alternatively, with Node.js installed, run `npm run serve` and open the local
URL it prints. `npx` may prompt to download `serve`. Stop the server with Ctrl+C.

- Choose bass or guitar; switching instruments selects its low E string and keeps the selected fret. All tuning selectors stay visible, and the selected instrument's strings are drawn as separate rows.
- Use **E**, **A**, **D**, or **G** to select a string; on guitar, **B** selects B and **H** selects high E.
- **0–9** to select a fret;
- **Left/Right** to move between frets;
- **Home/End** for the open string or fret 20;
- **P** or **Space** to pluck;
- **M** to mute.
- Arrow and Home/End keys retain their normal behavior while a tuning radio button or slider is focused.
- Clicking a string row selects and plucks it; hovering over a row plucks it after a short dwell. Selecting a fret plucks the string automatically.

## Unit tests

With Node.js 20 or later installed, run from the project directory:

```sh
node --test
```

The tests use Node's built-in test runner; no package installation is needed.

## Browser smoke tests

Both optional suites run the same scenarios in headless Google Chrome: initial
hover activation, string and fret selection, playback status, and mute. Neither
checks the audible sound. Both open the local HTML file without a server.

The Pydoll suite requires Python 3.10 or later. In an activated Python virtual
environment, install Pydoll and run the test from the project directory (on Windows):

```powershell
python -m pip install -r browser-tests\pydoll\requirements-browser.txt
python browser-tests\pydoll\browser_smoke.py
```

On macOS or Linux, replace the backslashes in those commands with forward slashes.
With Node.js installed, `npm run smoketest:pydoll` also runs the Pydoll suite.

The Playwright suite lives in `browser-tests\playwright` and requires Node.js 20
or later and the project's npm dependencies. From the project directory:

```sh
npm install
npm run smoketest:playwright
```

Playwright uses the installed Google Chrome, so it does not require downloading
a separate browser. Unlike Pydoll's Python `unittest` suite, Playwright provides
automatic waiting and test-runner diagnostics.

With both suites' dependencies installed, `npm run smoketest:all` runs Pydoll
followed by Playwright, stopping if the first suite fails.

## Design decisions

- **Simple, self-contained app:**
  - A minimal, unbranded interface uses plain HTML, CSS and TypeScript-compiled JavaScript.
  - The generated browser files are checked in, so `app/index.html` can be opened directly without a server or build step.
- **Multi-string view, two instruments:**
  - The selected instrument's full tuning is drawn in the SVG:
    - bass strings E1, A1, D2 and G2, or
    - guitar strings E2, A2, D3, G3, B3 and E4.
  - Clicking a row selects its tuning and plucks it; hovering over a row also selects and plucks it after a short dwell.
  - The selected note and frequency appear above the string.
- **SVG visualization:**
  - Fret markers and string vibration are drawn in SVG.
  - Clicking or dragging along a row plucks it, and the hover sensitivity control adjusts the horizontal pointer hit area while keeping the vertical zone compact.
  - Pluck position affects the sound and animation and is shown as a percentage from the bridge.
  - Both instruments default to a pluck position 20% of the vibrating length from the bridge for a brighter tone. Clicking or dragging overrides that position until the next instrument switch.
- **Fretting:**
  - Frets 0–20 are available through buttons and markers on the string.
  - Fret `n` raises frequency by `2 ** (n / 12)` and shortens the vibrating length by the inverse factor. Selecting a fret also plucks it.
- **Audio:**
  - Bass and guitar use a vanilla JavaScript Karplus–Strong delay line: filtered noise excites a short loop, averaging neighboring samples damps it, and pluck-position comb filtering shapes the initial tone.
  - Guitar has a short, thud-like minimum sustain, longer decay at higher settings, a brighter low-pass filter, and broad body resonances.
  - These are synthesized approximations, not recordings.
  - Chrome requires a click or key press before hover can start audio; the first hover explains this, then hover plucks normally.
- **Sustain and mute:**
  - One slider combines decay and brightness, from a damped thud to a longer, brighter sound; it defaults to 5% and applies to the next pluck.
  - Volume is independent.
  - Mute quickly fades ringing notes without affecting later plucks.
- **Keyboard and accessibility:**
  - Tuning, frets, pluck and mute have keyboard shortcuts.
  - Native slider and radio navigation is preserved.
  - A simple indicator shows playback state; controls use native buttons, radios and sliders with accessible labels.
- **Separation of concerns:**
  - `app.ts` coordinates the application with a small Flux-style state reducer, state-based rendering and separate audio effects; pitch is derived from the selected tuning and fret,
  - `audio.ts` handles synthesis and playback,
  - `string-view.ts` manages SVG interaction and animation, and
  - `fret-controller.ts` handles fret selection and navigation; `npm run build` compiles all four modules to the browser-loaded JavaScript files.
- **Tests:**
  - Node.js test suites in `tests/` cover the audio, string view, fret controller and app coordination using simulated browser APIs.
  - Optional Pydoll and Playwright smoke tests exercise the app in a real browser.
