import { DEEP, DT, LOOSE_END, NX, NZ, SEA } from './constants';
import type { Content, ReefContent } from './content';
import { kelpAt } from './kelp';
import { wake } from './placed';
import { addSand, load } from './sand';
import type { GameState, World } from './state';
import { wallRow } from './wall';

// Reefs. A seed is planted on the sea bed, and grows there out of the sand that settles around it in calm
// water. Its coral is a part of the rock, as a boulder is, and `world.coral` says how much of it. So water,
// sand and boulders meet a raised bed and need not know of it. All a reef is made of is the seed
// and the sand it has bound: when it loses height, that sand lies on the bed again.
//
// The player has one seed for each level bought. Those that are not on the bed are in the hand, so the
// hand is never counted by itself and no seed can be lost.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const FIRST = DEEP;
const LOOSE = LOOSE_END;
const LEVEL = SEA;
const STEP = DT;

export interface Reefs {
  /** How many are on the bed. The arrays have room for `most` and `wild` together, and the rest is 0. */
  count: number;
  /** The column and row in the middle of each. */
  readonly x: Int32Array;
  readonly z: Int32Array;
  /** 1 for one that came from a chipped piece and not from a seed of the player. */
  readonly wild: Uint8Array;
  /** The sand it has bound, and the gold share of that. */
  readonly sand: Float32Array;
  readonly gold: Float32Array;
  /** How much of its height has been chipped off and has not grown again. Only the picture reads it. */
  readonly scar: Float32Array;
  /** How fast the water over it has lately been. */
  readonly rush: Float32Array;
  /** The highest that the crest which is over it now has been, or 0. */
  readonly peak: Float32Array;
  /** 1 while a surge that has chipped it still goes on. */
  readonly surging: Uint8Array;
  /** Steps until the next crest and the next surge count as new ones. */
  readonly crestWait: Int32Array;
  readonly surgeWait: Int32Array;
}

/** The arrays of `Reefs`, in the order of a save. */
export const REEF_ARRAYS = [
  'x', 'z', 'wild', 'sand', 'gold', 'scar', 'rush', 'peak', 'surging', 'crestWait', 'surgeWait',
] as const satisfies readonly (keyof Reefs)[];

export const createReefs = ({ most, wild }: ReefContent): Reefs => {
  const room = most + wild;
  return {
    count: 0,
    x: new Int32Array(room),
    z: new Int32Array(room),
    wild: new Uint8Array(room),
    sand: new Float32Array(room),
    gold: new Float32Array(room),
    scar: new Float32Array(room),
    rush: new Float32Array(room),
    peak: new Float32Array(room),
    surging: new Uint8Array(room),
    crestWait: new Int32Array(room),
    surgeWait: new Int32Array(room),
  };
};

export function clearReefs(reefs: Reefs): void {
  reefs.count = 0;
  for (let n = 0; n < REEF_ARRAYS.length; n++) reefs[REEF_ARRAYS[n]!].fill(0);
}

/** How many of the player's seeds are on the bed, grown or not. */
export function plantedSeeds({ reefs }: GameState): number {
  let planted = 0;
  for (let k = 0; k < reefs.count; k++) if (reefs.wild[k] === 0) planted++;
  return planted;
}

/** How many are in the hand. `count` is as the upgrades have made it. */
export const seedsInHand = (state: GameState, { count }: ReefContent): number =>
  Math.max(0, count - plantedSeeds(state));

// The shape. It is a table of the share of the height that each column has. 0 is no part of the reef.

/** How far a reef reaches from its middle column, along the coast and toward the cliff. */
export const reefHalfX = ({ shape }: ReefContent): number => (shape[0]!.length - 1) / 2;
export const reefHalfZ = ({ shape }: ReefContent): number => (shape.length - 1) / 2;

/** The answer of the functions below. Passed in an array, so that no number has to be put on the heap. */
const now = new Float64Array(3);

/** Leaves the sand that a reef must bind for one more of height in `now[0]`. */
function readSandPerHeight({ shape, grow }: ReefContent): void {
  let area = 0;
  for (let r = 0; r < shape.length; r++) for (let c = 0; c < shape[r]!.length; c++) area += shape[r]![c]!;
  now[0] = area / grow.perSand;
}

