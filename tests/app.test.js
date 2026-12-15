const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '..', 'app', 'app.js'), 'utf8');
const fretSource = readFileSync(join(__dirname, '..', 'app', 'fret-controller.js'), 'utf8');

function createHarness() {
  const listeners = {};
  const frets = Array.from({ length: 21 }, (_, number) => ({
    dataset: { fret: String(number) },
    classList: { toggle() {} },
    setAttribute(name, value) { this[name] = value; },
    addEventListener(name, callback) { this[name] = callback; }
  }));
  const elements = Object.fromEntries([
    '#sustain', '#volume', '#hover-sensitivity', '.signal', '#audio-status', '#string-name', '#frequency',
    '#pluck-button', '#damp-button', '#sustain-value', '#volume-value',
    '#hover-sensitivity-value'
  ].map(id => [id, {
    value: '5',
    classList: { toggle(name, active) { this[name] = active; } },
    setAttribute(name, value) { this[name] = value; },
    addEventListener(name, callback) { this[name] = callback; }
  }]));
  elements['#string-name'].textContent = 'E1';
  elements['#volume'].value = '60';
  function radioGroup(values) {
    const radios = values.map((value, index) => ({
      value,
      checked: index === 0,
      addEventListener(name, callback) { this[name] = callback; },
      click() {
        if (this.checked) return;
        radios.forEach(radio => { radio.checked = false; });
        this.checked = true;
        this.change();
      }
    }));
    return radios;
  }
  const instruments = radioGroup(['bass', 'guitar']);
  const tunings = radioGroup(['E1', 'A1', 'D2', 'G2', 'E2', 'A2', 'D3', 'G3', 'B3', 'E4']);
  const document = {
    querySelector(selector) {
      const tuningMatch = /^input\[name="tuning"\]\[value="([^"]+)"\]$/.exec(selector);
      return tuningMatch ? tunings.find(radio => radio.value === tuningMatch[1]) : elements[selector];
    },
    querySelectorAll(selector) {
      if (selector === '.fret-button') return frets;
      if (selector === 'input[name="instrument"]') return instruments;
      if (selector === 'input[name="tuning"]') return tunings;
      return [];
    },
    addEventListener: (name, callback) => { listeners[name] = callback; }
  };
  const selected = [];
  const plucks = [];
  const audioState = { vibration: null, error: null, settings: [], volumes: [], mutes: 0 };
  const viewState = { animations: [], mutes: 0, position: 0.8, hoverSensitivity: null };
  const userActivation = { hasBeenActive: true };
  viewState.strings = [];
  viewState.selectedTuning = null;
  elements['#hover-sensitivity'].value = '50';
  const errors = [];
  let onFretSelect;
  let onStringSelect;
  let onPluck;
  let onPluckPositionChange;
  runInNewContext(`${fretSource}\n${source}`, {
    document,
    navigator: { userActivation },
    console: { error: (...args) => errors.push(args) },
    createStringView: callbacks => {
      onFretSelect = callbacks.onFretSelect;
      onStringSelect = callbacks.onStringSelect;
      onPluck = callbacks.onPluck;
      onPluckPositionChange = callbacks.onPluckPositionChange;
      return {
        setFret: number => selected.push(number),
        getPluckPosition: () => viewState.position,
        setPluckPosition: position => { viewState.position = position; },
        setStrings: (strings, tuning) => {
          viewState.strings = strings;
          viewState.selectedTuning = tuning;
        },
        setSelectedString: tuning => { viewState.selectedTuning = tuning; },
        setHoverSensitivity: value => { viewState.hoverSensitivity = value; },
        animatePluck: vibration => viewState.animations.push(vibration),
        mute: () => viewState.mutes++
      };
    },
    createStringAudio: ({ getSettings, onPlayingChange }) => ({
      pluck() {
        const settings = getSettings();
        audioState.settings.push(settings);
        plucks.push(settings.frequency);
        if (audioState.error) return Promise.reject(audioState.error);
        if (audioState.vibration) onPlayingChange(true);
        return Promise.resolve(audioState.vibration);
      },
      mute() { audioState.mutes++; onPlayingChange(false); },
      setVolume(value) { audioState.volumes.push(value); }
    })
  });
  return {
    selected, frets, elements, plucks, instruments, tunings, audioState, viewState, errors,
    userActivation,
    selectTick: number => onFretSelect(number),
    selectString: tuning => onStringSelect(tuning),
    pluckFromView: () => onPluck(),
    movePluckPosition(position) {
      viewState.position = position;
      onPluckPositionChange(position);
    },
    press(key, target = { tagName: 'BODY' }, options = {}) {
      const event = {
        key, code: key, target, repeat: false,
        ctrlKey: false, altKey: false, metaKey: false, shiftKey: false,
        preventDefault() { this.prevented = true; },
        ...options
      };
      listeners.keydown(event);
      return event;
    }
  };
}

