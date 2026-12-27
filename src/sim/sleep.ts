import { DEEP, G, LOOSE_END, NX, TILES, TILES_X, TILES_Z, TILE_X, TILE_Z } from './constants';
import type { Content, SandContent, SleepContent } from './content';
import type { GameState, World } from './state';
import { BAY, type Basin, type WaterScratch } from './water';

// The bay is split into tiles. One where nothing has happened for a while skips its water, wear and
// sand until it or a tile beside it stirs. A tile that sleeps has a tile between it and anything
// that moves, so only water that is almost still is ever stopped.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const FIRST_LOOSE = DEEP;
const LOOSE_ROWS = LOOSE_END;
const GRAVITY = G;
const SIZE_X = TILE_X;
const SIZE_Z = TILE_Z;
const ACROSS = TILES_X;
const DEEP_TILES = TILES_Z;
const TILE_COUNT = TILES;
/** Most separate runs of tiles in one row of them. */
const RUNS = Math.ceil(ACROSS / 2);

/** Stretches of columns along the coast, a list for each row of tiles. */
export interface Runs {
  /** How many there are in each row of tiles. */
  readonly count: Uint8Array;
  /** Run `r` in row of tiles `tz` is `from[tz * perRow + r]` up to but not including `to[…]`. */
  readonly from: Int32Array;
  readonly to: Int32Array;
  readonly perRow: number;
}

/** What is worked out in a step. Made from `state.calm` each time, so it is not part of the state. */
export interface Awake {
  readonly tiles: Uint8Array;
  readonly runs: Runs;
  /** Where water can cross from the row of tiles in front: both tiles there are awake. */
  readonly seams: Runs;
  /** How many tiles are awake. */
  count: number;
}

const createRuns = (): Runs => ({
  count: new Uint8Array(DEEP_TILES),
  from: new Int32Array(DEEP_TILES * RUNS),
  to: new Int32Array(DEEP_TILES * RUNS),
  perRow: RUNS,
});

/** Starts with every tile awake. */
export function createAwake(): Awake {
  const awake: Awake = {
    tiles: new Uint8Array(TILES).fill(1),
    runs: createRuns(),
    seams: createRuns(),
    count: TILES,
  };
  findRuns(awake);
  return awake;
}

function findRuns({ tiles, runs, seams }: Awake): void {
  for (let tz = 0; tz < DEEP_TILES; tz++) {
    for (let kind = 0; kind < 2; kind++) {
      const { count, from, to } = kind === 0 ? runs : seams;
      let n = 0;
      let open = false;
      for (let tx = 0; tx < ACROSS; tx++) {
        const t = tz * ACROSS + tx;
        const on = tiles[t] === 1 && (kind === 0 || (tz > 0 && tiles[t - ACROSS] === 1));
        if (on && !open) from[tz * RUNS + n++] = tx * SIZE_X;
        if (on) to[tz * RUNS + n - 1] = (tx + 1) * SIZE_X;
        open = on;
      }
      count[tz] = n;
    }
  }
}

/** Everything awake, for callers with no tiles. Never written to. */
export const ALL_AWAKE: Awake = createAwake();

/** Works out which tiles are awake: all but those that are calm and have only calm neighbours. */
export function wakeTiles({ calm }: GameState, sleep: SleepContent, awake: Awake): void {
  const { tiles } = awake;
  awake.count = 0;
  for (let tz = 0; tz < DEEP_TILES; tz++) {
    for (let tx = 0; tx < ACROSS; tx++) {
      let on = !sleep.enabled;
      for (let z = Math.max(0, tz - 1); z <= tz + 1 && z < DEEP_TILES && !on; z++) {
        for (let x = Math.max(0, tx - 1); x <= tx + 1 && x < ACROSS && !on; x++) {
          on = calm[z * ACROSS + x]! < sleep.after;
        }
      }
      tiles[tz * ACROSS + tx] = on ? 1 : 0;
      if (on) awake.count++;
    }
  }
  findRuns(awake);
}

