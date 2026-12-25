import { faceRow } from './coast';
import { CLIFF_TOP, DEEP, DT, LOOSE_END, N, NX, NZ, SEA, TICKS_PER_SECOND } from './constants';
import type { Content, CrabsContent } from './content';
import { addSand, load as amount } from './sand';
import type { GameState, World } from './state';

// Crabs carry dry sand down to the water. Each lives in a burrow on top of the cliff, just behind its
// edge, gathers a load, climbs down to the nearest water and pours it in there, for the undertow to
// take. All they carry is real sand that was real sand or rock before. Where no dry sand lies, they
// loosen the top of the rock: a voxel of it is a voxel of sand. A strong wave at the foot of the cliff
// sweeps them off, and they swim back. Nothing here draws a random number.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const LEVEL = SEA;
const CLIFF = CLIFF_TOP;
const FIRST = DEEP;
const LOOSE = LOOSE_END;
const STEP = DT;
const TICKS = TICKS_PER_SECOND;

/** What a crab does. */
export const DIGS = 0;
/** On the way to the water with its load. */
export const CARRIES = 1;
export const POURS = 2;
/** On the way to where it digs next. */
export const RETURNS = 3;
/** Swept off, and on its way back to the coast. */
export const SWIMS = 4;
/** There is nothing to dig, or nowhere to pour it. */
export const RESTS = 5;

/** Room for as many crabs as there can be. Those past `count` are all 0. */
export interface Crabs {
  count: number;
  readonly doing: Uint8Array;
  /** Steps left of digging, pouring, swimming or resting. */
  readonly left: Int32Array;
  /** Where it is. `z` counts rows from the deep, and the middle of a column is at half. */
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  /** The sand it carries, and the gold share of that. */
  readonly load: Float32Array;
  readonly gold: Float32Array;
  /** The column in the middle of its burrow, or -1 for both. */
  readonly burrowX: Int32Array;
  readonly burrowZ: Int32Array;
  /** Where it digs, and where it pours. */
  readonly digX: Int32Array;
  readonly digZ: Int32Array;
  readonly chuteX: Int32Array;
  readonly chuteZ: Int32Array;
}

/** The arrays of `Crabs`. */
export const CRAB_ARRAYS = [
  'doing', 'left', 'x', 'y', 'z', 'load', 'gold',
  'burrowX', 'burrowZ', 'digX', 'digZ', 'chuteX', 'chuteZ',
] as const satisfies readonly (keyof Crabs)[];

export const createCrabs = ({ most }: CrabsContent): Crabs => ({
  count: 0,
  doing: new Uint8Array(most),
  left: new Int32Array(most),
  x: new Float32Array(most),
  y: new Float32Array(most),
  z: new Float32Array(most),
  load: new Float32Array(most),
  gold: new Float32Array(most),
  burrowX: new Int32Array(most),
  burrowZ: new Int32Array(most),
  digX: new Int32Array(most),
  digZ: new Int32Array(most),
  chuteX: new Int32Array(most),
  chuteZ: new Int32Array(most),
});

/** Takes all crabs away. The next step brings as many as were bought. */
export function clearCrabs(crabs: Crabs): void {
  crabs.count = 0;
  for (const name of CRAB_ARRAYS) crabs[name].fill(0);
}

/**
 * How many times as easily the sand of each column moves, made anew in each step. It is 1 but for
 * the sand around burrows.
 */
export interface Loosened {
  readonly ease: Float64Array;
  /** Whether any of it is not 1. */
  any: boolean;
}

export const createLoosened = (): Loosened => ({ ease: new Float64Array(N).fill(1), any: false });

const clampRow = (z: number): number => Math.max(FIRST, Math.min(ROWS - 1, z));

/** The top of what stands at column `i`, water left out. */
const topOf = ({ rock, sand, capTop }: World, i: number): number =>
  capTop[i] === 0 ? rock[i]! + sand[i]! : capTop[i]!;

/** Whether loose sand lies at column `i` above the water line, open to the sky. */
const isDry = ({ rock, sand, capTop, water }: World, i: number, wetDepth: number): boolean =>
  capTop[i] === 0 && water[i]! <= wetDepth && rock[i]! + sand[i]! > LEVEL;