describe('App controls', () => {
  test('pluck and mute coordinate playback, animation and status', async () => {
    const app = createHarness();
    const vibration = { frequency: 41.2034, position: 0.5, decay: 1 };
    app.audioState.vibration = vibration;

    await app.elements['#pluck-button'].click();
    assert.deepEqual(app.viewState.animations, [vibration]);
    assert.equal(app.elements['.signal'].classList.playing, true);
    assert.equal(app.elements['.signal']['aria-label'], 'Playing');
    assert.equal(app.elements['#audio-status'].className, 'sr-only');
    assert.equal(app.elements['#audio-status'].textContent, 'Playing E1.');

    app.elements['#damp-button'].click();
    assert.equal(app.audioState.mutes, 1);
    assert.equal(app.viewState.mutes, 1);
    assert.equal(app.elements['.signal'].classList.playing, false);
    assert.equal(app.elements['.signal']['aria-label'], 'Not playing');
    assert.equal(app.elements['#audio-status'].textContent, 'String muted.');
  });

  test('hover explains Chrome audio activation and works after a user gesture', async () => {
    const app = createHarness();
    app.userActivation.hasBeenActive = false;
    await app.pluckFromView();
    assert.equal(app.audioState.settings.length, 0);
    assert.equal(app.elements['#audio-status'].className, 'audio-hint');
    assert.equal(
      app.elements['#audio-status'].textContent,
      'Click or press a key once to enable audio; hover will pluck after.'
    );

    app.userActivation.hasBeenActive = true;
    app.audioState.vibration = { frequency: 41.2034, position: 0.5, decay: 1 };
    await app.pluckFromView();
    assert.equal(app.audioState.settings.length, 1);
    assert.deepEqual(app.viewState.animations, [app.audioState.vibration]);
    assert.equal(app.elements['#audio-status'].className, 'sr-only');
  });

  test('slider input updates the display and audio settings', async () => {
    const app = createHarness();
    app.elements['#sustain'].value = '75';
    app.elements['#sustain'].input();
    app.elements['#volume'].value = '35';
    app.elements['#volume'].input();
    app.elements['#hover-sensitivity'].value = '80';
    app.elements['#hover-sensitivity'].input();

    assert.equal(app.elements['#sustain-value'].textContent, '75%');
    assert.equal(app.elements['#volume-value'].textContent, '35%');
    assert.equal(app.elements['#hover-sensitivity-value'].textContent, '80%');
    assert.equal(app.viewState.hoverSensitivity, 80);
    assert.deepEqual(app.audioState.volumes, [35]);
    assert.equal(app.plucks.length, 0);
    await app.elements['#pluck-button'].click();
    assert.equal(app.audioState.settings[0].sustain, 75);
    assert.equal(app.audioState.settings[0].volume, 35);
    assert.equal(app.audioState.settings[0].instrument, 'bass');
    app.instruments[1].click();
    await app.elements['#pluck-button'].click();
    assert.equal(app.audioState.settings[1].instrument, 'guitar');
  });

  test('bass and guitar both default to a pluck position 20% from the bridge', async () => {
    const app = createHarness();
    await app.elements['#pluck-button'].click();
    assert.equal(app.audioState.settings.at(-1).position, 0.8);

    app.instruments[1].click();
    await app.elements['#pluck-button'].click();
    assert.equal(app.audioState.settings.at(-1).position, 0.8);
    app.press('h');
    app.press('5');
    assert.equal(app.audioState.settings.at(-1).position, 0.8);
    app.instruments[0].click();
    await app.elements['#pluck-button'].click();
    assert.equal(app.audioState.settings.at(-1).position, 0.8);
  });

  test('pointer position stays in state until switching instruments', async () => {
    const app = createHarness();
    app.movePluckPosition(0.35);
    app.press('a');
    app.press('5');
    assert.equal(app.audioState.settings.at(-1).position, 0.35);
    assert.equal(app.audioState.settings.at(-1).frequency, 55 * 2 ** (5 / 12));

    app.selectString('B3');
    assert.equal(app.viewState.position, 0.8);
    assert.equal(app.elements['#string-name'].textContent, 'E4');
    await app.pluckFromView();
    assert.equal(app.audioState.settings.at(-1).position, 0.8);
    assert.equal(app.audioState.settings.at(-1).instrument, 'guitar');
  });

  test('playback errors are shown and a successful retry clears the error', async () => {
    const app = createHarness();
    const error = new Error('Audio unavailable');
    app.audioState.error = error;
    await app.elements['#pluck-button'].click();
    assert.equal(app.elements['#audio-status'].className, 'audio-error');
    assert.equal(app.elements['#audio-status'].textContent, 'Unable to play audio: Audio unavailable');
    assert.equal(app.errors[0][1], error);
    assert.deepEqual(app.viewState.animations, []);

    app.audioState.error = null;
    app.audioState.vibration = { frequency: 41.2034, position: 0.5, decay: 1 };
    await app.elements['#pluck-button'].click();
    assert.equal(app.elements['#audio-status'].className, 'sr-only');
    assert.equal(app.elements['#audio-status'].textContent, 'Playing E1.');
    assert.equal(app.viewState.animations.length, 1);
  });

  test('playback shortcuts pluck and mute without hijacking editable controls', () => {
    const app = createHarness();
    assert.equal(app.press('p').prevented, true);
    assert.equal(app.press(' ', { tagName: 'BODY' }, { code: 'Space' }).prevented, true);
    assert.equal(app.plucks.length, 2);
    assert.equal(app.press('m').prevented, true);
    assert.equal(app.audioState.mutes, 1);
    assert.equal(app.viewState.mutes, 1);

    assert.equal(app.press('p', { tagName: 'INPUT', type: 'text' }).prevented, undefined);
    assert.equal(app.press('m', { tagName: 'BODY' }, { ctrlKey: true }).prevented, undefined);
    assert.equal(app.press(' ', { tagName: 'BUTTON' }, { code: 'Space' }).prevented, undefined);
    assert.equal(app.plucks.length, 2);
    assert.equal(app.audioState.mutes, 1);
  });
});

