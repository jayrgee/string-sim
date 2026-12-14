# String Simulator

Open `app/index.html` in a browser to play the string. No installation or server is required.

- Choose bass or guitar; switching instruments selects its low E string and keeps the selected fret.
- Use **E**, **A**, **D**, or **G** to select a string; on guitar, **B** selects B and **H** selects high E.
- **0–9** to select a fret;
- **Left/Right** to move between frets;
- **Home/End** for the open string or fret 20;
- **P** or **Space** to pluck;
- **M** to mute.
- Arrow and Home/End keys retain their normal behavior while a tuning radio button or slider is focused.
- Selecting a fret plucks the string automatically.

## Unit tests

With Node.js 20 or later installed, run from the project directory:

```sh
node --test
```

The tests use Node's built-in test runner; no package installation is needed.

## Browser smoke test

The optional browser test requires Python 3.10 or later and Google Chrome. In an
activated Python virtual environment, install Pydoll and run the test from the
project directory (on Windows):

```powershell
python -m pip install -r tests\requirements-browser.txt
python tests\browser_smoke.py
```

On macOS or Linux, replace the backslashes in those commands with forward slashes.
The test opens the local HTML file in headless Chrome and checks instrument and
fret selection, playback status, and mute. It does not check the audible sound.

## Design decisions

- **Simple, self-contained app:** A minimal, unbranded interface uses plain HTML, CSS and JavaScript. Files in `app/` can be opened directly without a server, build step or external dependencies.
- **One string, two instruments:** Select a standard bass string (E1, A1, D2, G2) or six-string guitar string (E2, A2, D3, G3, B3, E4). Each instrument has its own sound profile; the selected note and frequency are displayed above the string.
- **SVG visualization:** The string, fret markers and vibration are drawn in SVG. Hovering over the string briefly plucks once at that position; clicking or dragging also plucks it. The hover sensitivity control adjusts the string's pointer hit area, with a vertical zone half as tall as before. Pluck position affects the sound and animation and is shown as a percentage from the bridge. Both instruments default to a pluck position 20% of the vibrating length from the bridge for a brighter tone. Clicking or dragging overrides that position until the next instrument switch.
- **Fretting:** Frets 0–20 are available through buttons and markers on the string. Fret `n` raises frequency by `2 ** (n / 12)` and shortens the vibrating length by the inverse factor. Selecting a fret also plucks it.
- **Audio:** Bass and guitar use a vanilla JavaScript Karplus–Strong delay line: filtered noise excites a short loop, averaging neighboring samples damps it, and pluck-position comb filtering shapes the initial tone. Guitar has a short, thud-like minimum sustain, longer decay at higher settings, a brighter low-pass filter, and broad body resonances. These are synthesized approximations, not recordings. Audio starts in response to user interaction; errors are shown in the interface.
- **Sustain and mute:** One slider combines decay and brightness, from a damped thud to a longer, brighter sound; it defaults to 5% and applies to the next pluck. Volume is independent. Mute quickly fades ringing notes without affecting later plucks.
- **Keyboard and accessibility:** Tuning, frets, pluck and mute have keyboard shortcuts. Native slider and radio navigation is preserved. A simple indicator shows playback state; controls use native buttons, radios and sliders with accessible labels.
- **Separation of concerns:**
  - `app.js` coordinates the application,
  - `audio.js` handles synthesis and playback,
  - `string-view.js` manages SVG interaction and animation, and
  - `fret-controller.js` handles fret selection and navigation.
- **Tests:** Node.js test suites in `tests/` cover the audio, string view, fret controller and app coordination using simulated browser APIs. An optional Pydoll smoke test exercises the app in a real browser.