/** The dry sand in the patch around a column. */
function dryAround(world: World, x: number, z: number, { crabs, sand }: Content): number {
  const { columns, rows } = crabs.patch;
  let sum = 0;
  for (let row = Math.max(FIRST, z - rows); row <= z + rows && row < LOOSE; row++) {
    for (let c = Math.max(0, x - columns); c <= x + columns && c < WIDTH; c++) {
      const i = row * WIDTH + c;
      if (isDry(world, i, sand.wetDepth)) sum += world.sand[i]!;
    }
  }
  return sum;
}

/** The highest rock in the patch that a crab may loosen, or -1. */
function highestRock({ rock, capTop, water }: World, x: number, z: number, content: Content): number {
  const { columns, rows } = content.crabs.patch;
  const { wetDepth } = content.sand;
  // So much must be left that it is still cliff.
  let highest = LEVEL + content.crabs.burrow.lowest + 1;
  let best = -1;
  for (let row = Math.max(FIRST, z - rows); row <= z + rows && row < LOOSE; row++) {
    for (let c = Math.max(0, x - columns); c <= x + columns && c < WIDTH; c++) {
      const i = row * WIDTH + c;
      if (capTop[i] !== 0 || water[i]! > wetDepth || rock[i]! < highest) continue;
      highest = rock[i]!;
      best = i;
    }
  }
  return best;
}

/** How much rock the patch can still give. */
function spareRock({ rock, capTop, water }: World, x: number, z: number, content: Content): number {
  const { columns, rows } = content.crabs.patch;
  const lowest = LEVEL + content.crabs.burrow.lowest;
  let spare = 0;
  for (let row = Math.max(FIRST, z - rows); row <= z + rows && row < LOOSE; row++) {
    for (let c = Math.max(0, x - columns); c <= x + columns && c < WIDTH; c++) {
      const i = row * WIDTH + c;
      if (capTop[i] !== 0 || water[i]! > content.sand.wetDepth) continue;
      spare += Math.max(0, Math.floor(rock[i]! - lowest));
    }
  }
  return spare;
}

/** How deep still water would be at column `i`, whatever the waves do now. */
const depthAt = (world: World, i: number): number => LEVEL - topOf(world, i);

/**
 * The row at column `x` where a crab can pour: the first one toward the deep that is `minDepth` deep,
 * past at most `rows` of shallows. Or -1.
 */
function edgeRow(world: World, x: number, { rows, minDepth }: CrabsContent['chute']): number {
  let shallow = 0;
  for (let z = faceRow(world, x) - 1; z > FIRST; z--) {
    const depth = depthAt(world, z * WIDTH + x);
    if (depth >= minDepth) return z;
    if (depth > 0 && ++shallow > rows) return -1;
  }
  return -1;
}

/** The column that crab `k` lives near. They spread evenly along the coast, however many there are. */
export const homeOf = (k: number, { first, next }: CrabsContent['home']): number =>
  Math.floor(((first + k * next) % 1) * WIDTH);

/**
 * Whether the water has taken away most of what lay in front of the cliff at column `x`. While it has
 * not, crabs loosen no more rock there, so they can never fill the bay.
 */
function isClear(world: World, x: number, { mostSand }: CrabsContent['burrow']): boolean {
  let lies = 0;
  for (let z = faceRow(world, x) - 1; z >= FIRST; z--) lies += world.sand[z * WIDTH + x]!;
  return lies <= mostSand;
}

/**
 * Finds the nearest place for the burrow of crab `k`: behind the edge of the cliff near its home, with
 * rock to loosen, and clear water below. If there is none, the burrow stays where it is.
 */
function digBurrow(state: GameState, content: Content, k: number): void {
  const { crabs, world } = state;
  const { home, burrow, load } = content.crabs;
  const middle = homeOf(k, home);
  let nearest = Infinity;
  for (let d = 0; d <= home.reach && d < nearest; d++) {
    for (let side = -1; side <= 1; side += 2) {
      const x = middle + side * d;
      if (x < 0 || x >= WIDTH || (d === 0 && side === 1)) continue;
      if (!isClear(world, x, burrow)) continue;
      const face = faceRow(world, x);
      for (let back = burrow.behind; back <= burrow.farthest; back += burrow.every) {
        const z = face + back;
        if (d + back >= nearest || z >= LOOSE) break;
        if (!isCliff(world, z * WIDTH + x) || isTaken(crabs, k, x, z, burrow.apart)) continue;
        if (spareRock(world, x, z, content) < load) continue;
        nearest = d + back;
        crabs.burrowX[k] = x;
        crabs.burrowZ[k] = z;
      }
    }
  }
}

