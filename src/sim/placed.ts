import {
  footOf, forget, hasRoom, isAt, layBoulder, liftBoulder, type Boulders,
} from './boulders';
import { DEEP, DT, NX, NZ, TILE_X, TILE_Z, TILES_X } from './constants';
import type { BouldersContent } from './content';
import { kelpAt } from './kelp';
import type { GameState, World } from './state';
import { wallRow } from './wall';

// The boulders the player has picked up. Each is always in one of two places: on the bed, in the list
// here, or in the hand, which is only a number. So none is ever lost. On the bed they are a part of the
// rock, as the others are, and differ in three things: strong surges roll them, they are never broken up,
// and the water that goes through the gap between two of them makes a beam behind it.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const FIRST = DEEP;
const STEP = DT;

export interface Placed {
  /** How many lie on the bed. The arrays have room for `hand.most`, and the rest of them is 0. */
  count: number;
  /** How many the player has in the hand. */
  hand: number;
  /** Whether a fall has ever left a boulder for this player, whatever became of it. */
  seen: boolean;
  /** The column and row in the middle of each. */
  readonly x: Int32Array;
  readonly z: Int32Array;
  /** How far each has been rolled toward the next column and row, from -1 to 1. */
  readonly rollX: Float32Array;
  readonly rollZ: Float32Array;
  /** How fast water has lately come through the gap to its right. 0 when there is none. */
  readonly rush: Float32Array;
}

/** The arrays of `Placed`, in the order of a save. */
export const PLACED_ARRAYS = ['x', 'z', 'rollX', 'rollZ', 'rush'] as const satisfies readonly (keyof Placed)[];

export const createPlaced = ({ hand: { most } }: BouldersContent): Placed => ({
  count: 0,
  hand: 0,
  seen: false,
  x: new Int32Array(most),
  z: new Int32Array(most),
  rollX: new Float32Array(most),
  rollZ: new Float32Array(most),
  rush: new Float32Array(most),
});

export function clearPlaced(placed: Placed): void {
  placed.count = placed.hand = 0;
  placed.seen = false;
  for (let n = 0; n < PLACED_ARRAYS.length; n++) placed[PLACED_ARRAYS[n]!].fill(0);
}

/** How many boulders are the player's, on the bed or in the hand. */
export const ownedBoulders = ({ placed }: GameState): number => placed.count + placed.hand;

/** Wakes the tile there, and with it those around it, so that water and sand settle. See sleep.ts. */
export function wake({ calm }: GameState, x: number, z: number): void {
  calm[Math.floor(z / TILE_Z) * TILES_X + Math.floor(x / TILE_X)] = 0;
}

function add(placed: Placed, x: number, z: number): void {
  const k = placed.count++;
  placed.x[k] = x;
  placed.z[k] = z;
  placed.rollX[k] = placed.rollZ[k] = 0;
  placed.rush.fill(0);
}

/** Takes placed boulder `k` out of the list. The gaps are no longer what they were. */
function remove(placed: Placed, k: number): void {
  placed.count--;
  for (let n = 0; n < PLACED_ARRAYS.length; n++) {
    const array = placed[PLACED_ARRAYS[n]!];
    array.copyWithin(k, k + 1);
    array[placed.count] = 0;
  }
  placed.rush.fill(0);
}

/** The number of the boulder in a list that lies over column `x`, row `z`, or -1. */
function numberAt({ x, z, count }: Pick<Boulders, 'x' | 'z' | 'count'>, half: number, atX: number, atZ: number): number {
  for (let k = 0; k < count; k++) if (isAt(x[k]!, z[k]!, half, atX, atZ)) return k;
  return -1;
}

/** What pressing on column `x`, row `z` can pick up. */
export type Grip =
  /** There is no boulder there. */
  | 'none'
  | 'free'
  /** One that nobody has placed, but the player has as many as there can be. */
  | 'full';

export function gripAt({ boulders, placed }: GameState, content: BouldersContent, x: number, z: number): Grip {
  const half = footOf(content);
  if (numberAt(placed, half, x, z) >= 0) return 'free';
  if (numberAt(boulders, half, x, z) < 0) return 'none';
  return placed.count + placed.hand < content.hand.placed ? 'free' : 'full';
}

/** Takes the boulder at column `x`, row `z` into the hand. Returns whether there was one to take. */
export function pickUp(state: GameState, content: BouldersContent, x: number, z: number): boolean {
  if (gripAt(state, content, x, z) !== 'free') return false;
  const { world, boulders, placed } = state;
  const half = footOf(content);
  const mine = numberAt(placed, half, x, z);
  const list = mine >= 0 ? placed : boulders;
  const k = mine >= 0 ? mine : numberAt(boulders, half, x, z);
  const middleX = list.x[k]!;
  const middleZ = list.z[k]!;
  liftBoulder(world, middleX, middleZ, content);
  if (mine >= 0) remove(placed, k);
  else forget(boulders, k);
  placed.hand++;
  wake(state, middleX, middleZ);
  return true;
}

