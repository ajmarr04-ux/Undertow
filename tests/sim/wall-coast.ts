import { content, seas } from '../../src/content';
import { NX, NZ, SEA, Z0 } from '../../src/sim/constants';
import type { MoonInput } from '../../src/sim/moon';
import { createRandom, nextRandom, seedRandom } from '../../src/sim/random';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { wallRow } from '../../src/sim/wall';
import { carveTo } from './hamlet-coast';

/** The row of the grid where the front of the wall comes to rest. */
export const REST = Z0 + content.cliff.slide.past;
/** Rows a new coast has slid when the wall is there. */
export const AT_WALL = Z0 + 720 - content.wall!.rows - REST;

/** All but the moon that crests depend on. */
export const STRONG = { 'moon.mass': 5, 'moon.reach': 4 };

/**
 * A coast whose wall is at rest, with the sea at it. Only in columns `from` up to `to` is any cliff left in front of it.
 */
export function atWall(seed: number, from = 0, to = 0, levels: Readonly<Record<string, number>> = STRONG): GameState {
  const state = createState(content, seed, AT_WALL);
  Object.assign(state.upgrades, levels);
  state.resonance.level = 5;
  const front = wallRow(state);
  if (from > 0) carveTo(state, front, 0, from);
  if (to < NX) carveTo(state, front, to, NX);
  return state;
}

/** Swings the moon in time with the water, in front of column `x`. */
export function onBeat(state: GameState, x: number): () => MoonInput {
  const { moon, resonance } = state;
  let phase = 0;
  return () => {
    phase += 1 / resonance.slosh;
    return {
      held: true,
      moveX: Math.max(-1.5, Math.min(1.5, x - moon.targetX)),
      moveZ: 30 + 22 * Math.sin(2 * Math.PI * phase) - moon.targetZ,
    };
  };
}

/** Average height of the surface wherever there is water a voxel deep, up to row `rows`. */
export function levelOf({ world: { bed, water } }: GameState, rows: number): number {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < rows * NX; i++) {
    if (water[i]! < 1) continue;
    sum += bed[i]! + water[i]!;
    count++;
  }
  return sum / count;
}

/** All the water up to row `rows`, as a share of what would lie still there at the level of the sea. */
export function shareOf({ world: { bed, water } }: GameState, rows: number): number {
  let sum = 0;
  let still = 0;
  for (let i = 0; i < rows * NX; i++) {
    sum += water[i]!;
    still += Math.max(0, SEA - bed[i]!);
  }
  return sum / still;
}

/** The first number in the state that is none, or ''. */
export function wrongNumber(state: GameState): string {
  const look = (value: unknown, path: string): string => {
    if (typeof value === 'number') return Number.isFinite(value) ? '' : path;
    if (value instanceof Float32Array || value instanceof Float64Array) {
      for (let i = 0; i < value.length; i++) if (!Number.isFinite(value[i]!)) return `${path}[${i}]`;
      return '';
    }
    if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return '';
    for (const [key, part] of Object.entries(value)) {
      const wrong = look(part, `${path}.${key}`);
      if (wrong) return wrong;
    }
    return '';
  };
  return look(state, 'state');
}

/** Columns whose sea bed is not that of the second sea, on a coast that has just arrived. */
export function strangeBed({ seed, world }: GameState): number {
  const { floor } = createState(seas[1]!, seed).world;
  let count = 0;
  for (let i = 0; i < NX * NZ; i++) if (floor[i] !== world.floor[i]) count++;
  return count;
}

export interface Dice {
  between(least: number, most: number): number;
  whole(least: number, most: number): number;
  chance(share: number): boolean;
}

export function dice(seed: number): Dice {
  const rng = createRandom();
  seedRandom(rng, seed);
  const between = (least: number, most: number): number => least + (most - least) * nextRandom(rng);
  return {
    between,
    whole: (least, most) => Math.floor(between(least, most + 1)),
    chance: (share) => nextRandom(rng) < share,
  };
}

/** A game with its wall ready and one strong crest short of its fall. */
export function nearFall(state: GameState): Sim {
  state.crossing.ready = 1;
  state.crossing.crests = content.wall!.crests - 1;
  state.resonance.steps = 14;
  state.resonance.lastCrest = state.tick;
  return new Sim(content, state);
}
