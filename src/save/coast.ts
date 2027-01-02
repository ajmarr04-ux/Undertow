import { N, NX, NZ, TILES } from '../sim/constants';
import type { Content } from '../sim/content';
import type { GameState, World } from '../sim/state';
import type { SavedAbrasives } from './abrasives';
import type { ReadBuildings } from './buildings';
import type { SavedCrossing } from './crossing';
import type { SavedHamlets } from './hamlets';
import type { SavedKelp } from './kelp';
import type { SavedPlaced } from './placed';
import type { SavedReefs } from './reefs';
import type { SavedSecond } from './second';
import { pack, unpack, type Packed } from './words';

// The coast as it is at one moment: every field of the state that progress does not hold, to the last
// bit, so that a game carries on as if it had never stopped. All of it is laid out as one long run of
// 32-bit words. Equal words that follow each other are written once, which shrinks it a lot.
// It does not say which of the boulders are placed ones, nor what reefs are made of. Nor is kelp in it,
// or the second moon. See placed.ts, reefs.ts, kelp.ts and second.ts.
// Buildings are not in it, but what has sunk of them is. See buildings.ts. Of hamlets only the posts of jetties are. See
// hamlets.ts. Nor is how far the wall at the end of the sea is, but its rock is. See crossing.ts.
// Of stones and the ball there is nothing in it, but of the sill there is all. See abrasives.ts.

/** The columns of the world, in the order of the save. A change needs a new version and a migration. */
const FLOATS = [
  'floor', 'rock', 'sand', 'gold', 'capBottom', 'capTop', 'capSpeed', 'health', 'ore', 'boulder',
  'bed', 'water', 'flowX', 'flowZ', 'energy', 'foam', 'cloud',
] as const satisfies readonly (keyof World)[];
/**
 * Three more, each written only when there is any of it, or of one after it. They came with versions 7, 9 and 10, and
 * no coast from before has them.
 */
const MORE = ['coral', 'ruin', 'post'] as const satisfies readonly (keyof World)[];

/** The single numbers, as they are listed in `takeNumbers`. */
const NUMBERS = 17;

/** Where each part begins in the run of words, and how long the run is. */
function layout(boulders: number, more = 0) {
  const rng = NUMBERS * 2;
  const x = rng + 4;
  const z = x + boulders;
  const calm = z + boulders;
  const rockType = calm + Math.ceil(TILES / 4);
  const floats = rockType + Math.ceil(N / 4);
  const last = floats + FLOATS.length * N;
  return { rng, x, z, calm, rockType, floats, last, length: last + more * N };
}

function takeNumbers({ tick, offset, layer, multiplier, moon, resonance, boulders }: GameState): number[] {
  return [
    tick, offset, layer, multiplier,
    moon.x, moon.z, moon.speedX, moon.speedZ, moon.targetX, moon.targetZ, moon.idle,
    resonance.steps, resonance.slosh, resonance.lastCrest, resonance.peak, Number(resonance.cresting),
    boulders.count,
  ];
}

/** Kept between saves, so that a save every few seconds makes no rubbish to collect. */
let raw = new Uint32Array(0);

function writeWords(state: GameState): Uint32Array {
  const most = state.boulders.x.length;
  let more: number = MORE.length;
  while (more > 0 && !state.world[MORE[more - 1]!].some((high) => high !== 0)) more--;
  const at = layout(most, more);
  if (raw.length !== at.length) raw = new Uint32Array(at.length);
  const { buffer } = raw;
  new Float64Array(buffer, 0, NUMBERS).set(takeNumbers(state));
  new Int32Array(buffer, at.rng * 4, 4).set(state.rng);
  new Int32Array(buffer, at.x * 4, most).set(state.boulders.x);
  new Int32Array(buffer, at.z * 4, most).set(state.boulders.z);
  new Uint8Array(buffer, at.calm * 4, TILES).set(state.calm);
  new Uint8Array(buffer, at.rockType * 4, N).set(state.world.rockType);
  FLOATS.forEach((name, k) => {
    new Float32Array(buffer, (at.floats + k * N) * 4, N).set(state.world[name]);
  });
  MORE.forEach((name, k) => {
    if (at.length > at.last + k * N) new Float32Array(buffer, (at.last + k * N) * 4, N).set(state.world[name]);
  });
  return raw;
}

export const encodeCoast = (state: GameState): Packed => pack(writeWords(state));

/**
 * `encodeCoast`, or null when `decodeCoast` would refuse the coast, as with a number in it that is not
 * one. Looking costs about a millisecond.
 */
export function encodeSoundCoast(state: GameState, content: Content): Packed | null {
  const words = writeWords(state);
  return isSound(words, content) ? pack(words) : null;
}

/** A coast that has been read and checked, ready to be written into a state. */
export interface Coast {
  readonly words: Uint32Array;
  /** Where the player's boulders lie. Left out when the save has none, or damaged ones, and then they are in the hand. */
  readonly placed?: SavedPlaced;
  /** The same for the reefs. */
  readonly reefs?: SavedReefs;
  /** The same for the kelp. */
  readonly kelp?: SavedKelp;
  /** The same for the second moon, and null when she was not there. */
  readonly second?: SavedSecond;
  /** The same for the buildings and their wood. Without them there are none. */
  readonly buildings?: ReadBuildings;
  /** The same for the hamlets, and null when the save is from before there were any. */
  readonly hamlets?: SavedHamlets | null;
  /** Left out when the save is from before there was a wall, or when it is damaged and the wall not in sight. */
  readonly crossing?: SavedCrossing;
  /** Stones and the ball. Left out in the same way, and then there are no stones and the ball is in the hand. */
  readonly abrasives?: SavedAbrasives;
}

