import { faceRow } from './coast';
import { DEEP, DT, LOOSE_END, N, NX, NZ, TICKS_PER_SECOND } from './constants';
import type { AbrasivesContent, Content, CrabsContent } from './content';
import {
  behindOf, call, clearCalls, clearTaken, createPile, findPile, heed, isFloor, readFloor, take, wayTo, wayToDeep, wearOf,
  type Pile,
} from './crab-paths';
import { addSand, load as amount, moveSand } from './sand';
import { nextRandom } from './random';
import type { GameState, World } from './state';

// Crabs roam the sea floor and push loose sand into the deep. What they push stays real sand on the
// bed: a crab shoves the sand under and in front of its claws one column on, as far as its strength
// goes, and `stepSand` banks it as any other. The light stones among it go along. Water does nothing to
// them, and a near moon only nudges them. They do nothing to the cliff: with no sand left they walk about.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const FIRST = DEEP;
const LOOSE = LOOSE_END;
const STEP = DT;
const TICKS = TICKS_PER_SECOND;

/** What a crab does. A new one arrives, on the floor near its home. */
export const ARRIVES = 0;
/** It looks for the next thing to do, once `left` has run out. */
export const LOOKS = 1;
/** On its way to a pile. */
export const GOES = 2;
export const PUSHES = 3;
/** Shut in by rock, so it climbs over it. */
export const ESCAPES = 4;
/** With no sand left it walks about, rather where others have walked. */
export const WANDERS = 5;

/** Room for as many crabs as there can be. Those past `count` are all 0. */
export interface Crabs {
  count: number;
  readonly doing: Uint8Array;
  /** Steps left of what it does, or of its patience with it. */
  readonly left: Int32Array;
  /** Where it is. `z` counts rows from the deep, and the middle of a column is at half. */
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  /** Which way it faces: 1 long, or 0 before it has arrived. */
  readonly headX: Float32Array;
  readonly headZ: Float32Array;
  /** Sand on its back, and the gold share of that. Only until it arrives, in a game from when they carried any. */
  readonly load: Float32Array;
  readonly gold: Float32Array;
  /** Where it wants to be, and the corner on the way there that it walks to first. */
  readonly goalX: Int32Array;
  readonly goalZ: Int32Array;
  readonly wayX: Int32Array;
  readonly wayZ: Int32Array;
  /** The sand in the pile that it has last found. */
  readonly found: Float32Array;
}

/** The arrays of `Crabs`. */
export const CRAB_ARRAYS = [
  'doing', 'left', 'x', 'y', 'z', 'headX', 'headZ', 'load', 'gold', 'goalX', 'goalZ', 'wayX', 'wayZ', 'found',
] as const satisfies readonly (keyof Crabs)[];

export const createCrabs = ({ most }: CrabsContent): Crabs => ({
  count: 0,
  doing: new Uint8Array(most),
  left: new Int32Array(most),
  x: new Float32Array(most),
  y: new Float32Array(most),
  z: new Float32Array(most),
  headX: new Float32Array(most),
  headZ: new Float32Array(most),
  load: new Float32Array(most),
  gold: new Float32Array(most),
  goalX: new Int32Array(most),
  goalZ: new Int32Array(most),
  wayX: new Int32Array(most),
  wayZ: new Int32Array(most),
  found: new Float32Array(most),
});

/** Takes all crabs away. The next step brings as many as were bought. */
export function clearCrabs(crabs: Crabs): void {
  crabs.count = 0;
  for (const name of CRAB_ARRAYS) crabs[name].fill(0);
}

/** How many times as easily the sand of each column moves, made anew in each step. It is 1 but for trails. */
export interface Loosened {
  readonly ease: Float64Array;
  /** Whether any of it is not 1. */
  any: boolean;
}

export const createLoosened = (): Loosened => ({ ease: new Float64Array(N).fill(1), any: false });

const clampRow = (z: number): number => Math.max(FIRST, Math.min(ROWS - 1, z));
const clampColumn = (x: number): number => Math.max(0, Math.min(WIDTH - 1, x));

/** The top of what stands at column `i`, water left out. */
const topOf = ({ rock, sand, capTop }: World, i: number): number =>
  capTop[i] === 0 ? rock[i]! + sand[i]! : capTop[i]!;

const cellAt = (x: number, z: number): number =>
  clampRow(Math.floor(z)) * WIDTH + clampColumn(Math.floor(x));

