type AppInstrument = 'bass' | 'guitar';
type AppTuning = 'E1' | 'A1' | 'D2' | 'G2' | 'E2' | 'A2' | 'D3' | 'G3' | 'B3' | 'E4';
type AppKeyboardTarget = EventTarget & {
  tagName?: string;
  type?: string;
  checked?: boolean;
  isContentEditable?: boolean;
};

(() => {
  const notes: Record<AppTuning, { frequency: number; midi: number }> = {
    E1: { frequency: 41.2034, midi: 28 },
    A1: { frequency: 55, midi: 33 },
    D2: { frequency: 73.4162, midi: 38 },
    G2: { frequency: 97.9989, midi: 43 },
    E2: { frequency: 82.4069, midi: 40 },
    A2: { frequency: 110, midi: 45 },
    D3: { frequency: 146.8324, midi: 50 },
    G3: { frequency: 195.9977, midi: 55 },
    B3: { frequency: 246.9417, midi: 59 },
    E4: { frequency: 329.6276, midi: 64 }
  };
  const pitchNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const tuningKeys: Record<AppInstrument, Record<string, AppTuning>> = {
    bass: { e: 'E1', a: 'A1', d: 'D2', g: 'G2' },
    guitar: { e: 'E2', a: 'A2', d: 'D3', g: 'G3', b: 'B3', h: 'E4' }
  };
  const tuningInstruments = Object.fromEntries(
    Object.entries(tuningKeys).flatMap(([name, keys]) => Object.values(keys).map(value => [value, name]))
  ) as Record<AppTuning, AppInstrument>;
  function getElement<T extends Element>(selector: string): T {
    const element = document.querySelector<T>(selector);
    if (!element) throw new Error(`Missing required application element: ${selector}`);
    return element;
  }
  function isInstrument(value: string): value is AppInstrument {
    return value === 'bass' || value === 'guitar';
  }
  function isTuning(value: string): value is AppTuning {
    return Object.hasOwn(notes, value);
  }
  function stringsForInstrument(name: AppInstrument): StringViewString[] {
    return Object.values(tuningKeys[name]).map(tuning => ({ tuning, label: tuning }));
  }
  const sustain = getElement<HTMLInputElement>('#sustain');
  const volume = getElement<HTMLInputElement>('#volume');
  const hoverSensitivity = getElement<HTMLInputElement>('#hover-sensitivity');
  const signal = getElement<HTMLElement>('.signal');
  const status = getElement<HTMLElement>('#audio-status');
  let instrument: AppInstrument = 'bass';
  let tuning: AppTuning = 'E1';
  let fretNumber = 0;
  let frequency = notes.E1.frequency;

  const frets = createFretController({
    onSelect: number => {
      fretNumber = number;
      updatePitch();
      pluck();
    }
  });
  const stringView = createStringView({
    onFretSelect: frets.select,
    onStringSelect: value => {
      const radio = getElement<HTMLInputElement>(`input[name="tuning"][value="${value}"]`);
      if (!radio.checked) radio.click();
    },
    onPluck: pluck
  });
  stringView.setStrings(stringsForInstrument(instrument), tuning);
  stringView.setHoverSensitivity(Number(hoverSensitivity.value));
  const audio = createStringAudio({
    getSettings: () => ({
      instrument,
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
    getElement<HTMLElement>('#string-name').textContent = pitchName;
    getElement<HTMLElement>('#frequency').textContent = frequency.toFixed(2);
    stringView.setFret(fretNumber);
  }

  function setInstrument(nextInstrument: AppInstrument, selectLowE: boolean): void {
    instrument = nextInstrument;
    document.querySelectorAll<HTMLInputElement>('input[name="instrument"]').forEach(radio => {
      radio.checked = radio.value === instrument;
    });
    stringView.setPluckPosition(0.8);
    stringView.setStrings(stringsForInstrument(instrument), selectLowE ? tuningKeys[instrument].e : tuning);
    if (selectLowE) {
      getElement<HTMLInputElement>(`input[name="tuning"][value="${tuningKeys[instrument].e}"]`).click();
    }
  }

  async function pluck(): Promise<void> {
    if (globalThis.navigator?.userActivation?.hasBeenActive === false) {
      status.className = 'audio-hint';
      status.textContent = 'Click or press a key once to enable audio; hover will pluck after.';
      return;
    }

    try {
      const vibration = await audio.pluck();
      if (!vibration) return;
      stringView.animatePluck(vibration);
      status.className = 'sr-only';
      status.textContent = `Playing ${getElement<HTMLElement>('#string-name').textContent}.`;
    } catch (error) {
      const message = typeof error === 'object' && error !== null && 'message' in error &&
        typeof error.message === 'string' ? error.message : String(error);
      status.className = 'audio-error';
      status.textContent = `Unable to play audio: ${message}`;
      console.error('Unable to play audio:', error);
    }
  }

  function mute(): void {
    audio.mute();
    stringView.mute();
    status.className = 'sr-only';
    status.textContent = 'String muted.';
  }

  getElement<HTMLButtonElement>('#pluck-button').addEventListener('click', pluck);
  getElement<HTMLButtonElement>('#damp-button').addEventListener('click', mute);
  document.addEventListener('keydown', (event: KeyboardEvent) => {
    if (frets.handleKey(event)) return;
    const target = event.target as AppKeyboardTarget | null;
    const tagName = target?.tagName ?? '';
    const editing = target?.isContentEditable === true || /^(SELECT|TEXTAREA)$/.test(tagName) ||
      (tagName === 'INPUT' && target?.type !== 'range' && target?.type !== 'radio');
    if (!editing && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === 'p' || key === 'm') {
        event.preventDefault();
        if (key === 'p') pluck();
        else mute();
        return;
      }
      const selectedTuning = tuningKeys[instrument][key];
      if (selectedTuning) {
        event.preventDefault();
        getElement<HTMLInputElement>(`input[name="tuning"][value="${selectedTuning}"]`).click();
        return;
      }
    }
    if (event.code === 'Space' && !event.repeat && !editing &&
        tagName !== 'BUTTON' && (target?.type !== 'radio' || target?.checked)) {
      event.preventDefault();
      pluck();
    }
  });
  document.querySelectorAll<HTMLInputElement>('input[name="instrument"]').forEach(radio => {
    radio.addEventListener('change', () => {
      if (isInstrument(radio.value)) setInstrument(radio.value, true);
    });
  });
  document.querySelectorAll<HTMLInputElement>('input[name="tuning"]').forEach(radio => {
    radio.addEventListener('change', () => {
      if (!isTuning(radio.value)) return;
      tuning = radio.value;
      if (tuningInstruments[tuning] !== instrument) setInstrument(tuningInstruments[tuning], false);
      else stringView.setSelectedString(tuning);
      updatePitch();
    });
  });
  sustain.addEventListener('input', () => {
    getElement<HTMLElement>('#sustain-value').textContent = `${sustain.value}%`;
  });
  volume.addEventListener('input', () => {
    getElement<HTMLElement>('#volume-value').textContent = `${volume.value}%`;
    audio.setVolume(Number(volume.value));
  });
  hoverSensitivity.addEventListener('input', () => {
    getElement<HTMLElement>('#hover-sensitivity-value').textContent = `${hoverSensitivity.value}%`;
    stringView.setHoverSensitivity(Number(hoverSensitivity.value));
  });
})();
