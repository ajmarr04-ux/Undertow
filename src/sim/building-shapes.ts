import type { BuildingPart, BuildingStyle, Measure } from './content';
import { nextRandom } from './random';

// The generator of buildings. A style in src/content/buildings.json is a list of boxes whose places and sizes are
// shares of the building, so one list makes every size of it. The random numbers decide how high the walls are,
// which way round it stands and which of the things that can be about it are there.

/** No building has more boxes. */
export const MOST_BOXES = 14;

/**
 * A box: its middle along the coast, its bottom and its middle toward the cliff, from the middle of the floor of
 * the building, and how far it goes along each of these.
 */
export interface BuildingBox {
  readonly paint: string;
  readonly at: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly sways: boolean;
  readonly smokes: boolean;
}

export interface BuildingShape {
  /** Columns along the coast and rows toward the cliff. */
  readonly wide: number;
  readonly deep: number;
  readonly boxes: readonly BuildingBox[];
}

/** Walls are up to so much higher than the size says, in half voxels. */
const HIGHER = 2;

/** Makes a building of that style and size, counted from 0. The same random numbers make the same one. */
export function makeBuilding(style: BuildingStyle, size: number, rng: Int32Array): BuildingShape {
  const { wide, deep, high } = style.sizes[size]!;
  const walls = high + Math.floor(nextRandom(rng) * (HIGHER + 1)) / 2;
  const side = nextRandom(rng) < 0.5 ? -1 : 1;
  const long = [wide, walls, deep] as const;
  const measure = ([share, more]: Measure, axis: number): number => share * long[axis]! + more;
  const parts = style.parts.flatMap((part): readonly BuildingPart[] =>
    'one' in part ? part.one[Math.floor(nextRandom(rng) * part.one.length)]! : [part],
  );
  return {
    wide,
    deep,
    boxes: parts.map(({ paint, at, size, sways = false, smokes = false }) => ({
      paint,
      sways,
      smokes,
      at: [side * measure(at[0], 0), measure(at[1], 1), measure(at[2], 2)],
      size: [measure(size[0], 0), measure(size[1], 1), measure(size[2], 2)],
    })),
  };
}
