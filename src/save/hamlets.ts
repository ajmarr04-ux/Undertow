import { NX, NZ } from '../sim/constants';
import type { Content } from '../sim/content';
import { emptyBuilding } from '../sim/buildings';
import {
  buildingsOf, clearHamlets, EMPTY, FALLEN, foundHamlets, hasCome, isOf, isTime, LANTERN_ARRAYS, LEAVING, LIVED_IN, NEVER,
} from '../sim/hamlets';
import { JETTY_ARRAYS, keepPosts } from '../sim/jetties';
import type { GameState } from '../sim/state';

// The hamlets in a save: where each one is and how far it has come, its jetty, and everybody who is on the way. Their
// buildings are saved with all others, and the posts are a part of the coast. When this part is damaged the hamlets
// that were in sight stand on, but nobody is left in one that the cliff has come near to.

export interface SavedHamlets {
  readonly name: readonly number[];
  /** For each: its column, its row of the land, its stage, the steps since the bell, and then its jetty. */
  readonly list: readonly (readonly number[])[];
  /** For each lantern its numbers, in the order of `LANTERN_ARRAYS`. */
  readonly lanterns: readonly (readonly number[])[];
}

const PLACE = ['x', 'row', 'stage', 'rung'] as const;

export function takeHamlets({ hamlets }: Pick<GameState, 'hamlets'>): SavedHamlets {
  const { name, x, lanterns, jetties } = hamlets;
  return {
    name: [...name],
    list: Array.from(x, (_, k) => [...PLACE.map((key) => hamlets[key][k]!), ...JETTY_ARRAYS.map((key) => jetties[key][k]!)]),
    lanterns: Array.from({ length: lanterns.count }, (_, n) => LANTERN_ARRAYS.map((key) => lanterns[key][n]!)),
  };
}

const between = (v: number, least: number, most: number): boolean => v >= least && v <= most;
const whole = (v: number, least: number, most: number): boolean => Number.isInteger(v) && between(v, least, most);
/** No coast is longer, and no bell rings longer. */
const FAR = 2 ** 31 - 1;
/** Nobody waits so long, in seconds. */
const LONG = 1000;

const isList = (value: unknown, length: number): value is number[] =>
  Array.isArray(value) && value.length === length && value.every((v) => typeof v === 'number' && Number.isFinite(v));

/** Whether `value` could be the hamlets of a coast. */
export function isSoundHamlets(value: unknown, { hamlets: content }: Content): value is SavedHamlets {
  if (typeof value !== 'object' || value === null) return false;
  const { name, list, lanterns } = value as Record<string, unknown>;
  const { names, most, jetty, rows } = content;
  if (!isList(name, 2) || !Array.isArray(list) || !Array.isArray(lanterns)) return false;
  if (!whole(name[0]!, 0, names.first.length - 1) || !whole(name[1]!, 0, names.last.length - 1)) return false;
  if (list.length !== most || lanterns.length > content.lanterns.most) return false;
  const stages: number[] = [];
  const sound = list.every((numbers: unknown) => {
    if (!isList(numbers, PLACE.length + JETTY_ARRAYS.length)) return false;
    const [x, row, stage, rung, built, posts, headX, headZ] = numbers as [
      number, number, number, number, number, number, number, number,
    ];
    stages.push(stage);
    return (
      whole(x, 0, NX - 1) && whole(row, 0, FAR) && whole(stage, NEVER, FALLEN) && whole(rung, 0, FAR) &&
      whole(built, 0, jetty.posts.length) && whole(posts, 0, 2 ** built - 1) &&
      whole(headX, 0, NX - 1) && whole(headZ, -FAR, NZ - 1)
    );
  });
  // One that the sea has no place for would have no layout.
  if (!sound || stages.some((stage, k) => k >= rows.length && stage !== NEVER)) return false;
  return lanterns.every((numbers: unknown) => {
    if (!isList(numbers, LANTERN_ARRAYS.length)) return false;
    const [hamlet, kind, look, x, z, wait] = numbers as [number, number, number, number, number, number];
    return (
      stages[hamlet] === LEAVING && whole(kind, 0, 2) && whole(look, 0, 255) &&
      x >= 0 && x < NX && between(z, 0, NZ + 1) && between(wait, 0, LONG)
    );
  });
}

/**
 * Puts the hamlets on the coast that is in `state`, once its buildings are there. `saved` is null when the coast is
 * from before there were any: then they are on the land still to come, and none is where the player looks. It is
 * undefined when that part of the save is damaged. `built` is whether the save had its buildings.
 */
export function applyHamlets(state: GameState, saved: SavedHamlets | null | undefined, built: boolean, content: Content): void {
  const { hamlets, buildings } = state;
  if (saved) {
    clearHamlets(hamlets);
    hamlets.name.set(saved.name);
    saved.list.forEach((numbers, k) => {
      PLACE.forEach((key, n) => (hamlets[key][k] = numbers[n]!));
      JETTY_ARRAYS.forEach((key, n) => (hamlets.jetties[key][k] = numbers[PLACE.length + n]!));
    });
    saved.lanterns.forEach((numbers, n) => LANTERN_ARRAYS.forEach((key, a) => (hamlets.lanterns[key][n] = numbers[a]!)));
    hamlets.lanterns.count = saved.lanterns.length;
  } else foundHamlets(state, content);

  for (let k = 0; k < content.hamlets.rows.length; k++) {
    if (!hasCome(state, k) || hamlets.stage[k] === NEVER || hamlets.stage[k] === FALLEN) continue;
    if (saved && built) continue;
    if (saved === null) hamlets.stage[k] = NEVER;
    // Without its buildings there is nobody to leave.
    else if (!built || buildingsOf(state, content, k) === 0) hamlets.stage[k] = FALLEN;
    else if (isTime(state, content, k)) {
      hamlets.stage[k] = EMPTY;
      for (let n = 0; n < buildings.count; n++) if (isOf(state, content, k, n)) emptyBuilding(state, n);
    } else hamlets.stage[k] = LIVED_IN;
    // It has had its jetty.
    if (!saved && hamlets.stage[k] !== NEVER) hamlets.jetties.built[k] = content.hamlets.jetty.posts.length;
  }
  if (saved && !built) {
    hamlets.lanterns.count = 0;
    for (const key of LANTERN_ARRAYS) hamlets.lanterns[key].fill(0);
  }
  keepPosts(state, content.hamlets);
}
