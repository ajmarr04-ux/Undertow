import type { Content } from './content';
import { latticeHash, mixSeed } from './noise';
import type { GameState } from './state';

// Keepsakes: what a town leaves behind when the last of it has fallen. Each sea has a set of them, and they are numbered
// through the sets, those of the first sea from 0. Which are left follows from the seed, the hamlet and what has been
// found, so that it is the same after a reload. A full set gives gold: see tuning.ts. They are the player's and not the
// coast's. See docs/decisions.md, 4.6.

/** `state.keepsakes` has a 1 for each one that has been found. */
export const createKeepsakes = ({ keepsakes }: Content): Uint8Array => new Uint8Array(keepsakes.total);

/** How many of the set that begins at `first` have been found. */
export function foundIn(found: Uint8Array, first: number, size: number): number {
  let count = 0;
  for (let n = first; n < first + size; n++) count += found[n]!;
  return count;
}

/** How many sets are complete, of all seas. It allocates nothing. */
export function fullSets(found: Uint8Array, size: number): number {
  let count = 0;
  for (let first = 0; first < found.length; first += size) if (foundIn(found, first, size) === size) count++;
  return count;
}

/** The numbers of those that have been found just now. */
export interface Finds {
  count: number;
  readonly keepsake: Uint8Array;
  readonly hamlet: Uint8Array;
}

/** Room for all of them, which no step can fill. */
export const createFinds = ({ keepsakes }: Content): Finds => ({
  count: 0,
  keepsake: new Uint8Array(keepsakes.total),
  hamlet: new Uint8Array(keepsakes.total),
});

/** Apart from all else that is drawn from the seed. */
const HOW_MANY = 0x6b21;
const WHICH = 0x2d97;

/**
 * Hamlet `k` has fallen and leaves what it leaves: from `least` to `most` of the set of this sea, none of them one that
 * has been found, and nothing once the set is full. `waiting` is how many other hamlets are still to leave theirs. The
 * last of them leave enough for the set to be full.
 */
export function leaveKeepsakes(
  { seed, keepsakes }: GameState, content: Content, k: number, waiting: number, finds?: Finds,
): void {
  const { first, size, least, most } = content.keepsakes;
  let missing = size - foundIn(keepsakes, first, size);
  const mixed = mixSeed(seed);
  const drawn = least + Math.floor(latticeHash(mixed, k, HOW_MANY) * (most - least + 1));
  const many = Math.max(drawn, Math.min(most, missing - waiting * most));
  for (let i = 0; i < many && missing > 0; i++, missing--) {
    let skip = Math.floor(latticeHash(mixed, k * size + i, WHICH) * missing);
    let n = first;
    while (keepsakes[n] === 1 || skip-- > 0) n++;
    keepsakes[n] = 1;
    if (finds) {
      finds.keepsake[finds.count] = n;
      finds.hamlet[finds.count++] = k;
    }
  }
}

/**
 * Gives all of the set of this sea that is still missing. It comes out with the wall, so that nobody goes on without
 * something that is never to be had again. There is no hamlet to it: its number is `NO_HAMLET`.
 */
export function leaveRest({ keepsakes }: GameState, { keepsakes: { first, size } }: Content, finds: Finds): void {
  for (let n = first; n < first + size; n++) {
    if (keepsakes[n] === 1) continue;
    keepsakes[n] = 1;
    finds.keepsake[finds.count] = n;
    finds.hamlet[finds.count++] = NO_HAMLET;
  }
}
/** What a find has in place of the number of its hamlet when it came out with the wall. */
export const NO_HAMLET = 255;