const cellOf = ({ x, z }: Crabs, k: number): number => cellAt(x[k]!, z[k]!);

function setGoal({ goalX, goalZ, wayX, wayZ }: Crabs, k: number, goal: number, way: number): void {
  goalX[k] = goal % WIDTH;
  goalZ[k] = Math.floor(goal / WIDTH);
  wayX[k] = way % WIDTH;
  wayZ[k] = Math.floor(way / WIDTH);
}

/** Begins something that lasts `seconds`, or that the crab gives up after so long. */
function begin(crabs: Crabs, k: number, doing: number, seconds: number): void {
  crabs.doing[k] = doing;
  crabs.left[k] = Math.round(seconds * TICKS);
}

/** The column that crab `k` arrives at. They spread evenly along the coast, however many there are. */
export const homeOf = (k: number, { first, next }: CrabsContent['home']): number =>
  Math.floor(((first + k * next) % 1) * WIDTH);

/** The first row of open floor at column `x`, seen from the foot of the cliff, or -1. */
function footRow(world: World, x: number): number {
  for (let z = Math.min(LOOSE, faceRow(world, x)) - 1; z >= FIRST; z--) {
    if (isFloor(world, z * WIDTH + x)) return z;
  }
  return -1;
}

/** Puts what crab `k` has on its back down at column `i`. */
function drop({ world, crabs }: GameState, k: number, i: number): void {
  amount[0] = crabs.load[k]!;
  addSand(world, i, crabs.gold, k);
  crabs.load[k] = crabs.gold[k] = 0;
}

/** Puts crab `k` on the floor at the foot of the cliff, with what it had on its back beside it. */
function arrive(state: GameState, content: Content, k: number): void {
  const { crabs, world } = state;
  const x = homeOf(k, content.crabs.home);
  const i = Math.max(FIRST, footRow(world, x)) * WIDTH + x;
  if (crabs.load[k]! > 0) drop(state, k, i);
  crabs.x[k] = x + 0.5;
  crabs.z[k] = Math.floor(i / WIDTH) + 0.5;
  crabs.y[k] = topOf(world, i);
  crabs.headX[k] = 0;
  crabs.headZ[k] = -1;
  setGoal(crabs, k, i, i);
  begin(crabs, k, LOOKS, 0);
}

// Pushing.

const pile: Pile = createPile();

/** Chooses what crab `k` does next: it goes for the pile that is worth the most to it, or wanders when there is none. */
function look(state: GameState, content: Content, k: number): void {
  const { crabs, world } = state;
  const { pile: numbers, patience, restSeconds } = content.crabs;
  clearTaken();
  clearCalls();
  for (let other = 0; other < crabs.count; other++) {
    if (other === k) continue;
    const doing = crabs.doing[other];
    // Where one has found a big pile there is room for more of them, the more the bigger it is.
    if ((doing === GOES || doing === PUSHES) && drawTo(crabs, content.abrasives.crabs, other)) {
      const at = doing === GOES ? crabs.goalZ[other]! : Math.floor(crabs.z[other]!);
      call(doing === GOES ? crabs.goalX[other]! : Math.floor(crabs.x[other]!), at, numbers, draw, 0);
      continue;
    }
    if (doing === GOES) take(crabs.goalX[other]!, crabs.goalZ[other]!, numbers);
    else if (doing === PUSHES) take(Math.floor(crabs.x[other]!), Math.floor(crabs.z[other]!), numbers);
  }
  const here = cellOf(crabs, k);
  findPile(world, here, numbers, numbers.reach, pile);
  if (!pile.open) {
    setGoal(crabs, k, FIRST * WIDTH + (here % WIDTH), FIRST * WIDTH + (here % WIDTH));
    begin(crabs, k, ESCAPES, 0);
    return;
  }
  crabs.found[k] = Math.max(0, pile.sand);
  // One far away is better than none.
  if (pile.at < 0) findPile(world, here, numbers, numbers.far, pile);
  if (pile.at >= 0) {
    setGoal(crabs, k, pile.behind, pile.way);
    begin(crabs, k, GOES, patience.walk);
  } else if (!wander(state, content, k)) {
    begin(crabs, k, LOOKS, restSeconds);
  }
}

/** How much more a pile draws others, for `call`. */
const draw = new Float32Array(1);

