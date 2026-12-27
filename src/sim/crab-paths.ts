import { DEEP, FLOOR_TOP, LOOSE_END, N, NX } from './constants';
import type { CrabsContent } from './content';
import type { World } from './state';

// How crabs find their way over the sea floor, and which sand they go for. All of it is worked out from
// the world each time a crab has to choose, which is seldom, and nothing of it is kept for later: what
// is in the arrays here never outlives the call that filled them.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const FIRST = DEEP;
const END = LOOSE_END;
const FIRST_CELL = DEEP * WIDTH;
const END_CELL = LOOSE_END * WIDTH;
const HIGHEST = FLOOR_TOP;

/** Whether column `i` is open sea floor: no cliff, nothing hanging over it, no fallen stone and no jetty. */
export const isFloor = ({ rock, capTop, boulder, coral, ruin, post }: World, i: number): boolean =>
  rock[i]! <= HIGHEST && capTop[i] === 0 && boulder[i] === 0 && coral[i] === 0 && ruin[i] === 0 && post[i] === 0;

/**
 * What a column is to a crab. Off the floor, floor, or floor with none but floor for `ROOM` columns
 * around it, where the sand it pushes does not catch on rock.
 */
const OFF = 0;
const NARROW = 1;
const WIDE = 2;
const ROOM = 2;

const kind = new Uint8Array(N);

/** Works out the kind of every column. With `wide` false they are only off the floor or narrow. */
function readFloor(world: World, wide: boolean): void {
  const open = wide ? WIDE : NARROW;
  for (let i = FIRST_CELL; i < END_CELL; i++) kind[i] = isFloor(world, i) ? open : OFF;
  if (!wide) return;
  for (let i = FIRST_CELL; i < END_CELL; i++) if (kind[i] === OFF && isEdge(i)) crowd(i);
}

/** Whether open floor lies beside column `i`. */
function isEdge(i: number): boolean {
  const x = i % WIDTH;
  return (
    (x > 0 && kind[i - 1] !== OFF) || (x < WIDTH - 1 && kind[i + 1] !== OFF) ||
    (i >= FIRST_CELL + WIDTH && kind[i - WIDTH] !== OFF) ||
    (i < END_CELL - WIDTH && kind[i + WIDTH] !== OFF)
  );
}

/** Makes the floor around the rock at column `i` narrow. */
function crowd(i: number): void {
  const x = i % WIDTH;
  const from = Math.max(0, x - ROOM) - x;
  const to = Math.min(WIDTH - 1, x + ROOM) - x;
  for (let j = i - ROOM * WIDTH; j <= i + ROOM * WIDTH; j += WIDTH) {
    if (j < FIRST_CELL || j >= END_CELL) continue;
    for (let c = from; c <= to; c++) if (kind[j + c] === WIDE) kind[j + c] = NARROW;
  }
}

/** Steps to each column from where the last flood began, or -1, and the column before it on the way. */
const steps = new Int32Array(N);
const before = new Int32Array(N);
/** The columns the flood has reached, the nearest first. */
const reached = new Int32Array(N);
let count = 0;

/**
 * Finds the way from column `start`, until it has come to `goal`. With -1 for `goal` that is the
 * nearest column of the row before the deep, and all that is within `far` steps too. From one kind of
 * column it goes on only to the same or a better one, so off the floor it begins with the way down.
 * Returns the column it came to, or -1 when there is no way. Call `readFloor` first.
 */
function flood(start: number, goal: number, far: number): number {
  steps.fill(-1);
  steps[start] = 0;
  before[start] = start;
  reached[0] = start;
  count = 1;
  let deep = -1;
  for (let n = 0; n < count; n++) {
    const i = reached[n]!;
    if (i === goal) return i;
    if (goal < 0 && deep < 0 && i < FIRST_CELL + WIDTH) deep = i;
    if (deep >= 0 && steps[i]! >= far) break;
    const x = i % WIDTH;
    for (let side = 0; side < 4; side++) {
      if ((side === 1 && x === 0) || (side === 2 && x === WIDTH - 1)) continue;
      const j = side === 0 ? i - WIDTH : side === 1 ? i - 1 : side === 2 ? i + 1 : i + WIDTH;
      if (j < FIRST_CELL || j >= END_CELL || steps[j]! >= 0 || kind[j]! < kind[i]!) continue;
      steps[j] = steps[i]! + 1;
      before[j] = i;
      reached[count++] = j;
    }
  }
  return deep;
}

/**
 * Whether a crab can walk straight from the middle of one column to that of another, over columns that
 * are never of a worse kind than one before.
 */
function isStraight(from: number, to: number): boolean {
  const x = (from % WIDTH) + 0.5;
  const z = Math.floor(from / WIDTH) + 0.5;
  const alongX = (to % WIDTH) + 0.5 - x;
  const alongZ = Math.floor(to / WIDTH) + 0.5 - z;
  const far = Math.sqrt(alongX * alongX + alongZ * alongZ);
  if (far === 0) return true;
  // Almost half a column to each side, so that it does not cut corners.
  const sideX = (-alongZ / far) * 0.45;
  const sideZ = (alongX / far) * 0.45;
  const pieces = Math.ceil(far * 2);
  let best = kind[from]!;
  for (let n = 1; n <= pieces; n++) {
    const atX = x + (alongX * n) / pieces;
    const atZ = z + (alongZ * n) / pieces;
    const here = Math.min(
      kind[Math.floor(atZ + sideZ) * WIDTH + Math.floor(atX + sideX)]!,
      kind[Math.floor(atZ - sideZ) * WIDTH + Math.floor(atX - sideX)]!,
    );
    if (here < best) return false;
    best = here;
  }
  return best !== OFF;
}

