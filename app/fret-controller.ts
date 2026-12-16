interface FretControllerOptions {
  onSelect: (number: number) => void;
}

interface FretControllerApi {
  select: (number: number) => void;
  handleKey: (event: KeyboardEvent) => boolean;
}

function createFretController({ onSelect }: FretControllerOptions): FretControllerApi {
  const buttons = document.querySelectorAll<HTMLButtonElement>('.fret-button');
  const lastButton = buttons[buttons.length - 1];
  if (!lastButton) throw new Error('No fret buttons are available.');
  const maxFret = Number(lastButton.dataset.fret);
  let current = 0;

  function select(number: number): void {
    current = number;
    buttons.forEach(button => {
      const selected = Number(button.dataset.fret) === number;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    onSelect(number);
  }

  function selectFromKeyboard(number: number, focusedButton: HTMLButtonElement | undefined): void {
    select(number);
    if (focusedButton) {
      buttons.forEach(button => {
        if (Number(button.dataset.fret) === number) button.focus();
      });
    }
  }

  function handleKey(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null;
    if (!target) return false;
    const editing = target.isContentEditable || /^(SELECT|TEXTAREA)$/.test(target.tagName) ||
      (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range' &&
        (target as HTMLInputElement).type !== 'radio');
    if (editing || event.ctrlKey || event.metaKey || event.altKey) return false;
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
