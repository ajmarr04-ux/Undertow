import { DEEP, N, NX, NZ, SEA, Z0 } from './constants';
import type { LandContent, NoiseField } from './content';
import { mixSeed, noise } from './noise';
import type { World } from './state';

const sample = (mixed: number, field: NoiseField, x: number, z: number): number =>
  noise(mixed, x / field.sizeX + field.shiftX, z / field.sizeZ + field.shiftZ);

/** Fills column `i` with whole rock. `landZ` is its row in the land, which slides; not in the grid. */
function layRock(
  world: World,
  land: LandContent,
  mixed: number,
  i: number,
  x: number,
  landZ: number,
): void {
  const { base, hills, crags } = land.rock;
  world.rock[i] = Math.round(
    base +
      hills.amount * sample(mixed, hills, x, landZ) +
      crags.amount * sample(mixed, crags, x, landZ),
  );
  world.health[i] = 1;
  world.ore[i] =
    Math.max(0, sample(mixed, land.ore.vein, x, landZ) - land.ore.threshold) * land.ore.richness;
}

/** Writes the sea bed, the cliff and still water into a world whose arrays are all 0. */
export function buildLand(world: World, land: LandContent, seed: number, offset: number): void {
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
          : Math.round(base + rise * slope + bumps.amount * sample(mixed, bumps, x, z));
      floor[i] = height;
      rock[i] = height;
      // The cliff line is one wandering row, so it is sampled along x only.
      const line = Z0 + land.cliffLine.amount * (sample(mixed, land.cliffLine, x, 0) - 0.5);
      if (z >= line) layRock(world, land, mixed, i, x, z + offset);
    }
  }
  for (let i = 0; i < N; i++) {
    bed[i] = rock[i]!;
    water[i] = Math.max(0, SEA - bed[i]!);
  }
}
