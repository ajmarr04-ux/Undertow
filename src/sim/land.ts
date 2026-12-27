import { DEEP, N, NX, NZ, ROWS_PER_METRE, SEA, Z0 } from './constants';
import type { Content, LandContent, LayersContent, NoiseField, OreBelts, SeaBed } from './content';
import { latticeHash, mixSeed, noise, noiseAt } from './noise';
import type { World } from './state';

export const sampleNoise = (mixed: number, field: NoiseField, x: number, z: number): number =>
  noise(mixed, x / field.sizeX + field.shiftX, z / field.sizeZ + field.shiftZ);

/** `sampleNoise` for the inside of a step: it leaves the value in `out[0]`. See `noiseAt`. */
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

/** The last value of noise, for the two functions below, which run inside a step. */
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

/** Writes the sea bed, the cliff and still water into a world whose arrays are all 0. */
export function buildLand(world: World, content: Content, seed: number, offset: number): void {
  const { land, seaBed } = content;
  const mixed = mixSeed(seed);
  const { floor, rock, bed, water } = world;
  const { bumps } = land.floor;
  for (let z = 0; z < NZ; z++) {
    const slope = slopeAt(seaBed, z);
    for (let x = 0; x < NX; x++) {
      const i = z * NX + x;
      const height =
        z < DEEP
          ? seaBed.deep
          : Math.round(slope + bumps.amount * sampleNoise(mixed, bumps, x, z));
      floor[i] = height;
      rock[i] = height;
      // The cliff line is one wandering row, so it is sampled along x only.
      const line = Z0 + land.cliffLine.amount * (sampleNoise(mixed, land.cliffLine, x, 0) - 0.5);
      if (z >= line) layRock(world, content, mixed, i, x, z + offset);
    }
  }
  for (let i = 0; i < N; i++) {
    bed[i] = rock[i]!;
    water[i] = Math.max(0, SEA - bed[i]!);
  }
}
