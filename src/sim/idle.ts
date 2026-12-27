import { TICKS_PER_SECOND } from './constants';
import type { MoonContent } from './content';

// What the sea brings in while nobody is there. Spec 11.3: idle rate × time away × a share, for at
// most so many hours. Only sand and gold are earned, and nothing of the coast is touched.

export interface IdleContent {
  /** Share of the idle rate that time away pays. */
  readonly share: number;
  /** Most hours away that are paid for. */
  readonly hours: number;
  /** With no idle rate, this share of the best active rate stands in for it. */
  readonly ofBest: number;
  /** A shorter time away pays nothing, so that a reload is not a time away. */
  readonly leastSeconds: number;
  /** As far in front of the clock as the time of a save may be. See `markTime` in save/away.ts. */
  readonly aheadHours: number;
  /** The idle rate is the average over this much of the last time without touch. */
  readonly windowSeconds: number;
  readonly bucketSeconds: number;
  /** Less time than this without touch is none, as it says nothing yet. */
  readonly leastIdleSeconds: number;
  /** The best active rate is the best of the stretches of play this long. */
  readonly activeSeconds: number;
}

/** Sand and gold, earned or per second. Never negative, and always a number. */
export interface Rate {
  readonly sand: number;
  readonly gold: number;
}

export interface Rates {
  /** Null when there has been no time without touch to measure. */
  readonly idle: Rate | null;
  readonly best: Rate;
}

export const NO_RATES: Rates = { idle: null, best: { sand: 0, gold: 0 } };

const amount = (v: number): number => (Number.isFinite(v) && v > 0 ? v : 0);

/** Sand, gold and steps. */
const PARTS = 3;

/**
 * Measures what a game earns, step by step: alone, while the free moon has taken over, and at its
 * best under the player's hand. Sand on its way to the deep counts when it arrives.
 */
export class IdleMeter {
  private readonly content: IdleContent;
  private readonly drift: MoonContent['drift'];
  /** A ring of the last stretches without touch. The one at `head` is still filling. */
  private readonly window: Float64Array;
  private head = 0;
  private readonly active = new Float64Array(PARTS);
  private stored: Rate | null;
  private best: Rate;

  constructor(content: IdleContent, drift: MoonContent['drift'], saved: Rates = NO_RATES) {
    this.content = content;
    this.drift = drift;
    const buckets = Math.ceil(content.windowSeconds / content.bucketSeconds);
    this.window = new Float64Array(buckets * PARTS);
    this.stored = saved.idle;
    this.best = saved.best;
  }

  /** Follows one step: what it earned, and for how many seconds the moon has not been touched. */
  add(sand: number, gold: number, idle: number): void {
    const { window, active, content, drift } = this;
    if (idle > drift.work.after) {
      const at = this.head * PARTS;
      window[at]! += amount(sand);
      window[at + 1]! += amount(gold);
      window[at + 2]!++;
      if (window[at + 2]! < content.bucketSeconds * TICKS_PER_SECOND) return;
      this.head = (this.head + 1) % (window.length / PARTS);
      window.fill(0, this.head * PARTS, (this.head + 1) * PARTS);
    } else if (idle <= drift.after) {
      active[0]! += amount(sand);
      active[1]! += amount(gold);
      active[2]!++;
      if (active[2]! < content.activeSeconds * TICKS_PER_SECOND) return;
      const seconds = active[2]! / TICKS_PER_SECOND;
      this.best = {
        sand: Math.max(this.best.sand, active[0]! / seconds),
        gold: Math.max(this.best.gold, active[1]! / seconds),
      };
      active.fill(0);
    }
  }

  rates(): Rates {
    const { window, content } = this;
    let sand = 0;
    let gold = 0;
    let steps = 0;
    for (let at = 0; at < window.length; at += PARTS) {
      sand += window[at]!;
      gold += window[at + 1]!;
      steps += window[at + 2]!;
    }
    const seconds = steps / TICKS_PER_SECOND;
    const measured = seconds >= content.leastIdleSeconds;
    const idle = measured ? { sand: sand / seconds, gold: gold / seconds } : this.stored;
    return { idle, best: this.best };
  }
}

/** `content` with the hours that upgrades add to the most that is paid for. */
export const withHours = (content: IdleContent, more: number): IdleContent =>
  ({ ...content, hours: content.hours + more });

/** What `seconds` away bring in. Nothing for a short time, or for one that makes no sense. */
export function awayEarnings({ idle, best }: Rates, seconds: number, content: IdleContent): Rate {
  if (!(seconds >= content.leastSeconds)) return { sand: 0, gold: 0 };
  const paid = Math.min(seconds, content.hours * 3600) * content.share;
  const pay = (kind: keyof Rate): number =>
    amount((idle ? idle[kind] : best[kind] * content.ofBest) * paid);
  return { sand: pay('sand'), gold: pay('gold') };
}
