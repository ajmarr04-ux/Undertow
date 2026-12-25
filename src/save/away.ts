import { NO_RATES, type Rate, type Rates } from '../sim/idle';
import { isObject } from './progress';

// What a save keeps for the time away. It is apart from the progress, and a save code holds none of
// it, so that a code never pays for time.

export interface Away extends Rates {
  /** The time the game was last running, in ms as `Date.now` gives it, or null when unknown. */
  readonly at: number | null;
  /** Whether the moon has ever been touched. */
  readonly touched: boolean;
}

const isTime = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

const isRate = (v: unknown): v is Rate =>
  isObject(v) &&
  [v.sand, v.gold].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0);

/** What of `value` makes sense. The rest is as if it had never been there. */
export function readAway(value: unknown): Away {
  const { at, idle, best, touched } = isObject(value) ? value : {};
  return {
    at: isTime(at) ? at : null,
    idle: isRate(idle) ? { sand: idle.sand, gold: idle.gold } : null,
    best: isRate(best) ? { sand: best.sand, gold: best.gold } : NO_RATES.best,
    touched: touched !== false,
  };
}

/** Whether all of it can be written and read again. */
export const isSoundAway = ({ at, idle, best }: Away): boolean =>
  (at === null || isTime(at)) && (idle === null || isRate(idle)) && isRate(best);

/** Seconds from `at` to `now`. 0 when a time is unknown, or the clock has gone back. */
export const secondsSince = (at: number | null, now: number): number =>
  at !== null && isTime(now) && now > at ? (now - at) / 1000 : 0;

/**
 * The time to keep when the game runs at `now`. It does not go back with the clock, so that the same
 * hours are not paid twice. It is never more than `ahead` ms in front of the clock, so that a clock
 * that was once far ahead does not stop the earnings for long.
 */
export function markTime(at: number | null, now: number, ahead: number): number | null {
  if (!isTime(now)) return at;
  return at === null ? now : Math.max(now, Math.min(at, now + ahead));
}
