const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '..', 'app', 'fret-controller.js'), 'utf8');

function createHarness() {
  let focusedButton = null;
  const buttons = Array.from({ length: 21 }, (_, number) => ({
    dataset: { fret: String(number) },
    classList: {
      toggle(name, active) { this[name] = active; }
    },
    setAttribute(name, value) { this[name] = value; },
    focus() { focusedButton = this; },
    addEventListener(name, callback) { this[name] = callback; }
  }));
  const createFretController = runInNewContext(`${source}\ncreateFretController`, {
    document: { querySelectorAll: () => buttons }
  });
  const selections = [];
  const controller = createFretController({ onSelect: number => selections.push(number) });
  function key(key, target = { tagName: 'BODY' }, options = {}) {
    return {
      key, target, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false,
      preventDefault() { this.prevented = true; },
      ...options
    };
  }
  return { buttons, controller, selections, key, getFocusedButton: () => focusedButton };
}

describe('Fret controller', () => {
  test('button and direct selection update the active button and notify the caller', () => {
    const { buttons, controller, selections } = createHarness();
    buttons[5].click();
    assert.equal(buttons[5].classList.active, true);
    assert.equal(buttons[5]['aria-pressed'], 'true');
    controller.select(12);
    assert.equal(buttons[5].classList.active, false);
    assert.equal(buttons[5]['aria-pressed'], 'false');
    assert.equal(buttons[12]['aria-pressed'], 'true');
    assert.deepEqual(selections, [5, 12]);
  });

  test('keyboard navigation selects frets, clamps at the ends, and permits arrow repeats', () => {
    const { controller, selections, key } = createHarness();
    for (const [pressed, expected] of [['ArrowLeft', 0], ['9', 9], ['ArrowRight', 10],
      ['End', 20], ['ArrowRight', 20], ['Home', 0]]) {
      const event = key(pressed);
      assert.equal(controller.handleKey(event), true);
      assert.equal(event.prevented, true);
      assert.equal(selections.at(-1), expected);
    }
    assert.equal(controller.handleKey(key('ArrowRight', { tagName: 'BODY' }, { repeat: true })), true);
    assert.equal(selections.at(-1), 1);
    assert.equal(controller.handleKey(key('5', { tagName: 'BODY' }, { repeat: true })), false);
  });

  test('keyboard selection keeps focus aligned when navigating from a fret button', () => {
    const { buttons, controller, key, getFocusedButton } = createHarness();
    buttons[5].focus();

    controller.handleKey(key('ArrowRight', buttons[5]));
    assert.equal(buttons[6]['aria-pressed'], 'true');
    assert.equal(getFocusedButton(), buttons[6]);

    controller.handleKey(key('3', buttons[6]));
    assert.equal(buttons[3]['aria-pressed'], 'true');
    assert.equal(getFocusedButton(), buttons[3]);
  });

  test('leaves other keys, editable fields, native navigation and modified shortcuts alone', () => {
    const { controller, selections, key } = createHarness();
    const cases = [
      key('p'),
      key('5', { tagName: 'INPUT', type: 'text' }),
      key('5', { tagName: 'DIV', isContentEditable: true }),
      key('Home', { tagName: 'INPUT', type: 'range' }),
      key('ArrowRight', { tagName: 'INPUT', type: 'radio' }),
      key('End', { tagName: 'TEXTAREA' }),
      key('ArrowLeft', { tagName: 'BODY' }, { shiftKey: true }),
      key('5', { tagName: 'BODY' }, { ctrlKey: true })
    ];
    for (const event of cases) {
      assert.equal(controller.handleKey(event), false);
      assert.equal(event.prevented, undefined);
    }
    assert.deepEqual(selections, []);
  });
});
