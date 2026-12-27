import type { Offer } from '../sim/shop';
import type { ScreenContent } from './content';
import { fill, formatValue } from './format';

export interface Earned {
  readonly sand: number;
  readonly gold: number;
  readonly pearls: number;
}

const KINDS = ['sand', 'gold', 'pearls'] as const;

/**
 * Says to screen readers which rows have opened and what has come in, at most once in so many
 * steps. It only reads what it is told.
 */
export class Announcer {
  private readonly region = document.createElement('p');
  private readonly text: ScreenContent['text']['shop'];
  private readonly names: ReadonlyMap<string, string>;
  private readonly every: number;
  private wait = 0;
  private readonly known = new Set<string>();
  private readonly opened: string[] = [];
  /** Keepsakes that have been found, and other lines that wait their turn. */
  private readonly finds: string[] = [];
  private readonly lines: string[] = [];
  private earned: Earned = { sand: 0, gold: 0, pearls: 0 };
  private said: Earned = { sand: 0, gold: 0, pearls: 0 };

  constructor(
    parent: HTMLElement,
    text: ScreenContent['text']['shop'],
    names: ReadonlyMap<string, string>,
    every: number,
  ) {
    this.text = text;
    this.names = names;
    this.every = every;
    this.region.id = 'news';
    this.region.className = 'spoken';
    this.region.setAttribute('aria-live', 'polite');
    parent.append(this.region);
  }

  /** For another game in the same page: what it has already is no news. */
  reset(offers: readonly Offer[], earned: Earned): void {
    this.known.clear();
    for (const { id } of offers) this.known.add(id);
    this.opened.length = this.finds.length = this.lines.length = 0;
    this.earned = this.said = earned;
    this.region.textContent = '';
  }

  /** A keepsake of that name has been found. */
  found(name: string): void {
    this.finds.push(name);
  }

  /** Says a line when its turn has come. */
  add(line: string): void {
    this.lines.push(line);
  }

  note(offers: readonly Offer[], earned: Earned): void {
    this.earned = earned;
    for (const { id } of offers) {
      if (this.known.has(id)) continue;
      this.known.add(id);
      this.opened.push(this.names.get(id)!);
    }
  }

  /** One step of the game. */
  step(): void {
    if (this.wait > 0) this.wait--;
    if (this.wait > 0) return;
    const { text, opened, finds, lines: waiting, earned, said } = this;
    const gains = KINDS.flatMap((kind) => {
      const more = Math.floor(earned[kind]) - Math.floor(said[kind]);
      return more > 0 ? [`${formatValue(more)} ${text.currencies[kind]}`] : [];
    });
    if (opened.length === 0 && finds.length === 0 && waiting.length === 0 && gains.length === 0) return;
    const lines = [
      ...(opened.length > 0 ? [fill(text.opened, opened.join(', '))] : []),
      ...(finds.length > 0 ? [fill(text.found, finds.join(', '))] : []),
      ...waiting,
      ...(gains.length > 0 ? [fill(text.gained, gains.join(', '))] : []),
    ];
    this.region.textContent = lines.join(' ');
    opened.length = finds.length = waiting.length = 0;
    this.said = earned;
    this.wait = this.every;
  }
}
