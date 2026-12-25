import { averageFace } from '../sim/coast';
import { ROWS_PER_METRE, Z0 } from '../sim/constants';
import type { SimEvent } from '../sim/sim';
import type { GameState } from '../sim/state';
import type { ScreenContent } from './content';
import { formatBalance } from './format';

/** Metres carved: how far the average cliff face is behind where the coast began. */
export const metresCarved = (state: GameState): number =>
  Math.max(0, Math.floor((state.offset + averageFace(state.world) - Z0) / ROWS_PER_METRE));

/** ×1.25, but ×2.0 and not ×2.00. */
export const formatMultiplier = (multiplier: number): string =>
  `×${multiplier.toFixed(2).replace(/0$/, '')}`;

/** A number with its name under it. */
class Counter {
  private readonly box = document.createElement('div');
  private readonly number = document.createElement('b');
  private shown = -1;

  constructor(parent: HTMLElement, id: string, name: string) {
    this.box.id = id;
    this.box.append(this.number, name);
    parent.append(this.box);
  }

  set hidden(hidden: boolean) {
    if (this.box.hidden !== hidden) this.box.hidden = hidden;
  }

  set(value: number, unit = ''): void {
    if (value === this.shown) return;
    this.shown = value;
    this.number.textContent = formatBalance(value) + unit;
  }
}

/** Sand, gold, distance, the multiplier and one line of help. */
export class Hud {
  private readonly content: ScreenContent;
  private readonly sand: Counter;
  private readonly gold: Counter;
  private readonly distance: Counter;
  private readonly multiplier = document.createElement('output');
  private readonly hint = document.createElement('p');
  private shownMultiplier = 1;
  /** How much the multiplier was grown by when it was last drawn. */
  private grown = 0;
  private slabFell = false;
  /** Steps for which a line that was said stays, in place of the hints. */
  private held = 0;

  constructor(parent: HTMLElement, content: ScreenContent) {
    this.content = content;
    const { text } = content;
    const header = document.createElement('header');
    this.sand = new Counter(header, 'sand', text.sand);
    this.gold = new Counter(header, 'gold', text.gold);
    this.distance = new Counter(header, 'distance', text.carved);
    this.multiplier.id = 'multiplier';
    this.multiplier.setAttribute('aria-label', text.multiplier);
    this.hint.id = 'hint';
    this.hint.setAttribute('aria-live', 'polite');
    parent.append(header, this.multiplier, this.hint);
  }

  /** Says one thing, for good. */
  say(line: string): void {
    this.hint.textContent = line;
    this.hint.classList.remove('gone');
  }

  /** Says one thing and keeps it there for so many steps of the game. */
  hold(line: string, steps: number): void {
    this.held = steps;
    this.say(line);
  }

  /** For another game in the same page. `played` is whether it is past the first hints. */
  reset(played: boolean): void {
    this.slabFell = played;
    this.held = 0;
    this.hint.classList.add('gone');
  }

  /**
   * Follows one step of the game. `played` is whether the player has touched the moon: a slab that
   * the free moon brings down teaches nothing.
   */
  step(events: readonly SimEvent[], played: boolean): void {
    if (this.held > 0) this.held--;
    if (!played) return;
    for (const event of events) {
      if (event.type !== 'slab') continue;
      if (event.columns > this.content.hud.backHint.minColumns) this.slabFell = true;
    }
  }

  /** `grow` is how much larger the multiplier is drawn, from 0. */
  draw(state: GameState, grow: number): void {
    if (state.multiplier !== this.shownMultiplier) {
      this.shownMultiplier = state.multiplier;
      this.multiplier.textContent =
        state.multiplier > 1 ? formatMultiplier(state.multiplier) : '';
    }
    const grown = state.multiplier > 1 ? Math.round(grow * 100) / 100 : 0;
    if (grown !== this.grown) {
      this.grown = grown;
      this.multiplier.style.transform = grown > 0 ? `scale(${1 + grown})` : '';
    }
  }

  /** The slow part, which needs to be right only a few times a second. */
  count(state: GameState, earned: { readonly sand: number; readonly gold: number }): void {
    const { hud, text } = this.content;
    const sand = Math.floor(state.sand);
    // Hidden until first earned, and not again when it is all spent.
    this.sand.hidden = Math.floor(earned.sand) === 0;
    this.gold.hidden = Math.floor(earned.gold) === 0;
    this.sand.set(sand);
    this.gold.set(Math.floor(state.gold));
    this.distance.set(metresCarved(state), ' m');
    if (this.held > 0) return;
    if (!this.slabFell) this.showHint(text.hints.drag);
    else if (earned.sand < hud.backHint.untilSand) this.showHint(text.hints.back);
    else this.hint.classList.add('gone');
  }

  private showHint(line: string): void {
    if (this.hint.textContent !== line) this.say(line);
  }
}
