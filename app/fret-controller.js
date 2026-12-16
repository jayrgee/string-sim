"use strict";
function createFretController({ onSelect }) {
    const buttons = document.querySelectorAll('.fret-button');
    const lastButton = buttons[buttons.length - 1];
    if (!lastButton)
        throw new Error('No fret buttons are available.');
    const maxFret = Number(lastButton.dataset.fret);
    let current = 0;
    function select(number) {
        current = number;
        buttons.forEach(button => {
            const selected = Number(button.dataset.fret) === number;
            button.classList.toggle('active', selected);
            button.setAttribute('aria-pressed', String(selected));
        });
        onSelect(number);
    }
    function selectFromKeyboard(number, focusedButton) {
        select(number);
        if (focusedButton) {
            buttons.forEach(button => {
                if (Number(button.dataset.fret) === number)
                    button.focus();
            });
        }
    }
    function handleKey(event) {
        const target = event.target;
        if (!target)
            return false;
        const editing = target.isContentEditable || /^(SELECT|TEXTAREA)$/.test(target.tagName) ||
            (target.tagName === 'INPUT' && target.type !== 'range' &&
                target.type !== 'radio');
        if (editing || event.ctrlKey || event.metaKey || event.altKey)
            return false;
        const focusedButton = Array.from(buttons).find(button => button === target);
        if (!event.shiftKey && target.tagName !== 'INPUT' &&
            ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? maxFret :
                Number(focusedButton?.dataset.fret ?? current) + (event.key === 'ArrowRight' ? 1 : -1);
            selectFromKeyboard(Math.max(0, Math.min(maxFret, next)), focusedButton);
            return true;
        }
        if (!event.repeat && /^[0-9]$/.test(event.key)) {
            event.preventDefault();
            selectFromKeyboard(Number(event.key), focusedButton);
            return true;
        }
        return false;
    }
    buttons.forEach(button => {
        button.addEventListener('click', () => select(Number(button.dataset.fret)));
    });
    return { select, handleKey };
}
