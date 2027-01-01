import { NX, SEA, TICKS_PER_SECOND } from '../sim/constants';
import type { KelpContent } from '../sim/content';
import type { GameState } from '../sim/state';
import type { Held } from './boulder-cubes';
import type { Colour, EffectsContent } from './content';
import { CUBE_NUMBERS } from './moon-cubes';

// Kelp as loose cubes. Boulders are blocks and reefs are rounded, and kelp is a stand of thin strands with leaves to both
// sides, which bend with the water and never rise out of it. What a patch has stored shines from the tips down.

/** What kelp looks like. */
export interface KelpLook {
  readonly colour: Colour;
  readonly tipColour: Colour;
  /** What it stores, and the light of that in the water. */
  readonly lightColour: Colour;
}

const STRAND = 0.55;
const LEAF = 0.62;
/** From one cube of a strand to the next. */
const RISE = 0.7;
/** How far the tip of a grown strand is carried by water that bends it all the way. */
const BENDS = 4.5;
/** The strands also move a little by themselves, so far at the tip and so often in a second. */
const IDLE = 0.35;
const IDLE_TURNS = 0.22;
/** A stump of a strand in the hand, or where it will stand, has so much of its height. */
const CUTTING = 0.55;
/** How much brighter it is than its own colour in the moment in which it lets go of its light. */
const FLARE = 0.5;
/** As with boulders. */
const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
const MARK = 0.8;
const MARKS: Colour = [1, 0.96, 0.78];
const NO_ROOM = 0.42;

/** Strands stand on every other column of a patch. */
const strandsOf = (wide: number): number => Math.ceil((wide * wide) / 2);
const mostOf = (high: number): number => 2 * (Math.ceil(high / RISE) + 1);

/** Most cubes there are: every patch, one in the hand, and where it will stand. */
export const kelpCubeCount = ({ most, wide, high }: KelpContent): number =>
  (most + 2) * strandsOf(wide) * mostOf(high * 1.15) + CORNERS.length * 3;

let to: Float32Array = new Float32Array(0);
let count = 0;

function add(x: number, y: number, row: number, size: number, colour: Colour, glow: Colour, lit: number, light: number): void {
  const at = count++ * CUBE_NUMBERS;
  to[at] = x;
  to[at + 1] = y;
  to[at + 2] = -row;
  to[at + 3] = size;
  for (let n = 0; n < 3; n++) to[at + 4 + n] = (colour[n]! * (1 - lit) + glow[n]! * lit) * light;
}

/** What the water and the growth make of one patch. */
interface Stand {
  /** Of its full height. */
  readonly grown: number;
  readonly swayX: number;
  readonly swayZ: number;
  /** How far down it shines, from 0 to 1, and how brightly all of it does. */
  readonly stored: number;
  readonly light: number;
  /** Where it is in moving by itself, in turns. */
  readonly turn: number;
  readonly shade: number;
}

/** Draws the strands of a patch with its middle there. `bottomAt` and `topAt` give the ground and the water of a column. */
function stand(
  x: number, z: number, { grown, swayX, swayZ, stored, light, turn, shade }: Stand, { wide, high }: KelpContent, look: KelpLook,
  bottomAt: (x: number, z: number) => number, topAt: (x: number, z: number) => number,
): void {
  const half = (wide - 1) / 2;
  for (let r = 0; r < wide; r++) {
    for (let c = 0; c < wide; c++) {
      if ((r + c) % 2 !== 0) continue;
      const [column, row] = [x + c - half, z + r - half];
      const bottom = bottomAt(column, row);
      // Each has its own height and its own time.
      const own = ((r * 7 + c * 5) % 6) / 6;
      const tall = high * grown * (0.8 + 0.35 * own);
      const most = topAt(column, row) - bottom - LEAF / 2;
      const wave = 2 * Math.PI * (turn + own);
      for (let k = 0, up = STRAND / 2; up < tall; k++, up += RISE) {
        const share = up / high;
        const bent = share * share * BENDS;
        const dx = bent * swayX + IDLE * share * Math.sin(wave + up);
        const dz = bent * swayZ + IDLE * share * Math.cos(wave + up * 0.8);
        // In low water it lies along the surface.
        const y = bottom + Math.min(most, up * (1 - 0.3 * share * Math.min(1, Math.hypot(swayX, swayZ))));
        const from = up / Math.max(1, tall);
        const shines = Math.min(1, Math.max(0, (from - 1 + stored) * 2.2) * 0.85 * (stored > 0 ? 1 : 0) + light);
        const body = from > 0.7 ? look.tipColour : look.colour;
        const lit = shade * (0.7 + 0.45 * from);
        add(column + 0.5 + dx, y, row + 0.5 + dz, STRAND, body, look.lightColour, shines, (lit + (1 - lit) * shines) * (1 + FLARE * light));
        // A leaf on one side and then on the other.
        if (k === 0 || up + RISE >= tall) continue;
        const side = (k + r) % 2 === 0 ? 1 : -1;
        add(
          column + 0.5 + dx + side * 0.52, y + 0.18, row + 0.5 + dz, LEAF * (1.1 - 0.4 * from), look.tipColour,
          look.lightColour, shines, (lit + (1 - lit) * shines) * (1 + FLARE * light),
        );
      }
    }
  }
}