/** Whether a boulder there would lie on the bed, and has room. */
function fits(world: World, x: number, z: number, content: BouldersContent): boolean {
  const half = footOf(content);
  const inside = x >= half && x <= WIDTH - 1 - half && z >= FIRST + half && z <= ROWS - 1 - half;
  return inside && hasRoom(world, x, z, content);
}

/**
 * The column nearest to column `x`, row `z` where a boulder that is let go there would lie, as an index, or
 * -1 when there is no room for one near enough.
 */
export function restFor(state: GameState, content: BouldersContent, atX: number, atZ: number): number {
  const { world } = state;
  const { near } = content.hand;
  // Not in the sea behind the wall.
  const end = wallRow(state) - footOf(content);
  const x = Math.round(atX);
  const z = Math.round(atZ);
  let best = -1;
  let least = near * near + 1;
  for (let dz = -near; dz <= near; dz++) {
    for (let dx = -near; dx <= near; dx++) {
      const far = dx * dx + dz * dz;
      if (far >= least || z + dz >= end || !fits(world, x + dx, z + dz, content)) continue;
      if (kelpAt(state, x + dx, z + dz, footOf(content)) >= 0) continue;
      least = far;
      best = (z + dz) * WIDTH + x + dx;
    }
  }
  return best;
}

/** Puts a boulder from the hand down at column `x`, row `z`, or near it. If there is no room it stays. */
export function putDown(state: GameState, content: BouldersContent, x: number, z: number): boolean {
  const { world, placed } = state;
  if (placed.hand === 0 || placed.count >= placed.x.length) return false;
  const i = restFor(state, content, x, z);
  if (i < 0) return false;
  const middleX = i % WIDTH;
  const middleZ = Math.floor(i / WIDTH);
  layBoulder(world, middleX, middleZ, content);
  placed.hand--;
  add(placed, middleX, middleZ);
  wake(state, middleX, middleZ);
  return true;
}

/** Takes the placed boulders off the ground, so that the land can slide. `slidePlaced` puts them back. */
export function liftPlaced({ world, placed }: GameState, content: BouldersContent): void {
  for (let k = 0; k < placed.count; k++) liftBoulder(world, placed.x[k]!, placed.z[k]!, content);
}

/** Lays them one row nearer the deep, with the land. One that would lie in the deep goes to the hand. */
export function slidePlaced({ world, placed }: GameState, content: BouldersContent): void {
  const half = footOf(content);
  for (let k = 0; k < placed.count; ) {
    const z = placed.z[k]! - 1;
    if (z - half < FIRST) {
      remove(placed, k);
      placed.hand++;
      continue;
    }
    placed.z[k] = z;
    layBoulder(world, placed.x[k]!, z, content);
    k++;
  }
}

// Rolling.

/** The highest ground under a boulder there, without that boulder. */
function groundAt({ rock, boulder }: World, x: number, z: number, half: number): number {
  let ground = -Infinity;
  for (let row = z - half; row <= z + half; row++) {
    for (let i = row * WIDTH + x - half; i <= row * WIDTH + x + half; i++) {
      ground = Math.max(ground, rock[i]! - boulder[i]!);
    }
  }
  return ground;
}

/**
 * Rolls placed boulder `k` one column on, if there is room and it is not too steep. Returns whether it
 * has left the bed for the deep.
 */
function rollOver(state: GameState, content: BouldersContent, k: number, alongX: number, alongZ: number): boolean {
  const { world, placed } = state;
  const half = footOf(content);
  const x = placed.x[k]!;
  const z = placed.z[k]!;
  liftBoulder(world, x, z, content);
  if (z + alongZ - half < FIRST) {
    remove(placed, k);
    placed.hand++;
    wake(state, x, z);
    return true;
  }
  const goes =
    fits(world, x + alongX, z + alongZ, content) &&
    groundAt(world, x + alongX, z + alongZ, half) <= groundAt(world, x, z, half) + content.roll.climb;
  placed.x[k] = goes ? x + alongX : x;
  placed.z[k] = goes ? z + alongZ : z;
  layBoulder(world, placed.x[k]!, placed.z[k]!, content);
  return false;
}

/**
 * Lets the strongest surges roll the placed boulders over the ground, column by column. One that they
 * roll over the edge into the deep is in the hand again.
 */
