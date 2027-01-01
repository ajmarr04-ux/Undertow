import { DEEP, NX, NZ } from '../sim/constants';
import type { Content, KelpContent } from '../sim/content';
import { clearKelp, KELP_ARRAYS, kelpAt, type Kelp } from '../sim/kelp';
import type { GameState } from '../sim/state';
import { statOf } from '../sim/upgrades';

// The kelp in a save: the steps until a crest can release again, and a list of numbers for each patch, in the order of
// `KELP_ARRAYS`. The levels bought say how many patches the player has, and this only which of them are on the bed. So
// when this part is damaged, or the coast is, all of them are in the hand.

export interface SavedKelp {
  readonly wait: number;
  readonly patches: readonly (readonly number[])[];
}

export const takeKelp = (kelp: Kelp): SavedKelp => ({
  wait: kelp.wait,
  patches: Array.from({ length: kelp.count }, (_, k) => KELP_ARRAYS.map((name) => kelp[name][k]!)),
});

const within = (v: number, least: number, most: number): boolean => v >= least && v <= most;
const whole = (v: unknown, least: number, most: number): boolean => Number.isInteger(v) && within(v as number, least, most);
/** No water is so high or so fast, nothing lasts so many steps, and nothing stores so much. */
const FAR = 1000;

/** Whether `value` is kelp that could stand on a coast. */
export function isSoundKelp(value: unknown, { most, wide }: KelpContent): value is SavedKelp {
  if (typeof value !== 'object' || value === null) return false;
  const { wait, patches } = value as Record<string, unknown>;
  if (!whole(wait, 0, FAR) || !Array.isArray(patches) || patches.length > most) return false;
  const half = (wide - 1) / 2;
  return patches.every((patch: unknown) => {
    if (!Array.isArray(patch) || patch.length !== KELP_ARRAYS.length) return false;
    if (!patch.every((v) => typeof v === 'number' && Number.isFinite(v))) return false;
    const [x, z, grown, charge, rush, peak, swayX, swayZ, light] = patch as [
      number, number, number, number, number, number, number, number, number,
    ];
    return (
      whole(x, half, NX - 1 - half) && whole(z, DEEP + half, NZ - 1 - half) && within(grown, 0, 1) &&
      within(charge, 0, FAR) && within(rush, 0, FAR) && within(peak, 0, FAR) && within(swayX, -1, 1) &&
      within(swayZ, -1, 1) && within(light, 0, 1)
    );
  });
}

/**
 * Puts the kelp back once the coast and the levels are in `state`. Without `saved`, and for each patch that the player
 * has no level for or that stands in another, it is in the hand.
 */
export function applyKelp(state: GameState, saved: SavedKelp | undefined, { kelp: content, upgrades }: Content): void {
  const { kelp } = state;
  clearKelp(kelp);
  if (!saved) return;
  kelp.wait = saved.wait;
  const most = Math.min(content.most, content.count + statOf(state, upgrades, 'kelp.count'));
  for (const numbers of saved.patches) {
    const [x, z] = numbers as [number, number];
    if (kelp.count >= most || kelpAt(state, x, z, kelp.half) >= 0) continue;
    KELP_ARRAYS.forEach((name, n) => (kelp[name][kelp.count] = numbers[n]!));
    kelp.count++;
  }
}