/** Whether the pile that crab `k` has found is big enough to draw others, and how much, in `draw`. */
function drawTo({ found }: Crabs, { big, full, pull }: AbrasivesContent['crabs'], k: number): boolean {
  draw[0] = pull * Math.min(1, found[k]! / full);
  return found[k]! >= big;
}

/** How many ways a crab that wanders thinks of. */
const THOUGHTS = 6;

/** Crab `k` walks to some place not far away, one of a few, and rather along a way that is worn. */
function wander(state: GameState, content: Content, k: number): boolean {
  const { crabs, world } = state;
  const { abrasives } = state;
  const { least, most, chance } = content.abrasives.crabs.wander;
  const { rng } = abrasives;
  const here = cellOf(crabs, k);
  readFloor(world, false);
  let best = -1;
  let worth = 0;
  for (let n = 0; n < THOUGHTS; n++) {
    const angle = nextRandom(rng) * Math.PI * 2;
    const far = least + (most - least) * nextRandom(rng);
    const x = Math.round(crabs.x[k]! + Math.cos(angle) * far);
    const z = Math.round(crabs.z[k]! + Math.sin(angle) * far);
    const luck = chance * nextRandom(rng);
    if (x < 0 || x >= WIDTH || z < FIRST || z >= LOOSE) continue;
    const goal = z * WIDTH + x;
    const worn = wearOf(here, goal, abrasives)[0]!;
    if (worn < 0 || worn + luck <= worth) continue;
    worth = worn + luck;
    best = goal;
  }
  if (best < 0) return false;
  setGoal(crabs, k, best, best);
  begin(crabs, k, WANDERS, content.crabs.patience.walk);
  return true;
}

/** Begins to push all that lies on the way to the deep. */
function beginPush(state: GameState, { patience }: CrabsContent, k: number): void {
  const { crabs, world } = state;
  const way = wayToDeep(world, cellOf(crabs, k));
  if (way < 0) {
    begin(crabs, k, LOOKS, 0);
    return;
  }
  setGoal(crabs, k, way, way);
  begin(crabs, k, PUSHES, patience.push);
}

/**
 * Shoves the sand under and in front of the claws of crab `k` one column on. It moves `load` of sand as
 * fast as the crab goes, or more sand so much slower. Returns whether there was enough to go on with.
 */
function shove(state: GameState, content: CrabsContent, k: number): boolean {
  const { world, crabs, abrasives } = state;
  const { rock, sand } = world;
  const { half, ahead, behind, cup, climb } = content.claws;
  const x = crabs.x[k]!;
  const z = crabs.z[k]!;
  const headX = crabs.headX[k]!;
  const headZ = crabs.headZ[k]!;
  const reach = Math.ceil(Math.max(half, ahead));
  const middleX = Math.floor(x);
  const middleZ = Math.floor(z);
  // From the front to the back, so that no sand is moved twice.
  const backX = headX < 0 ? 1 : -1;
  const backZ = headZ < 0 ? 1 : -1;
  const goods = abrasives.stones.count > 0 ? abrasives.goods : null;
  let lies = 0;
  let share = 0;
  // First all is added up, and then each column gives its share of what the crab can move.
  for (let pass = 0; pass < 2; pass++) {
    for (let r = -reach; r <= reach; r++) {
      const row = middleZ + r * backZ;
      if (row < FIRST || row >= LOOSE) continue;
      for (let c = -reach; c <= reach; c++) {
        const column = middleX + c * backX;
        if (column < 0 || column >= WIDTH) continue;
        const i = row * WIDTH + column;
        const stony = goods !== null && goods[i]! > 0;
        if ((sand[i]! < 0.01 && !stony) || !isFloor(world, i)) continue;
        const dx = column + 0.5 - x;
        const dz = row + 0.5 - z;
        const forward = dx * headX + dz * headZ;
        const aside = dz * headX - dx * headZ;
        if (forward < -behind || forward > ahead || Math.abs(aside) > half) continue;
        if (pass === 0) {
          lies += sand[i]!;
          if (stony) lies += goods[i]!;
          continue;
        }
        // The claws are cupped: what lies to the side also goes toward the middle.
        const inward = Math.abs(aside) > 1 ? -Math.sign(aside) * cup : 0;
        const alongX = headX - headZ * inward;
        const alongZ = headZ + headX * inward;
        const all = Math.abs(alongX) + Math.abs(alongZ);
        const n = sand[i]! * share;
        const top = rock[i]! + sand[i]!;
        const nextX = column + Math.sign(alongX);
        if (alongX !== 0 && nextX >= 0 && nextX < WIDTH) {
          const j = row * WIDTH + nextX;
          amount[0] = (n * Math.abs(alongX)) / all;
          if (isFloor(world, j) && rock[j]! <= top + climb) moveSand(world, i, j);
        }
        if (alongZ !== 0) {
          const j = i + Math.sign(alongZ) * WIDTH;
          amount[0] = (n * Math.abs(alongZ)) / all;
          if (isFloor(world, j) && rock[j]! <= top + climb) moveSand(world, i, j);
        }
      }
    }
    if (pass === 0) {
      if (lies <= 0) return false;
      share = Math.min(1, (content.load * content.walk.push * content.pace * STEP) / lies);
    }
  }
  if (goods !== null) shoveStones(state, content, k, share > 0.99);
  return lies >= content.claws.least;
}

