import { CUBE_NUMBERS } from './moon-cubes';
import type { Colour } from './content';

// The second moon and the circle she runs on, as loose cubes. The first moon is a ball and she is a small stone with a
// corner on each side, so that nobody needs the colour to tell them apart. Her circle is drawn in dots that are all
// alike and stand still. It says where she goes, and nothing about when.

/** What she looks like. */
export interface SecondLook {
  /** How far she and her circle are over the height of the first moon, so that they never touch. */
  readonly above: number;
  /** From her middle to a corner, in cubes. */
  readonly size: number;
  readonly colour: Colour;
  readonly darkColour: Colour;
  /** Her light on the coast, as a share of that of the first moon. */
  readonly light: number;
  readonly lightColour: Colour;
  /** The dots of her circle: how many, how large, and in what colour. `edited` is while the player has a hand on it. */
  readonly path: { readonly dots: number; readonly size: number; readonly colour: Colour };
  readonly edited: { readonly dots: number; readonly size: number; readonly colour: Colour };
}

/** A hollow stone of cubes: as wide as it is high, and pointed at the top, at the bottom and at its four sides. */
export function secondCubes({ size, colour, darkColour }: SecondLook): Float32Array {
  const cubes: number[] = [];
  for (let x = -size; x <= size; x++) {
    for (let y = -size; y <= size; y++) {
      for (let z = -size; z <= size; z++) {
        const far = Math.abs(x) + Math.abs(y) + Math.abs(z);
        if (far > size || far < size - 1) continue;
        cubes.push(x, y, z, 1, ...((x + 2 * y + 3 * z) % 4 === 0 ? darkColour : colour));
      }
    }
  }
  return new Float32Array(cubes);
}

/** Most cubes that `pathCubes` writes. */
export const pathCubeCount = ({ path, edited }: SecondLook): number => Math.max(path.dots, edited.dots) + CROSS.length;

/** The middle of the circle while it is edited: what a hand can take to move all of it. */
const CROSS = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]] as const;

/** Writes the dots of a circle around column `x`, row `z` into `to`, at height `y`. Returns how many cubes there are. */
export function pathCubes(
  { path, edited }: SecondLook, x: number, y: number, z: number, radius: number, editing: boolean, to: Float32Array,
): number {
  const { dots, size, colour } = editing ? edited : path;
  let count = 0;
  const add = (column: number, row: number): void => {
    to.set([column, y, -row, size, ...colour], count++ * CUBE_NUMBERS);
  };
  for (let k = 0; k < dots; k++) {
    const angle = (2 * Math.PI * k) / dots;
    add(x + radius * Math.cos(angle), z + radius * Math.sin(angle));
  }
  if (editing) for (const [column, row] of CROSS) add(x + column, z + row);
  return count;
}
