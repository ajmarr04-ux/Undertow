import { NX, NZ } from '../sim/constants';
import type { Content, SecondContent } from '../sim/content';
import { clearSecond, orbitWithin, SECOND_FIELDS, type SecondMoon } from '../sim/second';
import type { GameState } from '../sim/state';
import { levelOf } from '../sim/upgrades';

// The second moon in a save: her numbers in the order of `SECOND_FIELDS`, or null while she is not there. The levels
// bought say whether the player has her, and this only where she is and what circle she runs on. So when this part is
// damaged, or the coast is, she comes up again on the circle that she began with.

export type SavedSecond = readonly number[] | null;

export const takeSecond = (second: SecondMoon): SavedSecond =>
  second.out === 0 ? null : SECOND_FIELDS.map((name) => second[name]);

const within = (v: number, least: number, most: number): boolean => v >= least && v <= most;
/** No bay swings on for so many steps. */
const FAR = 10_000;

/** Whether `value` is a moon that could be over the sea. */
export function isSoundSecond(value: unknown, { orbit }: SecondContent): value is SavedSecond {
  if (value === null) return true;
  if (!Array.isArray(value) || value.length !== SECOND_FIELDS.length) return false;
  if (!value.every((v) => typeof v === 'number' && Number.isFinite(v))) return false;
  const second = Object.fromEntries(SECOND_FIELDS.map((name, n) => [name, value[n]])) as unknown as SecondMoon;
  const { orbitX, orbitZ, radius, wantX, wantZ, wantRadius } = second;
  const nearest = new Float64Array(3);
  const fits = ([x, z, wide]: readonly [number, number, number]): boolean => {
    orbitWithin(orbit, x, z, wide, nearest);
    // On the way from one circle to another she can be off by the rounding of a step.
    return Math.abs(nearest[0]! - x) + Math.abs(nearest[1]! - z) + Math.abs(nearest[2]! - wide) < 1e-6;
  };
  return (
    second.out === 1 && within(second.x, 0, NX) && within(second.z, 0, NZ) &&
    fits([orbitX, orbitZ, radius]) && fits([wantX, wantZ, wantRadius]) &&
    within(second.turn, 0, 1) && within(second.rise, 0, 1) && within(second.joined, 0, 1) && within(second.tide, 0, 1) &&
    Number.isInteger(second.echo) && within(second.echo, 0, FAR)
  );
}

/** Puts her back once the levels are in `state`. Without `saved` she comes up in the next step, if the player has her. */
export function applySecond(state: GameState, saved: SavedSecond | undefined, { second: content }: Content): void {
  const { second } = state;
  clearSecond(second);
  const owned = content.count > 0 || levelOf(state, 'second.moon') > 0;
  if (!saved || !owned || state.sea < content.sea) return;
  SECOND_FIELDS.forEach((name, n) => (second[name] = saved[n]!));
}
