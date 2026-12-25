import { NX, NZ } from '../sim/constants';
import { clearCrabs, CRAB_ARRAYS, RESTS, type Crabs } from '../sim/crabs';
import type { CrabsContent } from '../sim/content';

// The crabs in a save: a list of numbers for each, in the order of `CRAB_ARRAYS`. They are checked
// apart from the coast, so that damage to them does not cost it. Without them, as in a save from before
// there were crabs, those that were bought begin again at their burrows.

/** The numbers of each crab. */
export type SavedCrabs = readonly (readonly number[])[];

export const takeCrabs = (crabs: Crabs): SavedCrabs =>
  Array.from({ length: crabs.count }, (_, k) => CRAB_ARRAYS.map((name) => crabs[name][k]!));

/** Ten minutes. Nothing that a crab does takes nearly so long. */
const LONGEST = 36_000;
/** More than any crab can carry. */
const HEAVIEST = 1000;
const HIGHEST = 1000;

const between = (least: number, most: number) => (v: number) => v >= least && v <= most;
const whole = (least: number, most: number) => (v: number) =>
  Number.isInteger(v) && v >= least && v <= most;
/** What makes sense for each number of a crab. A burrow is at -1 when there is none. */
const SOUND: Readonly<Record<(typeof CRAB_ARRAYS)[number], (v: number) => boolean>> = {
  doing: whole(0, RESTS),
  left: whole(0, LONGEST),
  x: between(0, NX),
  y: between(0, HIGHEST),
  z: between(0, NZ),
  load: between(0, HEAVIEST),
  gold: between(0, 1),
  burrowX: whole(-1, NX - 1),
  burrowZ: whole(-1, NZ - 1),
  digX: whole(0, NX - 1),
  digZ: whole(0, NZ - 1),
  chuteX: whole(0, NX - 1),
  chuteZ: whole(0, NZ - 1),
};

/** Whether `value` is a list of crabs that can be played on with. */
export function isSoundCrabs(value: unknown, { most }: CrabsContent): value is SavedCrabs {
  return (
    Array.isArray(value) &&
    value.length <= most &&
    value.every((crab: unknown) => {
      if (!Array.isArray(crab) || crab.length !== CRAB_ARRAYS.length) return false;
      const burrow = CRAB_ARRAYS.indexOf('burrowX');
      // Both places of a burrow, or neither.
      if (crab[burrow] < 0 !== crab[burrow + 1] < 0) return false;
      return CRAB_ARRAYS.every((name, n) => typeof crab[n] === 'number' && SOUND[name](crab[n]));
    })
  );
}

/** Writes the crabs into the arrays `crabs` already has. */
export function applyCrabs(crabs: Crabs, saved: SavedCrabs = []): void {
  clearCrabs(crabs);
  crabs.count = saved.length;
  saved.forEach((crab, k) => CRAB_ARRAYS.forEach((name, n) => (crabs[name][k] = crab[n]!)));
}
