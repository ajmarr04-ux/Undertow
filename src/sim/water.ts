import { DT, G, N, NX, NZ, SEA, TILE_Z, TILES, WATER_END } from './constants';
import type { MoonContent, WaterContent } from './content';
import { ALL_AWAKE, type Awake } from './sleep';
import type { Beams } from './placed';
import type { Pulls } from './second';
import type { World } from './state';
import type { Swell } from './swell';

// Shallow water on a staggered grid, ported from the prototype. Depth sits in the middle of a
// column, speed on the edges between two. The sums keep the prototype's order, because a test
// compares the two bit by bit.

/** Where a moon is. */
interface Place {
  readonly x: number;
  readonly z: number;
}

/** Where the water is worked out in a step, and at what height all of it is held. See setBasin in crossing.ts. */
export interface Basin {
  /** Only in rows below this one, at most `NZ - 1`. No water crosses the edge of it. */
  rows: number;
  level: number;
  /** Whether it is held at all. */
  holds: boolean;
}

/** A bay in front of its cliff. */
export const createBasin = (): Basin => ({ rows: WATER_END, level: SEA, holds: true });
/** The same, for callers with no other. Never written to. */
export const BAY: Readonly<Basin> = createBasin();

// Copies, because the test runner and the bot look an imported name up on every use, which would
// make these loops several times slower there.
const WIDTH = NX;
const GRAVITY = G;
const TILE_ROWS = TILE_Z;
const WATER_ROWS = WATER_END;

/**
 * Room to work in. Nothing in it outlives a step, so it is not part of the state.
 * `outX` and `outZ` are the water crossing each edge in one solver step. They stay 0 in column 0,
 * row 0 and the row where the basin ends, so the edge past the last column or row always reads as closed.
 */
export interface WaterScratch {
  readonly outX: Float32Array;
  readonly outZ: Float32Array;
  /** The moon's push against the speed across each edge. It is the same in all solver steps. */
  readonly pushX: Float64Array;
  readonly pushZ: Float64Array;
  /** The moon's pull along each axis, from 0 to 1. */
  readonly pullX: Float32Array;
  readonly pullZ: Float32Array;
}

export function createWaterScratch(): WaterScratch {
  return {
    outX: new Float32Array(N),
    outZ: new Float32Array(N),
    pushX: new Float64Array(N),
    pushZ: new Float64Array(N),
    pullX: new Float32Array(NX),
    pullZ: new Float32Array(NZ),
  };
}

/** Works out the push on every edge of a moon that pulls with `height`, once for the whole step. */
function pushEdges(
  moon: Place,
  { radius }: MoonContent['pull'],
  height: number,
  { pushX, pushZ, pullX, pullZ }: WaterScratch,
  rows: number,
): void {
  for (let x = 0; x < WIDTH; x++) pullX[x] = Math.exp(-(((x - 0.5 - moon.x) / radius) ** 2));
  for (let z = 0; z < rows; z++) pullZ[z] = Math.exp(-(((z - 0.5 - moon.z) / radius) ** 2));
  for (let z = 0; z < rows; z++) {
    const pastZ = (z - 0.5 - moon.z) / radius;
    for (let x = 0; x < WIDTH; x++) {
      const i = z * WIDTH + x;
      const lift = GRAVITY * (height * pullX[x]! * pullZ[z]!) * 2;
      pushX[i] = (lift * ((x - 0.5 - moon.x) / radius)) / radius;
      pushZ[i] = (lift * pastZ) / radius;
    }
  }
}

/** Farther from a moon than so many times its radius there is nothing left of its pull. */
const REACH = 4;

/** Adds the push of the second moon, as far as she reaches. All of it is as in `pushEdges`. */
function addEdges(moon: Pulls, { pushX, pushZ, pullX, pullZ }: WaterScratch, rows: number): void {
  const { radius, second: height } = moon;
  const from = Math.max(0, Math.floor(moon.x - REACH * radius));
  const to = Math.min(WIDTH, Math.ceil(moon.x + REACH * radius));
  for (let x = from; x < to; x++) pullX[x] = Math.exp(-(((x - 0.5 - moon.x) / radius) ** 2));
  for (let z = 0; z < rows; z++) pullZ[z] = Math.exp(-(((z - 0.5 - moon.z) / radius) ** 2));
  for (let z = 0; z < rows; z++) {
    const pastZ = (z - 0.5 - moon.z) / radius;
    for (let x = from; x < to; x++) {
      const i = z * WIDTH + x;
      const lift = GRAVITY * (height * pullX[x]! * pullZ[z]!) * 2;
      pushX[i]! += (lift * ((x - 0.5 - moon.x) / radius)) / radius;
      pushZ[i]! += (lift * pastZ) / radius;
    }
  }
}

