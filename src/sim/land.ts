import { DEEP, N, NX, NZ, ROWS_PER_METRE, SEA, Z0 } from './constants';
import type { Content, LayersContent, NoiseField } from './content';
import { mixSeed, noise } from './noise';
import type { World } from './state';

export const sampleNoise = (mixed: number, field: NoiseField, x: number, z: number): number =>
  noise(mixed, x / field.sizeX + field.shiftX, z / field.sizeZ + field.shiftZ);

/** The layer `rows` behind the starting coastline, leaving out how its edges wander. */
export function layerAtDepth({ list }: LayersContent, rows: number): number {
  let k = 0;
  let end = list[0]!.metres * ROWS_PER_METRE;
  while (rows >= end && k < list.length - 1) end += list[++k]!.metres * ROWS_PER_METRE;
  return k;
}

/** Sets the rock type of column `i`. Returns how far through its layer it is, from 0 to 1. */
function layLayer(
  world: World,
  layers: LayersContent,
  mixed: number,
  i: number,
  x: number,
  landZ: number,
): number {
  const { list, wander } = layers;
  const depth = landZ - Z0;
  let start = 0;
  let straight = 0;
  for (let k = 0; ; k++) {
    straight += list[k]!.metres * ROWS_PER_METRE;
    const end = straight + wander.amount * (sampleNoise(mixed, wander, x, k) - 0.5);
    if (depth < end || k === list.length - 1) {
      world.rockType[i] = k;
      return Math.max(0, Math.min(1, (depth - start) / (end - start)));
    }
    start = end;
  }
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
  const { base, hills, crags } = land.rock;
  world.rock[i] = Math.round(
    base +
      hills.amount * sampleNoise(mixed, hills, x, landZ) +
      crags.amount * sampleNoise(mixed, crags, x, landZ),
  );
  world.health[i] = 1;
  const { front, back } = layers.ore;
  const richness = front + (back - front) * layLayer(world, layers, mixed, i, x, landZ);
  world.ore[i] =
    Math.max(0, sampleNoise(mixed, land.ore.vein, x, landZ) - land.ore.threshold) *
    land.ore.richness *
    richness;
}

/** Writes the sea bed, the cliff and still water into a world whose arrays are all 0. */
export function buildLand(world: World, content: Content, seed: number, offset: number): void {
  const { land } = content;
  const mixed = mixSeed(seed);
  const { floor, rock, bed, water } = world;
  const { base, rise, bumps } = land.floor;
  for (let z = 0; z < NZ; z++) {
    const slope = Math.min(1, z / Z0);
    for (let x = 0; x < NX; x++) {
      const i = z * NX + x;
      const height =
        z < DEEP
          ? land.deepFloor
          : Math.round(base + rise * slope + bumps.amount * sampleNoise(mixed, bumps, x, z));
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