/** Whether water in a tile is fast, or a cap falls in it. */
function isMoving({ flowX, flowZ, capSpeed }: World, first: number, speed: number, tz: number, rows: number): boolean {
  for (let z = tz * SIZE_Z; z < (tz + 1) * SIZE_Z; z++) {
    const start = first + (z - tz * SIZE_Z) * WIDTH;
    if (z < rows) {
      for (let i = start; i < start + SIZE_X; i++) {
        if (Math.abs(flowX[i]!) > speed || Math.abs(flowZ[i]!) > speed) return true;
      }
    }
    if (z < LOOSE_ROWS) {
      for (let i = start; i < start + SIZE_X; i++) if (capSpeed[i] !== 0) return true;
    }
  }
  return false;
}

/**
 * Whether still water in a tile is about to move: somewhere the slope of its surface and the moon
 * together push it by more than `gain`, and nothing is in the way.
 */
function isPushed(
  { bed, water }: World,
  { pushX, pushZ }: WaterScratch,
  first: number,
  tz: number,
  { gain }: SleepContent,
  dry: number,
  rows: number,
): boolean {
  for (let z = tz * SIZE_Z; z < (tz + 1) * SIZE_Z && z < rows; z++) {
    const start = first + (z - tz * SIZE_Z) * WIDTH;
    for (let b = start; b < start + SIZE_X; b++) {
      const depthB = water[b]!;
      const topB = bed[b]! + depthB;
      for (let axis = 0; axis < 2; axis++) {
        if (axis === 0 ? b === z * WIDTH : z === 0) continue;
        const a = axis === 0 ? b - 1 : b - WIDTH;
        const depthA = water[a]!;
        if (depthA < dry && depthB < dry) continue;
        const topA = bed[a]! + depthA;
        const pushed = -GRAVITY * (topB - topA) - (axis === 0 ? pushX[b]! : pushZ[b]!);
        if (pushed > gain && topA > bed[b]! && depthA >= dry) return true;
        if (pushed < -gain && topB > bed[a]! && depthB >= dry) return true;
      }
    }
  }
  return false;
}

/** Whether loose sand in a tile is on a slope that it slides down, by the rules in sand.ts. */
function isSliding(world: World, first: number, tz: number, { pile, wetDepth }: SandContent): boolean {
  const { rock, sand, water, capBottom, capTop } = world;
  for (let z = Math.max(FIRST_LOOSE, tz * SIZE_Z); z < (tz + 1) * SIZE_Z && z < LOOSE_ROWS; z++) {
    const start = first + (z - tz * SIZE_Z) * WIDTH;
    for (let i = start; i < start + SIZE_X; i++) {
      if (sand[i]! < 0.01) continue;
      const height = rock[i]! + sand[i]!;
      // It slides until what moves in a step is as good as nothing.
      const slope = (water[i]! > wetDepth ? pile.wetSlope : pile.drySlope) + 0.001 / pile.rate;
      const x = i - z * WIDTH;
      for (let side = 0; side < 4; side++) {
        if ((side === 1 && x === 0) || (side === 2 && x === WIDTH - 1)) continue;
        const j = side === 0 ? i - WIDTH : side === 1 ? i - 1 : side === 2 ? i + 1 : i + WIDTH;
        const top = rock[j]! + sand[j]!;
        if (height - top <= slope) continue;
        if (capTop[j] === 0 || top <= capBottom[j]! - pile.underCap) return true;
      }
    }
  }
  return false;
}

/** Counts for how many steps each tile has been calm. The next step reads it. */
export function countCalm(
  { calm, world }: GameState,
  content: Content,
  scratch: WaterScratch,
  { tiles }: Awake,
  { rows }: Readonly<Basin> = BAY,
): void {
  const { sleep, sand } = content;
  if (!sleep.enabled) return;
  for (let t = 0; t < TILE_COUNT; t++) {
    const tz = Math.floor(t / ACROSS);
    const first = tz * SIZE_Z * WIDTH + (t % ACROSS) * SIZE_X;
    const steps = Math.min(sleep.after, calm[t]! + 1);
    let restless = isMoving(world, first, sleep.speed, tz, rows);
    // What is about to move shows in the speeds of a tile that is awake, so only one that sleeps, or
    // is about to, has to be searched for it.
    if (!restless && (tiles[t] === 0 || (steps === sleep.after && calm[t]! < steps))) {
      restless =
        isPushed(world, scratch, first, tz, sleep, content.water.dry, rows) ||
        isSliding(world, first, tz, sand);
    }
    calm[t] = restless ? 0 : steps;
  }
}