/** Whether another crab has its burrow right there. */
function isTaken(crabs: Crabs, k: number, x: number, z: number, apart: number): boolean {
  for (let other = 0; other < crabs.count; other++) {
    if (other === k || crabs.burrowX[other]! < 0) continue;
    if (Math.abs(crabs.burrowX[other]! - x) < apart && Math.abs(crabs.burrowZ[other]! - z) < apart) {
      return true;
    }
  }
  return false;
}

/**
 * Finds the nearest dry sand for crab `k`: a patch with a good share of a load in it. Returns whether
 * there is any near its home.
 */
function findDrySand(state: GameState, content: Content, k: number): boolean {
  const { crabs, world } = state;
  const { home, dry, load } = content.crabs;
  const middle = homeOf(k, home);
  let nearest = Infinity;
  for (let x = Math.max(0, middle - home.reach); x <= middle + home.reach && x < WIDTH; x++) {
    const face = faceRow(world, x);
    const end = Math.min(LOOSE, face + dry.rows);
    for (let z = Math.max(FIRST + 1, face - dry.rows); z < end; z++) {
      const i = z * WIDTH + x;
      if (world.sand[i]! < dry.least || !isDry(world, i, content.sand.wetDepth)) continue;
      const away = Math.abs(x - middle) + Math.abs(z + 0.5 - crabs.z[k]!);
      if (away >= nearest || dryAround(world, x, z, content) < load * dry.share) continue;
      nearest = away;
      crabs.digX[k] = x;
      crabs.digZ[k] = z;
    }
  }
  return nearest < Infinity;
}

/** Whether column `i` is whole cliff, as a burrow needs. */
const isCliff = ({ rock, capTop }: World, i: number): boolean => rock[i]! > CLIFF && capTop[i] === 0;

/** Whether the burrow of crab `k` is still in the cliff, not far behind its edge. */
function stands({ world, crabs }: GameState, { crabs: { burrow } }: Content, k: number): boolean {
  const x = crabs.burrowX[k]!;
  const z = crabs.burrowZ[k]!;
  if (!isCliff(world, z * WIDTH + x)) return false;
  const back = z - faceRow(world, x);
  return back >= 1 && back <= burrow.farthest;
}

/**
 * Gives up the burrow of crab `k` as soon as the cliff there has fallen. If the crab was at it, or on
 * its way, it looks for another at once.
 */
function leaveFallen(state: GameState, content: Content, k: number): void {
  const { crabs } = state;
  if (crabs.burrowX[k]! < 0 || stands(state, content, k)) return;
  const wasGoal = crabs.digX[k] === crabs.burrowX[k] && crabs.digZ[k] === crabs.burrowZ[k];
  crabs.burrowX[k] = crabs.burrowZ[k] = -1;
  const doing = crabs.doing[k];
  if (wasGoal && (doing === DIGS || doing === RETURNS)) findWork(state, content, k);
}

/**
 * Chooses where crab `k` goes next: to dry sand if there is any near, or else to its burrow. With no
 * burrow either, it waits where it is.
 */
function findWork(state: GameState, content: Content, k: number): void {
  const { crabs, world } = state;
  // One with no rock left to loosen is as good as none.
  if (
    crabs.burrowX[k]! >= 0 &&
    spareRock(world, crabs.burrowX[k]!, crabs.burrowZ[k]!, content) < content.crabs.load
  ) {
    crabs.burrowX[k] = crabs.burrowZ[k] = -1;
  }
  if (crabs.burrowX[k]! < 0 || !isClear(world, crabs.burrowX[k]!, content.crabs.burrow)) {
    digBurrow(state, content, k);
  }
  if (!findDrySand(state, content, k)) {
    if (crabs.burrowX[k]! < 0) {
      rest(crabs, content.crabs, k);
      return;
    }
    crabs.digX[k] = crabs.burrowX[k]!;
    crabs.digZ[k] = crabs.burrowZ[k]!;
  }
  crabs.doing[k] = RETURNS;
}

