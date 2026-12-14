function createStringView({ onFretSelect, onPluck }) {
  const stage = document.querySelector('#string-stage');
  const svg = document.querySelector('#string-svg');
  const stringPath = document.querySelector('#string-path');
  const stringGlow = document.querySelector('#string-glow');
  const hoverTarget = document.querySelector('#string-hover-target');
  const marker = document.querySelector('#pluck-marker');
  const pluckPositionValue = document.querySelector('#pluck-position-value');
  const mutedString = document.querySelector('#muted-string');
  const restLine = document.querySelector('#rest-line');
  const fretMarker = document.querySelector('#fret-marker');
  const fretTicks = document.querySelector('#fret-ticks');
  let fretNumber = 0;
  let pluckPosition = 0.8;
  let dragPosition = null;
  let vibration = null;
  let animationId = 0;
  let pendingHoverPluck = null;

  // Compress only the vertical hit area around the string; horizontal sensitivity stays unchanged.
  hoverTarget.setAttribute('transform', 'translate(0 130) scale(1 0.5) translate(0 -130)');

  for (let number = 1; number <= 20; number++) {
    const position = 935 - 870 * 2 ** (-number / 12);
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.dataset.fret = number;
    for (const [className, top] of [['fret-tick', 95], ['fret-hit', 70]]) {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', position);
      line.setAttribute('x2', position);
      line.setAttribute('y1', top);
      line.setAttribute('y2', 115);
      line.setAttribute('class', className);
      group.appendChild(line);
    }
    fretTicks.appendChild(group);
  }

  function stringStart() {
    return 935 - 870 * 2 ** (-fretNumber / 12);
  }

  function updatePluckPositionValue() {
    pluckPositionValue.textContent = `${Math.round((1 - pluckPosition) * 100)}%`;
  }

  marker.setAttribute('cx', stringStart() + pluckPosition * (935 - stringStart()));
  updatePluckPositionValue();

  function setFret(number) {
    fretNumber = number;
    const start = stringStart();
    mutedString.setAttribute('x2', start);
    restLine.setAttribute('x1', start);
    fretMarker.setAttribute('x1', start);
    fretMarker.setAttribute('x2', start);
    fretMarker.setAttribute('visibility', number === 0 ? 'hidden' : 'visible');
    startAnimation();
  }

  function setPluckPosition(position) {
    pluckPosition = Math.max(0.03, Math.min(0.97, position));
    updatePluckPositionValue();
    startAnimation();
  }

  function drawString(time) {
    const points = [];
    const start = stringStart();
    for (let i = 0; i <= 100; i++) {
      const x = i / 100;
      let displacement = 0;
      if (dragPosition !== null) {
        displacement = x < pluckPosition ? dragPosition * x / pluckPosition : dragPosition * (1 - x) / (1 - pluckPosition);
      } else if (vibration) {
        const elapsed = (time - vibration.started) / 1000;
        const damping = vibration.dampedAt === undefined ? 1 : Math.max(0, 1 - (time - vibration.dampedAt) / 40);
        const envelope = Math.exp(-elapsed / vibration.decay) * damping;
        for (let harmonic = 1; harmonic <= 6; harmonic++) {
          const coefficient = Math.sin(Math.PI * harmonic * vibration.position) / (harmonic * harmonic);
          displacement += coefficient * Math.sin(Math.PI * harmonic * x) * Math.cos(2 * Math.PI * harmonic * vibration.frequency * elapsed) * Math.exp(-elapsed * harmonic * 0.6);
        }
        displacement *= 50 * envelope;
        if (envelope < 0.005) vibration = null;
      }
      points.push(`${i === 0 ? 'M' : 'L'} ${(start + x * (935 - start)).toFixed(1)} ${(130 + displacement).toFixed(2)}`);
    }
    const path = points.join(' ');
    stringPath.setAttribute('d', path);
    stringGlow.setAttribute('d', path);
    hoverTarget.setAttribute('d', path);
    marker.setAttribute('cx', start + pluckPosition * (935 - start));
    marker.setAttribute('cy', dragPosition === null ? 130 : 130 + dragPosition);
    if (vibration || dragPosition !== null) animationId = requestAnimationFrame(drawString);
    else animationId = 0;
  }

  function startAnimation() {
    if (!animationId) animationId = requestAnimationFrame(drawString);
  }

  function animatePluck({ decay, frequency, position }) {
    vibration = { started: performance.now(), decay, frequency, position };
    startAnimation();
  }

  function mute() {
    if (vibration) {
      vibration.dampedAt = performance.now();
      startAnimation();
    }
  }

  function updatePointer(event) {
    const rect = svg.getBoundingClientRect();
    const start = stringStart();
    pluckPosition = Math.max(0.03, Math.min(0.97, ((event.clientX - rect.left) / rect.width * 1000 - start) / (935 - start)));
    updatePluckPositionValue();
    dragPosition = Math.max(-65, Math.min(65, (event.clientY - rect.top) / rect.height * 260 - 130));
    startAnimation();
  }

  function cancelHoverPluck() {
    if (pendingHoverPluck !== null) {
      clearTimeout(pendingHoverPluck);
      pendingHoverPluck = null;
    }
  }

  function setHoverSensitivity(sensitivity) {
    const normalized = Math.max(0, Math.min(100, sensitivity)) / 100;
    hoverTarget.setAttribute('stroke-width', 2 + 24 * normalized ** 2);
  }

  function pluckOnHover(event) {
    if (event.pointerType !== 'mouse' || event.buttons !== 0) return;
    updatePointer(event);
    dragPosition = null;
    cancelHoverPluck();
    pendingHoverPluck = setTimeout(() => {
      pendingHoverPluck = null;
      onPluck();
    }, 100);
  }

  setHoverSensitivity(50);

  svg.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    cancelHoverPluck();
    event.preventDefault();
    const tick = event.target.closest('[data-fret]');
    if (tick) {
      onFretSelect(Number(tick.dataset.fret));
      return;
    }
    svg.setPointerCapture(event.pointerId);
    stage.classList.add('dragging');
    vibration = null;
    updatePointer(event);
  });
  hoverTarget.addEventListener('pointerenter', pluckOnHover);
  hoverTarget.addEventListener('pointerleave', cancelHoverPluck);
  svg.addEventListener('pointermove', event => {
    if (svg.hasPointerCapture(event.pointerId)) updatePointer(event);
  });
  svg.addEventListener('pointerup', event => {
    if (!svg.hasPointerCapture(event.pointerId)) return;
    updatePointer(event);
    dragPosition = null;
    stage.classList.remove('dragging');
    onPluck();
  });
  svg.addEventListener('pointercancel', () => {
    dragPosition = null;
    stage.classList.remove('dragging');
    startAnimation();
  });

  return {
    setFret, setPluckPosition, setHoverSensitivity, animatePluck, mute,
    getPluckPosition: () => pluckPosition
  };
}
