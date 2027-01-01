import type { Kind } from './carry';
import { fill } from './format';

const SVG = 'http://www.w3.org/2000/svg';
/** What is in a hand, on a grid of 12 by 12. */
const ICONS = {
  boulder: 'M4 1h4v1H4zM2 2h8v2H2zM1 4h10v5H1zM2 9h8v2H2z',
  // Three branches with a wide foot.
  seed: 'M1 1h2v2H1zM9 1h2v2H9zM5 0h2v2H5zM1 3h10v5H1zM2 8h8v2H2zM0 10h12v2H0z',
  // Blades that bend with the water, close enough together that the number can be read on them.
  kelp: 'M3 0h2v3H3zM7 1h2v2H7zM2 3h9v4H2zM1 7h9v2H1zM2 9h2v3H2zM5 9h2v3H5zM8 9h2v3H8z',
  ball: 'M4 0h4v1H4zM2 1h8v1H2zM1 2h10v2H1zM0 4h12v4H0zM1 8h10v2H1zM2 10h8v1H2zM4 11h4v1H4z',
} as const;
const IDS = { boulder: 'hand', seed: 'seeds', ball: 'ball', kelp: 'kelp' } as const;

export interface HandActions {
  /** A press on the hand, which may become a drag that takes something from it. */
  press(event: PointerEvent): void;
  /** Pressed with the keyboard, or by a screen reader. */
  put(): void;
}

/** The boulders, the reef seeds, the kelp or the iron ball in the player's hand: a button that is there only while there are any. */
export class Hand {
  private readonly button = document.createElement('button');
  private readonly number = document.createElement('b');
  /** Its name for screen readers, with `{}` for how many. */
  private readonly name: string;
  private shown = 0;

  constructor(parent: HTMLElement, kind: Kind, name: string, actions: HandActions) {
    this.name = name;
    const { button, number } = this;
    button.type = 'button';
    button.id = IDS[kind];
    button.className = 'hand';
    button.hidden = true;
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', ICONS[kind]);
    svg.append(path);
    button.append(svg, number);
    button.addEventListener('pointerdown', (event) => actions.press(event));
    // The keyboard and screen readers click without a press.
    button.addEventListener('click', (event) => {
      if (event.detail === 0) actions.put();
    });
    // The bay keeps the keyboard, so the arrow keys go on moving the moon.
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('contextmenu', (event) => event.preventDefault());
    parent.append(button);
  }

  /** `count` is how many are in the hand and not being carried. */
  show(count: number): void {
    if (count === this.shown) return;
    this.shown = count;
    // A keyboard on a button that goes away would be nowhere.
    if (count === 0 && document.activeElement === this.button) document.querySelector('canvas')?.focus();
    this.button.hidden = count === 0;
    this.number.textContent = String(count);
    this.button.setAttribute('aria-label', fill(this.name, count));
  }
}