/** How far a coast that has been read has slid. */
export const offsetOf = ({ words }: Coast): number => new Float64Array(words.buffer, 0, NUMBERS)[1]!;

const whole = (value: number, least: number, most: number): boolean =>
  Number.isInteger(value) && value >= least && value <= most;

/**
 * Reads a coast of the sea that `content` describes. Null when anything about it is wrong, so that
 * nothing wrong ever reaches the game.
 */
export function decodeCoast(coast: Packed, content: Content): Coast | null {
  const { most } = content.boulders;
  const words = unpack(coast, Array.from({ length: MORE.length + 1 }, (_, more) => layout(most, more).length));
  return words && isSound(words, content) ? { words } : null;
}

/**
 * A coast as version 13 wrote it, with room for `boulders` boulders, without the trails that were worn into its floor. How
 * deep they were came after the rest. A coast that has none, or that is damaged, stays as it is.
 */
export function liftTrails(coast: unknown, boulders: number): unknown {
  try {
    const words = unpack(coast as Packed, [layout(boulders, MORE.length + 1).length]);
    if (!words) return coast;
    const at = layout(boulders, MORE.length);
    const layer = (from: number): Float32Array => new Float32Array(words.buffer, from * 4, N);
    const floor = layer(at.floats + FLOATS.indexOf('floor') * N);
    const rock = layer(at.floats + FLOATS.indexOf('rock') * N);
    layer(at.length).forEach((deep, i) => {
      if (deep > 0 && rock[i]! < floor[i]!) rock[i] = floor[i]!;
    });
    return pack(words.subarray(0, at.length));
  } catch {
    return coast;
  }
}

/** Whether every number in the words makes sense for that sea. */
function isSound({ buffer }: Uint32Array, content: Content): boolean {
  const { most, wide } = content.boulders;
  const at = layout(most);
  const numbers = new Float64Array(buffer, 0, NUMBERS);
  if (!numbers.every(Number.isFinite)) return false;
  const [tick, offset, layer, multiplier] = numbers as unknown as number[];
  const [steps, slosh] = numbers.subarray(11, 13) as unknown as number[];
  const count = numbers[16]!;
  // It is below 0 while the coast of a new sea comes in.
  const least = content.way === null ? 0 : -content.way.slide.rows;
  if (!whole(tick!, 0, Number.MAX_SAFE_INTEGER) || !whole(offset!, least, Number.MAX_SAFE_INTEGER)) {
    return false;
  }
  if (!whole(layer!, 0, content.layers.list.length - 1) || multiplier! < 1) return false;
  if (steps! < 0 || slosh! <= 0 || !whole(count, 0, most)) return false;

  const half = (wide - 1) / 2;
  const x = new Int32Array(buffer, at.x * 4, most);
  const z = new Int32Array(buffer, at.z * 4, most);
  for (let k = 0; k < count; k++) {
    if (!whole(x[k]!, half, NX - 1 - half) || !whole(z[k]!, half, NZ - 1 - half)) return false;
  }
  const rockType = new Uint8Array(buffer, at.rockType * 4, N);
  if (!rockType.every((k) => k < content.layers.list.length)) return false;
  const floats = new Float32Array(buffer, at.floats * 4);
  for (let i = 0; i < floats.length; i++) if (!Number.isFinite(floats[i])) return false;
  return true;
}

/** Writes a coast into the arrays `state` already has. */
export function applyCoast(state: GameState, { words }: Coast): void {
  const { buffer } = words;
  const most = state.boulders.x.length;
  const at = layout(most);
  const [
    tick, offset, layer, multiplier,
    x, z, speedX, speedZ, targetX, targetZ, idle,
    steps, slosh, lastCrest, peak, cresting,
    count,
  ] = new Float64Array(buffer, 0, NUMBERS) as unknown as number[];
  state.tick = tick!;
  state.offset = offset!;
  state.layer = layer!;
  state.multiplier = multiplier!;
  Object.assign(state.moon, { x, z, speedX, speedZ, targetX, targetZ, idle });
  Object.assign(state.resonance, { steps, slosh, lastCrest, peak, cresting: cresting === 1 });
  state.boulders.count = count!;
  state.rng.set(new Int32Array(buffer, at.rng * 4, 4));
  state.boulders.x.set(new Int32Array(buffer, at.x * 4, most));
  state.boulders.z.set(new Int32Array(buffer, at.z * 4, most));
  state.calm.set(new Uint8Array(buffer, at.calm * 4, TILES));
  state.world.rockType.set(new Uint8Array(buffer, at.rockType * 4, N));
  FLOATS.forEach((name, k) => {
    state.world[name].set(new Float32Array(buffer, (at.floats + k * N) * 4, N));
  });
  MORE.forEach((name, k) => {
    const array = state.world[name];
    if (words.length > at.last + k * N) array.set(new Float32Array(buffer, (at.last + k * N) * 4, N));
    else array.fill(0);
  });
}
