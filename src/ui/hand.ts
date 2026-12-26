import type { ScreenContent } from './content';
import { fill } from './format';

const SVG = 'http://www.w3.org/2000/svg';
/** A boulder, on a grid of 12 by 12. */
const BOULDER = 'M4 1h4v1H4zM2 2h8v2H2zM1 4h10v5H1zM2 9h8v2H2z';

export interface HandActions {
  /** A press on the hand, which may become a drag that takes a boulder from it. */
  press(event: PointerEvent): void;
  /** Pressed with the keyboard, or by a screen reader. */
  put(): void;
}

/** The boulders in the player's hand: a button that is there only while there are any. */
export class Hand {
  private readonly button = document.createElement('button');
  private readonly number = document.createElement('b');
  private readonly text: ScreenContent['text']['boulders'];
  private shown = 0;

  constructor(parent: HTMLElement, text: ScreenContent['text']['boulders'], actions: HandActions) {
    this.text = text;
    const { button, number } = this;
    button.type = 'button';
    button.id = 'hand';
    button.hidden = true;
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', BOULDER);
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
    this.button.setAttribute('aria-label', fill(this.text.hand, count));
  }
}
