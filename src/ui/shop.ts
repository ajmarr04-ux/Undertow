import type { ShopRow, ShopSystem } from '../sim/content';
import type { Offer } from '../sim/shop';
import type { ScreenContent } from './content';
import { fill, formatPrice, formatValue } from './format';

/** A row of the shop as it is written in the content. */
export interface ShopEntry extends ShopRow {
  readonly id: string;
  readonly name: string;
}

export interface ShopActions {
  /** Asks for one level. The game buys it in its next step. */
  buy(id: string): void;
  /** Makes a system pulse in the bay. */
  pulse(system: string): void;
  /** The shop is about to open. */
  opening(): void;
}

const SVG = 'http://www.w3.org/2000/svg';

const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] => {
  const made = document.createElement(tag);
  made.className = className;
  made.textContent = text;
  return made;
};

function button(className: string, label?: string): HTMLButtonElement {
  const made = element('button', className);
  made.type = 'button';
  if (label !== undefined) made.setAttribute('aria-label', label);
  return made;
}

function icon(path: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(SVG, 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}

/** Changes text only when it differs, so that nothing is read out or laid out again. */
function write(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

interface Row {
  readonly entry: ShopEntry;
  readonly item: HTMLLIElement;
  readonly level: HTMLElement;
  readonly value: HTMLElement;
  readonly spoken: HTMLElement;
  readonly buy: HTMLButtonElement;
}

/**
 * The system buttons at the bottom, and the shop they open: a sheet or a side panel. While it is
 * open `parent` has `data-shop`, and the style makes room for it, so that it never lies over the bay.
 */
export class Shop {
  private readonly parent: HTMLElement;
  private readonly text: ScreenContent['text']['shop'];
  private readonly actions: ShopActions;
  private readonly bar = element('nav');
  private readonly panel = element('section');
  private readonly title = element('h2');
  private readonly list = element('ul');
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly names = new Map<string, string>();
  private readonly rows: readonly Row[];
  private offers: readonly Offer[] = [];
  /** The system whose rows are shown, or null while the shop is closed. */
  private shown: string | null = null;

  constructor(
    parent: HTMLElement,
    text: ScreenContent['text']['shop'],
    systems: readonly ShopSystem[],
    entries: readonly ShopEntry[],
    actions: ShopActions,
  ) {
    this.parent = parent;
    this.text = text;
    this.actions = actions;
    const { bar, panel, title, list } = this;
    bar.id = 'systems';
    bar.setAttribute('aria-label', text.systems);
    for (const system of systems) {
      this.names.set(system.id, system.name);
      const open = button('system', system.name);
      open.title = system.name;
      open.dataset.system = system.id;
      open.hidden = true;
      open.setAttribute('aria-expanded', 'false');
      open.setAttribute('aria-controls', 'shop');
      const dot = element('span', 'dot');
      dot.hidden = true;
      open.append(icon(system.icon), dot);
      open.addEventListener('click', () => {
        if (this.shown === system.id) this.close();
        else this.open(system.id);
      });
      this.buttons.set(system.id, open);
      bar.append(open);
    }

    panel.id = 'shop';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    title.id = 'shop-title';
    panel.setAttribute('aria-labelledby', title.id);
    const close = button('close');
    close.textContent = text.close;
    close.addEventListener('click', () => this.close());
    const head = element('div', 'head');
    head.append(title, close);
    this.rows = entries.map((entry) => this.row(entry, systems));
    list.append(...this.rows.map(({ item }) => item));
    panel.append(head, list);
    parent.append(bar, panel);
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.shown !== null) this.close();
    });
  }

  private row(entry: ShopEntry, systems: readonly ShopSystem[]): Row {
    const item = element('li');
    item.dataset.id = entry.id;
    item.hidden = true;
    const level = element('span', 'level');
    const value = element('p', 'value');
    value.setAttribute('aria-hidden', 'true');
    const spoken = element('p', 'spoken');
    const buy = button('buy');
    buy.addEventListener('click', () => {
      // Not `disabled`, which would take the keyboard away from a button that was just pressed.
      if (buy.getAttribute('aria-disabled') !== 'true') this.actions.buy(entry.id);
    });
    const touches = element('div', 'touches');
    for (const id of entry.touches) {
      const system = systems.find((each) => each.id === id)!;
      const touch = button('touch', fill(this.text.touches, system.name));
      touch.title = system.name;
      touch.dataset.system = id;
      touch.append(icon(system.icon));
      touch.addEventListener('click', () => this.actions.pulse(id));
      touches.append(touch);
    }
    const head = element('div', 'name');
    head.append(element('h3', '', entry.name), level);
    const foot = element('div', 'foot');
    foot.append(touches, buy);
    item.append(head, element('p', 'line', entry.line), value, spoken, foot);
    return { entry, item, level, value, spoken, buy };
  }

  get isOpen(): boolean {
    return this.shown !== null;
  }

  /** Shows what is open and what can be bought now. */
  update(offers: readonly Offer[]): void {
    this.offers = offers;
    for (const [system, open] of this.buttons) {
      const mine = offers.filter((offer) => offer.system === system);
      open.hidden = mine.length === 0;
      const affordable = mine.some((offer) => offer.affordable);
      open.querySelector<HTMLElement>('.dot')!.hidden = !affordable;
      const name = this.names.get(system)!;
      const label = affordable ? `${name}, ${this.text.affordable}` : name;
      if (open.getAttribute('aria-label') !== label) open.setAttribute('aria-label', label);
    }
    // Another game in the same page may not have what was open.
    if (this.shown !== null && this.buttons.get(this.shown)!.hidden) this.close(false);
    for (const row of this.rows) this.draw(row);
  }

  private draw({ entry, item, level, value, spoken, buy }: Row): void {
    const offer = this.offers.find(({ id }) => id === entry.id);
    item.hidden = !offer || entry.system !== this.shown;
    if (!offer) return;
    const { text } = this;
    const { price, affordable, now, next, currency } = offer;
    const written = (number: number): string => fill(entry.value, formatValue(number));
    write(level, fill(text.level, offer.level, offer.max));
    write(
      value,
      `${entry.label} ${written(now)}${next === null ? '' : ` → ${written(next)}`}`,
    );
    write(
      spoken,
      next === null
        ? fill(text.value, entry.label, written(now))
        : fill(text.next, entry.label, written(now), written(next)),
    );
    const cost =
      price === null ? null : `${formatPrice(price)} ${text.currencies[currency]}`;
    write(buy, cost ?? text.full);
    const label = cost === null ? `${entry.name}: ${text.full}` : fill(text.buy, entry.name, cost);
    if (buy.getAttribute('aria-label') !== label) buy.setAttribute('aria-label', label);
    buy.setAttribute('aria-disabled', String(!affordable));
  }

  private open(system: string): void {
    this.actions.opening();
    this.shown = system;
    this.title.textContent = this.names.get(system)!;
    this.panel.hidden = false;
    this.parent.dataset.shop = system;
    for (const [id, open] of this.buttons) open.setAttribute('aria-expanded', String(id === system));
    for (const row of this.rows) this.draw(row);
    this.list.scrollTop = 0;
    this.list.querySelector<HTMLButtonElement>('li:not([hidden]) .buy')?.focus();
  }

  /** Puts the shop away. With `focus`, the keyboard goes back to the button that opened it. */
  close(focus = true): void {
    const system = this.shown;
    if (system === null) return;
    this.shown = null;
    this.panel.hidden = true;
    delete this.parent.dataset.shop;
    const opener = this.buttons.get(system)!;
    opener.setAttribute('aria-expanded', 'false');
    if (focus) opener.focus();
  }
}