/** Adds what a swell pushes, in the rows where it does. */
function pushAlong({ along, share }: Swell, { pushX }: WaterScratch): void {
  for (let z = 0; z < WATER_ROWS && share[z]! > 0; z++) {
    // The push here is against the speed.
    for (let x = 1; x < WIDTH; x++) pushX[z * WIDTH + x]! -= along[x]! * share[z]!;
  }
}

/**
 * Sets the speed across every edge along one axis, and how much water would cross it. An edge has
 * the index of the column behind it, and `stride` is the way back to the column in front.
 */
function crossEdges(
  { bed, water, foam, flowX, flowZ }: World,
  { friction, spill, foam: froth, dry, maxSpeed }: WaterContent,
  { outX, outZ, pushX, pushZ }: WaterScratch,
  { runs, seams }: Awake,
  alongX: boolean,
  h: number,
  rows: number,
): void {
  const speeds = alongX ? flowX : flowZ;
  const out = alongX ? outX : outZ;
  const push = alongX ? pushX : pushZ;
  const stride = alongX ? 1 : WIDTH;
  const { base, shallow, depth } = friction;
  const { slope, rate, maxShare, minDepth } = spill;
  const splash = froth.spill;

  for (let z = alongX ? 0 : 1; z < rows; z++) {
    const tz = Math.floor(z / TILE_ROWS);
    const { count, from, to, perRow } = !alongX && z % TILE_ROWS === 0 ? seams : runs;
    for (let r = tz * perRow; r < tz * perRow + count[tz]!; r++) {
      const end = z * WIDTH + to[r]!;
      // The first edge of a run is the wall, or a tile that sleeps. No water crosses that.
      for (let b = z * WIDTH + from[r]! + (alongX ? 1 : 0); b < end; b++) {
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
        let v = speeds[b]! + h * (-GRAVITY * (topB - topA) - push[b]!);
        v *= 1 - h * (base + shallow / (depth + (depthA < depthB ? depthA : depthB)));
        // Water crosses only from a wet column, and only over a bed lower than its own surface.
        if (v > 0 ? topA <= bedB || depthA < dry : topB <= bedA || depthB < dry) v = 0;
        else if (v > maxSpeed) v = maxSpeed;
        else if (v < -maxSpeed) v = -maxSpeed;
        speeds[b] = v;
        let crossing = v * (v > 0 ? depthA : depthB) * h;

        // Where the surface is too steep, water also falls from the higher column to the lower one.
        const drop = topA - bedB - depthB;
        const over = (drop < 0 ? -drop : drop) - slope;
        if (over > 0 && (v !== 0 || (depthA > minDepth && depthB > minDepth))) {
          const spilled = Math.min(over * rate, (drop > 0 ? depthA : depthB) * maxShare);
          // `out` holds 32-bit numbers, so rounding first keeps the prototype's exact sums.
          crossing = Math.fround(crossing) + (drop > 0 ? spilled : -spilled);
          if (!alongX && over > splash.over) foam[b] = Math.min(1, foam[b]! + over * splash.gain);
        }
        out[b] = crossing;
      }
    }
  }
}

/** Shares out what a column has when more would leave than that. */
function limitOutflow(water: Float32Array, { outX, outZ }: WaterScratch, { runs }: Awake, rows: number): void {
  const { count, from, to, perRow } = runs;
  for (let z = 0; z < rows; z++) {
    const tz = Math.floor(z / TILE_ROWS);
    for (let r = tz * perRow; r < tz * perRow + count[tz]!; r++) {
      const end = z * WIDTH + to[r]!;
      for (let i = z * WIDTH + from[r]!; i < end; i++) {
        const left = outX[i]!;
        const front = outZ[i]!;
        const right = outX[i + 1]!;
        const back = outZ[i + WIDTH]!;
        const out =
          (left < 0 ? -left : 0) +
          (front < 0 ? -front : 0) +
          (right > 0 ? right : 0) +
          (back > 0 ? back : 0);
        if (out <= water[i]!) continue;
        const share = water[i]! / out;
        if (left < 0) outX[i] = left * share;
        if (front < 0) outZ[i] = front * share;
        if (right > 0) outX[i + 1] = right * share;
        if (back > 0) outZ[i + WIDTH] = back * share;
      }
    }
  }
}

function moveWater(water: Float32Array, { outX, outZ }: WaterScratch, { runs }: Awake, rows: number): void {
  const { count, from, to, perRow } = runs;
  for (let z = 0; z < rows; z++) {
    const tz = Math.floor(z / TILE_ROWS);
    for (let r = tz * perRow; r < tz * perRow + count[tz]!; r++) {
      const end = z * WIDTH + to[r]!;
      for (let i = z * WIDTH + from[r]!; i < end; i++) {
        const left = water[i]! + outX[i]! + outZ[i]! - outX[i + 1]! - outZ[i + WIDTH]!;
        water[i] = left > 0 ? left : 0;
      }
    }
  }
}