/** The height that a reef has with so much sand bound, before it is laid in whole treads. */
export function reefHeight(content: ReefContent, sand: number): number {
  readSandPerHeight(content);
  return content.seed + sand / now[0]!;
}

/** The sand that a reef of that height has bound. */
export function sandForHeight(content: ReefContent, height: number): number {
  readSandPerHeight(content);
  return Math.max(0, height - content.seed) * now[0]!;
}

/** Whether reef `k` is grown: only then does it make pearls, and only then can a surge chip it. */
export const isGrown = ({ reefs }: GameState, content: ReefContent, k: number): boolean =>
  reefHeight(content, reefs.sand[k]!) >= content.grown;

/** Whether reef `k` has grown so far that it can no longer be picked up. */
export const isRooted = ({ reefs }: GameState, content: ReefContent, k: number): boolean =>
  reefs.wild[k] === 1 || reefHeight(content, reefs.sand[k]!) >= content.root;

// Coral on the bed.

/** Takes all the coral of a reef in the middle of `x`, `z` off the ground, and leaves that as it was. */
function liftCoral({ rock, floor, coral }: World, content: ReefContent, x: number, z: number): void {
  const { shape } = content;
  const first = (z - reefHalfZ(content)) * WIDTH + x - reefHalfX(content);
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r]!.length; c++) {
      if (shape[r]![c] === 0) continue;
      const i = first + r * WIDTH + c;
      const ground = rock[i]! - coral[i]!;
      // The difference of two 32-bit numbers can miss the sea bed by a hair.
      rock[i] = ground < floor[i]! + 0.001 ? floor[i]! : ground;
      coral[i] = 0;
    }
  }
}

/** Lays the coral of reef `k`, on ground with none. Each column has a whole number of treads, and one at least. */
function layCoral({ world, reefs }: GameState, content: ReefContent, k: number): void {
  const { rock, coral } = world;
  const { shape, tread } = content;
  const height = reefHeight(content, reefs.sand[k]!);
  const first = (reefs.z[k]! - reefHalfZ(content)) * WIDTH + reefs.x[k]! - reefHalfX(content);
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r]!.length; c++) {
      const share = shape[r]![c]!;
      if (share === 0) continue;
      const i = first + r * WIDTH + c;
      const high = Math.max(1, Math.round((height * share) / tread)) * tread;
      coral[i] = high;
      rock[i]! += high;
    }
  }
}

/** Gives reef `k` so much sand to be made of, and the bed the shape it then has. */
export function growTo(state: GameState, content: ReefContent, k: number, sand: number): void {
  const { reefs, world } = state;
  const was = Math.floor(reefHeight(content, reefs.sand[k]!) / content.tread);
  reefs.sand[k] = sand;
  // The bed changes in treads, so most of the time there is nothing to lay.
  if (Math.floor(reefHeight(content, reefs.sand[k]!) / content.tread) === was) return;
  liftCoral(world, content, reefs.x[k]!, reefs.z[k]!);
  layCoral(state, content, k);
}

/** Lets `load` of the sand that reef `k` had bound go, over the whole of it. */
function shed({ world, reefs }: GameState, { shape }: ReefContent, k: number, first: number): void {
  const all = load[0]!;
  let area = 0;
  for (let r = 0; r < shape.length; r++) for (let c = 0; c < shape[r]!.length; c++) area += shape[r]![c]!;
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r]!.length; c++) {
      if (shape[r]![c] === 0) continue;
      load[0] = (all * shape[r]![c]!) / area;
      addSand(world, first + r * WIDTH + c, reefs.gold, k);
    }
  }
}

/** Whether a reef there would lie on the open sea bed, with nothing in the way. */
function fits({ rock, capTop, boulder, coral, ruin, post }: World, content: ReefContent, x: number, z: number): boolean {
  const halfX = reefHalfX(content);
  const halfZ = reefHalfZ(content);
  if (!(x >= halfX && x <= WIDTH - 1 - halfX && z >= FIRST + halfZ && z <= ROWS - 1 - halfZ)) return false;
  const { shape, highest } = content;
  const first = (z - halfZ) * WIDTH + x - halfX;
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r]!.length; c++) {
      if (shape[r]![c] === 0) continue;
      const i = first + r * WIDTH + c;
      // On a ruin it stands higher, as far as the ground under that allows.
      if (rock[i]! - ruin[i]! > highest || capTop[i] !== 0 || boulder[i] !== 0 || coral[i] !== 0) return false;
      if (post[i] !== 0) return false;
    }
  }
  return true;
}

