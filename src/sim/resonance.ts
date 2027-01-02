import { G, NX, NZ, SEA, TICKS_PER_SECOND, Z0 } from './constants';
import type { ResonanceContent } from './content';
import type { World } from './state';

// Ported from the prototype. Resonance reads the water, never the moon or the player's hand, so
// nothing here may take a moon or an input. All it is told is the column to measure the slosh time at, and
// whether the Tide memory holds the streak, and how much of the water is not the player's doing, see `Foreign`. A test
// compares the port with the prototype bit by bit.

export interface Resonance {
  /** How many levels of the upgrade the player has. At 0 there is no streak. */
  level: number;
  /** Steps in the streak. */
  steps: number;
  /** The bay's slosh time `T`, in ticks: the way from the deep to the cliff and back. */
  slosh: number;
  /** Tick of the last strong crest that counted. */
  lastCrest: number;
  /** The highest the crest that is now at the coast has been. */
  peak: number;
  /** A strong crest is at the coast and has not dropped yet. */
  cresting: boolean;
}

/**
 * Puts into `out[0]` how high water stands at column `x`, halfway between the rows `from` and `to`, that the player has
 * not raised. It is not listened to. All in whole numbers and with no result, so that a step allocates none.
 */
export type Foreign = (x: number, from: number, to: number, out: Float64Array) => void;

const left = new Float64Array(1);

/** What the streak did in one step. */
export type Beat = 'hit' | 'miss' | 'fade';

export const createResonance = (): Resonance => ({
  level: 0, steps: 0, slosh: 0, lastCrest: 0, peak: 0, cresting: false,
});

export function resetResonance(resonance: Resonance, content: ResonanceContent): void {
  resonance.level = 0;
  resonance.steps = 0;
  resonance.slosh = content.slosh.start;
  // Long enough ago that the first crest is never in time.
  resonance.lastCrest = -999;
  resonance.peak = 0;
  resonance.cresting = false;
}

/** What a streak multiplies by. */
export const multiplierOf = ({ steps }: Resonance, { streak }: ResonanceContent): number =>
  1 + steps * streak.perStep;

/** Moves `slosh` toward twice the time a wave needs from the deep to the cliff at `column`. */
function measureSlosh(
  resonance: Resonance,
  { bed, boulder, coral, post }: World,
  column: number,
  slosh: ResonanceContent['slosh'],
): void {
  let seconds = 0;
  for (let z = 0; z < NZ; z++) {
    const i = z * NX + column;
    // The time belongs to the shape of the bay, and not to a boulder, a reef or a jetty in the way.
    const depth = SEA - (bed[i]! - boulder[i]! - coral[i]! - post[i]!);
    if (depth < slosh.minDepth) break;
    seconds += 1 / Math.sqrt(G * depth);
  }
  if (seconds <= slosh.minSeconds) return;
  const ticks = Math.min(slosh.maxTicks, seconds * 2 * TICKS_PER_SECOND);
  resonance.slosh += (ticks - resonance.slosh) * slosh.ease;
}

/**
 * How high the water stands above `SEA` in front of the shore, at the highest place on the coast. What is
 * `foreign` of it is left out.
 */
function waterAtCoast(
  { rock, bed, water, boulder, coral, post }: World, crest: ResonanceContent['crest'], foreign: Foreign | null,
): number {
  const shore = SEA - crest.shoreBelow;
  let highest = 0;
  for (let x = crest.everyColumns; x < NX - crest.everyColumns; x += crest.everyColumns) {
    let z = Z0 - crest.searchFrom;
    // A boulder is not the shore, and nor is a reef or a jetty.
    for (; z < NZ - 1; z++) {
      const i = z * NX + x;
      if (Math.max(rock[i]!, bed[i]!) - boulder[i]! - coral[i]! - post[i]! >= shore) break;
    }
    let mean = 0;
    for (let k = 1; k <= crest.rows; k++) {
      const i = (z - k) * NX + x;
      mean += (bed[i]! + water[i]! - SEA) / crest.rows;
    }
    if (foreign !== null && mean > highest) {
      foreign(x, z - crest.rows, z - 1, left);
      mean -= left[0]!;
    }
    highest = Math.max(highest, mean);
  }
  return highest;
}

/** Whether a strong crest at the coast has just dropped, which is when it counts. */
function crestEnds(
  resonance: Resonance,
  world: World,
  crest: ResonanceContent['crest'],
  foreign: Foreign | null,
): boolean {
  const height = waterAtCoast(world, crest, foreign);
  if (height > crest.height && height > resonance.peak) {
    resonance.peak = height;
    resonance.cresting = true;
  }
  if (resonance.cresting && height < resonance.peak * crest.endsBelow) {
    resonance.cresting = false;
    resonance.peak = 0;
    return true;
  }
  if (!resonance.cresting) resonance.peak *= crest.fade;
  return false;
}

/**
 * Listens to the water of one step: a strong crest in time with the slosh adds to the streak, one
 * out of time takes from it, and it fades when none come. `column` is only where `T` is measured.
 * Without the upgrade there is no streak, so nothing is returned, but crests are still followed.
 *
 * With `held` the streak stays as it is: crests neither add to it nor take from it, and it does not fade. One in
 * time is still returned, as it can be seen.
 *
 * While the bay `echoes` from a spring tide, a crest that comes too early is a part of that, and counts for nothing.
 */
export function stepResonance(
  resonance: Resonance,
  world: World,
  column: number,
  tick: number,
  { slosh, crest, beat, streak }: ResonanceContent,
  held = false,
  echoes = false,
  foreign: Foreign | null = null,
): Beat | null {
  if (tick % slosh.everyTicks === 1) measureSlosh(resonance, world, column, slosh);
  const hasStreak = resonance.level > 0;
  if (crestEnds(resonance, world, crest, foreign)) {
    const gap = (tick - resonance.lastCrest) / resonance.slosh;
    if (gap > (echoes ? beat.from : beat.ignoreUnder)) {
      const inTime = gap > beat.from && gap < beat.to;
      // The next crest is then still measured from the last one on the beat.
      if (hasStreak && beat.halfTime && !inTime && gap < beat.to / 2) return null;
      resonance.lastCrest = tick;
      if (held) return hasStreak && inTime ? 'hit' : null;
      if (hasStreak && inTime) {
        resonance.steps = Math.min(streak.stepsPerLevel * resonance.level, resonance.steps + 1);
        return 'hit';
      }
      resonance.steps = Math.max(0, resonance.steps - 1);
      return hasStreak ? 'miss' : null;
    }
  }
  if (
    !held &&
    resonance.steps > 0 &&
    tick - resonance.lastCrest > resonance.slosh * streak.holds &&
    tick % Math.round(resonance.slosh * streak.fadesEvery) === 0
  ) {
    resonance.steps--;
    return 'fade';
  }
  return null;
}