/** The light stones that lie before the claws of crab `k` go along with it, unless it has more sand than it can move. */
function shoveStones({ world, crabs, abrasives }: GameState, content: CrabsContent, k: number, free: boolean): void {
  const { stones, goods } = abrasives;
  const { x, z, count } = stones;
  const { half, ahead, behind } = content.claws;
  const crabX = crabs.x[k]!;
  const crabZ = crabs.z[k]!;
  const headX = crabs.headX[k]!;
  const headZ = crabs.headZ[k]!;
  const long = content.walk.push * content.pace * STEP * (free ? 1 : 0.5);
  for (let n = 0; n < count; n++) {
    const dx = x[n]! - crabX;
    const dz = z[n]! - crabZ;
    const forward = dx * headX + dz * headZ;
    if (forward < -behind || forward > ahead) continue;
    const aside = dz * headX - dx * headZ;
    if (aside > half || aside < -half) continue;
    // Only what lies there, and is no heavier than a crab can push.
    if (goods[(z[n]! | 0) * WIDTH + (x[n]! | 0)] === 0 || stones.y[n]! > crabs.y[k]! + ahead) continue;
    const nextX = x[n]! + headX * long;
    const nextZ = z[n]! + headZ * long;
    if (nextX < 0.5 || nextX > WIDTH - 0.5 || (nextZ >= FIRST && !isFloor(world, (nextZ | 0) * WIDTH + (nextX | 0)))) continue;
    x[n] = nextX;
    z[n] = nextZ;
  }
}

/** Whether crab `k` faces about the way it is to push. If not, it turns that way. */
function faces(crabs: Crabs, content: CrabsContent, k: number): boolean {
  const { x, z, headX, headZ, wayX, wayZ } = crabs;
  const dx = wayX[k]! + 0.5 - x[k]!;
  const dz = wayZ[k]! + 0.5 - z[k]!;
  const far = Math.sqrt(dx * dx + dz * dz);
  if (far < 1 || (dx * headX[k]! + dz * headZ[k]!) / far > 0.8) return true;
  aim[0] = dx / far;
  aim[1] = dz / far;
  turn(crabs, content, k);
  return false;
}

function push(state: GameState, content: CrabsContent, k: number): void {
  const { crabs } = state;
  if (!faces(crabs, content, k)) {
    settle(state, content, k);
    return;
  }
  if (shove(state, content, k)) crabs.left[k] = Math.round(content.patience.push * TICKS);
  else if (--crabs.left[k]! <= 0) {
    // Its pile has gone, or the moon has nudged it away from it.
    begin(crabs, k, LOOKS, 0);
    return;
  }
  const went = walk(state, content, k, true, true);
  if (went !== ONWARD) endPush(state, content, k, went === THERE && crabs.wayZ[k]! > FIRST);
}

/** Crab `k` has come to the deep, or to a corner, or something has fallen in its way. */
function endPush(state: GameState, content: CrabsContent, k: number, atCorner: boolean): void {
  if (atCorner) turnCorner(state, content, k);
  else begin(state.crabs, k, LOOKS, 0);
}

/** At a corner crab `k` walks around the sand in front of it, to push it on in the new direction. */
function turnCorner({ crabs, world }: GameState, { pile: numbers, patience }: CrabsContent, k: number): void {
  const here = cellOf(crabs, k);
  const { behind } = numbers;
  const ahead = cellAt(crabs.x[k]! + crabs.headX[k]! * behind, crabs.z[k]! + crabs.headZ[k]! * behind);
  const goal = behindOf(world, isFloor(world, ahead) ? ahead : here, behind);
  const way = wayTo(world, here, goal);
  setGoal(crabs, k, way < 0 ? here : goal, way < 0 ? here : way);
  begin(crabs, k, GOES, patience.walk);
}

