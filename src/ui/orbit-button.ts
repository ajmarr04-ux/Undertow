const SVG = 'http://www.w3.org/2000/svg';
/** A small stone with four corners in a circle, on a grid of 12 by 12. */
const ICON =
  'M4 0h4v1H4zM2 1h2v1H2zM8 1h2v1H8zM1 2h1v2H1zM10 2h1v2h-1zM0 4h1v4H0zM11 4h1v4h-1zM1 8h1v2H1zM10 8h1v2h-1zM2 10h2v1H2zM8 10h2v1H8zM4 11h4v1H4zM5 3h2v1H5zM4 4h4v1H4zM3 5h6v2H3zM4 7h4v1H4zM5 8h2v1H5z';

/** The button that lets the player take hold of the circle of the second moon, and let go of it. Only there with her. */
export class OrbitButton {
  private readonly button = document.createElement('button');

  constructor(parent: HTMLElement, name: string, toggle: () => void) {
    const { button } = this;
    button.type = 'button';
    button.id = 'orbit';
    button.className = 'hand';
    button.hidden = true;
    button.setAttribute('aria-label', name);
    button.setAttribute('aria-pressed', 'false');
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', ICON);
    svg.append(path);
    button.append(svg);
    button.addEventListener('click', toggle);
    // As with what is in the hand, the bay keeps the keyboard.
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('contextmenu', (event) => event.preventDefault());
    parent.append(button);
  }

  show(there: boolean): void {
    if (there !== this.button.hidden) return;
    if (!there && document.activeElement === this.button) document.querySelector('canvas')?.focus();
    this.button.hidden = !there;
  }

  press(on: boolean): void {
    this.button.setAttribute('aria-pressed', String(on));
  }
}