/** The farthest column on the way of the last flood to `goal` that lies straight ahead of `start`. */
function nextCorner(start: number, goal: number): number {
  let i = goal;
  while (i !== start && before[i] !== start && !isStraight(start, i)) i = before[i]!;
  return i;
}

/** Where a crab at column `start` walks to first on its way to `goal`, or -1 when there is no way. */
export function wayTo(world: World, start: number, goal: number): number {
  readFloor(world, false);
  if (isStraight(start, goal)) return goal;
  return flood(start, goal, 0) < 0 ? -1 : nextCorner(start, goal);
}

/**
 * The same on the way to the deep: straight ahead when that is open. It keeps away from rock where it
 * can, for the sake of the sand it pushes, and squeezes through where there is no other way.
 */
export function wayToDeep(world: World, start: number): number {
  const ahead = FIRST_CELL + (start % WIDTH);
  for (let wide = 1; wide >= 0; wide--) {
    readFloor(world, wide === 1);
    if (isStraight(start, ahead)) return ahead;
    const deep = flood(start, -1, 0);
    if (deep >= 0) return nextCorner(start, deep);
  }
  return -1;
}

/** Up to `far` columns from `i` on the side away from where its sand has to go. */
export function behindOf(world: World, i: number, far: number): number {
  const way = wayToDeep(world, i);
  if (way < 0) return i;
  const x = i % WIDTH;
  const z = Math.floor(i / WIDTH);
  const alongX = (way % WIDTH) - x;
  const alongZ = Math.floor(way / WIDTH) - z;
  const long = Math.sqrt(alongX * alongX + alongZ * alongZ) || 1;
  let back = i;
  for (let n = 1; n <= far; n++) {
    const column = Math.round(x - (alongX / long) * n);
    const row = Math.round(z - (alongZ / long) * n);
    if (column < 0 || column >= WIDTH || row < FIRST || row >= END) break;
    if (!isFloor(world, row * WIDTH + column)) break;
    back = row * WIDTH + column;
  }
  return back;
}

/** What `findPile` has found. Reused each time. */
export interface Pile {
  /** Whether sand can be pushed to the deep from there at all. */
  open: boolean;
  /** The column in the middle of the pile, or -1, and the sand in it. */
  at: number;
  sand: number;
  /** Where to begin to push it, on the side away from the deep, and where to walk to first. */
  behind: number;
  way: number;
}

export const createPile = (): Pile => ({ open: false, at: -1, sand: 0, behind: -1, way: -1 });

/** `sums[i]` is all free sand in the rows and columns before those of `i`, from the edge of the search. */
const SUM_WIDTH = WIDTH + 1;
const sums = new Float64Array(SUM_WIDTH * (END + 1));
/** 1 where other crabs are at work. */
const taken = new Uint8Array(N);

export const clearTaken = (): void => {
  taken.fill(0);
};

/** Leaves the sand around a column to the crab that is after it. */
export function take(x: number, z: number, { apart }: CrabsContent['pile']): void {
  const { columns, rows } = apart;
  const from = Math.max(0, x - columns);
  const to = Math.min(WIDTH, x + columns + 1);
  for (let row = Math.max(FIRST, z - rows); row <= z + rows && row < END; row++) {
    taken.fill(1, row * WIDTH + from, row * WIDTH + to);
  }
}

/**
 * Finds the pile that is worth the most to a crab at column `start`, among those no more than `reach`
 * steps away: its sand divided by the way to it. Sand that `take` has marked does not count.
 */
export function findPile(
  world: World, start: number, content: CrabsContent['pile'], reach: number, pile: Pile,
): void {
  const { near, half, least, behind } = content;
  const { sand } = world;
  pile.at = pile.behind = pile.way = -1;
  pile.sand = 0;
  readFloor(world, false);
  pile.open = flood(start, -1, reach) >= 0;
  if (!pile.open) return;

  const x = start % WIDTH;
  const from = Math.max(0, x - reach - half);
  const to = Math.min(WIDTH, x + reach + half + 1);
  sums.fill(0, FIRST * SUM_WIDTH + from, FIRST * SUM_WIDTH + to + 1);
  for (let row = FIRST; row < END; row++) {
    let line = 0;
    sums[(row + 1) * SUM_WIDTH + from] = 0;
    for (let c = from; c < to; c++) {
      const i = row * WIDTH + c;
      if (sand[i]! > 0 && taken[i] === 0 && kind[i] !== OFF) line += sand[i]!;
      sums[(row + 1) * SUM_WIDTH + c + 1] = sums[row * SUM_WIDTH + c + 1]! + line;
    }
  }

  let best = 0;
  for (let n = 0; n < count; n++) {
    const i = reached[n]!;
    const far = steps[i]!;
    if (far > reach) break;
    if (kind[i] === OFF) continue;
    const c = i % WIDTH;
    const row = (i - c) / WIDTH;
    const left = Math.max(from, c - half);
    const right = Math.min(to, c + half + 1);
    const top = Math.min(END, row + half + 1) * SUM_WIDTH;
    const bottom = Math.max(FIRST, row - half) * SUM_WIDTH;
    const lies = sums[top + right]! - sums[top + left]! - sums[bottom + right]! + sums[bottom + left]!;
    if (lies < least || lies <= best * (near + far)) continue;
    best = lies / (near + far);
    pile.at = i;
    pile.sand = lies;
  }
  if (pile.at < 0) return;
  pile.behind = behindOf(world, pile.at, behind);
  pile.way = wayTo(world, start, pile.behind);
  if (pile.way >= 0) return;
  // The sand itself can be reached, or it would not have been found.
  pile.behind = pile.at;
  pile.way = wayTo(world, start, pile.at);
}
