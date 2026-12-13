(() => {
  const notes = {
    E1: { frequency: 41.2034, midi: 28 },
    A1: { frequency: 55, midi: 33 },
    D2: { frequency: 73.4162, midi: 38 },
    G2: { frequency: 97.9989, midi: 43 }
  };
  const pitchNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const tuningKeys = { e: 'E1', a: 'A1', d: 'D2', g: 'G2' };
  const fretButtons = document.querySelectorAll('.fret-button');
  const maxFret = Number(fretButtons[fretButtons.length - 1].dataset.fret);
  const sustain = document.querySelector('#sustain');
  const volume = document.querySelector('#volume');
  const signal = document.querySelector('.signal');
  const status = document.querySelector('#audio-status');
  let tuning = 'E1';
  let fretNumber = 0;
  let frequency = notes.E1.frequency;

  const stringView = createStringView({ onFretSelect: selectFret, onPluck: pluck });
  const audio = createBassAudio({
    getSettings: () => ({
      frequency,
      position: stringView.getPluckPosition(),
      sustain: Number(sustain.value),
      volume: Number(volume.value)
    }),
    onPlayingChange: playing => {
      signal.classList.toggle('playing', playing);
      signal.setAttribute('aria-label', playing ? 'Playing' : 'Not playing');
    }
  });

  function updatePitch() {
    const midi = notes[tuning].midi + fretNumber;
    const pitchName = `${pitchNames[midi % 12]}${Math.floor(midi / 12) - 1}`;
    frequency = notes[tuning].frequency * 2 ** (fretNumber / 12);
    document.querySelector('#string-name').textContent = pitchName;
    document.querySelector('#frequency').textContent = frequency.toFixed(2);
    stringView.setFret(fretNumber);
  }

  async function pluck() {
    try {
      const vibration = await audio.pluck();
      if (!vibration) return;
      stringView.animatePluck(vibration);
      status.className = 'sr-only';
      status.textContent = `Playing ${document.querySelector('#string-name').textContent}.`;
    } catch (error) {
      status.className = 'audio-error';
      status.textContent = `Unable to play audio: ${error.message}`;
      console.error('Unable to play audio:', error);
    }
  }

  function mute() {
    audio.mute();
    stringView.mute();
    status.className = 'sr-only';
    status.textContent = 'String muted.';
  }

  function selectFret(number) {
    fretNumber = number;
    fretButtons.forEach(option => {
      const selected = Number(option.dataset.fret) === number;
      option.classList.toggle('active', selected);
      option.setAttribute('aria-pressed', String(selected));
    });
    updatePitch();
    pluck();
  }

  document.querySelector('#pluck-button').addEventListener('click', pluck);
  document.querySelector('#damp-button').addEventListener('click', mute);
  document.addEventListener('keydown', event => {
    const target = event.target;
    const editing = target.isContentEditable || /^(SELECT|TEXTAREA)$/.test(target.tagName) ||
      (target.tagName === 'INPUT' && target.type !== 'range' && target.type !== 'radio');
    if (!editing && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey &&
        target.tagName !== 'INPUT' && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const nextFret = event.key === 'Home' ? 0 : event.key === 'End' ? maxFret :
        fretNumber + (event.key === 'ArrowRight' ? 1 : -1);
      selectFret(Math.max(0, Math.min(maxFret, nextFret)));
      return;
    }
    if (!editing && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === 'p' || key === 'm') {
        event.preventDefault();
        if (key === 'p') pluck();
        else mute();
        return;
      }
      if (Object.hasOwn(tuningKeys, key)) {
        event.preventDefault();
        document.querySelector(`input[name="tuning"][value="${tuningKeys[key]}"]`).click();
        return;
      }
    }
    if (!event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey &&
        /^[0-9]$/.test(event.key) && !editing) {
      event.preventDefault();
      selectFret(Number(event.key));
      return;
    }
    if (event.code === 'Space' && !event.repeat && !editing &&
        target.tagName !== 'BUTTON' && (target.type !== 'radio' || target.checked)) {
      event.preventDefault();
      pluck();
    }
  });
  document.querySelectorAll('input[name="tuning"]').forEach(radio => {
    radio.addEventListener('change', () => {
      tuning = radio.value;
      updatePitch();
    });
  });
  fretButtons.forEach(button => {
    button.addEventListener('click', () => selectFret(Number(button.dataset.fret)));
  });
  sustain.addEventListener('input', () => {
    document.querySelector('#sustain-value').textContent = `${sustain.value}%`;
  });
  volume.addEventListener('input', () => {
    document.querySelector('#volume-value').textContent = `${volume.value}%`;
    audio.setVolume(Number(volume.value));
  });
})();
