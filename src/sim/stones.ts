import { DEEP, N, NX, NZ, SEA } from './constants';
import type { AbrasivesContent, Content } from './content';
import { createBall, clearBall, type Ball } from './ball';
import { faceRow } from './coast';
import { sampleNoiseInto } from './land';
import { mixSeed } from './noise';
import { createRandom, nextRandom, seedRandom } from './random';
import { addSand, load } from './sand';
import type { GameState } from './state';

// Abrasives: loose stones that the water throws at the cliff. This file is what there is of them, where they come from
// and where they go. How they move is in stone-steps.ts. Until the first one comes out of the cliff there are none at all,
// and nothing here changes how the sea moves.
//
// A stone is a part of the rock that has fallen: what is in it did not become sand. As it wears, that sand comes out.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const COLUMNS = N;
const LEVEL = SEA;
const FIRST = DEEP;

/** Room for `most` stones. Those past `count` are all 0. */
export interface Stones {
  count: number;
  /** The number in the list of kinds. */
  readonly kind: Uint8Array;
  /** 1 while it lies still on the bed. */
  readonly rests: Uint8Array;
  /** Where it is. `z` counts rows from the deep, and the middle of a column is at half. `y` is its lower side. */
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly alongX: Float32Array;
  readonly alongZ: Float32Array;
  readonly up: Float32Array;
  /** How fast the water around it was in the last step. */
  readonly wasX: Float32Array;
  readonly wasZ: Float32Array;
  /** How wide it is, and was when it came. */
  readonly size: Float32Array;
  readonly born: Float32Array;
  /** From 1 for a new one down to `blunt`. */
  readonly sharp: Float32Array;
  /** The sand that is still in it, and the gold share of that. */
  readonly sand: Float32Array;
  readonly gold: Float32Array;
  /** How often it has struck the cliff, and the steps since it came. */
  readonly hits: Int32Array;
  readonly age: Int32Array;
}

/** The arrays of `Stones`. */
export const STONE_ARRAYS = [
  'kind', 'rests', 'x', 'y', 'z', 'alongX', 'alongZ', 'up', 'wasX', 'wasZ', 'size', 'born', 'sharp', 'sand', 'gold', 'hits', 'age',
] as const satisfies readonly (keyof Stones)[];

/** Why a stone is gone. */
export const WORN = 1;
export const TO_DEEP = 2;
/** There were too many. */
export const CROWDED = 3;

/** What has happened in this step, for the picture and for tests. */
export interface AbrasiveNews {
  /** Hits that can be seen: where, and how much health they took. */
  blows: number;
  readonly blowX: Float32Array;
  readonly blowY: Float32Array;
  readonly blowZ: Float32Array;
  readonly force: Float32Array;
  /** Stones that are gone: why, after how many hits and steps, and of which kind. */
  ended: number;
  readonly why: Uint8Array;
  readonly hits: Int32Array;
  readonly age: Int32Array;
  readonly kind: Uint8Array;
}

/** The arrays of `AbrasiveNews`. */
export const NEWS_ARRAYS = [
  'blowX', 'blowY', 'blowZ', 'force', 'why', 'hits', 'age', 'kind',
] as const satisfies readonly (keyof AbrasiveNews)[];

/** Room for as much news as a step can bring. More than that is left out. */
const MOST_NEWS = 32;

export interface Abrasives {
  /** Random numbers of their own. */
  readonly rng: Int32Array;
  /** Steps until something drifts in from the deep. */
  wait: number;
  readonly stones: Stones;
  readonly ball: Ball;
  /** How rich in stones the rock of each column is, from 0 to 1. */
  readonly veins: Float32Array;
  /** By how much the stones and the ball that lie in a column raise the bed that the water feels. */
  readonly raised: Float32Array;
  /**
   * The sand in the light stones that lie in each column, and 1 where a heavy one or the ball does. For the crabs, and
   * empty again after their turn.
   */
  readonly goods: Float32Array;
  readonly heavy: Uint8Array;
  /** How deep crabs have worn the floor of each column. See trails.ts. */
  readonly trail: Float32Array;
  /** How high the sill has risen so far. See sill.ts. */
  sill: number;
  /** How many columns of the cliff were falling in the last step. */
  crowd: number;
  /** Health of rock that stones and the ball have taken, all in all, the columns they broke, and voxels of low rock. */
  struck: number;
  smashed: number;
  planed: number;
  /** Stones that have come, and the sand in those that rock gave. */
  made: number;
  taken: number;
  readonly news: AbrasiveNews;
}