/**
 * Pulls all the water in the bay back toward what would lie still in it at the height it is held at, by the same height
 * everywhere it is deep enough.
 */
function holdLevel({ bed, water }: World, { minDepth, rate }: WaterContent['level'], { rows, level }: Basin): void {
  const wet = rows * WIDTH;
  let missing = 0;
  let count = 0;
  for (let i = 0; i < wet; i++) {
    missing += Math.max(0, level - bed[i]!) - water[i]!;
    if (water[i]! > minDepth) count++;
  }
  if (count === 0) return;
  const lift = (missing / count) * rate;
  for (let i = 0; i < wet; i++) if (water[i]! > minDepth) water[i]! += lift;
}

/** Evens out a speed with its four neighbours, where the water moves across all five edges. */
function smoothSpeed(speeds: Float32Array, i: number, amount: number): void {
  const v = speeds[i]!;
  if (v === 0) return;
  const left = speeds[i - 1]!;
  const right = speeds[i + 1]!;
  const front = speeds[i - WIDTH]!;
  const back = speeds[i + WIDTH]!;
  if (left === 0 || right === 0 || front === 0 || back === 0) return;
  speeds[i] = v + amount * (left + right + back + front - 4 * v);
}

/** Smooths the flow, then works out energy and foam from it. */
function settleFlow(world: World, content: WaterContent, { runs }: Awake, rows: number): void {
  const { count, from: starts, to: ends, perRow } = runs;
  const { water, flowX, flowZ, energy, foam } = world;
  const { smoothing } = content;
  const { keep: keepEnergy, carry } = content.energy;
  const { keep: keepFoam, fade } = content.foam;
  const { from, span, max, minDepth } = content.foam.speed;
  for (let z = 0; z < rows; z++) {
    const first = z * WIDTH;
    const last = first + WIDTH - 1;
    const tz = Math.floor(z / TILE_ROWS);
    for (let r = tz * perRow; r < tz * perRow + count[tz]!; r++) {
      const end = first + ends[r]!;
      for (let i = first + starts[r]!; i < end; i++) {
        if (z > 0 && i > first && i < last) {
          smoothSpeed(flowZ, i, smoothing);
          smoothSpeed(flowX, i, smoothing);
        }
        const x = flowX[i]!;
        const y = flowZ[i]!;
        const speed = Math.sqrt(x * x + y * y);
        let most = energy[i]! * keepEnergy;
        const passedOn = z > 0 ? energy[i - WIDTH]! * carry : 0;
        if (passedOn > most) most = passedOn;
        energy[i] = speed > most ? speed : most;
        let froth = foam[i]! * keepFoam - fade;
        if (speed > from && water[i]! > minDepth) {
          froth = Math.max(froth, Math.min(max, (speed - from) / span));
        }
        foam[i] = froth > 0 ? froth : 0;
      }
    }
  }
}

/**
 * Moves the water by one step under a moon that pulls with `pull`, times `strength`, and with the beams
 * behind the gaps between boulders and the swell, if there are any. With a second moon, `pulls` says what both pull with.
 * `basin` says where there is water to move.
 */
export function stepWater(
  world: World,
  moon: Place,
  content: WaterContent,
  pull: MoonContent['pull'],
  strength: number,
  scratch: WaterScratch,
  awake: Awake = ALL_AWAKE,
  beams: Beams | null = null,
  basin: Readonly<Basin> = BAY,
  swell: Swell | null = null,
  pulls: Pulls | null = null,
): void {
  const { rows } = basin;
  // Nothing crosses the edges of a tile that sleeps.
  if (awake.count < TILES) {
    scratch.outX.fill(0);
    scratch.outZ.fill(0);
  }
  // Nor the end of the basin, which may have been farther back in the last step.
  scratch.outZ.fill(0, rows * WIDTH, (rows + 1) * WIDTH);
  const two = pulls !== null && pulls.any;
  pushEdges(moon, pull, two ? pulls.first : pull.height * strength, scratch, rows);
  if (two) addEdges(pulls, scratch, rows);
  if (beams !== null && beams.any) {
    const { push } = beams;
    const { pushX } = scratch;
    const wet = rows * WIDTH;
    for (let i = 0; i < wet; i++) pushX[i]! += push[i]!;
  }
  if (swell !== null && swell.any) pushAlong(swell, scratch);
  const h = DT / content.substeps;
  for (let k = 0; k < content.substeps; k++) {
    crossEdges(world, content, scratch, awake, true, h, rows);
    crossEdges(world, content, scratch, awake, false, h, rows);
    limitOutflow(world.water, scratch, awake, rows);
    moveWater(world.water, scratch, awake, rows);
  }
  if (basin.holds) holdLevel(world, content.level, basin);
  settleFlow(world, content, awake, rows);
}
