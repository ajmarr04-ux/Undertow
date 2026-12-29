import { DEEP, FLOOR_TOP, LOOSE_END, N, NX } from './constants';
import type { CrabsContent, TrailsContent } from './content';
import type { World } from './state';
import type { Abrasives } from './stones';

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

/** What crabs heed besides in a tester's game with stones, trails and big piles: see `Abrasives` in stones.ts. */
let sights: Abrasives | null = null;
let trails: TrailsContent;
/** To be called before and after the turn of the crabs, so that no other game sees what is in this one. */
export function heed(seen: Abrasives | null, numbers: TrailsContent | undefined): void {
  sights = seen;
  if (numbers) trails = numbers;
}

/** Whether column `i` is open sea floor: no cliff, nothing hanging over it, no fallen stone and no jetty. */
export const isFloor = ({ rock, capTop, boulder, coral, ruin, post }: World, i: number): boolean =>
  rock[i]! <= HIGHEST && capTop[i] === 0 && boulder[i] === 0 && coral[i] === 0 && ruin[i] === 0 && post[i] === 0 &&
  (sights === null || sights.heavy[i] === 0);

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
export function readFloor(world: World, wide: boolean): void {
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

/** What the way from `start` to each column has cost, and the columns to go on from, by that cost. */
const costs = new Int32Array(N);
const waits = new Int32Array(N);
/** No way inside a box is as dear as that: a ring of lists, each the first column in it, and -1 for none. */
const RING = 32;
const firsts = new Int32Array(RING);
/** The columns on the way that was found, from its end. */
const along = new Int32Array(N);

/**
 * Finds the cheapest way from `start` to `goal` over floor, no farther than `margin` columns around the two, where worn
 * floor costs less. Call `readFloor` first. Returns whether there is one, with `before` as `flood` leaves it.
 */
function floodWorn(start: number, goal: number, { trail }: Abrasives): boolean {
  const { margin, cost, saved, deepest } = trails;
  const startX = start % WIDTH;
  const goalX = goal % WIDTH;
  const startZ = Math.floor(start / WIDTH);
  const goalZ = Math.floor(goal / WIDTH);
  const left = Math.max(0, Math.min(startX, goalX) - margin);
  const right = Math.min(WIDTH - 1, Math.max(startX, goalX) + margin);
  const front = Math.max(FIRST, Math.min(startZ, goalZ) - margin);
  const back = Math.min(END - 1, Math.max(startZ, goalZ) + margin);
  for (let row = front; row <= back; row++) costs.fill(-1, row * WIDTH + left, row * WIDTH + right + 1);
  firsts.fill(-1);
  costs[start] = 0;
  before[start] = start;
  waits[start] = -1;
  firsts[0] = start;
  // A column can wait only once at a time. It is done when its turn comes, and then has a cost under 0.
  let empty = 0;
  for (let now = 0; empty < RING; now++) {
    let i = firsts[now % RING]!;
    if (i < 0) {
      empty++;
      continue;
    }
    empty = 0;
    firsts[now % RING] = -1;
    while (i >= 0) {
      const following = waits[i]!;
      if (i === goal) return true;
      const x = i % WIDTH;
      const z = (i - x) / WIDTH;
      for (let side = 0; side < 8; side++) {
        const stepX = side < 3 ? -1 : side < 5 ? 0 : 1;
        const stepZ = side < 3 ? side - 1 : side === 3 ? -1 : side === 4 ? 1 : side - 6;
        if (x + stepX < left || x + stepX > right || z + stepZ < front || z + stepZ > back) continue;
        const j = i + stepZ * WIDTH + stepX;
        if (costs[j] !== -1 || kind[j]! < kind[i]!) continue;
        const slants = stepX !== 0 && stepZ !== 0;
        // Not around the corner of a rock.
        if (slants && (kind[i + stepX]! < kind[i]! || kind[i + stepZ * WIDTH]! < kind[i]!)) continue;
        const plain = cost - Math.round((saved * trail[j]!) / deepest);
        const to = now + (slants ? Math.round(plain * 1.41) : plain);
        // The first to come here is not always the cheapest by a voxel or so, which no crab knows.
        costs[j] = to;
        before[j] = i;
        waits[j] = firsts[to % RING]!;
        firsts[to % RING] = j;
      }
      i = following;
    }
  }
  return false;
}

/** The column on the way that `floodWorn` found, up to `ahead` from `start`, that lies straight ahead of it. */
function followWorn(start: number, goal: number, ahead: number): number {
  let length = 0;
  for (let i = goal; i !== start; i = before[i]!) along[length++] = i;
  for (let n = Math.max(0, length - ahead); n < length; n++) if (isStraight(start, along[n]!)) return along[n]!;
  return along[length - 1]!;
}

/** Whether any floor between two columns, or `margin` around them, is worn. */
function isWorn(start: number, goal: number, { trail }: Abrasives): boolean {
  const { margin } = trails;
  const from = Math.max(0, Math.min(start % WIDTH, goal % WIDTH) - margin);
  const to = Math.min(WIDTH, Math.max(start % WIDTH, goal % WIDTH) + margin + 1);
  const front = Math.max(FIRST, Math.floor(Math.min(start, goal) / WIDTH) - margin);
  const back = Math.min(END - 1, Math.floor(Math.max(start, goal) / WIDTH) + margin);
  for (let row = front; row <= back; row += 2) {
    for (let i = row * WIDTH + from; i < row * WIDTH + to; i += 2) if (trail[i]! > 0) return true;
  }
  return false;
}

/** What it costs a crab to go straight from one column to another, less where that is worn. */
const price = new Float64Array(1);
function readPrice(from: number, to: number, { trail }: Abrasives): void {
  const { cost, saved, deepest } = trails;
  const x = from % WIDTH;
  const z = Math.floor(from / WIDTH);
  const alongX = (to % WIDTH) - x;
  const alongZ = Math.floor(to / WIDTH) - z;
  const far = Math.sqrt(alongX * alongX + alongZ * alongZ);
  const pieces = Math.max(1, Math.ceil(far));
  let sum = 0;
  for (let n = 1; n <= pieces; n++) {
    const i = Math.round(z + (alongZ * n) / pieces) * WIDTH + Math.round(x + (alongX * n) / pieces);
    sum += cost - (saved * trail[i]!) / deepest;
  }
  price[0] = (sum / pieces) * far;
}

/**
 * How worn the straight way between two columns is, from 0 to 1, in the array that it returns. It is -1 when the way is
 * not open. Call `readFloor` first.
 */
export function wearOf(from: number, to: number, seen: Abrasives): Float64Array {
  const alongX = (to % WIDTH) - (from % WIDTH);
  const alongZ = Math.floor(to / WIDTH) - Math.floor(from / WIDTH);
  const far = Math.sqrt(alongX * alongX + alongZ * alongZ) || 1;
  readPrice(from, to, seen);
  price[0] = isStraight(from, to) ? (trails.cost - price[0]! / far) / trails.saved : -1;
  return price;
}

/** The end of the cheapest straight way out for sand at column `start`, or -1 when none of them is open. */
function outWorn(start: number, seen: Abrasives): number {
  const { aside, every } = trails;
  const x = start % WIDTH;
  let least = Infinity;
  let best = -1;
  for (let off = 0; off <= aside; off += every) {
    for (let side = -1; side <= 1; side += 2) {
      const column = x + side * off;
      if (column < 0 || column >= WIDTH || (off === 0 && side === 1)) continue;
      const out = FIRST_CELL + column;
      if (!isStraight(start, out)) continue;
      readPrice(start, out, seen);
      if (price[0]! >= least) continue;
      least = price[0]!;
      best = out;
    }
  }
  return best;
}

/** Where a crab at column `start` walks to first on its way to `goal`, or -1 when there is no way. */
export function wayTo(world: World, start: number, goal: number): number {
  readFloor(world, false);
  if (sights !== null && start !== goal && isWorn(start, goal, sights) && floodWorn(start, goal, sights)) {
    return followWorn(start, goal, trails.ahead);
  }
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
    if (sights !== null) {
      const out = outWorn(start, sights);
      if (out >= 0) return out;
    } else if (isStraight(start, ahead)) return ahead;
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

/** How much more a pile there draws a crab, because another has found that it is big. */
const calls = new Float32Array(N);
export const clearCalls = (): void => {
  calls.fill(0);
};

/** Tells of the pile around a column, which draws others so much more. */
export function call(x: number, z: number, { apart }: CrabsContent['pile'], pull: Float32Array, k: number): void {
  const from = Math.max(0, x - apart.columns);
  const to = Math.min(WIDTH, x + apart.columns + 1);
  for (let row = Math.max(FIRST, z - apart.rows); row <= z + apart.rows && row < END; row++) {
    for (let i = row * WIDTH + from; i < row * WIDTH + to; i++) calls[i] = Math.max(calls[i]!, pull[k]!);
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
      if (sights !== null && taken[i] === 0 && kind[i] !== OFF) line += sights.goods[i]!;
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
    const draws = sights === null ? lies : lies * (1 + calls[i]!);
    if (lies < least || draws <= best * (near + far)) continue;
    best = draws / (near + far);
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