export function createAbrasives({ most }: AbrasivesContent): Abrasives {
  return {
    rng: createRandom(),
    wait: 0,
    stones: {
      count: 0,
      kind: new Uint8Array(most),
      rests: new Uint8Array(most),
      x: new Float32Array(most),
      y: new Float32Array(most),
      z: new Float32Array(most),
      alongX: new Float32Array(most),
      alongZ: new Float32Array(most),
      up: new Float32Array(most),
      wasX: new Float32Array(most),
      wasZ: new Float32Array(most),
      size: new Float32Array(most),
      born: new Float32Array(most),
      sharp: new Float32Array(most),
      sand: new Float32Array(most),
      gold: new Float32Array(most),
      hits: new Int32Array(most),
      age: new Int32Array(most),
    },
    ball: createBall(),
    veins: new Float32Array(N),
    raised: new Float32Array(N),
    goods: new Float32Array(N),
    heavy: new Uint8Array(N),
    trail: new Float32Array(N),
    sill: 0,
    crowd: 0,
    struck: 0,
    smashed: 0,
    planed: 0,
    made: 0,
    taken: 0,
    news: {
      blows: 0,
      blowX: new Float32Array(MOST_NEWS),
      blowY: new Float32Array(MOST_NEWS),
      blowZ: new Float32Array(MOST_NEWS),
      force: new Float32Array(MOST_NEWS),
      ended: 0,
      why: new Uint8Array(MOST_NEWS),
      hits: new Int32Array(MOST_NEWS),
      age: new Int32Array(MOST_NEWS),
      kind: new Uint8Array(MOST_NEWS),
    },
  };
}

/** Starts again on a coast that has just been built, with no stones and the ball in the hand of whoever has it. */
export function clearAbrasives(state: GameState, content: Content): void {
  const { abrasives, seed } = state;
  const { stones, news } = abrasives;
  seedRandom(abrasives.rng, seed ^ APART);
  stones.count = 0;
  for (let n = 0; n < STONE_ARRAYS.length; n++) stones[STONE_ARRAYS[n]!].fill(0);
  abrasives.raised.fill(0);
  abrasives.goods.fill(0);
  abrasives.heavy.fill(0);
  abrasives.trail.fill(0);
  abrasives.sill = abrasives.crowd = abrasives.struck = abrasives.smashed = abrasives.planed = abrasives.made = abrasives.taken = 0;
  clearNews(news);
  const { min, span } = content.abrasives.drift.seconds;
  abrasives.wait = Math.round((min + span * nextRandom(abrasives.rng)) * 60);
  layAllVeins(state, content);
  clearBall(abrasives.ball);
}

/** Forgets what the last step told, all of it, so that a game that is loaded is the same as one that is not. */
export function clearNews(news: AbrasiveNews): void {
  for (let n = 0; n < NEWS_ARRAYS.length; n++) {
    const { [NEWS_ARRAYS[n]!]: array } = news;
    array.fill(0);
  }
  news.blows = news.ended = 0;
}
/** So that these are not the numbers that the cliff draws. */
const APART = 0x5b1e;

/** The stones that the rock of layer `layer` holds, if any. */
const rockOf = ({ abrasives, layers }: Content, layer: number) => abrasives.rocks[layers.list[layer]!.id];

/** The number of the kind `id`. */
export function kindOf({ kinds }: AbrasivesContent, id: string): number {
  for (let k = 0; k < kinds.length; k++) if (kinds[k]!.id === id) return k;
  throw new Error(`there is no stone named ${id}`);
}

const sampled = new Float64Array(2);

/** Works out how rich all rock there is is. It follows from the seed and the place, so no save holds it. */
export function layAllVeins(state: GameState, content: Content): void {
  for (let z = 0; z < ROWS; z++) layVeins(state, content, z);
}