function rest(crabs: Crabs, { restSeconds }: CrabsContent, k: number): void {
  crabs.doing[k] = RESTS;
  crabs.left[k] = Math.round(restSeconds * TICKS);
}

/** Chooses the nearest water that crab `k` can pour its load into, and sends it there. */
function findChute(state: GameState, content: Content, k: number): void {
  const { crabs, world } = state;
  const { chute } = content.crabs;
  const from = Math.floor(crabs.x[k]!);
  let nearest = Infinity;
  for (let d = 0; d <= chute.reach && d < nearest; d++) {
    for (let side = -1; side <= 1; side += 2) {
      const x = from + side * d;
      if (x < 0 || x >= WIDTH || (d === 0 && side === 1)) continue;
      const z = edgeRow(world, x, chute);
      const away = d + Math.abs(z + 0.5 - crabs.z[k]!);
      if (z < 0 || away >= nearest) continue;
      nearest = away;
      crabs.chuteX[k] = x;
      crabs.chuteZ[k] = z;
    }
  }
  if (nearest < Infinity) crabs.doing[k] = CARRIES;
  else rest(crabs, content.crabs, k);
}

/** Puts a new crab on the coast, at its burrow or as near to its home as it can be. */
function arrive(state: GameState, content: Content, k: number): void {
  const { crabs, world } = state;
  crabs.burrowX[k] = crabs.burrowZ[k] = -1;
  digBurrow(state, content, k);
  crabs.gold[k] = crabs.load[k] = 0;
  const housed = crabs.burrowX[k]! >= 0;
  const x = housed ? crabs.burrowX[k]! : homeOf(k, content.crabs.home);
  const z = housed ? crabs.burrowZ[k]! : clampRow(faceRow(world, x));
  crabs.x[k] = x + 0.5;
  crabs.z[k] = z + 0.5;
  crabs.y[k] = topOf(world, z * WIDTH + x);
  findWork(state, content, k);
}

/** Loosens a voxel of rock at the burrow of crab `k`, until there is sand for all it can still take. */
function loosenRock(state: GameState, content: Content, k: number): void {
  const { world, crabs } = state;
  const { rock, ore } = world;
  const x = crabs.digX[k]!;
  const z = crabs.digZ[k]!;
  if (x !== crabs.burrowX[k] || z !== crabs.burrowZ[k]) return;
  if (dryAround(world, x, z, content) >= content.crabs.load - crabs.load[k]!) return;
  if (!isClear(world, x, content.crabs.burrow)) return;
  const i = highestRock(world, x, z, content);
  if (i < 0) return;
  rock[i]! -= 1;
  amount[0] = 1;
  addSand(world, i, ore, i);
}

/** Crab `k` takes a step's worth from the deepest dry sand in the patch where it digs. */
function gather({ world, crabs }: GameState, content: Content, k: number): void {
  const { sand, gold } = world;
  const { load, digSeconds, patch } = content.crabs;
  const x = crabs.digX[k]!;
  const z = crabs.digZ[k]!;
  let most = 0;
  let from = -1;
  for (let row = Math.max(FIRST, z - patch.rows); row <= z + patch.rows && row < LOOSE; row++) {
    for (let c = Math.max(0, x - patch.columns); c <= x + patch.columns && c < WIDTH; c++) {
      const i = row * WIDTH + c;
      if (sand[i]! <= most || !isDry(world, i, content.sand.wetDepth)) continue;
      most = sand[i]!;
      from = i;
    }
  }
  if (from < 0) return;
  const had = crabs.load[k]!;
  const n = Math.min(load - had, load / (digSeconds * TICKS), most);
  if (n <= 0) return;
  crabs.gold[k] = (crabs.gold[k]! * had + gold[from]! * n) / (had + n);
  crabs.load[k] = had + n;
  sand[from] = most - n;
}

function dig(state: GameState, content: Content, k: number): void {
  const { crabs } = state;
  loosenRock(state, content, k);
  gather(state, content, k);
  if (--crabs.left[k]! > 0) return;
  // A patch that has run out is no reason to climb down with next to nothing.
  if (crabs.load[k]! >= content.crabs.load * content.crabs.dry.share) findChute(state, content, k);
  else findWork(state, content, k);
}

