import { DEEP, DT, NX, NZ, SEA, WATER_END } from './constants';
import type { Content, KelpContent } from './content';
import { wake } from './placed';
import type { GameState } from './state';
import { STANDS, wallRow } from './wall';

// Kelp. A patch stands on the sea bed and is no part of the rock, so water, stones and the iron ball go through it. It
// takes speed from the water as that goes through, far more of it along the coast than toward the cliff, and mud stays
// in it. All else follows from that. Where rock comes to lie on a patch, it has lost its place.
//
// The player has one patch for each level bought. Those that are not on the bed are in the hand, so the hand is never
// counted by itself and no patch can be lost. Without any on the bed nothing here touches the water or anything else.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const FIRST = DEEP;
const END = WATER_END;
const LEVEL = SEA;
const STEP = DT;

export interface Kelp {
  /** How many are on the bed. The arrays have room for `most`, and the rest is 0. */
  count: number;
  /** How far a patch reaches from its middle column. It never changes. */
  readonly half: number;
  /** Steps until a crest can release charge again. What comes sooner is a part of the last one. */
  wait: number;
  /** The column and row in the middle of each. */
  readonly x: Int32Array;
  readonly z: Int32Array;
  /** How much of its height it has, from 0 to 1. */
  readonly grown: Float32Array;
  /** What it has stored. A crest takes 1 of it at a time. */
  readonly charge: Float32Array;
  /** How fast the water over it has lately been. */
  readonly rush: Float32Array;
  /** The highest that the crest which is over it now has been, or 0. */
  readonly peak: Float32Array;
  /** How far the water bends it along the coast and toward the cliff, from -1 to 1. Only the picture reads these three. */
  readonly swayX: Float32Array;
  readonly swayZ: Float32Array;
  /** What is left of the light that it has last released, from 1 to 0. */
  readonly light: Float32Array;
}

/** The arrays of `Kelp`, in the order of a save. */
export const KELP_ARRAYS = [
  'x', 'z', 'grown', 'charge', 'rush', 'peak', 'swayX', 'swayZ', 'light',
] as const satisfies readonly (keyof Kelp)[];

export const createKelp = ({ most, wide }: KelpContent): Kelp => ({
  count: 0,
  half: (wide - 1) / 2,
  wait: 0,
  x: new Int32Array(most),
  z: new Int32Array(most),
  grown: new Float32Array(most),
  charge: new Float32Array(most),
  rush: new Float32Array(most),
  peak: new Float32Array(most),
  swayX: new Float32Array(most),
  swayZ: new Float32Array(most),
  light: new Float32Array(most),
});

export function clearKelp(kelp: Kelp): void {
  kelp.count = kelp.wait = 0;
  for (let n = 0; n < KELP_ARRAYS.length; n++) kelp[KELP_ARRAYS[n]!].fill(0);
}

/** How many are in the hand. `count` is as the upgrades have made it. */
export const kelpInHand = ({ kelp }: GameState, { count }: KelpContent): number => Math.max(0, count - kelp.count);

/** The number of the patch that lies over column `x`, row `z`, or within `more` of it, or -1. */
export function kelpAt({ kelp }: GameState, x: number, z: number, more = 0): number {
  const far = kelp.half + more;
  for (let k = 0; k < kelp.count; k++) {
    if (Math.abs(kelp.x[k]! - x) <= far && Math.abs(kelp.z[k]! - z) <= far) return k;
  }
  return -1;
}

/** Whether the bed there is open and low enough for a patch. */
function isOpenBed({ kelp: { half }, world }: GameState, { highest }: KelpContent, x: number, z: number): boolean {
  const { rock, capTop, boulder, coral, post } = world;
  for (let row = z - half; row <= z + half; row++) {
    for (let i = row * WIDTH + x - half; i <= row * WIDTH + x + half; i++) {
      if (rock[i]! > highest || capTop[i] !== 0) return false;
      if (boulder[i] !== 0 || coral[i] !== 0 || post[i] !== 0) return false;
    }
  }
  return true;
}

function fits(state: GameState, content: KelpContent, x: number, z: number): boolean {
  const { half } = state.kelp;
  if (!(x >= half && x <= WIDTH - 1 - half && z >= FIRST + half && z <= ROWS - 1 - half)) return false;
  return kelpAt(state, x, z, half) < 0 && isOpenBed(state, content, x, z);
}

/** The column nearest to column `x`, row `z` where a patch let go there would stand, as an index, or -1. */
export function kelpRestFor(state: GameState, content: KelpContent, atX: number, atZ: number): number {
  const { near } = content;
  // Not in the sea behind the wall.
  const end = wallRow(state) - state.kelp.half;
  const x = Math.round(atX);
  const z = Math.round(atZ);
  let best = -1;
  let least = near * near + 1;
  for (let dz = -near; dz <= near; dz++) {
    for (let dx = -near; dx <= near; dx++) {
      const far = dx * dx + dz * dz;
      if (far >= least || z + dz >= end || !fits(state, content, x + dx, z + dz)) continue;
      least = far;
      best = (z + dz) * WIDTH + x + dx;
    }
  }
  return best;
}

