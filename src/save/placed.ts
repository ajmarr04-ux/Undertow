import { footOf, isAt, liftBoulder } from '../sim/boulders';
import { NX, NZ } from '../sim/constants';
import type { BouldersContent } from '../sim/content';
import { clearPlaced, PLACED_ARRAYS, type Placed } from '../sim/placed';
import type { GameState } from '../sim/state';

// The placed boulders in a save: a list of numbers for each, in the order of `PLACED_ARRAYS`. Progress
// says how many boulders are the player's, and this only where they lie. So when this part is damaged, or
// the coast is, all of them are in the hand.

/** The numbers of each placed boulder. */
export type SavedPlaced = readonly (readonly number[])[];

export const takePlaced = (placed: Placed): SavedPlaced =>
  Array.from({ length: placed.count }, (_, k) => PLACED_ARRAYS.map((name) => placed[name][k]!));

const whole = (v: number, least: number, most: number): boolean =>
  Number.isInteger(v) && v >= least && v <= most;

/** Whether `value` is a list of boulders that could lie on a coast. */
export function isSoundPlaced(value: unknown, content: BouldersContent): value is SavedPlaced {
  const half = footOf(content);
  return (
    Array.isArray(value) &&
    value.length <= content.hand.most &&
    value.every((boulder: unknown) => {
      if (!Array.isArray(boulder) || boulder.length !== PLACED_ARRAYS.length) return false;
      if (!boulder.every((v) => typeof v === 'number' && Number.isFinite(v))) return false;
      const [x, z, rollX, rollZ, rush] = boulder as [number, number, number, number, number];
      return (
        whole(x, half, NX - 1 - half) && whole(z, half, NZ - 1 - half) &&
        Math.abs(rollX) <= 1 && Math.abs(rollZ) <= 1 && rush >= 0 && rush <= 1000
      );
    })
  );
}

/**
 * Puts the player's boulders back once the coast is in `state`. `owned` is how many there are, or
 * undefined when no fall had left one yet. Any that do not lie where `saved` says are in the hand.
 */
export function applyPlaced(
  state: GameState,
  saved: SavedPlaced,
  owned: number | undefined,
  content: BouldersContent,
): void {
  const { world, boulders, placed } = state;
  const { boulder } = world;
  const half = footOf(content);
  clearPlaced(placed);
  /** 1 for each column with a boulder over it that has been told of. */
  const known = new Uint8Array(NX * NZ);
  const note = (x: number, z: number): void => {
    for (let row = z - half; row <= z + half; row++) {
      known.fill(1, row * NX + x - half, row * NX + x + half + 1);
    }
  };
  for (let k = 0; k < boulders.count; k++) note(boulders.x[k]!, boulders.z[k]!);
  for (const numbers of saved) {
    const [x, z] = numbers as [number, number];
    let lies = true;
    for (let i = 0; i < known.length && lies; i++) {
      if (isAt(x, z, half, i % NX, Math.floor(i / NX))) lies = boulder[i]! > 0 && known[i] === 0;
    }
    if (!lies) continue;
    note(x, z);
    PLACED_ARRAYS.forEach((name, n) => (placed[name][placed.count] = numbers[n]!));
    placed.count++;
  }
  // What is left on the coast is of boulders that are in the hand now.
  for (let i = 0; i < known.length; i++) {
    if (boulder[i]! > 0 && known[i] === 0) {
      liftBoulder(world, i % NX, Math.floor(i / NX), { ...content, wide: 1 });
    }
  }
  placed.hand = Math.max(0, (owned ?? 0) - placed.count);
  placed.seen = owned !== undefined || boulders.count > 0;
}
