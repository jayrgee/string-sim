# Bass String Simulator

Open `app/index.html` in a browser to play the string. No installation or server is required.

Use **E**, **A**, **D**, or **G** to select a string; **0–9** to select a fret; **Left/Right** to move between frets; **Home/End** for the open string or fret 20; **P** or **Space** to pluck; and **M** to mute. Arrow and Home/End keys retain their normal behavior while a tuning radio button or slider is focused.

Selecting a fret plucks the string automatically.

## Unit tests

With Node.js 20 or later installed, run from the project directory:

```sh
node --test
```

The tests use Node's built-in test runner; no package installation is needed.
