"use strict";
function createStringView({ onFretSelect, onStringSelect, onPluckPositionChange, onPluck }) {
    function getElement(selector) {
        const element = document.querySelector(selector);
        if (!element)
            throw new Error(`Missing required string view element: ${selector}`);
        return element;
    }
    const stage = getElement('#string-stage');
    const svg = getElement('#string-svg');
    const stringPath = getElement('#string-path');
    const stringGlow = getElement('#string-glow');
    const hoverTarget = getElement('#string-hover-target');
    const otherStrings = getElement('#other-strings');
    const marker = getElement('#pluck-marker');
    const pluckPositionValue = getElement('#pluck-position-value');
    const mutedString = getElement('#muted-string');
    const restLine = getElement('#rest-line');
    const fretMarker = getElement('#fret-marker');
    const fretTicks = getElement('#fret-ticks');
    const leftAnchor = getElement('#left-anchor');
    const rightAnchor = getElement('#right-anchor');
    let fretNumber = 0;
    let pluckPosition = 0.8;
    let dragPosition = null;
    let vibration = null;
    let animationId = 0;
    let pendingHoverPluck = null;
    let strings = [];
    let selectedTuning = null;
    let otherHoverTargets = [];
    let hoverSensitivity = 50;
    // Compress only the vertical hit area around the string; horizontal sensitivity stays unchanged.
    hoverTarget.setAttribute('transform', 'translate(0 130) scale(1 0.5) translate(0 -130)');
    for (let number = 1; number <= 20; number++) {
        const position = 935 - 870 * 2 ** (-number / 12);
        const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        group.dataset.fret = String(number);
        for (const [className, top] of [['fret-tick', 112], ['fret-hit', 102]]) {
            const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            line.setAttribute('x1', String(position));
            line.setAttribute('x2', String(position));
            line.setAttribute('y1', String(top));
            line.setAttribute('y2', '122');
            line.setAttribute('class', className);
            group.appendChild(line);
        }
        fretTicks.appendChild(group);
    }
    function stringStart() {
        return 935 - 870 * 2 ** (-fretNumber / 12);
    }
    function stringY(index) {
        return strings.length <= 1 ? 130 : 35 + index * 190 / (strings.length - 1);
    }
    function selectedStringY() {
        const index = strings.findIndex(string => string.tuning === selectedTuning);
        return stringY(Math.max(0, index));
    }
    function rowSpacing() {
        return strings.length <= 1 ? 190 : 190 / (strings.length - 1);
    }
    function hoverStrokeWidth() {
        return 2 + 24 * (hoverSensitivity / 100) ** 2;
    }
    function updateFretTickPositions(y) {
        for (const group of fretTicks.children) {
            const tick = group.children[0];
            const hit = group.children[1];
            if (!tick || !hit)
                continue;
            tick.setAttribute('y1', String(y - 18));
            tick.setAttribute('y2', String(y - 8));
            hit.setAttribute('y1', String(y - 28));
            hit.setAttribute('y2', String(y + 5));
        }
    }
    function updateActiveRowLayout() {
        const y = selectedStringY();
        const start = stringStart();
        const anchorOffset = y - 130;
        mutedString.setAttribute('y1', String(y));
        mutedString.setAttribute('y2', String(y));
        restLine.setAttribute('x1', String(start));
        restLine.setAttribute('x2', '935');
        restLine.setAttribute('y1', String(y));
        restLine.setAttribute('y2', String(y));
        fretMarker.setAttribute('x1', String(start));
        fretMarker.setAttribute('x2', String(start));
        fretMarker.setAttribute('y1', String(y - 25));
        fretMarker.setAttribute('y2', String(y + 25));
        marker.setAttribute('cy', String(dragPosition === null ? y : y + dragPosition));
        stringPath.setAttribute('data-tuning', selectedTuning ?? '');
        hoverTarget.setAttribute('data-tuning', selectedTuning ?? '');
        hoverTarget.setAttribute('transform', `translate(0 ${y}) scale(1 0.5) translate(0 -${y})`);
        leftAnchor.setAttribute('transform', `translate(0 ${anchorOffset})`);
        rightAnchor.setAttribute('transform', `translate(0 ${anchorOffset})`);
        updateFretTickPositions(y);
    }
    function setStrings(nextStrings, tuning) {
        strings = nextStrings;
        selectedTuning = tuning;
        otherStrings.replaceChildren();
        otherHoverTargets = [];
        strings.forEach((string, index) => {
            const y = stringY(index);
            const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            group.setAttribute('data-tuning', string.tuning);
            group.dataset.tuning = string.tuning;
            const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            label.setAttribute('x', '50');
            label.setAttribute('y', String(y + 4));
            label.setAttribute('class', string.tuning === selectedTuning ? 'string-label selected' : 'string-label');
            label.textContent = string.label ?? string.tuning;
            group.appendChild(label);
            if (string.tuning !== selectedTuning) {
                const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                path.setAttribute('d', `M 65 ${y} L 935 ${y}`);
                path.setAttribute('class', 'other-string');
                group.appendChild(path);
                const target = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                target.setAttribute('d', `M 65 ${y} L 935 ${y}`);
                target.setAttribute('class', 'string-hover-target');
                target.setAttribute('stroke-width', String(hoverStrokeWidth()));
                target.setAttribute('transform', `translate(0 ${y}) scale(1 0.5) translate(0 -${y})`);
                target.addEventListener('pointerenter', pluckOnHover);
                target.addEventListener('pointerleave', cancelHoverPluck);
                group.appendChild(target);
                otherHoverTargets.push(target);
            }
            otherStrings.appendChild(group);
        });
        updateActiveRowLayout();
        startAnimation();
    }
    function setSelectedString(tuning) {
        setStrings(strings, tuning);
    }
    function updatePluckPositionValue() {
        pluckPositionValue.textContent = `${Math.round((1 - pluckPosition) * 100)}%`;
    }
    marker.setAttribute('cx', String(stringStart() + pluckPosition * (935 - stringStart())));
    updatePluckPositionValue();
    function setFret(number) {
        fretNumber = number;
        const start = stringStart();
        mutedString.setAttribute('x2', String(start));
        fretMarker.setAttribute('visibility', number === 0 ? 'hidden' : 'visible');
        updateActiveRowLayout();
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
            }
            else if (vibration) {
                const elapsed = (time - vibration.started) / 1000;
                const damping = vibration.dampedAt === undefined ? 1 : Math.max(0, 1 - (time - vibration.dampedAt) / 40);
                const envelope = Math.exp(-elapsed / vibration.decay) * damping;
                for (let harmonic = 1; harmonic <= 6; harmonic++) {
                    const coefficient = Math.sin(Math.PI * harmonic * vibration.position) / (harmonic * harmonic);
                    displacement += coefficient * Math.sin(Math.PI * harmonic * x) * Math.cos(2 * Math.PI * harmonic * vibration.frequency * elapsed) * Math.exp(-elapsed * harmonic * 0.6);
                }
                displacement *= Math.min(50, rowSpacing() * 0.4) * envelope;
                if (envelope < 0.005)
                    vibration = null;
            }
            points.push(`${i === 0 ? 'M' : 'L'} ${(start + x * (935 - start)).toFixed(1)} ${(selectedStringY() + displacement).toFixed(2)}`);
        }
        const path = points.join(' ');
        stringPath.setAttribute('d', path);
        stringGlow.setAttribute('d', path);
        hoverTarget.setAttribute('d', path);
        marker.setAttribute('cx', String(start + pluckPosition * (935 - start)));
        marker.setAttribute('cy', String(dragPosition === null ? selectedStringY() : selectedStringY() + dragPosition));
        if (vibration || dragPosition !== null)
            animationId = requestAnimationFrame(drawString);
        else
            animationId = 0;
    }
    function startAnimation() {
        if (!animationId)
            animationId = requestAnimationFrame(drawString);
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
        const y = selectedStringY();
        pluckPosition = Math.max(0.03, Math.min(0.97, ((event.clientX - rect.left) / rect.width * 1000 - start) / (935 - start)));
        onPluckPositionChange(pluckPosition);
        updatePluckPositionValue();
        const maxDisplacement = Math.min(65, rowSpacing() * 0.4);
        dragPosition = Math.max(-maxDisplacement, Math.min(maxDisplacement, (event.clientY - rect.top) / rect.height * 260 - y));
        startAnimation();
    }
    function cancelHoverPluck() {
        if (pendingHoverPluck !== null) {
            clearTimeout(pendingHoverPluck);
            pendingHoverPluck = null;
        }
    }
    function setHoverSensitivity(sensitivity) {
        hoverSensitivity = Math.max(0, Math.min(100, sensitivity));
        hoverTarget.setAttribute('stroke-width', String(hoverStrokeWidth()));
        for (const target of otherHoverTargets)
            target.setAttribute('stroke-width', String(hoverStrokeWidth()));
    }
    function selectStringFromEvent(event) {
        const target = event.target;
        const string = target?.closest('[data-tuning]');
        const tuning = string?.dataset.tuning;
        if (tuning)
            onStringSelect(tuning);
    }
    function pluckOnHover(event) {
        if (event.pointerType !== 'mouse' || event.buttons !== 0)
            return;
        selectStringFromEvent(event);
        updatePointer(event);
        dragPosition = null;
        cancelHoverPluck();
        pendingHoverPluck = setTimeout(() => {
            pendingHoverPluck = null;
            onPluck();
        }, 100);
    }
    setHoverSensitivity(50);
    svg.addEventListener('pointerdown', (event) => {
        if (event.button !== 0)
            return;
        cancelHoverPluck();
        event.preventDefault();
        selectStringFromEvent(event);
        const target = event.target;
        const tick = target?.closest('[data-fret]');
        const fret = tick?.dataset.fret;
        if (fret) {
            onFretSelect(Number(fret));
            return;
        }
        svg.setPointerCapture(event.pointerId);
        stage.classList.add('dragging');
        vibration = null;
        updatePointer(event);
    });
    hoverTarget.addEventListener('pointerenter', pluckOnHover);
    hoverTarget.addEventListener('pointerleave', cancelHoverPluck);
    svg.addEventListener('pointermove', (event) => {
        if (svg.hasPointerCapture(event.pointerId))
            updatePointer(event);
    });
    svg.addEventListener('pointerup', (event) => {
        if (!svg.hasPointerCapture(event.pointerId))
            return;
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
        setFret, setStrings, setSelectedString, setPluckPosition, setHoverSensitivity, animatePluck, mute,
        getPluckPosition: () => pluckPosition
    };
}
