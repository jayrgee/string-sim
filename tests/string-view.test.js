const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '..', 'app', 'string-view.js'), 'utf8');

class Element {
  constructor() {
    this.attributes = {};
    this.dataset = {};
    this.children = [];
    this.listeners = {};
    const classes = new Set();
    this.classList = {
      add: value => classes.add(value),
      remove: value => classes.delete(value),
      contains: value => classes.has(value)
    };
  }

  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name]; }
  appendChild(child) { this.children.push(child); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  setPointerCapture(id) { this.pointerId = id; }
  hasPointerCapture(id) { return this.pointerId === id; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 1000, height: 260 }; }
  dispatch(name, event) { this.listeners[name](event); }
}

function createHarness() {
  const ids = ['string-stage', 'string-svg', 'string-path', 'string-glow', 'string-hover-target', 'pluck-marker', 'pluck-position-value',
    'muted-string', 'rest-line', 'fret-marker', 'fret-ticks', 'other-strings', 'left-anchor', 'right-anchor'];
  const elements = Object.fromEntries(ids.map(id => [id, new Element()]));
  const callbacks = { frets: [], strings: [], positions: [], plucks: 0 };
  let now = 0;
  let frame;
  let nextFrame = 0;
  const timers = new Map();
  let nextTimer = 0;
  const document = {
    querySelector: selector => elements[selector.slice(1)],
    createElementNS: () => new Element()
  };
  const createStringView = runInNewContext(`${source}\ncreateStringView`, {
    document,
    performance: { now: () => now },
    requestAnimationFrame: callback => { frame = callback; return ++nextFrame; },
    setTimeout: callback => { const id = ++nextTimer; timers.set(id, callback); return id; },
    clearTimeout: id => timers.delete(id)
  });
  let view;
  view = createStringView({
    onFretSelect: fret => callbacks.frets.push(fret),
    onStringSelect: tuning => {
      callbacks.strings.push(tuning);
      view.setSelectedString(tuning);
    },
    onPluckPositionChange: position => callbacks.positions.push(position),
    onPluck: () => callbacks.plucks++
  });
  view.setStrings([{ tuning: 'E1', label: 'E1' }], 'E1');
  return {
    view, elements, callbacks,
    runTimers() {
      const callbacks = [...timers.values()];
      timers.clear();
      callbacks.forEach(callback => callback());
    },
    render(time) {
      now = time;
      const callback = frame;
      frame = undefined;
      assert.ok(callback, 'an animation frame should be scheduled');
      callback(time);
    }
  };
}

function pointer({ x = 700, y = 130, tick = null, tuning = null, button = 0, buttons = 0, pointerType = 'mouse' } = {}) {
  return {
    button, buttons, pointerId: 1, pointerType, clientX: x, clientY: y,
    preventDefault() {},
    target: {
      closest(selector) {
        if (selector === '[data-fret]') return tick;
        if (selector === '[data-tuning]' && tuning) return { dataset: { tuning } };
        return null;
      }
    }
  };
}

