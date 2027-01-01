import { NX, TICKS_PER_SECOND, WATER_END } from './constants';
import type { Content } from './content';
import type { GameState } from './state';
import { SLIDES } from './wall';

// The steady swell of the second sea. In every step the open sea pushes the deep water along the coast, and what comes of
// that is water like all other: its crests run from the left to the right, go around what stands there, and drag at the
// bar. Nothing else in the game knows that there is a swell.
//
// Its crests are shorter and slower than free waves are in water so deep. Such waves cannot leave the place where they
// are pushed: they get lower toward the coast and have all but died at the cliff. So the swell is out at sea, where one
// sees it pass, and the cliff hears the moon.
//
// It follows from the number of the step, so no save holds it.

// A copy, for speed. See water.ts.
const WIDTH = NX;

/** Worked out from the state in each step, so it is not part of it. */
export interface Swell {
  any: boolean;
  /** What it adds to the speed across the left edge of each column in a second. */
  readonly along: Float64Array;
  /** The share of that in each row. Behind a row with none there is none either. */
  readonly share: Float64Array;
}

export const createSwell = (): Swell => ({ any: false, along: new Float64Array(WIDTH), share: new Float64Array(WATER_END) });

/** Works out the push of the swell in this step. */
export function aimSwell({ tick, offset, crossing }: GameState, { swell: numbers, way }: Content, swell: Swell): void {
  swell.any = numbers !== null;
  if (numbers === null) return;
  const { push, period, length, rows } = numbers;
  for (let z = 0; z < WATER_END; z++) swell.share[z] = Math.max(0, Math.min(1, (rows.none - z) / (rows.none - rows.all)));
  // It comes up with the coast of its sea.
  const comes = crossing.stage === SLIDES ? Math.max(0, 1 + offset / way!.slide.rows) : 1;
  const turn = tick / (period * TICKS_PER_SECOND);
  for (let x = 0; x < WIDTH; x++) {
    swell.along[x] = comes * push * Math.sin(2 * Math.PI * (turn - x / length));
  }
}
