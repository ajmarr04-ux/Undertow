import { DT, G, N, NX, NZ, SEA, WATER_END } from './constants';
import type { MoonContent, WaterContent } from './content';
import type { Moon } from './moon';
import type { World } from './state';

// Shallow water on a staggered grid, ported from the prototype. Depth sits in the middle of a
// column, speed on the edges between two. The sums keep the prototype's order, because a test
// compares the two bit by bit.

// Copies, because the test runner and the bot look an imported name up on every use, which would
// make these loops several times slower there.
const WIDTH = NX;
const ROWS = WATER_END;
const GRAVITY = G;
const LEVEL = SEA;
/** Columns that can hold water. */
const WET = ROWS * WIDTH;

/**
 * Room to work in. Nothing in it outlives a step, so it is not part of the state.
 * `outX` and `outZ` are the water crossing each edge in one solver step. They stay 0 in column 0,
 * row 0 and row `WATER_END`, so the edge past the last column or row always reads as closed.
 */
export interface WaterScratch {
  readonly outX: Float32Array;
  readonly outZ: Float32Array;
  /** The moon's pull along each axis, from 0 to 1. */
  readonly pullX: Float32Array;
  readonly pullZ: Float32Array;
}

export function createWaterScratch(): WaterScratch {
  return {
    outX: new Float32Array(N),
    outZ: new Float32Array(N),
    pullX: new Float32Array(NX),
    pullZ: new Float32Array(NZ),
  };
}

/**
 * Sets the speed across every edge along one axis, and how much water would cross it. An edge has
 * the index of the column behind it, and `stride` is the way back to the column in front.
 */
function crossEdges(
  world: World,
  moon: Moon,
  content: WaterContent,
  pull: MoonContent['pull'],
  strength: number,
  scratch: WaterScratch,
  alongX: boolean,
  h: number,
): void {
  const { bed, water, foam } = world;
  const { pullX, pullZ } = scratch;
  const speeds = alongX ? world.flowX : world.flowZ;
  const out = alongX ? scratch.outX : scratch.outZ;
  const stride = alongX ? 1 : WIDTH;
  const { radius } = pull;
  const height = pull.height * strength;
  const { dry, maxSpeed } = content;
  const { base, shallow, depth } = content.friction;
  const { slope, rate, maxShare, minDepth } = content.spill;
  const splash = content.foam.spill;

  for (let z = alongX ? 0 : 1; z < ROWS; z++) {
    for (let x = alongX ? 1 : 0; x < WIDTH; x++) {
      const b = z * WIDTH + x;
      const a = b - stride;
      const depthA = water[a]!;
      const depthB = water[b]!;
      if (depthA < dry && depthB < dry) {
        speeds[b] = 0;
        out[b] = 0;
        continue;
      }
      const bedA = bed[a]!;
      const bedB = bed[b]!;
      const topA = bedA + depthA;
      const topB = bedB + depthB;
      const past = (alongX ? x - 0.5 - moon.x : z - 0.5 - moon.z) / radius;
      const push = (GRAVITY * (height * pullX[x]! * pullZ[z]!) * 2 * past) / radius;
      let v = speeds[b]! + h * (-GRAVITY * (topB - topA) - push);
      v *= 1 - h * (base + shallow / (depth + Math.min(depthA, depthB)));
      // Water crosses only from a wet column, and only over a bed lower than its own surface.
      const blocked = v > 0 ? topA <= bedB || depthA < dry : topB <= bedA || depthB < dry;
      v = blocked ? 0 : Math.max(-maxSpeed, Math.min(maxSpeed, v));
      speeds[b] = v;
      let crossing = v * (v > 0 ? depthA : depthB) * h;

      // Where the surface is too steep, water also falls from the higher column to the lower one.
      const drop = bedA + depthA - bedB - depthB;
      const over = Math.abs(drop) - slope;
      if (over > 0 && (v !== 0 || (depthA > minDepth && depthB > minDepth))) {
        const most = (drop > 0 ? depthA : depthB) * maxShare;
        // `out` holds 32-bit numbers, so rounding first keeps the prototype's exact sums.
        crossing = Math.fround(crossing) + Math.sign(drop) * Math.min(over * rate, most);
        if (!alongX && over > splash.over) foam[b] = Math.min(1, foam[b]! + over * splash.gain);
      }
      out[b] = crossing;
    }
  }
}

