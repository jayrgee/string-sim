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
    '#sustain', '#volume', '.signal', '#audio-status', '#string-name', '#frequency',
    '#pluck-button', '#damp-button', '#sustain-value', '#volume-value',
    '#bass-tunings', '#guitar-tunings'
  ].map(id => [id, {
    value: '5',
    classList: { toggle() {} },
    setAttribute() {},
    addEventListener() {}
  }]));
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
      const match = /^input\[name="tuning"\]\[value="([^"]+)"\]$/.exec(selector);
      return match ? tunings.find(radio => radio.value === match[1]) : elements[selector];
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
  let onFretSelect;
  runInNewContext(`${fretSource}\n${source}`, {
    document,
    createStringView: callbacks => {
      onFretSelect = callbacks.onFretSelect;
      return { setFret: number => selected.push(number), getPluckPosition: () => 0.5 };
    },
    createStringAudio: ({ getSettings }) => ({
      pluck() { plucks.push(getSettings().frequency); return Promise.resolve(null); }
    })
  });
  return {
    selected, frets, elements, plucks, instruments, tunings,
    selectTick: number => onFretSelect(number),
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

  describe('Instrument and tuning selection', () => {
    test('guitar shortcuts select all six strings and bass shortcuts are restored on switching back', () => {
      const app = createHarness();
      app.instruments[1].click();
      assert.equal(app.elements['#bass-tunings'].hidden, true);
      assert.equal(app.elements['#guitar-tunings'].hidden, false);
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
      assert.equal(app.elements['#bass-tunings'].hidden, false);
      assert.equal(app.elements['#guitar-tunings'].hidden, true);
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
  });

  test('arrow keys move between frets, including repeats, and clamp at both ends', () => {
    const app = createHarness();
    assert.equal(app.press('ArrowLeft').prevented, true);
    assert.equal(app.selected.at(-1), 0);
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
