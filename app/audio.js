// @ts-check

/**
 * @typedef {Object} StringAudioSettings
 * @property {'bass'|'guitar'} [instrument='bass'] Voice profile to synthesize.
 * @property {number} frequency Note frequency in hertz.
 * @property {number} position Pluck location as a fraction of the vibrating length.
 * @property {number} sustain Sustain control from 0 to 100.
 * @property {number} volume Master volume from 0 to 100.
 */

/**
 * @typedef {Object} PluckResult
 * @property {number} decay Approximate decay time in seconds.
 * @property {number} frequency Played note frequency in hertz.
 * @property {number} position Pluck location as a fraction of the vibrating length.
 */

/**
 * Creates a Web Audio player for plucked bass and guitar strings.
 * Audio is synthesized when pluck is called, so playback can start from a user gesture.
 *
 * @param {{
 *   getSettings: () => StringAudioSettings,
 *   onPlayingChange: (playing: boolean) => void
 * }} options
 * @returns {{
 *   pluck: () => Promise<PluckResult|null>,
 *   mute: () => void,
 *   setVolume: (volume: number) => void
 * }}
 */
function createStringAudio({ getSettings, onPlayingChange }) {
  /** @type {AudioContext | undefined} */
  let audioContext;
  /** @type {GainNode | undefined} */
  let masterGain;
  // Invalidates plucks that are still waiting for AudioContext.resume() when mute is pressed.
  let dampingGeneration = 0;
  const activeVoices = new Set();

  /**
   * Builds and starts a voice from the current settings.
   *
   * @returns {Promise<PluckResult|null>} Voice details, or null if muted before it could start.
   * @throws {Error} If Web Audio is unavailable or the context cannot resume.
   */
  async function pluck() {
    const generation = dampingGeneration;
    if (!audioContext) {
      const AudioContextConstructor = window.AudioContext || /** @type {{ webkitAudioContext?: typeof AudioContext }} */ (window).webkitAudioContext;
      if (!AudioContextConstructor) throw new Error('Web Audio is not supported in this browser.');
      audioContext = new AudioContextConstructor();
      masterGain = audioContext.createGain();
      masterGain.gain.value = getSettings().volume / 100 * 0.5;
      masterGain.connect(audioContext.destination);
    }
    if (audioContext.state !== 'running') await audioContext.resume();
    // Mute may have happened while resuming; do not start a voice from that cancelled request.
    if (generation !== dampingGeneration) return null;

    const { instrument = 'bass', frequency, position, sustain } = getSettings();
    const guitar = instrument === 'guitar';
    const sustainAmount = sustain / 100;
    // Decay sets both the loop feedback and the generated buffer length.
    const decay = guitar
      ? (0.12 + sustainAmount * 3.88) * Math.sqrt(110 / frequency)
      : 0.085 + sustainAmount * 3.915;
    const sampleRate = audioContext.sampleRate;
    // Three decay times capture the useful tail; cap long notes to bound buffer allocation.
    const length = Math.ceil(sampleRate * Math.min(12, decay * 3));
    const buffer = audioContext.createBuffer(1, length, sampleRate);
    const samples = buffer.getChannelData(0);
    synthesizeKarplusStrong(samples, sampleRate, frequency, position, decay, guitar ? 0.0015 : 0);
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    const filter = audioContext.createBiquadFilter();
    filter.type = 'lowpass';
    // Keep higher notes clear, with a 260 Hz floor for bass and more brightness as sustain increases.
    filter.frequency.value = Math.min(sampleRate / 2, guitar
      ? Math.max(2500, 6 * frequency) + 3500 * sustainAmount
      : Math.max(260, 2 * frequency) + 540 * sustainAmount);
    // A Q near 0.7 gives a smooth roll-off without a pronounced resonant peak.
    filter.Q.value = 0.7;
    const voiceGain = audioContext.createGain();
    source.connect(filter);
    /** @type {BiquadFilterNode[]} */
    const bodyFilters = [];
    if (guitar) {
      let output = filter;
      // Broad air and soundboard resonances color the string without transposing with the note.
      for (const [frequency, gain] of [[110, 4], [220, 2.5]]) {
        const body = audioContext.createBiquadFilter();
        body.type = 'peaking';
        body.frequency.value = frequency;
        body.Q.value = 1;
        body.gain.value = gain;
        output.connect(body);
        bodyFilters.push(body);
        output = body;
      }
      output.connect(voiceGain);
    } else {
      filter.connect(voiceGain);
    }
    voiceGain.connect(/** @type {GainNode} */ (masterGain));
    const voice = { source, gain: voiceGain };
    source.onended = () => {
      activeVoices.delete(voice);
      // Disconnect finished voices so repeated plucks do not leave Web Audio nodes connected.
      source.disconnect();
      filter.disconnect();
      bodyFilters.forEach(body => body.disconnect());
      voiceGain.disconnect();
      if (activeVoices.size === 0) onPlayingChange(false);
    };
    source.start();
    activeVoices.add(voice);
    onPlayingChange(true);
    return { decay, frequency, position };
  }

  /**
   * Fills a buffer with a Karplus–Strong string: noise excites a delay loop, then
   * averaged feedback progressively damps the higher frequencies and the note.
   *
   * @param {Float32Array} samples Destination audio samples.
   * @param {number} sampleRate Sample rate in samples per second.
   * @param {number} frequency Fundamental frequency in hertz.
   * @param {number} position Pluck location as a fraction of the vibrating length.
   * @param {number} decay Approximate decay time in seconds.
   * @param {number} attackDuration Fade-in time in seconds; zero starts immediately.
   * @returns {void}
   */
  function synthesizeKarplusStrong(samples, sampleRate, frequency, position, decay, attackDuration) {
    // One delay-loop traversal corresponds approximately to one period of the note.
    const period = Math.max(2, Math.round(sampleRate / frequency));
    const ring = new Float32Array(period);
    for (let i = 0; i < period; i++) ring[i] = Math.random() * 2 - 1;

    // Subtract a position-offset copy to cancel harmonics according to where the string is plucked.
    const pickDelay = Math.max(1, Math.round(period * position));
    const excitation = ring.slice();
    for (let i = 0; i < period; i++) {
      ring[i] = (excitation[i] - excitation[(i + pickDelay) % period]) * 0.5;
    }

    // Exponential feedback maps the requested decay time to a per-loop energy loss.
    const feedback = Math.exp(-period / (sampleRate * decay));
    let index = 0;
    for (let i = 0; i < samples.length; i++) {
      const next = (index + 1) % period;
      const attack = attackDuration === 0 ? 1 : Math.min(1, i / (sampleRate * attackDuration));
      const tailFade = Math.min(1, (samples.length - 1 - i) / (sampleRate * 0.01));
      samples[i] = ring[index] * attack * tailFade;
      // Averaging adjacent samples acts as the loop's low-pass damping filter.
      ring[index] = (ring[index] + ring[next]) * 0.5 * feedback;
      index = next;
    }
  }

  /** Stops active voices with a short fade and cancels any pending pluck. */
  function mute() {
    dampingGeneration++;
    if (audioContext) {
      const now = audioContext.currentTime;
      activeVoices.forEach(voice => {
        voice.gain.gain.setValueAtTime(1, now);
        voice.gain.gain.linearRampToValueAtTime(0, now + 0.04);
        voice.source.stop(now + 0.04);
      });
      activeVoices.clear();
    }
    onPlayingChange(false);
  }

  /**
   * Smoothly updates master volume; it takes effect immediately on existing voices.
   * @param {number} volume
  */
  function setVolume(volume) {
    if (masterGain && audioContext) masterGain.gain.setTargetAtTime(volume / 100 * 0.5, audioContext.currentTime, 0.01);
  }

  return { pluck, mute, setVolume };
}
