import { DEEP, N, NX, NZ, ROWS_PER_METRE, SEA, Z0 } from './constants';
import type { Content, LandContent, LayersContent, NoiseField, OreBelts, SeaBed, WallContent } from './content';
import { latticeHash, mixSeed, noiseAt } from './noise';
import type { World } from './state';

/** The noise of a field at column `x`, row `z`. It leaves the value in `out[0]`. See `noiseAt`. */
export function sampleNoiseInto(
  out: Float64Array,
  mixed: number,
  field: NoiseField,
  x: number,
  z: number,
): void {
  out[0] = x / field.sizeX + field.shiftX;
  out[1] = z / field.sizeZ + field.shiftZ;
  noiseAt(mixed, out);
}

/** The layer `rows` behind the starting coastline, leaving out how its edges wander. */
export function layerAtDepth({ list }: LayersContent, rows: number): number {
  let k = 0;
  let end = list[0]!.metres * ROWS_PER_METRE;
  while (rows >= end && k < list.length - 1) end += list[++k]!.metres * ROWS_PER_METRE;
  return k;
}

/** The last value of noise, for the functions below, which run inside a step. */
const sampled = new Float64Array(2);
/** How far through its layer the last column was, from 0 to 1. */
const through = new Float64Array(1);

/** Sets the rock type of column `i`, and `through`. */
function layLayer(
  world: World,
  { list, wander }: LayersContent,
  mixed: number,
  i: number,
  x: number,
  landZ: number,
): void {
  const depth = landZ - Z0;
  let start = 0;
  let straight = 0;
  for (let k = 0; ; k++) {
    straight += list[k]!.metres * ROWS_PER_METRE;
    sampleNoiseInto(sampled, mixed, wander, x, k);
    const end = straight + wander.amount * (sampled[0]! - 0.5);
    if (depth < end || k === list.length - 1) {
      world.rockType[i] = k;
      through[0] = Math.max(0, Math.min(1, (depth - start) / (end - start)));
      return;
    }
    start = end;
  }
}

/** Any place far from the coast. The noise there says where the belts of a coast begin. */
const BELTS_AT = 977;

/** How much ore the belts have at a place, before the veins vary it. Leaves it in `sampled[0]`. */
function sampleBelts({ every, wide, hearts, drift }: OreBelts, mixed: number, x: number, landZ: number): void {
  sampleNoiseInto(sampled, mixed, drift, x, landZ);
  const start = latticeHash(mixed, 0, BELTS_AT) + drift.amount * sampled[0]!;
  const angle = 2 * Math.PI * (x / every + start);
  sampled[0] = wide * Math.cos(angle) - hearts * Math.cos(2 * angle);
}

/** The top of whole rock at column `x`, row `landZ` of the land. */
export function groundAt({ rock: { base, hills, crags } }: LandContent, mixed: number, x: number, landZ: number): number {
  sampleNoiseInto(sampled, mixed, hills, x, landZ);
  const hill = hills.amount * sampled[0]!;
  sampleNoiseInto(sampled, mixed, crags, x, landZ);
  return Math.round(base + hill + crags.amount * sampled[0]!);
}

/** Fills column `i` with whole rock. `landZ` is its row in the land, which slides; not in the grid. */
export function layRock(
  world: World,
  { land, layers }: Content,
  mixed: number,
  i: number,
  x: number,
  landZ: number,
): void {
  world.rock[i] = groundAt(land, mixed, x, landZ);
  world.health[i] = 1;
  layLayer(world, layers, mixed, i, x, landZ);
  const { front, back } = layers.ore;
  const richness = front + (back - front) * through[0]!;
  sampleNoiseInto(sampled, mixed, land.ore.vein, x, landZ);
  const vein = sampled[0]!;
  let density = vein - land.ore.threshold;
  if (layers.belts) {
    sampleBelts(layers.belts, mixed, x, landZ);
    // Squared, so that the rock between two hearts is poor.
    const belt = Math.max(0, sampled[0]!);
    density = belt * belt * (1 + layers.belts.vary * (2 * vein - 1));
  }
  world.ore[i] = Math.max(0, density) * land.ore.richness * richness;
}

/** Height of the sea bed at row `z`, without its bumps. */
function slopeAt({ base, rise, mound }: SeaBed, z: number): number {
  const past = (z - mound.row) / mound.width;
  return base + rise * Math.min(1, z / Z0) + mound.height * Math.exp(-past * past);
}

/** Height of the sea bed at column `x`, row `z`, with its bumps. */
export function bedHeight({ land: { floor: { bumps } }, seaBed }: Content, mixed: number, x: number, z: number): number {
  sampleNoiseInto(sampled, mixed, bumps, x, z);
  return Math.round(slopeAt(seaBed, z) + bumps.amount * sampled[0]!);
}

/** Lays the sea bed into column `i`, and rock where the cliff of a new coast is. `z` is its row there. */
export function layCoast(world: World, content: Content, mixed: number, i: number, x: number, z: number, offset: number): void {
  const { land: { cliffLine }, seaBed } = content;
  const height = z < DEEP ? seaBed.deep : bedHeight(content, mixed, x, z);
  world.floor[i] = height;
  world.rock[i] = height;
  // The cliff line is one wandering row, so it is sampled along x only.
  sampleNoiseInto(sampled, mixed, cliffLine, x, 0);
  if (z >= Z0 + cliffLine.amount * (sampled[0]! - 0.5)) layRock(world, content, mixed, i, x, z + offset);
}

/** The row of the next sea, as its own coast counts them, that lies `behind` rows behind the front of the wall. */
export const rowBehind = ({ cliff: { slide } }: Content, wall: WallContent, behind: number): number =>
  behind + Z0 + slide.past - wall.slide.rows;

/** Fills column `i` with the wall, or with the bed of the sea that lies behind it. */
export function layWall(world: World, content: Content, mixed: number, i: number, x: number, behind: number): void {
  const { next, layers: { list } } = content;
  const wall = content.wall!;
  // The deep of that sea comes when all else is there. See crossing.ts.
  const floor = bedHeight(next!, mixed, x, Math.max(DEEP, rowBehind(content, wall, behind)));
  const isWall = behind < wall.rows;
  world.floor[i] = floor;
  world.rock[i] = isWall ? wall.high : floor;
  world.rockType[i] = isWall ? list.length - 1 : 0;
  world.health[i] = isWall ? 1 : 0;
  world.ore[i] = 0;
}

/**
 * Writes the sea bed, the cliff and still water into a world whose arrays are all 0. `wall` is the row of the land where
 * the wall begins, and 0 when there is none.
 */
export function buildLand(world: World, content: Content, seed: number, offset: number, wall = 0): void {
  const mixed = mixSeed(seed);
  const { rock, bed, water } = world;
  const front = wall === 0 ? NZ : wall - offset;
  for (let i = 0; i < N; i++) {
    const z = Math.floor(i / NX);
    if (z < front) layCoast(world, content, mixed, i, i % NX, z, offset);
    else layWall(world, content, mixed, i, i % NX, z - front);
    bed[i] = rock[i]!;
    water[i] = Math.max(0, (z < front ? SEA : SEA + content.wall!.higher) - bed[i]!);
  }
}