/** Crab `k` goes on to its pile, by way of the corners. */
function go(state: GameState, content: CrabsContent, k: number): void {
  const { crabs, world } = state;
  if (--crabs.left[k]! <= 0) {
    begin(crabs, k, LOOKS, 0);
    return;
  }
  const went = walk(state, content, k, true, false);
  if (went === ONWARD) return;
  const goal = crabs.goalZ[k]! * WIDTH + crabs.goalX[k]!;
  if (went === THERE && crabs.wayX[k] === crabs.goalX[k] && crabs.wayZ[k] === crabs.goalZ[k]) {
    beginPush(state, content, k);
    return;
  }
  const way = wayTo(world, cellOf(crabs, k), goal);
  if (way < 0) begin(crabs, k, LOOKS, 0);
  else setGoal(crabs, k, goal, way);
}

/** Crab `k` walks about. A new pile is seen at the end of the way, which is never long. */
function stroll(state: GameState, content: CrabsContent, k: number): void {
  const { crabs } = state;
  const went = walk(state, content, k, true, false);
  if (went !== ONWARD || --crabs.left[k]! <= 0) begin(crabs, k, LOOKS, 0);
}

/** Crab `k` climbs over what shuts it in. `left` is 1 once it is off the floor. */
function escape(state: GameState, content: CrabsContent, k: number): void {
  const { crabs, world } = state;
  const went = walk(state, content, k, false, false);
  const onFloor = isFloor(world, cellOf(crabs, k));
  if (!onFloor) crabs.left[k] = 1;
  if (went === THERE || (onFloor && crabs.left[k] === 1)) begin(crabs, k, LOOKS, 0);
}

// Walking.

/** What came of a step: still on its way, at the end of it, or shut off from it. */
const ONWARD = 0;
const THERE = 1;
const STOPPED = 2;

/**
 * The direction for `turn`, 1 long. It is not a parameter for the same reason as `load` in sand.ts: a
 * decimal number passed to a function can cost an allocation.
 */
const aim = new Float64Array(2);

/** Turns crab `k` a little toward `aim`. */
function turn({ headX, headZ }: Crabs, { walk: { turn: ease } }: CrabsContent, k: number): void {
  const toX = aim[0]!;
  const toZ = aim[1]!;
  let x = headX[k]! + (toX - headX[k]!) * ease;
  let z = headZ[k]! + (toZ - headZ[k]!) * ease;
  const long = Math.sqrt(x * x + z * z);
  // Halfway to the opposite direction it has none, and goes on by one side.
  if (long < 0.1) {
    x = toZ;
    z = -toX;
  } else {
    x /= long;
    z /= long;
  }
  headX[k] = x;
  headZ[k] = z;
}

/**
 * Crab `k` walks one step toward its next corner, climbing where the ground is steep. One that is
 * `bound` to the floor does not leave it, and one that `pushes` is slower.
 */
function walk(
  { world, crabs }: GameState, content: CrabsContent, k: number, bound: boolean, pushes: boolean,
): number {
  const { walk: way, pace } = content;
  const { x, y, z } = crabs;
  const long = (pushes ? way.push : way.speed) * pace * STEP;
  const here = cellOf(crabs, k);
  const hereX = here % WIDTH;
  const hereZ = (here - hereX) / WIDTH;
  const onFloor = isFloor(world, here);
  let toX = crabs.wayX[k]!;
  let toZ = crabs.wayZ[k]!;
  let nextX: number;
  let nextZ: number;
  let next: number;
  let came: number;
  // When it would cut a corner it goes to the middle of its column first. From there the way is clear,
  // if it still is.
  let turnsBack = false;
  for (;;) {
    const dx = toX + 0.5 - x[k]!;
    const dz = toZ + 0.5 - z[k]!;
    const far = Math.sqrt(dx * dx + dz * dz);
    if (turnsBack && far < 0.01) return STOPPED;
    if (!turnsBack && far > 0.01) {
      aim[0] = dx / far;
      aim[1] = dz / far;
      turn(crabs, content, k);
    }
    const share = far > long ? long / far : 1;
    nextX = x[k]! + dx * share;
    nextZ = z[k]! + dz * share;
    next = cellAt(nextX, nextZ);
    came = !turnsBack && far <= long ? THERE : ONWARD;
    if (turnsBack || !bound || !onFloor || next === here || isFloor(world, next)) break;
    turnsBack = true;
    toX = hereX;
    toZ = hereZ;
  }
  const height = y[k]!;
  const climb = way.climb * pace * STEP;
  const there = topOf(world, next);
  // It climbs a wall in front of it first, and comes all the way down one before it walks on.
  if (there > height + way.stepUp) {
    y[k] = height + climb;
    return ONWARD;
  }
  if (there < height - way.stepUp && topOf(world, here) < height - way.stepUp) {
    y[k] = height - climb;
    return ONWARD;
  }
  x[k] = nextX;
  z[k] = nextZ;
  y[k] = height + Math.max(-climb, Math.min(climb, there - height));
  return came;
}