describe('Fret keyboard shortcuts', () => {
  test('selecting a fret plucks its pitch for keyboard, button and string tick', () => {
    const app = createHarness();
    app.press('5');
    app.frets[12].click();
    app.selectTick(20);
    app.press('Home');
    assert.equal(app.plucks.length, 4);
    for (const [actual, expected] of app.plucks.map((value, i) => [value, [55, 82.41, 130.81, 41.20][i]])) {
      assert.ok(Math.abs(actual - expected) < 0.01);
    }
  });

  test('selecting the same fret again plucks without rerendering it', () => {
    const app = createHarness();
    app.press('5');
    app.press('5');
    assert.equal(app.plucks.length, 2);
    assert.deepEqual(app.selected, [5]);
    assert.equal(app.frets[5]['aria-pressed'], 'true');
  });

  describe('Instrument and tuning selection', () => {
    test('guitar shortcuts select all six strings and bass shortcuts are restored on switching back', () => {
      const app = createHarness();
      assert.deepEqual(Array.from(app.viewState.strings, string => string.tuning), ['E1', 'A1', 'D2', 'G2']);
      app.instruments[1].click();
      assert.deepEqual(Array.from(app.viewState.strings, string => string.tuning), ['E2', 'A2', 'D3', 'G3', 'B3', 'E4']);
      assert.equal(app.viewState.selectedTuning, 'E2');
      assert.equal(app.elements['#string-name'].textContent, 'E2');
      assert.equal(app.elements['#frequency'].textContent, '82.41');

      for (const [key, note, frequency] of [
        ['a', 'A2', '110.00'], ['d', 'D3', '146.83'], ['g', 'G3', '196.00'],
        ['b', 'B3', '246.94'], ['h', 'E4', '329.63'], ['e', 'E2', '82.41']
      ]) {
        assert.equal(app.press(key).prevented, true);
        assert.equal(app.tunings.find(radio => radio.checked).value, note);
        assert.equal(app.elements['#string-name'].textContent, note);
        assert.equal(app.elements['#frequency'].textContent, frequency);
      }

      app.instruments[0].click();
      assert.equal(app.elements['#string-name'].textContent, 'E1');
      app.press('g');
      assert.equal(app.elements['#string-name'].textContent, 'G2');
      assert.equal(app.press('h').prevented, undefined);
    });

    test('changing instrument preserves the fret and plucks the corresponding pitch', () => {
      const app = createHarness();
      app.press('5');
      app.instruments[1].click();
      assert.equal(app.elements['#string-name'].textContent, 'A2');
      assert.equal(app.elements['#frequency'].textContent, '110.00');
      assert.equal(app.plucks.length, 1, 'changing instrument must not pluck');
      app.press('h');
      app.press('5');
      assert.equal(app.elements['#string-name'].textContent, 'A4');
      assert.ok(Math.abs(app.plucks.at(-1) - 440) < 0.01);
    });

    test('selecting a string selects its instrument profile', async () => {
      const app = createHarness();
      app.selectString('B3');
      assert.equal(app.instruments.find(radio => radio.checked).value, 'guitar');
      assert.equal(app.viewState.selectedTuning, 'B3');
      assert.equal(app.elements['#string-name'].textContent, 'B3');
      await app.elements['#pluck-button'].click();
      assert.equal(app.audioState.settings.at(-1).instrument, 'guitar');

      app.selectString('D2');
      assert.equal(app.instruments.find(radio => radio.checked).value, 'bass');
      assert.equal(app.viewState.selectedTuning, 'D2');
      assert.equal(app.elements['#string-name'].textContent, 'D2');
      await app.elements['#pluck-button'].click();
      assert.equal(app.audioState.settings.at(-1).instrument, 'bass');
    });
  });

  test('arrow keys move between frets, including repeats, and clamp at both ends', () => {
    const app = createHarness();
    assert.equal(app.press('ArrowLeft').prevented, true);
    assert.equal(app.frets[0]['aria-pressed'], 'true');
    assert.ok(Math.abs(app.plucks.at(-1) - 41.2034) < 0.0001);
    app.press('ArrowRight');
    app.press('ArrowRight', { tagName: 'BODY' }, { repeat: true });
    assert.equal(app.selected.at(-1), 2);
    for (let i = 0; i < 25; i++) app.press('ArrowRight');
    assert.equal(app.selected.at(-1), 20);
    app.press('ArrowLeft');
    assert.equal(app.selected.at(-1), 19);
    app.press('5');
    assert.equal(app.selected.at(-1), 5);
  });

  test('Home and End select the open string and last fret from an intermediate fret', () => {
    const app = createHarness();
    app.press('5');
    assert.equal(app.press('End').prevented, true);
    assert.equal(app.selected.at(-1), 20);
    assert.equal(app.frets[20]['aria-pressed'], 'true');
    assert.equal(app.frets[5]['aria-pressed'], 'false');
    assert.equal(app.elements['#string-name'].textContent, 'C3');
    assert.equal(app.elements['#frequency'].textContent, '130.81');

    assert.equal(app.press('Home').prevented, true);
    assert.equal(app.selected.at(-1), 0);
    assert.equal(app.frets[0]['aria-pressed'], 'true');
    assert.equal(app.frets[20]['aria-pressed'], 'false');
    assert.equal(app.elements['#string-name'].textContent, 'E1');
    assert.equal(app.elements['#frequency'].textContent, '41.20');
  });

  test('navigation keys retain native behavior in controls and with modifiers', () => {
    const app = createHarness();
    for (const target of [
      { tagName: 'INPUT', type: 'range' },
      { tagName: 'INPUT', type: 'radio' },
      { tagName: 'INPUT', type: 'text' },
      { tagName: 'TEXTAREA' },
      { tagName: 'DIV', isContentEditable: true }
    ]) {
      assert.equal(app.press('ArrowRight', target).prevented, undefined);
      assert.equal(app.press('Home', target).prevented, undefined);
      assert.equal(app.press('End', target).prevented, undefined);
    }
    for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) {
      for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) {
        assert.equal(app.press(key, { tagName: 'BODY' }, { [modifier]: true }).prevented, undefined);
      }
    }
    assert.deepEqual(app.selected, []);
  });
});
