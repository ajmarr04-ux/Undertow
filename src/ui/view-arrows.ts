import type { ScreenContent } from './content';

/** To the view on the left (-1) or on the right (1). */
export type Side = -1 | 1;

const KEYS: Readonly<Record<string, Side>> = { q: -1, e: 1 };
const SVG = 'http://www.w3.org/2000/svg';

/** Steps of two on a grid of 12 by 12, to look like the letters. */
const ARROW = 'M7 1h2v2H7zM5 3h2v2H5zM3 5h2v2H3zM5 7h2v2H5zM7 9h2v2H7z';

/** The arrows at the edges of the screen, and `Q` and `E`. */
export class ViewArrows {
  private readonly buttons: Readonly<Record<Side, HTMLButtonElement>>;
  private readonly turn: (side: Side) => void;

  constructor(
    parent: HTMLElement,
    text: ScreenContent['text']['views'],
    turn: (side: Side) => void,
  ) {
    this.turn = turn;
    this.buttons = { [-1]: this.create('left', text.left, -1), 1: this.create('right', text.right, 1) };
    parent.append(this.buttons[-1], this.buttons[1]);
    window.addEventListener('keydown', (event) => {
      const side = KEYS[event.key.toLowerCase()];
      // With another key they belong to the browser, as in Ctrl+E.
      if (!side || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      this.turn(side);
    });
  }

  /** Dims the arrow that leads nowhere. */
  show(canTurn: (side: Side) => boolean): void {
    for (const side of [-1, 1] as const) {
      // Not `disabled`, which would take the keyboard away from a button that was just pressed.
      this.buttons[side].setAttribute('aria-disabled', String(!canTurn(side)));
    }
  }

  private create(name: string, label: string, side: Side): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `turn ${name}`;
    button.setAttribute('aria-label', label);
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', ARROW);
    svg.append(path);
    button.append(svg);
    // On the press, because browsers send no click for a second finger while the first drags.
    button.addEventListener('pointerdown', (event) => {
      if (event.button === 0) this.turn(side);
    });
    // The keyboard and screen readers click without a press.
    button.addEventListener('click', (event) => {
      if (event.detail === 0) this.turn(side);
    });
    // The bay keeps the keyboard, so the arrow keys go on moving the moon.
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('contextmenu', (event) => event.preventDefault());
    return button;
  }
}
