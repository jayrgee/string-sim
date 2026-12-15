type AppInstrument = 'bass' | 'guitar';
type AppTuning = 'E1' | 'A1' | 'D2' | 'G2' | 'E2' | 'A2' | 'D3' | 'G3' | 'B3' | 'E4';
type AppKeyboardTarget = EventTarget & {
  tagName?: string;
  type?: string;
  checked?: boolean;
  isContentEditable?: boolean;
};
type AudioStatus =
  | { kind: 'idle' }
  | { kind: 'hint' }
  | { kind: 'playing'; pitchName: string }
  | { kind: 'muted' }
  | { kind: 'error'; message: string };
interface AppState {
  instrument: AppInstrument;
  tuning: AppTuning;
  fret: number;
  pluckPosition: number;
  sustain: number;
  volume: number;
  hoverSensitivity: number;
  isPlaying: boolean;
  audioStatus: AudioStatus;
}
type AppAction =
  | { type: 'instrument'; instrument: AppInstrument }
  | { type: 'tuning'; tuning: AppTuning }
  | { type: 'fret'; fret: number }
  | { type: 'pluckPosition'; position: number }
  | { type: 'sustain'; value: number }
  | { type: 'volume'; value: number }
  | { type: 'hoverSensitivity'; value: number }
  | { type: 'playing'; playing: boolean }
  | { type: 'audioStatus'; status: AudioStatus };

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
  let state: AppState = {
    instrument: 'bass',
    tuning: 'E1',
    fret: 0,
    pluckPosition: 0.8,
    sustain: Number(sustain.value),
    volume: Number(volume.value),
    hoverSensitivity: Number(hoverSensitivity.value),
    isPlaying: false,
    audioStatus: { kind: 'idle' }
  };

  function reduce(previous: AppState, action: AppAction): AppState {
    switch (action.type) {
      case 'instrument':
        return { ...previous, instrument: action.instrument, tuning: tuningKeys[action.instrument].e, pluckPosition: 0.8 };
      case 'tuning': {
        const instrument = tuningInstruments[action.tuning];
        return {
          ...previous, instrument, tuning: action.tuning,
          pluckPosition: instrument === previous.instrument ? previous.pluckPosition : 0.8
        };
      }
      case 'fret': return { ...previous, fret: action.fret };
      case 'pluckPosition': return { ...previous, pluckPosition: action.position };
      case 'sustain': return { ...previous, sustain: action.value };
      case 'volume': return { ...previous, volume: action.value };
      case 'hoverSensitivity': return { ...previous, hoverSensitivity: action.value };
      case 'playing': return { ...previous, isPlaying: action.playing };
      case 'audioStatus': return { ...previous, audioStatus: action.status };
    }
  }

  function pitch(current: AppState): { name: string; frequency: number } {
    const midi = notes[current.tuning].midi + current.fret;
    return {
      name: `${pitchNames[midi % 12]}${Math.floor(midi / 12) - 1}`,
      frequency: notes[current.tuning].frequency * 2 ** (current.fret / 12)
    };
  }

  const frets = createFretController({
    onSelect: number => {
      dispatch({ type: 'fret', fret: number });
      pluck();
    }
  });
  const stringView = createStringView({
    onFretSelect: frets.select,
    onStringSelect: value => {
      const radio = getElement<HTMLInputElement>(`input[name="tuning"][value="${value}"]`);
      if (!radio.checked) radio.click();
    },
    onPluckPositionChange: position => dispatch({ type: 'pluckPosition', position }),
    onPluck: pluck
  });
  stringView.setStrings(stringsForInstrument(state.instrument), state.tuning);
  stringView.setHoverSensitivity(state.hoverSensitivity);
  const audio = createStringAudio({
    getSettings: () => ({
      instrument: state.instrument,
      frequency: pitch(state).frequency,
      position: state.pluckPosition,
      sustain: state.sustain,
      volume: state.volume
    }),
    onPlayingChange: playing => dispatch({ type: 'playing', playing })
  });

  function dispatch(action: AppAction): void {
    const previous = state;
    state = reduce(previous, action);
    render(previous, state);
    applyAudioEffects(state, action);
  }

  function render(previous: AppState, current: AppState): void {
    renderInstrument(previous, current);
    renderPitch(previous, current);
    renderControls(previous, current);
    renderStatus(previous, current);
  }

  function renderInstrument(previous: AppState, current: AppState): void {
    const instrumentChanged = current.instrument !== previous.instrument;
    const tuningChanged = current.tuning !== previous.tuning;
    if (current.pluckPosition !== previous.pluckPosition &&
        current.pluckPosition !== stringView.getPluckPosition()) {
      stringView.setPluckPosition(current.pluckPosition);
    }
    if (instrumentChanged || tuningChanged) {
      document.querySelectorAll<HTMLInputElement>('input[name="instrument"]').forEach(radio => {
        radio.checked = radio.value === current.instrument;
      });
      document.querySelectorAll<HTMLInputElement>('input[name="tuning"]').forEach(radio => {
        radio.checked = radio.value === current.tuning;
      });
      if (instrumentChanged) {
        stringView.setStrings(stringsForInstrument(current.instrument), current.tuning);
      } else {
        stringView.setSelectedString(current.tuning);
      }
    }
  }

  function renderPitch(previous: AppState, current: AppState): void {
    if (current.tuning !== previous.tuning || current.fret !== previous.fret) {
      const currentPitch = pitch(current);
      getElement<HTMLElement>('#string-name').textContent = currentPitch.name;
      getElement<HTMLElement>('#frequency').textContent = currentPitch.frequency.toFixed(2);
    }
    if (current.fret !== previous.fret) {
      stringView.setFret(current.fret);
    }
  }

  function renderControls(previous: AppState, current: AppState): void {
    if (current.sustain !== previous.sustain) getElement<HTMLElement>('#sustain-value').textContent = `${current.sustain}%`;
    if (current.volume !== previous.volume) {
      getElement<HTMLElement>('#volume-value').textContent = `${current.volume}%`;
    }
    if (current.hoverSensitivity !== previous.hoverSensitivity) {
      getElement<HTMLElement>('#hover-sensitivity-value').textContent = `${current.hoverSensitivity}%`;
      stringView.setHoverSensitivity(current.hoverSensitivity);
    }
  }

  function renderStatus(previous: AppState, current: AppState): void {
    if (current.isPlaying !== previous.isPlaying) {
      signal.classList.toggle('playing', current.isPlaying);
      signal.setAttribute('aria-label', current.isPlaying ? 'Playing' : 'Not playing');
    }
    if (current.audioStatus !== previous.audioStatus) {
      const audioStatus = current.audioStatus;
      status.className = audioStatus.kind === 'hint' ? 'audio-hint' :
        audioStatus.kind === 'error' ? 'audio-error' : 'sr-only';
      switch (audioStatus.kind) {
        case 'idle': status.textContent = ''; break;
        case 'hint': status.textContent = 'Click or press a key once to enable audio; hover will pluck after.'; break;
        case 'playing': status.textContent = `Playing ${audioStatus.pitchName}.`; break;
        case 'muted': status.textContent = 'String muted.'; break;
        case 'error': status.textContent = `Unable to play audio: ${audioStatus.message}`; break;
      }
    }
  }

  function applyAudioEffects(current: AppState, action: AppAction): void {
    if (action.type === 'volume') audio.setVolume(current.volume);
  }

  async function pluck(): Promise<void> {
    if (globalThis.navigator?.userActivation?.hasBeenActive === false) {
      dispatch({ type: 'audioStatus', status: { kind: 'hint' } });
      return;
    }

    try {
      const vibration = await audio.pluck();
      if (!vibration) return;
      stringView.animatePluck(vibration);
      dispatch({ type: 'audioStatus', status: { kind: 'playing', pitchName: pitch(state).name } });
    } catch (error) {
      const message = typeof error === 'object' && error !== null && 'message' in error &&
        typeof error.message === 'string' ? error.message : String(error);
      dispatch({ type: 'audioStatus', status: { kind: 'error', message } });
      console.error('Unable to play audio:', error);
    }
  }

  function mute(): void {
    audio.mute();
    stringView.mute();
    dispatch({ type: 'audioStatus', status: { kind: 'muted' } });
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
      const selectedTuning = tuningKeys[state.instrument][key];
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
      if (isInstrument(radio.value)) dispatch({ type: 'instrument', instrument: radio.value });
    });
  });
  document.querySelectorAll<HTMLInputElement>('input[name="tuning"]').forEach(radio => {
    radio.addEventListener('change', () => {
      if (!isTuning(radio.value)) return;
      dispatch({ type: 'tuning', tuning: radio.value });
    });
  });
  sustain.addEventListener('input', () => {
    dispatch({ type: 'sustain', value: Number(sustain.value) });
  });
  volume.addEventListener('input', () => {
    dispatch({ type: 'volume', value: Number(volume.value) });
  });
  hoverSensitivity.addEventListener('input', () => {
    dispatch({ type: 'hoverSensitivity', value: Number(hoverSensitivity.value) });
  });
})();