/** Puts `share` of what crab `k` carries down at column `i`. */
function drop({ world, crabs }: GameState, k: number, i: number, share: number): void {
  const n = crabs.load[k]! * share;
  if (n <= 0) return;
  amount[0] = n;
  addSand(world, i, crabs.gold, k);
  crabs.load[k] = share === 1 ? 0 : crabs.load[k]! - n;
}

function pour(state: GameState, content: Content, k: number): void {
  const { crabs } = state;
  // The last step takes all that is left.
  drop(state, k, crabs.chuteZ[k]! * WIDTH + crabs.chuteX[k]!, 1 / crabs.left[k]!);
  if (--crabs.left[k]! > 0) return;
  crabs.gold[k] = 0;
  findWork(state, content, k);
}

/** Where a crab stands at column `i`: on the ground, or clinging to the cliff just over the water. */
const footing = (world: World, i: number, above: number): number =>
  Math.max(topOf(world, i), LEVEL + above);

const cellOf = ({ x, z }: Crabs, k: number): number =>
  clampRow(Math.floor(z[k]!)) * WIDTH + Math.max(0, Math.min(WIDTH - 1, Math.floor(x[k]!)));

/** Crab `k` walks and climbs one step toward the middle of a column. Returns whether it is there. */
function walk({ world, crabs }: GameState, content: Content, k: number, toX: number, toZ: number): boolean {
  const { speed, climb, above, stepUp } = content.crabs.walk;
  const { x, y, z } = crabs;
  const dx = toX + 0.5 - x[k]!;
  const dz = toZ + 0.5 - z[k]!;
  const far = Math.sqrt(dx * dx + dz * dz);
  const share = far > speed * STEP ? (speed * STEP) / far : 1;
  const nextX = x[k]! + dx * share;
  const nextZ = z[k]! + dz * share;
  const height = y[k]!;
  const here = footing(world, cellOf(crabs, k), above);
  const there = footing(
    world, clampRow(Math.floor(nextZ)) * WIDTH + Math.max(0, Math.min(WIDTH - 1, Math.floor(nextX))), above,
  );
  // It climbs a wall in front of it first, and comes all the way down one before it walks on.
  if (there > height + stepUp) {
    y[k] = height + climb * STEP;
    return false;
  }
  if (there < height - stepUp && here < height - stepUp) {
    y[k] = height - climb * STEP;
    return false;
  }
  x[k] = nextX;
  z[k] = nextZ;
  y[k] = height + Math.max(-climb * STEP, Math.min(climb * STEP, there - height));
  return share === 1;
}

/** Whether water that reaches crab `k` is fast enough to sweep it off. */
function isSwept({ world, crabs }: GameState, { crabs: content, water }: Content, k: number): boolean {
  const i = cellOf(crabs, k);
  const depth = world.water[i]!;
  if (depth < water.dry || world.bed[i]! + depth < crabs.y[k]! - content.walk.above) return false;
  const speedX = world.flowX[i]!;
  const speedZ = world.flowZ[i]!;
  return speedX * speedX + speedZ * speedZ > content.sweptOver * content.sweptOver;
}

/** Takes crab `k` off the coast. Its load falls where it was, or rides on to the deep. */
function sweep(state: GameState, { surf, swim }: CrabsContent, k: number): void {
  const { crabs } = state;
  const at = cellOf(crabs, k);
  drop(state, k, surf ? (FIRST - 1) * WIDTH + (at % WIDTH) : at, 1);
  crabs.gold[k] = 0;
  crabs.doing[k] = SWIMS;
  crabs.left[k] = Math.round(swim.seconds * TICKS);
}

