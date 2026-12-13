function createStringAudio({ getSettings, onPlayingChange }) {
  let audioContext;
  let masterGain;
  let dampingGeneration = 0;
  const activeVoices = new Set();

  async function pluck() {
    const generation = dampingGeneration;
    if (!audioContext) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) throw new Error('Web Audio is not supported in this browser.');
      audioContext = new AudioContext();
      masterGain = audioContext.createGain();
      masterGain.gain.value = getSettings().volume / 100 * 0.5;
      masterGain.connect(audioContext.destination);
    }
    if (audioContext.state !== 'running') await audioContext.resume();
    if (generation !== dampingGeneration) return null;

    const { frequency, position, sustain } = getSettings();
    const sustainAmount = sustain / 100;
    const decay = 0.085 + sustainAmount * 3.915;
    const sampleRate = audioContext.sampleRate;
    const length = Math.ceil(sampleRate * Math.min(12, decay * 3));
    const buffer = audioContext.createBuffer(1, length, sampleRate);
    const samples = buffer.getChannelData(0);
    // Averaging with the next sample advances the loop by half a sample.
    const period = Math.max(2, Math.round(sampleRate / frequency + 0.5));
    const ring = new Float32Array(period);
    for (let i = 0; i < period; i++) ring[i] = Math.random() * 2 - 1;
    // Comb filtering models the cancellation caused by the pluck location.
    const pickDelay = Math.max(1, Math.round(period * position));
    const excitation = ring.slice();
    for (let i = 0; i < period; i++) ring[i] = (excitation[i] - excitation[(i + pickDelay) % period]) * 0.5;
    const feedback = Math.exp(-period / (sampleRate * decay));
    let index = 0;
    for (let i = 0; i < length; i++) {
      const next = (index + 1) % period;
      const tailFade = sustainAmount === 1 ? 1 : Math.min(1, (length - 1 - i) / (sampleRate * 0.01));
      samples[i] = ring[index] * tailFade;
      ring[index] = (ring[index] + ring[next]) * 0.5 * feedback;
      index = next;
    }
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    const filter = audioContext.createBiquadFilter();
    filter.type = 'lowpass';
    // Keep higher notes clear, with a 260 Hz floor for bass and more brightness as sustain increases.
    filter.frequency.value = Math.max(260, 2 * frequency) + 540 * sustainAmount;
    // A Q near 0.7 gives a smooth roll-off without a pronounced resonant peak.
    filter.Q.value = 0.7;
    const voiceGain = audioContext.createGain();
    source.connect(filter);
    filter.connect(voiceGain);
    voiceGain.connect(masterGain);
    const voice = { source, gain: voiceGain };
    source.onended = () => {
      activeVoices.delete(voice);
      source.disconnect();
      filter.disconnect();
      voiceGain.disconnect();
      if (activeVoices.size === 0) onPlayingChange(false);
    };
    source.start();
    activeVoices.add(voice);
    onPlayingChange(true);
    return { decay, frequency, position };
  }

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

  function setVolume(volume) {
    if (masterGain) masterGain.gain.setTargetAtTime(volume / 100 * 0.5, audioContext.currentTime, 0.01);
  }

  return { pluck, mute, setVolume };
}
