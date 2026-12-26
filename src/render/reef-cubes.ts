import { NX, SEA } from '../sim/constants';
import type { ReefContent } from '../sim/content';
import { isGrown, reefHalfX, reefHalfZ } from '../sim/reefs';
import type { GameState } from '../sim/state';
import type { Held } from './boulder-cubes';
import type { Colour } from './content';
import { CUBE_NUMBERS } from './moon-cubes';

// Reefs as loose cubes, for the same reason as the player's boulders. A boulder is a block, and a reef is a
// rounded body, as high as the bed is there, with branches that stand up from it. While it grows they are
// bare. A grown one has pale tips on them, wider than the branches. Where a surge has broken it, one side is
// grey and bare, until it has grown back.

/** What reefs look like. */
export interface ReefLook {
  readonly colour: Colour;
  readonly tipColour: Colour;
  readonly deadColour: Colour;
}

/** A little wider than a column, so that the bed does not hide it. */
const BODY = 1.08;
const BRANCH = 0.8;
/** How far a branch stands up from the body. */
const STANDS = 1.6;
const TIP = 1.35;
/** The body is so dark at its foot, against 1 at the top. */
const FOOT = 0.62;
/** A seed: a knob with four buds, from its middle. */
const SEED = [[0, 0.75, 0, 1.5], [-1.2, 0.5, 0, 0.9], [1.2, 0.5, 0, 0.9], [0, 0.5, -1.2, 0.9], [0, 0.5, 1.2, 0.9]] as const;
/** The columns beside one. */
const BESIDE = [-1, 1, -NX, NX] as const;
/** Marks on the ground at the corners of the place. */
const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
const MARK = 0.8;
const MARKS: Colour = [1, 0.96, 0.78];
/** With no room under it, a seed turns so dark. */
const NO_ROOM = 0.42;

/** Most cubes there are. */
export function reefCubeCount({ shape, high, most, wild }: ReefContent): number {
  // A column of the body, a branch of two and a tip.
  const columns = shape.length * shape[0]!.length;
  return (most + wild) * Math.max(SEED.length, columns * (Math.ceil(high) + 1 + 3)) + SEED.length * 2 + CORNERS.length * 3;
}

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

function seed(x: number, bottom: number, row: number, { colour, tipColour }: ReefLook, light: number): void {
  SEED.forEach(([dx, dy, dz, size], k) => add(x + dx, bottom + dy, row + dz, size, k === 0 ? colour : tipColour, light));
}

/**
 * Writes the cubes for WebGL into `out`, as `boulderCubes` does: first those on the bed, and then the seed
 * that is held, if one is.
 */
export function reefCubes(
  state: GameState, held: Held | null, above: number, content: ReefContent, look: ReefLook, out: Float32Array,
): { readonly onBed: number; readonly carried: number } {
  to = out;
  count = 0;
  const { reefs, world } = state;
  const { rock, sand, coral, bed, water } = world;
  const { shape } = content;
  const [halfX, halfZ] = [reefHalfX(content), reefHalfZ(content)];
  for (let k = 0; k < reefs.count; k++) {
    const [middleX, middleZ] = [reefs.x[k]!, reefs.z[k]!];
    const middle = middleZ * NX + middleX;
    if (coral[middle]! < 1) {
      seed(middleX + 0.5, rock[middle]! - coral[middle]!, middleZ + 0.5, look, 1);
      continue;
    }
    const grown = isGrown(state, content, k);
    const broken = reefs.scar[k]! > 0;
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[r]!.length; c++) {
        if (shape[r]![c] === 0) continue;
        const x = middleX + c - halfX;
        const z = middleZ + r - halfZ;
        const i = z * NX + x;
        const dead = broken && c > halfX;
        const colour = dead ? look.deadColour : look.colour;
        const ground = rock[i]! - coral[i]!;
        const top = rock[i]!;
        const light = 0.9 + (0.12 * ((r * 5 + c * 3) % 4)) / 3;
        // Only what can be seen past the columns beside it, and at least the top.
        const seen = Math.min(...BESIDE.map((next) => (coral[i + next]! > 0 ? rock[i + next]! : ground)), top - 1);
        for (let y = top; y > ground && y > seen; y--) {
          const up = Math.min(1, (y - ground) / content.high);
          add(x + 0.5, y - BODY / 2 + 0.05, z + 0.5, BODY, colour, light * (FOOT + (1 - FOOT) * up));
        }
        // On every other column, so that the branches stand apart.
        if (dead || (r + c + halfX + halfZ) % 2 !== 0) continue;
        for (let up = STANDS; up > 0; up -= BRANCH) add(x + 0.5, top + up - BRANCH / 2, z + 0.5, BRANCH, look.colour, 1.1);
        if (grown) add(x + 0.5, top + STANDS, z + 0.5, TIP, look.tipColour, light);
      }
    }
  }
  if (!held) return { onBed: count, carried: 0 };
  const { x, z, rest } = held;
  let top = SEA;
  const under = z * NX + x;
  if (rock[under] !== undefined) {
    top = Math.max(top, rock[under]! + sand[under]!, water[under]! > 0 ? bed[under]! + water[under]! : 0);
  }
  if (rest) {
    seed(x + 0.5, rock[under]! + sand[under]!, z + 0.5, look, 1);
    for (const [dx, dz] of CORNERS) {
      for (const [ax, az] of [[0, 0], [MARK, 0], [0, MARK]] as const) {
        const column = x + 0.5 + dx * (halfX + 0.7 - ax);
        const row = z + 0.5 + dz * (halfZ + 0.7 - az);
        const i = Math.floor(row) * NX + Math.max(0, Math.min(NX - 1, Math.floor(column)));
        add(column, (rock[i] ?? 0) + (sand[i] ?? 0) + MARK / 2, row, MARK, MARKS, 1);
      }
    }
  }
  const onBed = count;
  seed(x + 0.5, top + above, z + 0.5, look, rest ? 1 : NO_ROOM);
  return { onBed, carried: count - onBed };
}