/** Plants a patch from the hand at column `x`, row `z`, or near it. If there is no room it stays. */
export function plantKelp(state: GameState, content: KelpContent, x: number, z: number): boolean {
  const { kelp } = state;
  if (kelpInHand(state, content) === 0 || kelp.count >= kelp.x.length) return false;
  const i = kelpRestFor(state, content, x, z);
  if (i < 0) return false;
  const k = kelp.count++;
  for (let n = 0; n < KELP_ARRAYS.length; n++) kelp[KELP_ARRAYS[n]!][k] = 0;
  kelp.x[k] = i % WIDTH;
  kelp.z[k] = Math.floor(i / WIDTH);
  // As short as one that has been torn, so that planting it again is no way to have it back sooner.
  kelp.grown[k] = content.grow.left;
  wake(state, kelp.x[k]!, kelp.z[k]!);
  return true;
}

/** Takes patch `k` out of the list. What it had stored is gone. */
function remove(kelp: Kelp, k: number): void {
  kelp.count--;
  for (let n = 0; n < KELP_ARRAYS.length; n++) {
    const array = kelp[KELP_ARRAYS[n]!];
    array.copyWithin(k, k + 1);
    array[kelp.count] = 0;
  }
}

/** Takes the patch at column `x`, row `z` into the hand. Returns whether there was one. */
export function liftKelp(state: GameState, x: number, z: number): boolean {
  const k = kelpAt(state, x, z);
  if (k < 0) return false;
  wake(state, state.kelp.x[k]!, state.kelp.z[k]!);
  remove(state.kelp, k);
  return true;
}

/** Takes the patches along when the land slides one row toward the deep. In the deep they go to the hand. */
export function slideKelp({ kelp }: GameState): void {
  for (let k = 0; k < kelp.count; ) {
    if (kelp.z[k]! - 1 - kelp.half < FIRST) remove(kelp, k);
    else kelp.z[k++]!--;
  }
}

/** The answer of the functions below. Passed in an array, so that no number has to be put on the heap. */
const now = new Float64Array(3);

/** Leaves in `now[0]` how much of patch `k` stands in the water, from 0 to 1. Sand that lies on it buries it. */
function readStanding({ kelp, world: { sand } }: GameState, content: KelpContent, k: number): void {
  const { half } = kelp;
  const { wide, high } = content;
  let buried = 0;
  for (let row = kelp.z[k]! - half; row <= kelp.z[k]! + half; row++) {
    for (let i = row * WIDTH + kelp.x[k]! - half; i <= row * WIDTH + kelp.x[k]! + half; i++) buried += sand[i]!;
  }
  now[0] = Math.max(0, kelp.grown[k]! - buried / (wide * wide * high));
}

// What it does to the water.

/** Takes from the water in and around the patches what it loses to them. Call it before the water moves. */
export function slowInKelp(state: GameState, content: KelpContent): void {
  const { kelp } = state;
  const { flowX, flowZ } = state.world;
  const far = kelp.half + content.reach;
  for (let k = 0; k < kelp.count; k++) {
    readStanding(state, content, k);
    const side = 1 / (1 + content.damp.side * now[0]! * STEP);
    const forward = 1 / (1 + content.damp.forward * now[0]! * STEP);
    const x = kelp.x[k]!;
    const z = kelp.z[k]!;
    // An edge lies before its column, so there is one more than there are columns.
    for (let row = Math.max(0, z - far); row <= Math.min(END - 1, z + far); row++) {
      const last = row * WIDTH + Math.min(WIDTH - 1, x + far + 1);
      for (let i = row * WIDTH + Math.max(0, x - far); i <= last; i++) flowX[i]! *= side;
    }
    for (let row = Math.max(0, z - far); row <= Math.min(END - 1, z + far + 1); row++) {
      const last = row * WIDTH + Math.min(WIDTH - 1, x + far);
      for (let i = row * WIDTH + Math.max(0, x - far); i <= last; i++) flowZ[i]! *= forward;
    }
  }
}

/** Keeps back the mud that the water has brought in and around the patches. Call it once the mud has moved. */
export function clearInKelp(state: GameState, content: KelpContent, least: number): void {
  const { kelp } = state;
  const { cloud } = state.world;
  const far = kelp.half + content.reach;
  for (let k = 0; k < kelp.count; k++) {
    readStanding(state, content, k);
    const kept = 1 / (1 + content.clear * now[0]! * STEP);
    const x = kelp.x[k]!;
    const z = kelp.z[k]!;
    for (let row = Math.max(0, z - far); row <= Math.min(END - 1, z + far); row++) {
      const last = row * WIDTH + Math.min(WIDTH - 1, x + far);
      for (let i = row * WIDTH + Math.max(0, x - far); i <= last; i++) {
        if (cloud[i] === 0) continue;
        const left = cloud[i]! * kept;
        cloud[i] = left < least ? 0 : left;
      }
    }
  }
}