describe('String view', () => {
  test('a preset pluck position moves the marker and dragging can override it', () => {
    const { view, elements, callbacks, render } = createHarness();
    assert.equal(view.getPluckPosition(), 0.8);
    assert.equal(elements['pluck-marker'].getAttribute('cx'), '761');
    assert.equal(elements['pluck-position-value'].textContent, '20%');
    view.setPluckPosition(0.8);
    render(0);
    assert.equal(view.getPluckPosition(), 0.8);
    assert.equal(elements['pluck-marker'].getAttribute('cx'), '761');

    view.setFret(12);
    render(1);
    assert.equal(elements['pluck-marker'].getAttribute('cx'), '848');
    elements['string-svg'].dispatch('pointerdown', pointer({ x: 717.5 }));
    elements['string-svg'].dispatch('pointerup', pointer({ x: 717.5 }));
    assert.equal(view.getPluckPosition(), 0.5);
    assert.equal(elements['pluck-position-value'].textContent, '50%');
    assert.equal(callbacks.positions.at(-1), 0.5);
  });

  test('hovering over the string plucks at the hovered position after a short dwell', () => {
    const { view, elements, callbacks, runTimers } = createHarness();
    elements['string-hover-target'].dispatch('pointerenter', pointer({ x: 500 }));
    assert.equal(callbacks.plucks, 0);
    runTimers();
    assert.equal(callbacks.plucks, 1);
    assert.equal(view.getPluckPosition(), 0.5);
    assert.equal(elements['pluck-position-value'].textContent, '50%');

    elements['string-hover-target'].dispatch('pointerenter', pointer({ x: 600, buttons: 1 }));
    runTimers();
    assert.equal(callbacks.plucks, 1, 'a pressed pointer should use click/drag handling instead');
  });

  test('hover sensitivity controls the width of the pluck hit area', () => {
    const { view, elements } = createHarness();
    const target = elements['string-hover-target'];
    assert.equal(target.getAttribute('transform'), 'translate(0 130) scale(1 0.5) translate(0 -130)');
    assert.equal(target.getAttribute('stroke-width'), '8');
    view.setHoverSensitivity(0);
    assert.equal(target.getAttribute('stroke-width'), '2');
    view.setHoverSensitivity(100);
    assert.equal(target.getAttribute('stroke-width'), '26');
  });

  test('all instrument strings appear as selectable rows with the active row highlighted', () => {
    const { view, elements, render } = createHarness();
    view.setStrings([
      { tuning: 'E2', label: 'E2' },
      { tuning: 'A2', label: 'A2' },
      { tuning: 'D3', label: 'D3' },
      { tuning: 'G3', label: 'G3' },
      { tuning: 'B3', label: 'B3' },
      { tuning: 'E4', label: 'E4' }
    ], 'D3');
    render(0);

    const rows = elements['other-strings'].children;
    assert.equal(rows.length, 6);
    assert.deepEqual(rows.map(row => row.children[0].textContent), ['E2', 'A2', 'D3', 'G3', 'B3', 'E4']);
    assert.equal(rows[2].children[0].getAttribute('class'), 'string-label selected');
    assert.equal(rows[2].children.length, 1, 'the active string is rendered by the animated path');
    assert.equal(elements['string-path'].getAttribute('data-tuning'), 'D3');
    assert.equal(elements['string-path'].getAttribute('d').startsWith('M 65.0 111.00'), true);
    assert.equal(rows[0].children[2].getAttribute('class'), 'string-hover-target');
    assert.equal(rows[0].children[2].getAttribute('stroke-width'), '8');
    view.setHoverSensitivity(0);
    assert.equal(rows[0].children[2].getAttribute('stroke-width'), '2');
  });

  test('hovering or clicking another row selects that tuning before plucking', () => {
    const { view, elements, callbacks, runTimers } = createHarness();
    view.setStrings([{ tuning: 'E1', label: 'E1' }, { tuning: 'A1', label: 'A1' }], 'E1');
    const otherRowTarget = elements['other-strings'].children[1].children[2];
    otherRowTarget.dispatch('pointerenter', pointer({ x: 500, tuning: 'A1' }));
    runTimers();
    assert.equal(callbacks.strings.at(-1), 'A1');
    assert.equal(callbacks.plucks, 1);
    assert.equal(elements['string-path'].getAttribute('data-tuning'), 'A1');

    elements['string-svg'].dispatch('pointerdown', pointer({ x: 500, y: 225, tuning: 'E1' }));
    elements['string-svg'].dispatch('pointerup', pointer({ x: 500, y: 225, tuning: 'E1' }));
    assert.equal(callbacks.strings.at(-1), 'E1');
    assert.equal(callbacks.plucks, 2);
    assert.equal(elements['string-path'].getAttribute('data-tuning'), 'E1');
  });

  test('hover pluck is cancelled when a click starts', () => {
    const { elements, callbacks, runTimers } = createHarness();
    elements['string-hover-target'].dispatch('pointerenter', pointer({ x: 500 }));
    elements['string-svg'].dispatch('pointerdown', pointer({ x: 500 }));
    elements['string-svg'].dispatch('pointerup', pointer({ x: 500 }));
    runTimers();
    assert.equal(callbacks.plucks, 1);
  });

  test('leaving the string before the hover delay cancels the pluck', () => {
    const { elements, callbacks, runTimers } = createHarness();
    elements['string-hover-target'].dispatch('pointerenter', pointer({ x: 500 }));
    elements['string-hover-target'].dispatch('pointerleave', pointer({ x: 500 }));
    runTimers();
    assert.equal(callbacks.plucks, 0);
  });

  test('fret selection shortens the visible string and restores its open position', () => {
    const { view, elements, render } = createHarness();
    view.setFret(12);
    render(0);
    assert.equal(elements['fret-marker'].getAttribute('x1'), '500');
    assert.equal(elements['fret-marker'].getAttribute('visibility'), 'visible');
    assert.equal(elements['muted-string'].getAttribute('x2'), '500');
    assert.match(elements['string-path'].getAttribute('d'), /^M 500\.0 130\.00/);
    view.setFret(0);
    render(1);
    assert.equal(elements['fret-marker'].getAttribute('visibility'), 'hidden');
    assert.match(elements['string-path'].getAttribute('d'), /^M 65\.0 130\.00/);
  });

  test('fret ticks select a fret without plucking, while dragging plucks the active string', () => {
    const { view, elements, callbacks, render } = createHarness();
    const svg = elements['string-svg'];
    const tick = elements['fret-ticks'].children[11];
    svg.dispatch('pointerdown', pointer({ tick }));
    assert.deepEqual(callbacks.frets, [12]);
    assert.equal(callbacks.plucks, 0);

    view.setFret(12);
    svg.dispatch('pointerdown', pointer({ x: 717.5, y: 180 }));
    assert.equal(elements['string-stage'].classList.contains('dragging'), true);
    render(0);
    assert.ok(Math.abs(view.getPluckPosition() - 0.5) < 0.001);
    assert.equal(elements['pluck-marker'].getAttribute('cy'), '180');
    svg.dispatch('pointerup', pointer({ x: 717.5, y: 180 }));
    assert.equal(callbacks.plucks, 1);
    assert.equal(elements['string-stage'].classList.contains('dragging'), false);
  });

  test('cancelled drags do not pluck, and muted vibration comes to rest', () => {
    const { view, elements, callbacks, render } = createHarness();
    const svg = elements['string-svg'];
    svg.dispatch('pointerdown', pointer({ x: 500, y: 180 }));
    svg.dispatch('pointercancel', pointer());
    render(0);
    assert.equal(callbacks.plucks, 0);
    assert.equal(elements['string-stage'].classList.contains('dragging'), false);

    view.animatePluck({ frequency: 55, decay: 1, position: 0.5 });
    render(10);
    const moving = elements['string-path'].getAttribute('d');
    assert.ok([...moving.matchAll(/(?:M|L) [\d.]+ ([\d.]+)/g)].some(match => match[1] !== '130.00'));
    view.mute();
    render(60);
    const resting = elements['string-path'].getAttribute('d');
    assert.ok([...resting.matchAll(/(?:M|L) [\d.]+ ([\d.]+)/g)].every(match => match[1] === '130.00'));
  });
});