/**
 * Writes the cubes for WebGL into `out`, as `boulderCubes` does: first those on the bed, and then the patch that is
 * held, if one is. With `still` they move only with the water.
 */
export function kelpCubes(
  { kelp, world, tick }: GameState, held: Held | null, above: number, content: KelpContent, look: KelpLook, still: boolean,
  out: Float32Array,
): { readonly onBed: number; readonly carried: number } {
  to = out;
  count = 0;
  const { rock, sand, bed, water } = world;
  const at = (x: number, z: number): number => Math.floor(z) * NX + Math.max(0, Math.min(NX - 1, Math.floor(x)));
  const rockAt = (x: number, z: number): number => rock[at(x, z)] ?? 0;
  const surfaceAt = (x: number, z: number): number => {
    const i = at(x, z);
    return Math.max((rock[i] ?? 0) + (sand[i] ?? 0) + 1, water[i]! > 0 ? bed[i]! + water[i]! : 0);
  };
  const turn = still ? 0 : ((tick / TICKS_PER_SECOND) * IDLE_TURNS) % 1;
  for (let k = 0; k < kelp.count; k++) {
    const [x, z] = [kelp.x[k]!, kelp.z[k]!];
    stand(x, z, {
      grown: kelp.grown[k]!, swayX: kelp.swayX[k]!, swayZ: kelp.swayZ[k]!, stored: Math.min(1, kelp.charge[k]!),
      light: kelp.light[k]!, turn: turn + k / 5, shade: 1,
    }, content, look, rockAt, surfaceAt);
  }
  if (!held) return { onBed: count, carried: 0 };
  const { x, z, rest } = held;
  const cutting = { grown: CUTTING, swayX: 0, swayZ: 0, stored: 0, light: 0, turn, shade: 1 };
  const free = (): number => Infinity;
  if (rest) {
    stand(x, z, cutting, content, look, rockAt, free);
    for (const [dx, dz] of CORNERS) {
      for (const [ax, az] of [[0, 0], [MARK, 0], [0, MARK]] as const) {
        const column = x + 0.5 + dx * (content.wide / 2 + 0.3 - ax);
        const row = z + 0.5 + dz * (content.wide / 2 + 0.3 - az);
        const i = at(column, row);
        add(column, (rock[i] ?? 0) + (sand[i] ?? 0) + MARK / 2, row, MARK, MARKS, MARKS, 0, 1);
      }
    }
  }
  const onBed = count;
  const high = Math.max(SEA, surfaceAt(x, z)) + above;
  stand(x, z, { ...cutting, shade: rest ? 1 : NO_ROOM }, content, look, () => high, free);
  return { onBed, carried: count - onBed };
}

/**
 * Writes the light of each patch into `out`: its column and row, how many columns it reaches, and how strong it is. It is
 * a soft glow in the water that spreads as it fades. Returns whether there is any.
 */
export function kelpLights({ kelp }: GameState, { stored, near, burst, from, far }: EffectsContent['kelp'], out: Float32Array): boolean {
  out.fill(0);
  let any = false;
  for (let k = 0; k < kelp.count; k++) {
    const light = kelp.light[k]!;
    const strength = Math.max(Math.min(1, light * burst), stored * Math.min(1, kelp.charge[k]!));
    if (strength === 0) continue;
    any = true;
    out.set([kelp.x[k]! + 0.5, kelp.z[k]! + 0.5, light > 0 ? far + (from - far) * light : near, strength], k * 4);
  }
  return any;
}
