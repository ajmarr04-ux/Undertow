import type { KeepsakesLook } from '../render/content';
import { foundIn } from '../sim/keepsakes';
import type { ScreenContent } from './content';
import { fill } from './format';
import { drawKeepsake } from './voxels';

/** CSS pixels of a keepsake in its place, and of the chosen one. */
const PLACE = 56;
const CHOSEN = 72;

const SVG = 'http://www.w3.org/2000/svg';
/** Two boards with things on them. */
const ICON = 'M1 4h10v2H1zM1 10h10v2H1zM2 1h3v3H2zM7 2h2v2H7zM3 8h2v2H3zM7 7h3v3H7z';

const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K, className = '', text = '',
): HTMLElementTagNameMap[K] => {
  const made = document.createElement(tag);
  made.className = className;
  made.textContent = text;
  return made;
};

/**
 * The keepsakes that have been found, in their places, and the line of the chosen one. A sheet or a side panel, as the
 * shop is, and opened from the distance counter. The counter can only be opened once there is something on the shelf.
 * The page is only built while the shelf is open.
 */
export class Shelf {
  private readonly parent: HTMLElement;
  private readonly counter: HTMLElement;
  private readonly text: ScreenContent['text']['shelf'];
  private readonly look: KeepsakesLook;
  /** A full set adds so much to all gold, in percent. */
  private readonly percent: number;
  private readonly opening: () => void;
  private readonly opener = element('button');
  private readonly dot = element('span', 'dot');
  private readonly icon = document.createElementNS(SVG, 'svg');
  private readonly panel = element('section');
  private readonly sets = element('div', 'sets');
  private readonly chosenBox = element('div', 'chosen');
  private readonly name = element('h3');
  private readonly line = element('p');
  /** The number of the one whose line is shown, or -1. */
  private chosen = -1;
  private readonly found: Uint8Array;
  private sea = 0;

