(() => {
  const notes = { E1: 41.2034, A1: 55, D2: 73.4162, G2: 97.9989 };
  const stage = document.querySelector('#string-stage');
  const svg = document.querySelector('#string-svg');
  const stringPath = document.querySelector('#string-path');
  const stringGlow = document.querySelector('#string-glow');
  const marker = document.querySelector('#pluck-marker');
  const sustain = document.querySelector('#sustain');
  const volume = document.querySelector('#volume');
  const signal = document.querySelector('.signal');
  const status = document.querySelector('#audio-status');
  let frequency = notes.E1;
  let audioContext;
  let masterGain;
  let pluckPosition = 0.5;
  let dragPosition = null;
  let vibration = null;
  let animationId = 0;
  let signalTimer;

  function drawString(time) {
    const points = [];
    for (let i = 0; i <= 100; i++) {
      const x = i / 100;
      let displacement = 0;
      if (dragPosition !== null) {
        displacement = x < pluckPosition ? dragPosition * x / pluckPosition : dragPosition * (1 - x) / (1 - pluckPosition);
      } else if (vibration) {
        const elapsed = (time - vibration.started) / 1000;
        const envelope = Math.exp(-elapsed / vibration.decay);
        for (let harmonic = 1; harmonic <= 6; harmonic++) {
          const coefficient = Math.sin(Math.PI * harmonic * vibration.position) / (harmonic * harmonic);
          displacement += coefficient * Math.sin(Math.PI * harmonic * x) * Math.cos(2 * Math.PI * harmonic * vibration.frequency * elapsed) * Math.exp(-elapsed * harmonic * 0.6);
        }
        displacement *= 50 * envelope;
        if (envelope < 0.005) vibration = null;
      }
      points.push(`${i === 0 ? 'M' : 'L'} ${(65 + x * 870).toFixed(1)} ${(130 + displacement).toFixed(2)}`);
    }
    const path = points.join(' ');
    stringPath.setAttribute('d', path);
    stringGlow.setAttribute('d', path);
    marker.setAttribute('cx', 65 + pluckPosition * 870);
    marker.setAttribute('cy', dragPosition === null ? 130 : 130 + dragPosition);
    if (vibration || dragPosition !== null) animationId = requestAnimationFrame(drawString);
    else animationId = 0;
  }

  function startAnimation() {
    if (!animationId) animationId = requestAnimationFrame(drawString);
  }

  async function pluck() {
    try {
      if (!audioContext) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) throw new Error('Web Audio is not supported in this browser.');
        audioContext = new AudioContext();
        masterGain = audioContext.createGain();
        masterGain.gain.value = Number(volume.value) / 100 * 0.5;
        masterGain.connect(audioContext.destination);
      }
      if (audioContext.state !== 'running') await audioContext.resume();

      const decay = 0.6 + Number(sustain.value) / 100 * 3.4;
      const sampleRate = audioContext.sampleRate;
      const length = Math.ceil(sampleRate * Math.min(12, decay * 3));
      const buffer = audioContext.createBuffer(1, length, sampleRate);
      const samples = buffer.getChannelData(0);
      // The averaging filter contributes half a sample of delay.
      const period = Math.max(2, Math.round(sampleRate / frequency - 0.5));
      const ring = new Float32Array(period);
      for (let i = 0; i < period; i++) ring[i] = Math.random() * 2 - 1;
      // Comb filtering models the cancellation caused by the pluck location.
      const pickDelay = Math.max(1, Math.round(period * pluckPosition));
      const excitation = ring.slice();
      for (let i = 0; i < period; i++) ring[i] = (excitation[i] - excitation[(i + pickDelay) % period]) * 0.5;
      const feedback = Math.exp(-period / (sampleRate * decay));
      let index = 0;
      for (let i = 0; i < length; i++) {
        const next = (index + 1) % period;
        samples[i] = ring[index];
        ring[index] = (ring[index] + ring[next]) * 0.5 * feedback;
        index = next;
      }
      const source = audioContext.createBufferSource();
      source.buffer = buffer;
      const filter = audioContext.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 800;
      filter.Q.value = 0.7;
      source.connect(filter);
      filter.connect(masterGain);
      source.start();
      vibration = { started: performance.now(), decay, frequency, position: pluckPosition };
      startAnimation();
      signal.classList.add('playing');
      signal.lastElementChild.textContent = 'STRING RESONATING';
      clearTimeout(signalTimer);
      signalTimer = setTimeout(() => {
        signal.classList.remove('playing');
        signal.lastElementChild.textContent = 'READY TO PLAY';
      }, Math.min(12000, decay * 3000));
      status.className = 'sr-only';
      status.textContent = `Playing ${document.querySelector('#string-name').textContent}.`;
    } catch (error) {
      status.className = 'audio-error';
      status.textContent = `Unable to play audio: ${error.message}`;
      console.error('Unable to play audio:', error);
    }
  }

  function updatePointer(event) {
    const rect = svg.getBoundingClientRect();
    pluckPosition = Math.max(0.03, Math.min(0.97, ((event.clientX - rect.left) / rect.width * 1000 - 65) / 870));
    dragPosition = Math.max(-65, Math.min(65, (event.clientY - rect.top) / rect.height * 260 - 130));
    startAnimation();
  }

  stage.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    stage.setPointerCapture(event.pointerId);
    stage.classList.add('dragging');
    vibration = null;
    updatePointer(event);
  });
  stage.addEventListener('pointermove', event => {
    if (stage.hasPointerCapture(event.pointerId)) updatePointer(event);
  });
  stage.addEventListener('pointerup', event => {
    if (!stage.hasPointerCapture(event.pointerId)) return;
    updatePointer(event);
    dragPosition = null;
    stage.classList.remove('dragging');
    pluck();
  });
  stage.addEventListener('pointercancel', () => {
    dragPosition = null;
    stage.classList.remove('dragging');
    startAnimation();
  });
  document.querySelector('#pluck-button').addEventListener('click', pluck);
  document.addEventListener('keydown', event => {
    if (event.code === 'Space' && !event.repeat && !/^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) {
      event.preventDefault();
      pluck();
    }
  });
  document.querySelectorAll('.note').forEach(button => {
    button.addEventListener('click', () => {
      document.querySelectorAll('.note').forEach(note => {
        note.classList.remove('active');
        note.setAttribute('aria-pressed', 'false');
      });
      button.classList.add('active');
      button.setAttribute('aria-pressed', 'true');
      frequency = notes[button.dataset.note];
      document.querySelector('#string-name').textContent = button.dataset.note;
      document.querySelector('#frequency').textContent = frequency.toFixed(2);
    });
  });
  sustain.addEventListener('input', () => {
    const value = Number(sustain.value);
    document.querySelector('#sustain-value').textContent = value < 34 ? 'SHORT' : value < 67 ? 'MEDIUM' : 'LONG';
  });
  volume.addEventListener('input', () => {
    document.querySelector('#volume-value').textContent = `${volume.value}%`;
    if (masterGain) masterGain.gain.setTargetAtTime(Number(volume.value) / 100 * 0.5, audioContext.currentTime, 0.01);
  });
})();
