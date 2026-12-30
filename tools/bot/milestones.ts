import type { GameResult, Moment, Purchase } from './game';

// The times of spec 7.1, and how a game is held against them.

export interface Milestone {
  readonly name: string;
  /** Seconds from the first touch, from the earliest to the latest. Most are one time. */
  readonly target: readonly [number, number];
  /** What the bot sees when a game gets there, or null when nothing in the game can. */
  readonly moment: Moment | null;
}

const minutes = (n: number): readonly [number, number] => [n * 60, n * 60];

export const MILESTONES: readonly Milestone[] = [
  { name: 'First slab falls', target: [5, 12], moment: 'slab' },
  { name: 'First purchase', target: [45, 45], moment: 'purchase' },
  { name: 'Resonance 1', target: minutes(2), moment: 'resonance' },
  { name: 'First crab', target: minutes(8), moment: 'crab' },
  // When the first of its buildings begins to fall.
  { name: 'First hamlet falls', target: minutes(15), moment: 'hamlet' },
  { name: 'Flint chalk', target: minutes(25), moment: 'flint' },
  { name: 'First boulder', target: minutes(25), moment: 'boulder' },
  { name: 'Tide memory', target: minutes(40), moment: 'memory' },
  { name: 'Packed clay', target: minutes(70), moment: 'clay' },
  { name: 'First reef', target: minutes(70), moment: 'reef' },
  { name: 'First pearl', target: minutes(70), moment: 'pearl' },
  { name: 'Ironstone', target: minutes(105), moment: 'ironstone' },
  // When it begins to fall. The next coast is there about 25 s later.
  { name: 'First wall falls', target: minutes(150), moment: 'wall' },
];

/** The times must be kept to within this share. */
const LEEWAY = 0.25;
/** The milestones up to here are judged. */
export const JUDGED_UNTIL = 30 * 60;

export const isJudged = ({ moment, target }: Milestone): boolean =>
  moment !== null && target[1] <= JUDGED_UNTIL;

export const isInTime = ({ target: [from, to] }: Milestone, at: number): boolean =>
  at >= from * (1 - LEEWAY) && at <= to * (1 + LEEWAY);

/** Seconds at which a game got to a milestone, or Infinity. */
export const timeOf = ({ moments }: GameResult, { moment }: Milestone): number =>
  (moment === null ? undefined : moments[moment]) ?? Infinity;

/** The one in the middle, or the average of the two there. */
export function middleOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length / 2;
  return (sorted[Math.ceil(half) - 1]! + sorted[Math.floor(half)]!) / 2;
}

/** A time in which nothing was bought. */
export interface Gap {
  readonly from: number;
  readonly to: number;
}

/** The gaps between purchases, the wait for the first one and the time after the last one included. */
export function gapsOf(purchases: readonly Purchase[], seconds: number): Gap[] {
  const times = [0, ...purchases.map(({ at }) => at), seconds];
  return times.slice(1).map((to, k) => ({ from: times[k]!, to }));
}