export function rollPlaced(state: GameState, content: BouldersContent): void {
  const { world, placed } = state;
  const { flowX, flowZ } = world;
  const { speed: least, rate } = content.roll;
  const half = footOf(content);
  const cells = content.wide * content.wide;
  for (let k = 0; k < placed.count; k++) {
    let alongX = 0;
    let alongZ = 0;
    for (let row = placed.z[k]! - half; row <= placed.z[k]! + half; row++) {
      for (let i = row * WIDTH + placed.x[k]! - half; i <= row * WIDTH + placed.x[k]! + half; i++) {
        alongX += flowX[i]! / cells;
        alongZ += flowZ[i]! / cells;
      }
    }
    const speed = Math.sqrt(alongX * alongX + alongZ * alongZ);
    if (speed <= least) continue;
    const share = ((speed - least) * rate * STEP) / speed;
    // It stops at 1 where something is in the way.
    const rolledX = Math.max(-1, Math.min(1, placed.rollX[k]! + alongX * share));
    const rolledZ = Math.max(-1, Math.min(1, placed.rollZ[k]! + alongZ * share));
    const overX = Math.trunc(rolledX);
    const overZ = Math.trunc(rolledZ);
    placed.rollX[k] = rolledX - overX;
    placed.rollZ[k] = rolledZ - overZ;
    if (overZ !== 0 && rollOver(state, content, k, 0, overZ)) k--;
    else if (overX !== 0) rollOver(state, content, k, overX, 0);
  }
}

// The beam. A real crest that goes between two rocks is held up by the water beside it, which the rush
// through the gap draws in. The columns here are as wide as a boulder is, too coarse for the water to do
// that by itself: measured, two bare boulders raise what is behind them by 1%. So the rush is read from
// the water in the gap, and the water behind is pushed toward its middle, as the moon pushes it. All that
// follows is the work of the solver: the water that makes the crest higher is missing on both sides.

/**
 * The push on the water across each edge along the coast, as `pushX` in water.ts. Made anew in each step,
 * so it is not a part of the state.
 */
export interface Beams {
  readonly push: Float64Array;
  /** Whether any of it is not 0. */
  any: boolean;
}

export const createBeams = (): Beams => ({ push: new Float64Array(NX * NZ), any: false });

/** The placed boulder that is next to the right of number `k`, near enough for a beam, or -1. */
export function neighbourOf({ x, z, count }: Placed, { wide, beam }: BouldersContent, k: number): number {
  let next = -1;
  let nearest = beam.gap.most + wide + 1;
  for (let other = 0; other < count; other++) {
    const away = x[other]! - x[k]!;
    if (away <= wide || away >= nearest || Math.abs(z[other]! - z[k]!) > beam.skew) continue;
    nearest = away;
    next = other;
  }
  return next;
}

/** The answer of `readRush`. Passed in an array, so that no number has to be put on the heap. */
const now = new Float64Array(1);

/**
 * How fast the water rushes toward the cliff through a gap of `gap` columns from column `from` on, in row
 * `z`. Whatever fills the gap, such as sand, leaves less room for water, so it counts for less.
 */
function readRush({ bed, water, flowZ, floor }: World, from: number, gap: number, z: number, narrow: number): void {
  let sum = 0;
  for (let i = z * WIDTH + from; i < z * WIDTH + from + gap; i++) {
    const depth = water[i]!;
    if (flowZ[i]! <= 0 || depth <= 0) continue;
    sum += (flowZ[i]! * depth) / Math.max(depth, bed[i]! + depth - floor[i]!);
  }
  now[0] = sum / Math.max(gap, narrow);
}

/** Works out the push of every beam in this step, from the water as it is. */
export function aimBeams({ world, placed }: GameState, content: BouldersContent, beams: Beams): void {
  const { push } = beams;
  if (beams.any) push.fill(0);
  beams.any = false;
  const { pull, focus, half, rows, keep, gap: gaps, most } = content.beam;
  const limit = most * focus;
  const { rush } = placed;
  const foot = footOf(content);
  for (let k = 0; k < placed.count; k++) {
    const other = neighbourOf(placed, content, k);
    if (other < 0) {
      rush[k] = 0;
      continue;
    }
    const from = placed.x[k]! + foot + 1;
    const gap = placed.x[other]! - foot - from;
    readRush(world, from, gap, Math.floor((placed.z[k]! + placed.z[other]!) / 2), gaps.narrow);
    rush[k] = Math.max(rush[k]! * keep, now[0]!);
    if (rush[k]! < 0.1) continue;
    beams.any = true;
    const fades = Math.min(1, (gaps.most + 1 - gap) / (gaps.most + 1 - gaps.wide));
    const strength = pull * focus * fades * rush[k]!;
    // Edge `i` lies between columns `i - 1` and `i`. The one in the middle of the gap is not pushed.
    const middle = from + gap / 2;
    const first = Math.max(placed.z[k]!, placed.z[other]!) + 1;
    for (let row = first; row < Math.min(ROWS, first + rows); row++) {
      const fading = Math.min(1, (2 * (first + rows - row)) / rows);
      const start = Math.max(1, Math.ceil(middle - half));
      for (let x = start; x < WIDTH && x <= middle + half; x++) {
        const i = row * WIDTH + x;
        const sum = push[i]! + strength * fading * Math.sin((Math.PI * (x - middle)) / half);
        push[i] = sum > limit ? limit : sum < -limit ? -limit : sum;
      }
    }
  }
}
