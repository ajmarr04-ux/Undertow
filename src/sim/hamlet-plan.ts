import { NX, Z0 } from './constants';
import type { Content, HamletsContent } from './content';
import { groundAt } from './land';
import { latticeHash, mixSeed } from './noise';

// Where the hamlets of a coast are, what stands where in each, and what they are called. All of it follows from the
// seed and the land, which is known long before it comes into the picture, so nothing here has to be saved but where
// each one is. See hamlets.ts.

/** What a spot is for. */
export const BUILDING = 0;
export const BOAT = 1;
export const BELL = 2;

/** Rows and columns to each side of the middle that a layout can reach, with room to shift. */
const DEEP_ROWS = 30;
const HALF = 34;
const ACROSS = 2 * HALF + 1;
const MOST_SPOTS = 32;
/** What a spot that has no level ground counts as much as, in columns that others are shifted by. */
const MISSING = 100;
/** Numbers for `latticeHash`, so that each use of the seed is its own. */
const PLACE = 7001;
const NAME = 7101;
const LOOK = 7201;

/** Everything in one hamlet. Made anew whenever another one is asked for, so it is not part of the state. */
export interface HamletPlan {
  count: number;
  readonly kind: Uint8Array;
  /** Of a building, as in the list of styles. */
  readonly style: Uint8Array;
  readonly size: Uint8Array;
  readonly look: Int32Array;
  /** The first column along the coast, and the first row from the edge of the ground. */
  readonly x: Int32Array;
  readonly z: Int32Array;
  readonly wide: Uint8Array;
  readonly deep: Uint8Array;
  /** The first and last column in which anything stands, and the last row. */
  left: number;
  right: number;
  back: number;
  /** The first row of the first building, and the one after the last from which somebody leaves. */
  first: number;
  homes: number;
  /** How far things had to be moved from where they should be. */
  moved: number;
  /** What it was made for. */
  mixed: number;
  number: number;
  middle: number;
  row: number;
}

export const createHamletPlan = (): HamletPlan => ({
  count: 0,
  kind: new Uint8Array(MOST_SPOTS),
  style: new Uint8Array(MOST_SPOTS),
  size: new Uint8Array(MOST_SPOTS),
  look: new Int32Array(MOST_SPOTS),
  x: new Int32Array(MOST_SPOTS),
  z: new Int32Array(MOST_SPOTS),
  wide: new Uint8Array(MOST_SPOTS),
  deep: new Uint8Array(MOST_SPOTS),
  left: 0,
  right: 0,
  back: 0,
  first: 0,
  homes: 0,
  moved: 0,
  mixed: 0,
  number: -1,
  middle: 0,
  row: 0,
});

/** The height of the ground around the place that is looked at. */
const ground = new Int16Array(ACROSS * DEEP_ROWS);

/** Whether spot `k` could begin at `x`, `z`: on level ground, with a free column or row to everything before it. */
function fits(plan: HamletPlan, k: number, x: number, z: number, slack: number): boolean {
  const wide = plan.wide[k]!;
  const deep = plan.deep[k]!;
  const first = x - plan.middle + HALF;
  if (first < 0 || first + wide > ACROSS || z + deep > DEEP_ROWS || x < 0 || x + wide > NX) return false;
  for (let n = 0; n < k; n++) {
    if (
      x <= plan.x[n]! + plan.wide[n]! && plan.x[n]! <= x + wide &&
      z <= plan.z[n]! + plan.deep[n]! && plan.z[n]! <= z + deep
    ) return false;
  }
  let lowest = Infinity;
  let highest = -Infinity;
  for (let row = z; row < z + deep; row++) {
    for (let i = row * ACROSS + first; i < row * ACROSS + first + wide; i++) {
      lowest = Math.min(lowest, ground[i]!);
      highest = Math.max(highest, ground[i]!);
    }
  }
  return highest - lowest <= slack;
}

/** Puts spot `k` as near to `x`, `z` as it fits. Returns how far that is away, or a lot when it fits nowhere. */
function settle(plan: HamletPlan, k: number, x: number, z: number, content: Content): number {
  const { shift } = content.hamlets;
  const side = plan.look[k]! % 2 === 0 ? 1 : -1;
  for (let far = 0; far <= shift.columns + shift.rows; far++) {
    // Never nearer to the edge than its place, or the bell would ring too late for it.
    for (let back = 0; back <= Math.min(far, shift.rows); back++) {
      const aside = far - back;
      if (aside > shift.columns) continue;
      for (let way = -1; way <= 1; way += 2) {
        if (!fits(plan, k, x + way * side * aside, z + back, content.buildings.slack)) continue;
        plan.x[k] = x + way * side * aside;
        plan.z[k] = z + back;
        return far;
      }
    }
  }
  return MISSING;
}