/** The column nearest to column `x`, row `z` where a seed let go there would be planted, or -1. */
export function seedRestFor(state: GameState, content: ReefContent, atX: number, atZ: number): number {
  const { world } = state;
  const { near } = content;
  // Not in the sea behind the wall.
  const end = wallRow(state) - reefHalfZ(content);
  // As wide as the reef will be along the coast, which is its longer side.
  const wide = reefHalfX(content);
  const x = Math.round(atX);
  const z = Math.round(atZ);
  let best = -1;
  let least = near * near + 1;
  for (let dz = -near; dz <= near; dz++) {
    for (let dx = -near; dx <= near; dx++) {
      const far = dx * dx + dz * dz;
      if (far >= least || z + dz >= end || !fits(world, content, x + dx, z + dz)) continue;
      if (kelpAt(state, x + dx, z + dz, wide) >= 0) continue;
      least = far;
      best = (z + dz) * WIDTH + x + dx;
    }
  }
  return best;
}

function add(state: GameState, content: ReefContent, x: number, z: number, wild: number): void {
  const { reefs } = state;
  const k = reefs.count++;
  for (let n = 0; n < REEF_ARRAYS.length; n++) reefs[REEF_ARRAYS[n]!][k] = 0;
  reefs.x[k] = x;
  reefs.z[k] = z;
  reefs.wild[k] = wild;
  layCoral(state, content, k);
}

/** Takes reef `k`, whose coral is off the ground, out of the list. */
function remove(reefs: Reefs, k: number): void {
  reefs.count--;
  for (let n = 0; n < REEF_ARRAYS.length; n++) {
    const array = reefs[REEF_ARRAYS[n]!];
    array.copyWithin(k, k + 1);
    array[reefs.count] = 0;
  }
}

/** Plants a seed from the hand at column `x`, row `z`, or near it. If there is no room it stays. */
export function plant(state: GameState, content: ReefContent, x: number, z: number): boolean {
  if (seedsInHand(state, content) === 0 || plantedSeeds(state) >= content.most) return false;
  const i = seedRestFor(state, content, x, z);
  if (i < 0) return false;
  add(state, content, i % WIDTH, Math.floor(i / WIDTH), 0);
  wake(state, i % WIDTH, Math.floor(i / WIDTH));
  return true;
}

/** The number of the reef that lies over column `x`, row `z`, or -1. */
export function reefAt({ reefs }: GameState, content: ReefContent, x: number, z: number): number {
  for (let k = 0; k < reefs.count; k++) {
    const c = x - reefs.x[k]! + reefHalfX(content);
    const r = z - reefs.z[k]! + reefHalfZ(content);
    if ((content.shape[r]?.[c] ?? 0) > 0) return k;
  }
  return -1;
}

/**
 * Takes the seed at column `x`, row `z` into the hand again, if it has not taken root. The little sand it had
 * bound stays where it was.
 */
export function uproot(state: GameState, content: ReefContent, x: number, z: number): boolean {
  const { world, reefs } = state;
  const k = reefAt(state, content, x, z);
  if (k < 0 || isRooted(state, content, k)) return false;
  wake(state, reefs.x[k]!, reefs.z[k]!);
  liftCoral(world, content, reefs.x[k]!, reefs.z[k]!);
  load[0] = reefs.sand[k]!;
  shed(state, content, k, (reefs.z[k]! - reefHalfZ(content)) * WIDTH + reefs.x[k]! - reefHalfX(content));
  remove(reefs, k);
  return true;
}

// The slide of the land.

/** Takes the reefs off the ground, so that the land can slide. `slideReefs` puts them back. */
export function liftReefs({ world, reefs }: GameState, content: ReefContent): void {
  for (let k = 0; k < reefs.count; k++) liftCoral(world, content, reefs.x[k]!, reefs.z[k]!);
}