// What the water does to it.

/** Leaves in `now` how high the water stands over patch `k`, above the still sea, and how fast all of it goes. */
function readWater({ world: { bed, water, flowX, flowZ }, kelp }: GameState, { wide }: KelpContent, k: number): void {
  const { half } = kelp;
  const columns = wide * wide;
  let height = 0;
  let alongX = 0;
  let alongZ = 0;
  for (let row = kelp.z[k]! - half; row <= kelp.z[k]! + half; row++) {
    for (let i = row * WIDTH + kelp.x[k]! - half; i <= row * WIDTH + kelp.x[k]! + half; i++) {
      height += bed[i]! + water[i]!;
      alongX += flowX[i]!;
      alongZ += flowZ[i]!;
    }
  }
  now[0] = height / columns - LEVEL;
  now[1] = alongX / columns;
  now[2] = alongZ / columns;
}

/**
 * Whether the bay is calm: no strong crest has reached the coast for so long that a streak fades. So nobody can store
 * anything without losing some of the rhythm that is needed to release it.
 */
const isCalm = ({ tick, resonance: { slosh, lastCrest } }: GameState, holds: number): boolean =>
  tick - lastCrest > slosh * holds;

/** What happened to kelp in a step: how many steps a crest has added to the streak, and how many patches were torn. */
export interface KelpNews {
  steps: number;
  torn: number;
  /** The column and row of the patch that released its light. */
  x: number;
  z: number;
}

export const createKelpNews = (): KelpNews => ({ steps: 0, torn: 0, x: 0, z: 0 });

/**
 * Lets the water of a step work on every patch. It bends them, and above a speed it tears them down to the stump. They
 * grow again by themselves. In a calm bay those that stand store charge. A strong crest that has passed over one takes 1
 * of that, when the streak is long enough, and the streak is then longer. One crest does so once, whatever it passes
 * over. While the moon `repeats` the player's swings the streak is held, and the charge is kept.
 */
export function stepKelp(state: GameState, content: Content, repeats: boolean, news: KelpNews): void {
  const { kelp, resonance } = state;
  const numbers = content.kelp;
  const { grow, tear, charge, release, sway } = numbers;
  const { crest, beat, streak } = content.resonance;
  news.steps = news.torn = 0;
  if (kelp.wait > 0) kelp.wait--;
  const stands = state.crossing.stage === STANDS;
  const calm = stands && isCalm(state, streak.holds);
  for (let k = 0; k < kelp.count; ) {
    if (!isOpenBed(state, numbers, kelp.x[k]!, kelp.z[k]!)) {
      wake(state, kelp.x[k]!, kelp.z[k]!);
      remove(kelp, k);
      continue;
    }
    readWater(state, numbers, k);
    const height = now[0]!;
    const alongX = now[1]!;
    const alongZ = now[2]!;
    const speed = Math.sqrt(alongX * alongX + alongZ * alongZ);
    kelp.rush[k] = Math.max(kelp.rush[k]! * charge.keep, speed);
    kelp.swayX[k]! += (Math.max(-1, Math.min(1, alongX / sway.speed)) - kelp.swayX[k]!) * sway.ease;
    kelp.swayZ[k]! += (Math.max(-1, Math.min(1, alongZ / sway.speed)) - kelp.swayZ[k]!) * sway.ease;
    kelp.light[k] = kelp.light[k]! < 0.01 ? 0 : kelp.light[k]! * release.lightKeeps;

    if (speed > tear.speed) {
      // As the array holds it, in 32 bits.
      if (kelp.grown[k]! > Math.fround(grow.left)) {
        kelp.grown[k] = grow.left;
        kelp.charge[k] = 0;
        news.torn++;
      }
    } else if (kelp.grown[k]! < 1) kelp.grown[k] = Math.min(1, kelp.grown[k]! + STEP / grow.seconds);
    readStanding(state, numbers, k);
    if (calm && kelp.rush[k]! < charge.speed && now[0]! >= charge.grown) {
      kelp.charge[k] = Math.min(charge.most, kelp.charge[k]! + STEP / charge.seconds);
    }

    if (height > crest.height && height > kelp.peak[k]!) kelp.peak[k] = height;
    else if (kelp.peak[k]! > 0 && height < kelp.peak[k]! * crest.endsBelow) {
      kelp.peak[k] = 0;
      const shines = stands && !repeats && kelp.wait === 0 && kelp.charge[k]! >= 1;
      if (shines && state.multiplier >= release.multiplier) {
        kelp.wait = Math.round(resonance.slosh * beat.from);
        kelp.charge[k]! -= 1;
        kelp.light[k] = 1;
        const most = streak.stepsPerLevel * resonance.level;
        resonance.steps = Math.max(resonance.steps, Math.min(most, resonance.steps + release.steps));
        news.steps = release.steps;
        news.x = kelp.x[k]!;
        news.z = kelp.z[k]!;
      }
    }
    k++;
  }
}
