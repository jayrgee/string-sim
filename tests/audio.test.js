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
  let rejectResume;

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
      const node = {
        frequency: { value: 0 }, Q: { value: 0 }, gain: { value: 0 },
        connect() {}, disconnect() { this.disconnected = true; }
      };
      this.filters.push(node);
      return node;
    }

    resume() {
      return new Promise((resolve, reject) => {
        resolveResume = () => { this.state = 'running'; resolve(); };
        rejectResume = reject;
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
  return {
    audio, settings, contexts, changes,
    resume: () => resolveResume(),
    rejectResume: error => rejectResume(error)
  };
}

describe('Audio', () => {
  test('bass and guitar both have thud and long sustain settings', async () => {
    for (const instrument of ['bass', 'guitar']) {
      const { audio, settings, contexts } = createHarness();
      settings.instrument = instrument;
      settings.frequency = 110;
      settings.sustain = 0;
      await audio.pluck();
      const context = contexts[0];
      const short = context.sources[0].buffer.getChannelData(0);
      assert.ok(short.some(sample => Math.abs(sample) > 0.01));
      assert.equal(Math.abs(short[short.length - 1]), 0);
      assert.ok(short.length < context.sampleRate * 0.5, `${instrument} minimum sustain should sound like a short thud`);

      settings.sustain = 100;
      await audio.pluck();
      const long = context.sources[1].buffer.getChannelData(0);
      const lowPassFilters = context.filters.filter(filter => filter.type === 'lowpass');
      assert.ok(long.length > short.length * 10, `${instrument} maximum sustain should ring longer`);
      assert.ok(lowPassFilters[1].frequency.value > lowPassFilters[0].frequency.value,
        `${instrument} maximum sustain should sound brighter`);

      const start = Math.floor(context.sampleRate * 0.1);
      const end = Math.floor(context.sampleRate * 0.2);
      function rms(samples) {
        let energy = 0;
        for (let i = start; i < end; i++) energy += samples[i] ** 2;
        return Math.sqrt(energy / (end - start));
      }
      assert.ok(rms(long) > rms(short) * 2, `${instrument} maximum sustain should leave a stronger tail`);

      const period = Math.round(context.sampleRate / settings.frequency);
      function correlation(lag) {
        let sum = 0;
        for (let i = 1000; i < 5000; i++) sum += short[i] * short[i + lag];
        return sum;
      }
      const correlated = Math.max(...[-2, -1, 0, 1, 2].map(offset => correlation(period + offset)));
      assert.ok(correlated > Math.abs(correlation(Math.round(period / 4))) * 5,
        `${instrument} buffer should repeat at the selected pitch`);
    }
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

  test('high-pitched Karplus-Strong notes stay within 20 cents of the requested pitch', async () => {
    for (const instrument of ['bass', 'guitar']) {
      for (const frequency of [82.4069, 329.6276, 1046.5]) {
        const { audio, settings, contexts } = createHarness();
        settings.instrument = instrument;
        settings.frequency = frequency;
        settings.sustain = 100;
        await audio.pluck();
        const context = contexts[0];
        const samples = context.sources[0].buffer.getChannelData(0);
        let bestLag = 0;
        let bestCorrelation = -Infinity;
        for (let lag = Math.floor(context.sampleRate / frequency * 0.9);
          lag <= Math.ceil(context.sampleRate / frequency * 1.1); lag++) {
          let product = 0;
          let energy = 0;
          let delayedEnergy = 0;
          for (let i = 2000; i < 10000; i++) {
            product += samples[i] * samples[i + lag];
            energy += samples[i] ** 2;
            delayedEnergy += samples[i + lag] ** 2;
          }
          const correlation = product / Math.sqrt(energy * delayedEnergy);
          if (correlation > bestCorrelation) {
            bestCorrelation = correlation;
            bestLag = lag;
          }
        }
        assert.ok(bestCorrelation > 0.95, `${instrument} ${frequency} Hz should produce a periodic signal`);
        const cents = 1200 * Math.log2(context.sampleRate / bestLag / frequency);
        assert.ok(Math.abs(cents) < 20, `${instrument} pitch error was ${cents.toFixed(2)} cents at ${frequency} Hz`);
      }
    }
  });

  test('guitar uses a brighter voice with body resonance and mute support', async () => {
    const { audio, settings, contexts, changes } = createHarness();
    settings.frequency = 110;
    await audio.pluck();
    const context = contexts[0];
    const bassCutoff = context.filters[0].frequency.value;
    settings.instrument = 'guitar';
    await audio.pluck();
    const guitar = context.sources[1].buffer.getChannelData(0);
    assert.ok(context.filters[1].frequency.value > bassCutoff * 4);
    assert.equal(guitar[0], 0);
    assert.equal(Math.abs(guitar[guitar.length - 1]), 0);
    assert.ok(guitar.every(sample => Number.isFinite(sample) && Math.abs(sample) < 1));
    assert.ok(guitar.some(sample => Math.abs(sample) > 0.1));
    assert.ok(context.filters.slice(2).every(filter => filter.type === 'peaking'));
    assert.equal(context.filters.length, 4);

    audio.mute();
    assert.equal(context.sources[1].stopTime, 2.04);
    context.sources[1].finish();
    assert.ok(context.filters.slice(1).every(filter => filter.disconnected));
    assert.equal(changes.at(-1), false);
  });

  test('guitar keeps its pitch and sheds upper harmonics as it rings', async () => {
    const { audio, settings, contexts } = createHarness();
    settings.instrument = 'guitar';
    settings.frequency = 110;
    settings.position = 0.2;
    settings.sustain = 50;
    await audio.pluck();
    const context = contexts[0];
    const samples = context.sources[0].buffer.getChannelData(0);
    function magnitude(frequency, start) {
      let real = 0;
      let imaginary = 0;
      for (let i = start; i < start + 9600; i++) {
        const angle = 2 * Math.PI * frequency * i / context.sampleRate;
        real += samples[i] * Math.cos(angle);
        imaginary += samples[i] * Math.sin(angle);
      }
      return Math.hypot(real, imaginary);
    }
    const fundamental = magnitude(110, 4800);
    assert.ok(fundamental > magnitude(105, 4800) * 5);
    assert.ok(fundamental > magnitude(115, 4800) * 5);
    const earlyBrightness = magnitude(880, 4800) / fundamental;
    const lateBrightness = magnitude(880, 48000) / magnitude(110, 48000);
    assert.ok(earlyBrightness > 0.05, 'picked attack should contain upper harmonics');
    assert.ok(lateBrightness < earlyBrightness * 0.9, 'upper harmonics should decay faster');
  });

  test('a midpoint pluck suppresses the second harmonic compared with a quarter-string pluck', async () => {
    const harmonicRatios = [];
    for (const position of [0.5, 0.25]) {
      const { audio, settings, contexts } = createHarness();
      settings.position = position;
      settings.sustain = 100;
      await audio.pluck();
      const context = contexts[0];
      const samples = context.sources[0].buffer.getChannelData(0);
      function magnitude(frequency) {
        let real = 0;
        let imaginary = 0;
        for (let i = 0; i < 9600; i++) {
          const angle = 2 * Math.PI * frequency * i / context.sampleRate;
          real += samples[i] * Math.cos(angle);
          imaginary += samples[i] * Math.sin(angle);
        }
        return Math.hypot(real, imaginary);
      }
      harmonicRatios.push(magnitude(110) / magnitude(55));
    }
    assert.ok(harmonicRatios[1] > harmonicRatios[0] * 5,
      'moving away from the midpoint should restore the second harmonic');
  });

  test('a suspended context starts playback only after resume succeeds', async () => {
    const { audio, contexts, changes, resume } = createHarness({ suspended: true });
    const pending = audio.pluck();
    assert.equal(contexts[0].sources.length, 0);
    assert.deepEqual(changes, []);
    resume();
    const vibration = await pending;
    assert.equal(vibration.frequency, 55);
    assert.equal(contexts[0].sources[0].started, true);
    assert.deepEqual(changes, [true]);
  });

  test('a rejected resume reports the error without playing and allows a retry', async () => {
    const { audio, contexts, changes, resume, rejectResume } = createHarness({ suspended: true });
    const pending = audio.pluck();
    const error = new Error('Resume denied');
    const rejection = assert.rejects(pending, error);
    rejectResume(error);
    await rejection;
    assert.equal(contexts[0].sources.length, 0);
    assert.deepEqual(changes, []);

    const retry = audio.pluck();
    resume();
    await retry;
    assert.equal(contexts.length, 1);
    assert.equal(contexts[0].sources[0].started, true);
    assert.deepEqual(changes, [true]);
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