/**
 * Lays them one row nearer the deep, with the land. One that would lie in the deep breaks up into the sand it
 * was made of, and its seed is in the hand.
 */
export function slideReefs(state: GameState, content: ReefContent): void {
  const { reefs } = state;
  const halfZ = reefHalfZ(content);
  for (let k = 0; k < reefs.count; ) {
    const z = reefs.z[k]! - 1;
    if (z - halfZ < FIRST) {
      load[0] = reefs.sand[k]!;
      shed(state, content, k, (z - halfZ) * WIDTH + reefs.x[k]! - reefHalfX(content));
      remove(reefs, k);
      continue;
    }
    reefs.z[k] = z;
    layCoral(state, content, k);
    k++;
  }
}

// What the water does to them.

/**
 * Leaves in `now` how high the water stands over reef `k`, above the still sea, how fast all of it goes, and
 * how fast it is where it is fastest.
 */
function readWater({ world, reefs }: GameState, { shape }: ReefContent, k: number, first: number): void {
  const { bed, water, flowX, flowZ } = world;
  let height = 0;
  let alongX = 0;
  let alongZ = 0;
  let fastest = 0;
  let columns = 0;
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r]!.length; c++) {
      if (shape[r]![c] === 0) continue;
      const i = first + r * WIDTH + c;
      const speedX = flowX[i]!;
      const speedZ = flowZ[i]!;
      height += bed[i]! + water[i]!;
      alongX += speedX;
      alongZ += speedZ;
      fastest = Math.max(fastest, speedX * speedX + speedZ * speedZ);
      columns++;
    }
  }
  now[0] = height / columns - LEVEL;
  now[1] = Math.sqrt(alongX * alongX + alongZ * alongZ) / columns;
  now[2] = Math.sqrt(fastest);
  reefs.rush[k] = Math.max(reefs.rush[k]!, now[1]);
}

/** Reef `k` binds some of the loose sand that lies under water on it and around it. */
function grow(state: GameState, content: ReefContent, wetDepth: number, k: number, first: number): void {
  const { reefs, world } = state;
  const { sand, gold, water } = world;
  const { shape, high } = content;
  const { reach, least, rate, everyTicks } = content.grow;
  const x = first % WIDTH;
  const z = (first - x) / WIDTH;
  const fromX = Math.max(0, x - reach);
  const toX = Math.min(WIDTH, x + shape[0]!.length + reach);
  const fromZ = Math.max(FIRST, z - reach);
  const toZ = Math.min(LOOSE, z + shape.length + reach);
  readSandPerHeight(content);
  const perHeight = now[0]!;
  const had = reefs.sand[k]!;
  const wanted = Math.min(rate * everyTicks * STEP * perHeight, (high - content.seed) * perHeight - had);
  if (wanted <= 0) return;
  let lies = 0;
  for (let row = fromZ; row < toZ; row++) {
    for (let i = row * WIDTH + fromX; i < row * WIDTH + toX; i++) {
      if (sand[i]! > least && water[i]! > wetDepth) lies += sand[i]! - least;
    }
  }
  if (lies <= 0) return;
  const share = Math.min(1, wanted / lies);
  let bound = 0;
  let golden = 0;
  for (let row = fromZ; row < toZ; row++) {
    for (let i = row * WIDTH + fromX; i < row * WIDTH + toX; i++) {
      if (sand[i]! <= least || water[i]! <= wetDepth) continue;
      const before = sand[i]!;
      sand[i] = before - (before - least) * share;
      // What has really gone, in 32-bit numbers.
      const taken = before - sand[i]!;
      bound += taken;
      golden += taken * gold[i]!;
    }
  }
  if (bound <= 0) return;
  reefs.gold[k] = (reefs.gold[k]! * had + golden) / (had + bound);
  reefs.scar[k] = Math.max(0, reefs.scar[k]! - bound / perHeight);
  growTo(state, content, k, had + bound);
}