/** Works out how rich the rock of row `z` is. */
function layVeins(state: GameState, content: Content, z: number): void {
  const { veins } = state.abrasives;
  const numbers = content.abrasives.veins;
  const { from, full, least } = numbers;
  const mixed = mixSeed(state.seed);
  for (let x = 0; x < WIDTH; x++) {
    const i = z * WIDTH + x;
    const rock = rockOf(content, state.world.rockType[i]!);
    if (!rock || z < FIRST) {
      veins[i] = 0;
      continue;
    }
    sampleNoiseInto(sampled, mixed, numbers, x, z + state.offset);
    const rich = least + (1 - least) * Math.max(0, Math.min(1, (sampled[0]! - from) / (full - from)));
    veins[i] = 1 + rock.vein * (rich - 1);
  }
}

/** Notes that stone `k` is gone, and gives its number to the last one. What was in it must be out of it. */
function remove({ stones, news }: Abrasives, k: number, why: number): void {
  if (news.ended < MOST_NEWS) {
    const n = news.ended++;
    news.why[n] = why;
    news.hits[n] = stones.hits[k]!;
    news.age[n] = stones.age[k]!;
    news.kind[n] = stones.kind[k]!;
  }
  const last = --stones.count;
  for (let n = 0; n < STONE_ARRAYS.length; n++) {
    const array = stones[STONE_ARRAYS[n]!];
    array[k] = array[last]!;
    array[last] = 0;
  }
}

/** Stone `k` falls to sand where it is. In the deep the sea banks that at once. */
export function crumble({ abrasives, world }: GameState, k: number, why: number): void {
  const { stones } = abrasives;
  const row = Math.max(0, Math.min(ROWS - 1, Math.floor(stones.z[k]!)));
  const column = Math.max(0, Math.min(WIDTH - 1, Math.floor(stones.x[k]!)));
  if (stones.sand[k]! > 0) {
    load[0] = stones.sand[k]!;
    addSand(world, row * WIDTH + column, stones.gold, k);
  }
  remove(abrasives, k, why);
}

/** Makes room for one more: the stone that has worn the most falls to sand. */
function makeRoom(state: GameState): void {
  const { stones } = state.abrasives;
  let worst = 0;
  for (let k = 1; k < stones.count; k++) {
    if (stones.size[k]! * stones.born[worst]! < stones.size[worst]! * stones.born[k]!) worst = k;
  }
  crumble(state, worst, CROWDED);
}

/** What `addStone` makes: where, how fast, how wide, the sand in it and the gold share of that. */
export const next = { x: 0, y: 0, z: 0, alongX: 0, alongZ: 0, up: 0, size: 0, sand: 0, gold: 0 };

/** Adds the stone `next`. */
export function addStone(state: GameState, kind: number): void {
  const { abrasives } = state;
  const { stones } = abrasives;
  if (stones.count === stones.kind.length) makeRoom(state);
  const k = stones.count++;
  stones.kind[k] = kind;
  stones.rests[k] = 0;
  stones.x[k] = next.x;
  stones.y[k] = next.y;
  stones.z[k] = next.z;
  stones.alongX[k] = next.alongX;
  stones.alongZ[k] = next.alongZ;
  stones.up[k] = next.up;
  stones.wasX[k] = stones.wasZ[k] = 0;
  stones.size[k] = stones.born[k] = next.size;
  stones.sharp[k] = 1;
  stones.sand[k] = next.sand;
  stones.gold[k] = next.gold;
  stones.hits[k] = stones.age[k] = 0;
  abrasives.made++;
  abrasives.taken += next.sand;
}

/**
 * Rock that comes down in column `i` would leave `load` of sand. In some columns, and in more of them where the rock is
 * rich, a part of that stays whole as a stone, and `load` is less by as much. `crowd` is how many columns come down with
 * it. What is thrown out of a fall goes toward the deep with the water.
 */
