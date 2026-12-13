const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '..', 'app', 'audio.js'), 'utf8');

function createHarness({ suspended = false, supported = true } = {}) {
  const contexts = [];
  const changes = [];
  const settings = { frequency: 55, position: 0.5, sustain: 5, volume: 60 };
  let resolveResume;

  class AudioContext {
    constructor() {
      this.state = suspended ? 'suspended' : 'running';
      this.currentTime = 2;
      this.sampleRate = 48000;
      this.destination = {};
      this.gains = [];
      this.filters = [];
      this.sources = [];
      contexts.push(this);
    }

    createGain() {
      const gain = {
        value: 1,
        setValueAtTime(value, time) { this.set = { value, time }; },
        linearRampToValueAtTime(value, time) { this.ramp = { value, time }; },
        setTargetAtTime(value, time, constant) { this.target = { value, time, constant }; }
      };
      const node = { gain, connect() {}, disconnect() {} };
      this.gains.push(node);
      return node;
    }

    createBuffer(channels, length) {
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }

    createBufferSource() {
      const node = {
        connect() {},
        disconnect() {},
        start() { this.started = true; },
        stop(time) { this.stopTime = time; },
        finish() { this.onended(); }
      };
      this.sources.push(node);
      return node;
    }

    createBiquadFilter() {
      const node = { frequency: { value: 0 }, Q: { value: 0 }, connect() {}, disconnect() {} };
      this.filters.push(node);
      return node;
    }

    resume() {
      return new Promise(resolve => {
        resolveResume = () => { this.state = 'running'; resolve(); };
      });
    }
  }

  let seed = 123456;
  const math = Object.create(Math);
  math.random = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const createStringAudio = runInNewContext(`${source}\ncreateStringAudio`, {
    window: supported ? { AudioContext } : {},
    Math: math
  });
  const audio = createStringAudio({
    getSettings: () => settings,
    onPlayingChange: playing => changes.push(playing)
  });
  return { audio, settings, contexts, changes, resume: () => resolveResume() };
}

describe('Audio', () => {
  test('pluck produces a pitched buffer, and sustain changes its duration and brightness', async () => {
    const { audio, settings, contexts } = createHarness();
    settings.sustain = 0;
    await audio.pluck();
    const context = contexts[0];
    const short = context.sources[0].buffer.getChannelData(0);
    const shortCutoff = context.filters[0].frequency.value;
    assert.ok(short.some(sample => Math.abs(sample) > 0.01));
    assert.equal(short[short.length - 1], 0);

    settings.sustain = 100;
    await audio.pluck();
    const long = context.sources[1].buffer.getChannelData(0);
    assert.ok(long.length > short.length * 10);
    assert.ok(context.filters[1].frequency.value > shortCutoff);

    const period = Math.round(context.sampleRate / settings.frequency);
    function correlation(lag) {
      let sum = 0;
      for (let i = 1000; i < 5000; i++) sum += short[i] * short[i + lag];
      return sum;
    }
    const correlated = Math.max(...[-2, -1, 0, 1, 2].map(offset => correlation(period + offset)));
    assert.ok(correlated > Math.abs(correlation(Math.round(period / 4))) * 5, 'buffer should repeat at the selected pitch');
  });

  test('low-pass cutoff follows higher notes while sustain still increases brightness', async () => {
    const { audio, settings, contexts } = createHarness();
    await audio.pluck();
    const filters = contexts[0].filters;
    assert.equal(filters[0].frequency.value, 287, 'low bass notes retain their existing cutoff');

    settings.frequency = 329.6276;
    settings.sustain = 0;
    await audio.pluck();
    const guitarCutoff = filters[1].frequency.value;
    assert.ok(guitarCutoff >= settings.frequency * 2);

    settings.frequency = 1046.5;
    await audio.pluck();
    const highCutoff = filters[2].frequency.value;
    assert.ok(highCutoff >= settings.frequency * 2);
    assert.ok(highCutoff > guitarCutoff);

    settings.sustain = 100;
    await audio.pluck();
    assert.ok(filters[3].frequency.value > highCutoff);
  });

  test('mute fades all active voices, and subsequent plucks can play', async () => {
    const { audio, contexts, changes } = createHarness();
    await audio.pluck();
    await audio.pluck();
    const context = contexts[0];
    context.sources[0].finish();
    assert.deepEqual(changes, [true, true]);

    audio.mute();
    assert.equal(context.sources[1].stopTime, 2.04);
    assert.deepEqual(context.gains[2].gain.ramp, { value: 0, time: 2.04 });
    assert.deepEqual(changes, [true, true, false]);

    await audio.pluck();
    context.sources[1].finish();
    assert.equal(changes.at(-1), true, 'an old voice ending must not stop the new indicator');
    context.sources[2].finish();
    assert.equal(changes.at(-1), false);
  });

  test('muting while audio is resuming cancels the pending pluck', async () => {
    const { audio, contexts, changes, resume } = createHarness({ suspended: true });
    const pending = audio.pluck();
    audio.mute();
    resume();
    assert.equal(await pending, null);
    assert.equal(contexts[0].sources.length, 0);
    assert.deepEqual(changes, [false]);
  });

  test('volume can be adjusted before and after the audio context is created', async () => {
    const { audio, settings, contexts } = createHarness();
    settings.volume = 40;
    audio.setVolume(40);
    await audio.pluck();
    assert.equal(contexts[0].gains[0].gain.value, 0.2);
    audio.setVolume(80);
    assert.deepEqual(contexts[0].gains[0].gain.target, { value: 0.4, time: 2, constant: 0.01 });
  });

  test('unsupported Web Audio is reported to the caller', async () => {
    const { audio } = createHarness({ supported: false });
    await assert.rejects(audio.pluck(), { message: 'Web Audio is not supported in this browser.' });
  });
});
