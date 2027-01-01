import { NX, SEA } from '../sim/constants';
import type { GameState } from '../sim/state';
import type { Colour } from './content';
import { CUBE_NUMBERS } from './moon-cubes';

// The player's boulders as loose cubes, because the water hides nearly all of what lies on the bed: those
// that are placed, and for one that is carried the boulder itself over the water and where it will land.
// Whether it has room is told by them, and never how long a press has lasted.

/** What is carried: where it hovers, and whether it can land there. */
export interface Held {
  /** Its middle column and row. */
  readonly x: number;
  readonly z: number;
  /** Where it would land, or null when there is no room. */
  readonly rest: { readonly x: number; readonly z: number } | null;
  /** It is a reef seed and not a boulder. */
  readonly seed?: true;
  /** It is the iron ball. */
  readonly ball?: true;
  /** It is a patch of kelp. */
  readonly kelp?: true;
}

const WIDE = 3;
const HIGH = 5;
const BLOCK = WIDE * WIDE * HIGH;
/** Marks on the ground around the place, three at each corner. */
const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
/** From the middle to a mark, and the size of one. */
const MARK_AT = 2.2;
const MARK = 0.8;

/** Most cubes there are, with so many placed boulders. */
export const boulderCubeCount = (most: number): number => (most + 2) * BLOCK + CORNERS.length * 3;

/** A little larger than the columns of a placed boulder, so that its cubes are what is seen. */
const OVER = 1.06;
const MARKS: Colour = [1, 0.96, 0.78];
/** With no room under it, a boulder turns so dark. */
const NO_ROOM = 0.42;

let to: Float32Array = new Float32Array(0);
let count = 0;

function add(x: number, y: number, row: number, size: number, colour: Colour, light: number): void {
  const at = count++ * CUBE_NUMBERS;
  to[at] = x;
  to[at + 1] = y;
  to[at + 2] = -row;
  to[at + 3] = size;
  to[at + 4] = colour[0]! * light;
  to[at + 5] = colour[1]! * light;
  to[at + 6] = colour[2]! * light;
}

function block(x: number, bottom: number, row: number, colour: Colour, light: number): void {
  for (let k = 0; k < BLOCK; k++) {
    const dx = (k % WIDE) - 1;
    const dz = (Math.floor(k / WIDE) % WIDE) - 1;
    const up = Math.floor(k / (WIDE * WIDE));
    // Rough, as the boulder is on the bed.
    const rough = 0.93 + 0.14 * ((dx * 7 + dz * 13 + up * 5 + 40) % 3 / 2);
    add(x + dx, bottom + up + 0.5, row + dz, OVER, colour, light * rough);
  }
}

/**
 * Writes the cubes for WebGL into `out`: first those on the bed, which are the placed boulders and where
 * the one that is held will land, if it can, and then the held one itself. Returns how many there are.
 */
export function boulderCubes(
  { world, placed }: GameState, held: Held | null, above: number, colour: Colour, out: Float32Array,
): { readonly onBed: number; readonly carried: number } {
  to = out;
  count = 0;
  const { rock, sand, bed, water } = world;
  for (let k = 0; k < placed.count; k++) {
    const [x, z] = [placed.x[k]!, placed.z[k]!];
    block(x + 0.5, rock[z * NX + x]! - HIGH, z + 0.5, colour, 0.9);
  }
  if (!held) return { onBed: count, carried: 0 };
  const { x, z, rest } = held;
  let top = SEA;
  let ground = -Infinity;
  for (let row = z - 1; row <= z + 1; row++) {
    for (let column = x - 1; column <= x + 1; column++) {
      const i = row * NX + column;
      if (rock[i] === undefined) continue;
      ground = Math.max(ground, rock[i]!);
      top = Math.max(top, rock[i]! + sand[i]!, water[i]! > 0 ? bed[i]! + water[i]! : 0);
    }
  }
  if (rest) {
    block(x + 0.5, Math.round(ground), z + 0.5, colour, 0.9);
    for (const [dx, dz] of CORNERS) {
      for (const [ax, az] of [[0, 0], [MARK, 0], [0, MARK]] as const) {
        const column = x + 0.5 + dx * (MARK_AT - ax);
        const row = z + 0.5 + dz * (MARK_AT - az);
        const i = Math.floor(row) * NX + Math.max(0, Math.min(NX - 1, Math.floor(column)));
        add(column, (rock[i] ?? 0) + (sand[i] ?? 0) + MARK / 2, row, MARK, MARKS, 1);
      }
    }
  }
  const onBed = count;
  block(x + 0.5, top + above, z + 0.5, colour, rest ? 1 : NO_ROOM);
  return { onBed, carried: count - onBed };
}
