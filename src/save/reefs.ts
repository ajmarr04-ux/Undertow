import { DEEP, NX, NZ } from '../sim/constants';
import type { Content, ReefContent } from '../sim/content';
import { clearReefs, REEF_ARRAYS, reefHalfX, reefHalfZ, sandForHeight, type Reefs } from '../sim/reefs';
import { addSand, load } from '../sim/sand';
import type { GameState } from '../sim/state';
import { statOf } from '../sim/upgrades';

// The reefs in a save: a list of numbers for each, in the order of `REEF_ARRAYS`. The levels bought say how
// many seeds the player has, and this only which of them are on the bed. So when this part is damaged, or
// the coast is, the reefs are gone but every seed is in the hand.

/** The numbers of each reef. */
export type SavedReefs = readonly (readonly number[])[];

export const takeReefs = (reefs: Reefs): SavedReefs =>
  Array.from({ length: reefs.count }, (_, k) => REEF_ARRAYS.map((name) => reefs[name][k]!));

const within = (v: number, least: number, most: number): boolean => v >= least && v <= most;
const whole = (v: number, least: number, most: number): boolean => Number.isInteger(v) && within(v, least, most);
/** No water is so high or so fast, and nothing lasts so many steps. */
const FAR = 1000;

/** Whether `value` is a list of reefs that could lie on a coast. */
export function isSoundReefs(value: unknown, content: ReefContent): value is SavedReefs {
  const halfX = reefHalfX(content);
  const halfZ = reefHalfZ(content);
  const mostSand = sandForHeight(content, content.high) + 1;
  if (!Array.isArray(value)) return false;
  const sound = value.every((reef: unknown) => {
    if (!Array.isArray(reef) || reef.length !== REEF_ARRAYS.length) return false;
    if (!reef.every((v) => typeof v === 'number' && Number.isFinite(v))) return false;
    const [x, z, wild, sand, gold, scar, rush, peak, surging, crestWait, surgeWait] = reef as [
      number, number, number, number, number, number, number, number, number, number, number,
    ];
    return (
      whole(x, halfX, NX - 1 - halfX) && whole(z, DEEP + halfZ, NZ - 1 - halfZ) && whole(wild, 0, 1) &&
      within(sand, 0, mostSand) && within(gold, 0, FAR) && within(scar, 0, FAR) && within(rush, 0, FAR) &&
      within(peak, 0, FAR) && whole(surging, 0, 1) && whole(crestWait, 0, FAR) && whole(surgeWait, 0, FAR)
    );
  });
  if (!sound) return false;
  const wild = value.filter((reef: number[]) => reef[REEF_ARRAYS.indexOf('wild')] === 1).length;
  return wild <= content.wild && value.length - wild <= content.most;
}

/**
 * Puts the reefs back once the coast and the levels are in `state`. One that does not lie where `saved` says,
 * or that the player has no seed for, is gone, and all other coral on the coast is the sand it was made of.
 */
export function applyReefs(state: GameState, saved: SavedReefs, { reef: content, upgrades }: Content): void {
  const { world, reefs } = state;
  const { rock, floor, coral, gold } = world;
  const { shape } = content;
  clearReefs(reefs);
  let seeds = Math.min(content.most, content.count + statOf(state, upgrades, 'reef.count'));
  /** 1 for each column with the coral of a reef that has been told of. */
  const known = new Uint8Array(NX * NZ);
  for (const numbers of saved) {
    const [x, z, wild] = numbers as [number, number, number];
    const first = (z - reefHalfZ(content)) * NX + x - reefHalfX(content);
    const columns = shape.flatMap((row, r) => row.flatMap((share, c) => (share > 0 ? [first + r * NX + c] : [])));
    if (!columns.every((i) => coral[i]! > 0 && known[i] === 0)) continue;
    if (wild === 0 && seeds-- <= 0) continue;
    for (const i of columns) known[i] = 1;
    REEF_ARRAYS.forEach((name, n) => (reefs[name][reefs.count] = numbers[n]!));
    reefs.count++;
  }
  for (let i = 0; i < known.length; i++) {
    if (coral[i] === 0 || known[i] === 1) continue;
    load[0] = Math.max(0, coral[i]!) / content.grow.perSand;
    rock[i] = Math.max(floor[i]!, rock[i]! - coral[i]!);
    coral[i] = 0;
    addSand(world, i, gold, i);
  }
}