/** Crab `k` is carried along by the water for a while, and then swims home. It is never lost. */
function swim(state: GameState, content: Content, k: number): void {
  const { world, crabs } = state;
  const { swim: way, chute, home, walk: step } = content.crabs;
  const { x, y, z } = crabs;
  const left = crabs.left[k]!;
  if ((way.seconds - way.adrift) * TICKS < left) {
    const i = cellOf(crabs, k);
    const nextX = Math.max(1, Math.min(WIDTH - 1.01, x[k]! + world.flowX[i]! * STEP));
    const nextZ = Math.max(FIRST + 1, Math.min(ROWS - 1, z[k]! + world.flowZ[i]! * STEP));
    if (topOf(world, Math.floor(nextZ) * WIDTH + Math.floor(nextX)) < LEVEL + step.above) {
      x[k] = nextX;
      z[k] = nextZ;
    }
  } else {
    const toX = crabs.burrowX[k]! >= 0 ? crabs.burrowX[k]! : homeOf(k, home);
    const edge = edgeRow(world, toX, chute);
    const toZ = edge >= 0 ? edge : clampRow(faceRow(world, toX) - 1);
    x[k]! += (toX + 0.5 - x[k]!) / left;
    z[k]! += (toZ + 0.5 - z[k]!) / left;
  }
  const i = cellOf(crabs, k);
  // It floats, and is out of sight for the moment that a headland is in its way.
  y[k] = world.water[i]! > 0 ? world.bed[i]! + world.water[i]! : LEVEL;
  if (--crabs.left[k]! > 0) return;
  y[k] = LEVEL + step.above;
  findWork(state, content, k);
}

/** Marks the sand around every burrow as loose. */
function loosenSand({ crabs }: GameState, { burrow }: CrabsContent, loosened: Loosened): void {
  const { ease } = loosened;
  if (loosened.any) ease.fill(1);
  loosened.any = false;
  const { columns, front, back } = burrow.around;
  for (let k = 0; k < crabs.count; k++) {
    const x = crabs.burrowX[k]!;
    const z = crabs.burrowZ[k]!;
    if (x < 0) continue;
    loosened.any = true;
    const first = Math.max(0, x - columns);
    const to = Math.min(WIDTH, x + columns + 1);
    for (let row = Math.max(FIRST, z - front); row <= z + back && row < LOOSE; row++) {
      for (let i = row * WIDTH + first; i < row * WIDTH + to; i++) ease[i] = burrow.loosened;
    }
  }
}

/** Moves every crab by one step, after the water and before the sand. */
export function stepCrabs(state: GameState, content: Content, loosened: Loosened): void {
  const { crabs } = state;
  const numbers = content.crabs;
  const wanted = Math.min(numbers.count, crabs.doing.length);
  if (crabs.count > wanted) clearCrabs(crabs);
  while (crabs.count < wanted) arrive(state, content, crabs.count++);
  for (let k = 0; k < crabs.count; k++) {
    leaveFallen(state, content, k);
    if (crabs.doing[k] === SWIMS) {
      swim(state, content, k);
      continue;
    }
    if (isSwept(state, content, k)) {
      sweep(state, numbers, k);
      continue;
    }
    switch (crabs.doing[k]) {
      case DIGS:
        dig(state, content, k);
        break;
      case CARRIES:
        if (walk(state, content, k, crabs.chuteX[k]!, crabs.chuteZ[k]!)) {
          crabs.doing[k] = POURS;
          crabs.left[k] = Math.round(numbers.pourSeconds * TICKS);
        }
        break;
      case POURS:
        pour(state, content, k);
        break;
      case RETURNS:
        if (walk(state, content, k, crabs.digX[k]!, crabs.digZ[k]!)) {
          crabs.doing[k] = DIGS;
          crabs.left[k] = Math.round(numbers.digSeconds * TICKS);
        }
        break;
      default:
        if (--crabs.left[k]! > 0) break;
        if (crabs.load[k]! >= numbers.load * numbers.dry.share) findChute(state, content, k);
        else findWork(state, content, k);
    }
  }
  loosenSand(state, numbers, loosened);
}

/** Takes the crabs along when the land slides one row toward the deep. Those that swim stay. */
export function slideCrabs({ crabs }: GameState): void {
  for (let k = 0; k < crabs.count; k++) {
    if (crabs.doing[k] !== SWIMS) crabs.z[k] = Math.max(FIRST, crabs.z[k]! - 1);
    if (crabs.burrowX[k]! >= 0) crabs.burrowZ[k] = Math.max(FIRST, crabs.burrowZ[k]! - 1);
    crabs.digZ[k] = Math.max(FIRST, crabs.digZ[k]! - 1);
    crabs.chuteZ[k] = Math.max(FIRST, crabs.chuteZ[k]! - 1);
  }
}
