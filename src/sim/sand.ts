import { DEEP, DT, LOOSE_END, N, NX, TILE_Z } from './constants';
import type { SandContent } from './content';
import { ALL_AWAKE, type Awake } from './sleep';
import type { GameState, World } from './state';

// Ported from the prototype. The sums keep its order, because a test compares the two bit by bit.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const FIRST = DEEP * WIDTH;
const FIRST_ROW = DEEP;
const END_ROW = LOOSE_END;
const TILE_ROWS = TILE_Z;
const STEP = DT;

/**
 * The amount for `addSand` and `moveSand`. It is not a parameter because they run many times in a
 * step, and a decimal number passed to a function can cost an allocation. See `noiseAt`.
 */
export const load = new Float64Array(1);

/** Adds `load` of sand to column `i`, with the gold share that `golds` has at `from`. */
export function addSand(world: World, i: number, golds: Float32Array, from: number): void {
  const { sand, gold } = world;
  const amount = load[0]!;
  const had = sand[i]!;
  gold[i] = (gold[i]! * had + golds[from]! * amount) / (had + amount || 1);
  sand[i] = had + amount;
}

/** Moves up to `load` of sand to another column. */
export function moveSand(world: World, from: number, to: number): void {
  const { sand, gold } = world;
  const n = Math.min(load[0]!, sand[from]!);
  if (n <= 0.001) return;
  load[0] = n;
  addSand(world, to, gold, from);
  sand[from]! -= n;
}

/** Sand that moves as easily everywhere, for callers with no crabs. Never written to. */
const FIRM = new Float64Array(N).fill(1);

/**
 * Slides steep sand, carries it with the water, and banks what has reached the deep. What moves in a
 * step is `ease` times as much, a number for each column.
 */
export function stepSand(
  state: GameState,
  content: SandContent,
  awake: Awake = ALL_AWAKE,
  ease: Float64Array = FIRM,
): void {
  const { world, multiplier } = state;
  const { rock, sand, capBottom, capTop, water, flowX, flowZ } = world;
  const { pile, carry, wetDepth } = content;
  const { drySlope, wetSlope, rate, underCap } = pile;
  const { minSpeed, climb } = carry;
  const { count, from, to, perRow } = awake.runs;
  const strength = 1 + (multiplier - 1) * carry.perMultiplier;
  // Every other step runs backward, so that sand does not favour one direction.
  const backward = (state.tick & 1) === 1;

  for (let row = FIRST_ROW; row < END_ROW; row++) {
    const z = backward ? END_ROW - 1 - (row - FIRST_ROW) : row;
    const tz = Math.floor(z / TILE_ROWS);
    const runs = count[tz]!;
    for (let r = 0; r < runs; r++) {
      const run = tz * perRow + (backward ? runs - 1 - r : r);
      const start = from[run]!;
      const end = to[run]!;
      for (let k = start; k < end; k++) {
        const x = backward ? end - 1 - (k - start) : k;
        const i = z * WIDTH + x;
        if (sand[i]! < 0.01) continue;
        const height = rock[i]! + sand[i]!;
        const wet = water[i]! > wetDepth;
        const slope = wet ? wetSlope : drySlope;
        // It slides to a neighbour where that is steep enough, but does not fill a notch to its cap.
        for (let side = 0; side < 4; side++) {
          if ((side === 1 && x === 0) || (side === 2 && x === WIDTH - 1)) continue;
          const j = side === 0 ? i - WIDTH : side === 1 ? i - 1 : side === 2 ? i + 1 : i + WIDTH;
          const drop = height - rock[j]! - sand[j]!;
          if (drop <= slope) continue;
          if (capTop[j] !== 0 && rock[j]! + sand[j]! > capBottom[j]! - underCap) continue;
          load[0] = (drop - slope) * rate * ease[i]!;
          moveSand(world, i, j);
        }
        if (!wet) continue;

        const speedX = (flowX[i]! + (x < WIDTH - 1 ? flowX[i + 1]! : 0)) / 2;
        const speedZ = (flowZ[i]! + flowZ[i + WIDTH]!) / 2;
        const speed = Math.sqrt(speedX * speedX + speedZ * speedZ);
        if (speed <= minSpeed) continue;
        const n = Math.min(carry.max, (speed - minSpeed) * carry.rate * STEP * strength);
        // The water carries it along both axes, to neighbours that are not too high above it.
        for (let axis = 0; axis < 2; axis++) {
          const along = axis === 0 ? speedZ : speedX;
          const step = Math.sign(along);
          if (axis === 1 && (x + step < 0 || x + step >= WIDTH)) continue;
          const j = axis === 1 ? i + step : along > 0 ? i + WIDTH : i - WIDTH;
          if (rock[j]! + sand[j]! >= height + climb) continue;
          const share = axis === 1 ? 1 : along > 0 ? carry.towardCoast : carry.towardDeep;
          load[0] = ((n * Math.abs(along)) / speed) * share * ease[i]!;
          moveSand(world, i, j);
        }
      }
    }
  }

  for (let i = 0; i < FIRST; i++) {
    const n = sand[i]!;
    if (n <= 0) continue;
    state.sand += n * multiplier * content.value;
    state.gold += n * world.gold[i]! * content.goldValue;
    sand[i] = 0;
  }
}