const styleOf = ({ buildings }: Content, id: string): number => {
  for (let style = 0; style < buildings.styles.length; style++) if (buildings.styles[style]!.id === id) return style;
  throw new Error(`there is no style named ${id}`);
};

/**
 * Lays out hamlet `number` with its middle at column `middle`, and its ground from row `row` of the land on, unless
 * `plan` holds just that. Returns how far things had to be moved from where they should be.
 */
export function planHamlet(plan: HamletPlan, content: Content, mixed: number, number: number, middle: number, row: number): number {
  const { layouts, things, people } = content.hamlets;
  const { styles } = content.buildings;
  const { buildings, boats, bell } = layouts[number]!;
  if (plan.mixed === mixed && plan.number === number && plan.middle === middle && plan.row === row) return plan.moved;
  Object.assign(plan, { mixed, number, middle, row, count: 0 });
  for (let z = 0; z < DEEP_ROWS; z++) {
    for (let c = 0; c < ACROSS; c++) {
      ground[z * ACROSS + c] = groundAt(content.land, mixed, middle - HALF + c, row + z);
    }
  }
  const mirrored = latticeHash(mixed, number, LOOK) < 0.5;
  plan.moved = 0;
  // The bell first: it has the middle of the place, and everything else is grouped around it.
  const spots = 1 + buildings.length + boats.length;
  for (let n = 0; n < spots; n++) {
    const k = plan.count;
    const building = n > 0 && n <= buildings.length ? buildings[n - 1]! : null;
    plan.kind[k] = n === 0 ? BELL : building ? BUILDING : BOAT;
    plan.style[k] = building ? styleOf(content, building.style) : 0;
    plan.size[k] = building?.size ?? 0;
    const { wide, deep } = building ? styles[plan.style[k]!]!.sizes[building.size]! : things[n === 0 ? 'bell' : 'boat'];
    const [column, back] = (n === 0 ? bell : building ? building.at : boats[n - 1 - buildings.length]!) as [number, number];
    plan.wide[k] = wide;
    plan.deep[k] = deep;
    plan.look[k] = Math.floor(latticeHash(mixed, number * MOST_SPOTS + n, LOOK + 1) * 2 ** 31);
    const away = settle(plan, k, middle + (mirrored ? -(column + wide - 1) : column), back, content);
    plan.moved += away;
    if (away < MISSING) plan.count++;
  }
  plan.left = NX;
  plan.right = plan.back = plan.homes = 0;
  plan.first = DEEP_ROWS;
  for (let k = 0; k < plan.count; k++) {
    const building = plan.kind[k] === BUILDING;
    if (building) plan.first = Math.min(plan.first, plan.z[k]!);
    if (!building || (people[styles[plan.style[k]!]!.id] ?? 0) > 0) plan.homes = Math.max(plan.homes, plan.z[k]! + plan.deep[k]!);
    plan.left = Math.min(plan.left, plan.x[k]!);
    plan.right = Math.max(plan.right, plan.x[k]! + plan.wide[k]! - 1);
    plan.back = Math.max(plan.back, plan.z[k]! + plan.deep[k]! - 1);
  }
  return plan.moved;
}

/** Finds a place for every hamlet of a coast: its middle column, and the row of the land where its ground begins. */
export function findPlaces(content: Content, seed: number, x: Int32Array, row: Int32Array): void {
  const { rows, vary, along } = content.hamlets;
  const { apart, tries } = along;
  const mixed = mixSeed(seed);
  const plan = createHamletPlan();
  let before = -Infinity;
  for (let k = 0; k < rows.length; k++) {
    const [from, to] = (k === 0 ? along.first : along.all) as [number, number];
    row[k] = Z0 + rows[k]! + Math.round(vary * (2 * latticeHash(mixed, k, PLACE) - 1));
    let least = Infinity;
    for (let n = 0; n < tries; n++) {
      const middle = Math.round(from + (to - from) * latticeHash(mixed, k * tries + n, PLACE + 1));
      if (Math.abs(middle - before) < apart) continue;
      const moved = planHamlet(plan, content, mixed, k, middle, row[k]!);
      if (moved >= least) continue;
      least = moved;
      x[k] = middle;
    }
    if (least === Infinity) x[k] = before + apart <= to ? before + apart : before - apart;
    before = x[k]!;
  }
}

/** Chooses the name of the first hamlet of a coast. The numbers are those in the two lists of parts. */
export function chooseName({ names }: HamletsContent, seed: number, name: Int32Array): void {
  const mixed = mixSeed(seed);
  name[0] = Math.floor(latticeHash(mixed, 0, NAME) * names.first.length);
  name[1] = Math.floor(latticeHash(mixed, 1, NAME) * names.last.length);
}