/** Shares out what a column has when more would leave than that. */
function limitOutflow(water: Float32Array, { outX, outZ }: WaterScratch): void {
  for (let i = 0; i < WET; i++) {
    const left = outX[i]!;
    const front = outZ[i]!;
    const right = outX[i + 1]!;
    const back = outZ[i + WIDTH]!;
    const out = Math.max(0, -left) + Math.max(0, -front) + Math.max(0, right) + Math.max(0, back);
    if (out <= water[i]!) continue;
    const share = water[i]! / out;
    if (left < 0) outX[i] = left * share;
    if (front < 0) outZ[i] = front * share;
    if (right > 0) outX[i + 1] = right * share;
    if (back > 0) outZ[i + WIDTH] = back * share;
  }
}

function moveWater(water: Float32Array, { outX, outZ }: WaterScratch): void {
  for (let i = 0; i < WET; i++) {
    water[i] = Math.max(0, water[i]! + outX[i]! + outZ[i]! - outX[i + 1]! - outZ[i + WIDTH]!);
  }
}

/**
 * Pulls all the water in the bay back toward what would lie still in it at `SEA`, by the same height
 * everywhere it is deep enough.
 */
function holdLevel({ bed, water }: World, { minDepth, rate }: WaterContent['level']): void {
  let missing = 0;
  let count = 0;
  for (let i = 0; i < WET; i++) {
    missing += Math.max(0, LEVEL - bed[i]!) - water[i]!;
    if (water[i]! > minDepth) count++;
  }
  if (count === 0) return;
  const lift = (missing / count) * rate;
  for (let i = 0; i < WET; i++) if (water[i]! > minDepth) water[i]! += lift;
}

/** Evens out a speed with its four neighbours, where the water moves across all five edges. */
function smoothSpeed(speeds: Float32Array, i: number, amount: number): void {
  const v = speeds[i]!;
  const left = speeds[i - 1]!;
  const right = speeds[i + 1]!;
  const front = speeds[i - WIDTH]!;
  const back = speeds[i + WIDTH]!;
  if (v && left && right && front && back) {
    speeds[i] = v + amount * (left + right + back + front - 4 * v);
  }
}

/** Smooths the flow, then works out energy and foam from it. */
function settleFlow(world: World, content: WaterContent): void {
  const { water, flowX, flowZ, energy, foam } = world;
  const { smoothing, energy: wear } = content;
  const { keep, fade, speed: froth } = content.foam;
  for (let z = 0; z < ROWS; z++) {
    for (let x = 0; x < WIDTH; x++) {
      const i = z * WIDTH + x;
      if (z > 0 && x > 0 && x < WIDTH - 1) {
        smoothSpeed(flowZ, i, smoothing);
        smoothSpeed(flowX, i, smoothing);
      }
      const speed = Math.sqrt(flowX[i]! * flowX[i]! + flowZ[i]! * flowZ[i]!);
      const passedOn = z > 0 ? energy[i - WIDTH]! * wear.carry : 0;
      energy[i] = Math.max(speed, energy[i]! * wear.keep, passedOn);
      const fresh =
        water[i]! > froth.minDepth ? Math.min(froth.max, (speed - froth.from) / froth.span) : 0;
      foam[i] = Math.max(0, foam[i]! * keep - fade, fresh);
    }
  }
}

/** Moves the water by one step under a moon that pulls with `pull`, times `strength`. */
export function stepWater(
  world: World,
  moon: Moon,
  content: WaterContent,
  pull: MoonContent['pull'],
  strength: number,
  scratch: WaterScratch,
): void {
  const { pullX, pullZ } = scratch;
  for (let x = 0; x < WIDTH; x++) pullX[x] = Math.exp(-(((x - 0.5 - moon.x) / pull.radius) ** 2));
  for (let z = 0; z < NZ; z++) pullZ[z] = Math.exp(-(((z - 0.5 - moon.z) / pull.radius) ** 2));
  const h = DT / content.substeps;
  for (let k = 0; k < content.substeps; k++) {
    crossEdges(world, moon, content, pull, strength, scratch, true, h);
    crossEdges(world, moon, content, pull, strength, scratch, false, h);
    limitOutflow(world.water, scratch);
    moveWater(world.water, scratch);
  }
  holdLevel(world, content.level);
  settleFlow(world, content);
}