/** A crab that stands still stays on the ground, also when that rises or sinks. */
function settle({ world, crabs }: GameState, { walk: way, pace }: CrabsContent, k: number): void {
  const climb = way.climb * pace * STEP;
  const height = crabs.y[k]!;
  crabs.y[k] = height + Math.max(-climb, Math.min(climb, topOf(world, cellOf(crabs, k)) - height));
}

/**
 * The moon nudges a crab on the floor aside while it is near, the more the nearer it is. The crab goes
 * on with what it does. It is never moved off the floor, onto rock or into the deep.
 */
function nudge({ world, crabs, moon }: GameState, content: CrabsContent, k: number): void {
  const { speed, reach } = content.nudge;
  const { x, z } = crabs;
  const dx = x[k]! - moon.x;
  const dz = z[k]! - moon.z;
  const away = Math.sqrt(dx * dx + dz * dz);
  if (away >= reach) return;
  const here = cellOf(crabs, k);
  // One on the cliff or on its way up holds on to it.
  if (!isFloor(world, here) || crabs.y[k]! > topOf(world, here) + content.walk.stepUp) return;
  const long = speed * (1 - away / reach) * STEP;
  // Right under the moon every way leads out.
  const nextX = x[k]! + (away > 0.01 ? (dx / away) * long : long);
  const nextZ = z[k]! + (away > 0.01 ? (dz / away) * long : 0);
  if (nextX > 0.5 && nextX < WIDTH - 0.5 && isFloor(world, cellAt(nextX, z[k]!))) x[k] = nextX;
  if (nextZ > FIRST + 0.5 && nextZ < LOOSE && isFloor(world, cellAt(x[k]!, nextZ))) z[k] = nextZ;
}

/** Moves every crab by one step, after the water and before the sand. */
export function stepCrabs(state: GameState, content: Content, loosened: Loosened): void {
  const { crabs } = state;
  const numbers = content.crabs;
  const wanted = Math.min(numbers.count, crabs.doing.length);
  if (crabs.count > wanted) clearCrabs(crabs);
  crabs.count = wanted;
  // Only one looks around in a step, so that no step takes much longer than another.
  let looked = false;
  heed(state.abrasives, content.abrasives.trails);
  for (let k = 0; k < crabs.count; k++) {
    if (crabs.doing[k] === ARRIVES) arrive(state, content, k);
    nudge(state, numbers, k);
    switch (crabs.doing[k]) {
      case GOES:
        go(state, numbers, k);
        break;
      case PUSHES:
        push(state, numbers, k);
        break;
      case ESCAPES:
        escape(state, numbers, k);
        break;
      case WANDERS:
        stroll(state, numbers, k);
        break;
      default:
        settle(state, numbers, k);
        if (crabs.left[k]! > 0) crabs.left[k]!--;
        else if (!looked) {
          looked = true;
          look(state, content, k);
        }
    }
  }
  heed(null, undefined);
  state.abrasives.goods.fill(0);
  state.abrasives.heavy.fill(0);
  if (loosened.any) loosened.ease.fill(1);
  loosened.any = false;
}

/** Takes the crabs along when the land slides one row toward the deep, with the sand they push. */
export function slideCrabs({ crabs }: GameState): void {
  for (let k = 0; k < crabs.count; k++) {
    crabs.z[k] = Math.max(FIRST + 0.5, crabs.z[k]! - 1);
    crabs.goalZ[k] = Math.max(FIRST, crabs.goalZ[k]! - 1);
    crabs.wayZ[k] = Math.max(FIRST, crabs.wayZ[k]! - 1);
  }
}