  constructor(
    parent: HTMLElement,
    counter: HTMLElement,
    text: ScreenContent['text']['shelf'],
    look: KeepsakesLook,
    bonus: number,
    opening: () => void,
  ) {
    this.parent = parent;
    this.counter = counter;
    this.text = text;
    this.look = look;
    this.percent = Math.round(bonus * 100);
    this.opening = opening;
    this.found = new Uint8Array(look.sets.length * look.sets[0]!.length);

    const { opener, dot, icon, panel } = this;
    opener.type = 'button';
    opener.hidden = true;
    opener.setAttribute('aria-expanded', 'false');
    opener.setAttribute('aria-controls', 'shelf');
    dot.hidden = true;
    opener.append(dot);
    opener.addEventListener('click', () => (this.isOpen ? this.close() : this.open()));
    icon.setAttribute('viewBox', '0 0 12 12');
    icon.setAttribute('aria-hidden', 'true');
    icon.style.display = 'none';
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', ICON);
    icon.append(path);
    // Before the word under the number.
    counter.insertBefore(icon, counter.childNodes[1] ?? null);
    counter.append(opener);

    panel.id = 'shelf';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    const title = element('h2', '', text.title);
    title.id = 'shelf-title';
    panel.setAttribute('aria-labelledby', title.id);
    const close = element('button', 'close', text.close);
    close.type = 'button';
    close.addEventListener('click', () => this.close());
    const head = element('div', 'head');
    head.append(title, close);
    this.chosenBox.setAttribute('aria-live', 'polite');
    const words = element('div');
    words.append(this.name, this.line);
    this.chosenBox.append(words);
    panel.append(head, this.chosenBox, this.sets);
    parent.append(panel);
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.isOpen) this.close();
    });
    this.label();
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  /** Shows what has been found, in a game that is in `sea`, counted from 0. */
  update(found: Uint8Array, sea: number): void {
    let same = sea === this.sea;
    for (let n = 0; same && n < found.length; n++) same = found[n] === this.found[n];
    if (same) return;
    this.sea = sea;
    this.found.set(found);
    const some = found.includes(1);
    this.opener.hidden = !some;
    this.counter.classList.toggle('openable', some);
    this.icon.style.display = some ? '' : 'none';
    this.label();
    if (!some) {
      this.dot.hidden = true;
      this.close(false);
    } else if (this.isOpen) this.build();
  }

  /** Something has just been found. A dot stays until the shelf is opened. */
  arrived(): void {
    if (this.isOpen) return;
    this.dot.hidden = false;
    this.label();
  }

  /** For another game in the same page. */
  reset(): void {
    this.close(false);
    this.dot.hidden = true;
    this.chosen = -1;
    this.label();
  }

  private label(): void {
    const { open, fresh } = this.text;
    const count = this.found.reduce((sum, one) => sum + one, 0);
    const label = fill(open, count);
    this.opener.setAttribute('aria-label', this.dot.hidden ? label : `${label} ${fresh}`);
  }

  private open(): void {
    this.opening();
    this.panel.hidden = false;
    this.parent.dataset.shop = 'shelf';
    this.opener.setAttribute('aria-expanded', 'true');
    this.dot.hidden = true;
    this.label();
    this.build();
    this.sets.scrollTop = 0;
    this.sets.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
  }

  /** Puts the shelf away. With `focus`, the keyboard goes back to the counter. */
  close(focus = true): void {
    if (!this.isOpen) return;
    this.panel.hidden = true;
    // Nothing of the pictures is kept while it is closed.
    this.sets.replaceChildren();
    this.chosenBox.querySelector('canvas')?.remove();
    delete this.parent.dataset.shop;
    this.opener.setAttribute('aria-expanded', 'false');
    if (focus) this.opener.focus();
  }

  private build(): void {
    const { found, text, look, percent } = this;
    const size = look.sets[0]!.length;
    if (this.chosen < 0 || found[this.chosen] !== 1) this.chosen = found.indexOf(1);
    const held = (document.activeElement as HTMLElement | null)?.dataset.keepsake;
    this.sets.replaceChildren(...look.sets.flatMap((set, s) => {
      const count = foundIn(found, s * size, size);
      // The sets of seas that nobody has seen are not there yet.
      if (s > this.sea && count === 0) return [];
      const section = element('section');
      const total = element('p', 'count', count === size
        ? fill(text.full, size, percent)
        : fill(text.count, count, size, size, percent));
      const places = element('ul');
      places.append(...set.map(({ name }, k) => this.place(s * size + k, name)));
      section.append(element('h3', '', text.sets[s]!), total, places);
      return [section];
    }));
    this.show();
    if (held !== undefined) this.sets.querySelector<HTMLButtonElement>(`[data-keepsake="${held}"]`)?.focus();
  }

  private place(n: number, name: string): HTMLLIElement {
    const item = element('li');
    if (this.found[n] !== 1) {
      const gap = element('span', 'gap');
      gap.setAttribute('role', 'img');
      gap.setAttribute('aria-label', this.text.empty);
      item.append(gap);
      return item;
    }
    const button = element('button', 'thing');
    button.type = 'button';
    button.dataset.keepsake = String(n);
    button.setAttribute('aria-label', name);
    const canvas = element('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    drawKeepsake(canvas, this.keepsake(n), this.look.paints, PLACE);
    button.append(canvas);
    button.addEventListener('click', () => {
      this.chosen = n;
      this.show();
    });
    item.append(button);
    return item;
  }

  private keepsake(n: number) {
    const size = this.look.sets[0]!.length;
    return this.look.sets[Math.floor(n / size)]![n % size]!;
  }

  /** Puts the chosen one and its line at the top. */
  private show(): void {
    const keepsake = this.keepsake(this.chosen);
    this.name.textContent = keepsake.name;
    this.line.textContent = keepsake.line;
    let picture = this.chosenBox.querySelector('canvas');
    if (!picture) {
      picture = element('canvas');
      picture.setAttribute('aria-hidden', 'true');
      this.chosenBox.prepend(picture);
    }
    drawKeepsake(picture, keepsake, this.look.paints, CHOSEN);
    for (const button of this.sets.querySelectorAll<HTMLButtonElement>('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.keepsake === String(this.chosen)));
    }
  }
}