/** A surge breaks a piece off reef `k`. What it was made of falls on the bed around it. */
function chip(state: GameState, content: ReefContent, k: number, first: number): void {
  const { reefs, world } = state;
  readSandPerHeight(content);
  const piece = Math.min(reefs.sand[k]!, content.chip.height * now[0]!);
  const left = Math.fround(reefs.sand[k]! - piece);
  load[0] = reefs.sand[k]! - left;
  reefs.scar[k]! += content.chip.height;
  growTo(state, content, k, left);
  shed(state, content, k, first);
  if (!content.chip.spill || reefs.count >= reefs.x.length) return;
  let wild = 0;
  for (let n = 0; n < reefs.count; n++) wild += reefs.wild[n]!;
  if (wild >= content.wild) return;
  // The surge throws the piece ahead of it, and it takes hold there if there is room.
  const { flowX, flowZ } = world;
  const middle = reefs.z[k]! * WIDTH + reefs.x[k]!;
  const long = Math.sqrt(flowX[middle]! * flowX[middle]! + flowZ[middle]! * flowZ[middle]!) || 1;
  const i = seedRestFor(
    state, content,
    Math.round(reefs.x[k]! + (flowX[middle]! / long) * content.chip.throw),
    Math.round(reefs.z[k]! + (flowZ[middle]! / long) * content.chip.throw),
  );
  if (i >= 0) add(state, content, i % WIDTH, Math.floor(i / WIDTH), 1);
}

/** What the reefs did in a step: how many pearls crests left on them, and how many surges chipped one. */
export interface ReefNews {
  pearls: number;
  chips: number;
  /** The column and row of the last reef that gave any. */
  x: number;
  z: number;
}

export const createReefNews = (): ReefNews => ({ pearls: 0, chips: 0, x: 0, z: 0 });

/**
 * Lets the water of a step work on every reef: a strong crest that has passed over a grown one leaves a
 * pearl when the streak is long enough, a hard surge chips it, and in calm water it grows. The deep
 * and the cliff send each crest back, so what comes sooner than the next one could is a part of the last.
 */
export function stepReefs(state: GameState, content: Content, news: ReefNews): void {
  const { reefs, tick, resonance } = state;
  const { reef } = content;
  const { crest, beat } = content.resonance;
  const { chip: surge, grow: growth } = reef;
  news.pearls = news.chips = 0;
  const count = reefs.count;
  for (let k = 0; k < count; k++) {
    const first = (reefs.z[k]! - reefHalfZ(reef)) * WIDTH + reefs.x[k]! - reefHalfX(reef);
    reefs.rush[k]! *= growth.keep;
    readWater(state, reef, k, first);
    const height = now[0]!;
    const speed = now[2]!;
    const grown = isGrown(state, reef, k);
    if (reefs.crestWait[k]! > 0) reefs.crestWait[k]!--;
    if (reefs.surgeWait[k]! > 0) reefs.surgeWait[k]!--;

    if (height > crest.height && height > reefs.peak[k]!) reefs.peak[k] = height;
    else if (reefs.peak[k]! > 0 && height < reefs.peak[k]! * crest.endsBelow) {
      reefs.peak[k] = 0;
      if (reefs.crestWait[k] === 0) {
        // Whether it leaves a pearl or not, this crest has had its turn.
        reefs.crestWait[k] = Math.round(resonance.slosh * beat.from);
        if (grown && state.multiplier >= reef.crest.multiplier) {
          news.pearls += reef.crest.pearls;
          news.x = reefs.x[k]!;
          news.z = reefs.z[k]!;
        }
      }
    }

    if (reefs.surging[k] === 1 && speed < surge.speed * surge.endsBelow) reefs.surging[k] = 0;
    if (speed > surge.speed && reefs.surging[k] === 0) {
      reefs.surging[k] = 1;
      if (reefs.surgeWait[k] === 0 && grown) {
        reefs.surgeWait[k] = Math.round(resonance.slosh * beat.from);
        news.pearls += surge.pearls;
        news.chips++;
        news.x = reefs.x[k]!;
        news.z = reefs.z[k]!;
        chip(state, reef, k, first);
      }
    }

    if (tick % growth.everyTicks === 0 && reefs.rush[k]! < growth.speed) {
      grow(state, reef, content.sand.wetDepth, k, first);
    }
  }
  state.pearls += news.pearls;
}