export function leaveStone(state: GameState, content: Content, i: number, crowd: number): void {
  const { abrasives, world } = state;
  const numbers = content.abrasives;
  const rock = rockOf(content, world.rockType[i]!);
  if (!rock) return;
  const { rng, veins } = abrasives;
  if (nextRandom(rng) >= rock.chance * numbers.richer * veins[i]!) return;
  const kind = kindOf(numbers, rock.kind);
  const whole = numbers.kinds[kind]!.sand;
  const wide = rock.size.min + rock.size.span * nextRandom(rng) * Math.min(1, crowd / rock.crowd);
  const sand = Math.min(load[0]! * numbers.share, wide * wide * wide * whole);
  const size = Math.cbrt(sand / whole);
  if (size <= numbers.least) return;
  load[0]! -= sand;
  next.x = (i % WIDTH) + 0.5;
  next.z = Math.floor(i / WIDTH) + 0.5;
  next.y = world.rock[i]! + world.sand[i]!;
  next.alongX = (nextRandom(rng) - 0.5) * 8;
  next.alongZ = -8 * nextRandom(rng);
  next.up = 6 * nextRandom(rng);
  next.size = size;
  next.sand = sand;
  next.gold = world.ore[i]!;
  // Another may have to make room for it, and what falls to sand then goes through `load` as well.
  const left = load[0]!;
  addStone(state, kind);
  load[0] = left;
}

/**
 * Now and then a few stones that float come in from the deep, anywhere along the coast, once the first stone has come
 * out of the cliff. Until then a new game is all water and rock.
 */
export function driftIn(state: GameState, content: Content): void {
  const { abrasives } = state;
  const { rng } = abrasives;
  const { kind, seconds, count, size, row, spread } = content.abrasives.drift;
  // Farther on than the first chalk there would have been some, as on a coast that is built again.
  if ((abrasives.made === 0 && state.layer === 0) || --abrasives.wait > 0) return;
  abrasives.wait = Math.round((seconds.min + seconds.span * nextRandom(rng)) * 60);
  const number = kindOf(content.abrasives, kind);
  const middle = nextRandom(rng) * WIDTH;
  for (let left = Math.floor(count.min + count.span * nextRandom(rng)); left > 0; left--) {
    next.x = Math.max(0.5, Math.min(WIDTH - 0.5, middle + (nextRandom(rng) - 0.5) * 2 * spread));
    next.z = Math.max(FIRST + 0.5, row + (nextRandom(rng) - 0.5) * spread);
    next.y = LEVEL - 1;
    next.alongX = next.alongZ = next.up = 0;
    next.size = size.min + size.span * nextRandom(rng);
    next.sand = next.gold = 0;
    addStone(state, number);
  }
}

/**
 * Lays so many stones of the layer there on the bed before the middle of the cliff, for a game that begins on a coast
 * that would have some. They gave no rock, so there is no sand in them.
 */
export function layFirst(state: GameState, content: Content, count: number): void {
  const { abrasives: { rng }, world } = state;
  const across = WIDTH / 3;
  for (let k = 0; k < count; k++) {
    const x = Math.floor(WIDTH / 2 + (nextRandom(rng) - 0.5) * across);
    const face = faceRow(world, x);
    const rock = rockOf(content, world.rockType[face * WIDTH + x]!);
    if (!rock) continue;
    next.x = x + 0.5;
    next.z = Math.max(FIRST, face - 1 - Math.floor(12 * nextRandom(rng))) + 0.5;
    const i = Math.floor(next.z) * WIDTH + x;
    next.y = world.rock[i]! + world.sand[i]!;
    next.alongX = next.alongZ = next.up = next.sand = next.gold = 0;
    next.size = rock.size.min + rock.size.span * nextRandom(rng);
    addStone(state, kindOf(content.abrasives, rock.kind));
  }
}

/** Takes the stones along when the land slides one row toward the deep, and lays the veins of the new row. */
export function slideStones(state: GameState, content: Content): void {
  const { stones: { count, z }, veins, raised } = state.abrasives;
  for (let k = 0; k < count; k++) z[k] = Math.max(0, z[k]! - 1);
  veins.copyWithin(FIRST * WIDTH, (FIRST + 1) * WIDTH);
  raised.copyWithin(FIRST * WIDTH, (FIRST + 1) * WIDTH);
  raised.fill(0, COLUMNS - WIDTH);
  layVeins(state, content, ROWS - 1);
}
