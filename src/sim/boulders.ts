import { CLIFF_TOP, DEEP, NX } from './constants';
import type { BouldersContent, Content } from './content';
import { addSand, load } from './sand';
import type { GameState, World } from './state';

// Boulders that falls leave on the bed. While one lies somewhere it is part of the rock there, so the
// water, the sand and the picture treat it as rock without knowing of it. `world.boulder` says how
// much of the rock it is, so that it can be taken away again. Moving water does not plane it down.

// Copies, for speed. See water.ts.
const WIDTH = NX;

/** Where the boulders are: the column and row in the middle of each, from the oldest to the newest. */
export interface Boulders {
  count: number;
  readonly x: Int32Array;
  readonly z: Int32Array;
}

export const createBoulders = ({ most }: BouldersContent): Boulders => ({
  count: 0,
  x: new Int32Array(most),
  z: new Int32Array(most),
});

export function clearBoulders(boulders: Boulders): void {
  boulders.count = 0;
  boulders.x.fill(0);
  boulders.z.fill(0);
}

/** Lays a boulder on the ground there, with a flat top. */
function layBoulder({ rock, boulder }: World, x: number, z: number, { wide, high }: BouldersContent): void {
  const half = (wide - 1) / 2;
  let ground = -Infinity;
  for (let row = z - half; row <= z + half; row++) {
    for (let i = row * WIDTH + x - half; i <= row * WIDTH + x + half; i++) {
      ground = Math.max(ground, rock[i]!);
    }
  }
  const top = Math.round(ground) + high;
  for (let row = z - half; row <= z + half; row++) {
    for (let i = row * WIDTH + x - half; i <= row * WIDTH + x + half; i++) {
      boulder[i] = top - rock[i]!;
      rock[i] = top;
    }
  }
}

/** Takes the boulder there away, and leaves the ground as it was. */
function liftBoulder({ rock, floor, boulder }: World, x: number, z: number, { wide }: BouldersContent): void {
  const half = (wide - 1) / 2;
  for (let row = z - half; row <= z + half; row++) {
    for (let i = row * WIDTH + x - half; i <= row * WIDTH + x + half; i++) {
      const ground = rock[i]! - boulder[i]!;
      // The difference of two 32-bit numbers can miss the sea bed by a hair.
      rock[i] = ground < floor[i]! + 0.001 ? floor[i]! : ground;
      boulder[i] = 0;
    }
  }
}

/** The columns where a boulder was turn it into sand, as rock that slides into the open sea does. */
function crumble(world: World, x: number, z: number, { boulders, cliff }: Content): void {
  const half = (boulders.wide - 1) / 2;
  const { clearMax, clearYield } = cliff.slide;
  for (let row = z - half; row <= z + half; row++) {
    for (let i = row * WIDTH + x - half; i <= row * WIDTH + x + half; i++) {
      load[0] = Math.min(clearMax, boulders.high * clearYield);
      addSand(world, i, world.ore, i);
    }
  }
}

/** Takes boulder `k` out of the list. The others keep their order. */
function forget(boulders: Boulders, k: number): void {
  const { x, z } = boulders;
  x.copyWithin(k, k + 1);
  z.copyWithin(k, k + 1);
  boulders.count--;
  x[boulders.count] = 0;
  z[boulders.count] = 0;
}

/** Whether a boulder can lie there: on low ground, with no cap over it and no other boulder. */
function hasRoom({ rock, capTop, boulder }: World, x: number, z: number, { wide, high }: BouldersContent): boolean {
  const half = (wide - 1) / 2;
  for (let row = z - half; row <= z + half; row++) {
    for (let i = row * WIDTH + x - half; i <= row * WIDTH + x + half; i++) {
      // Higher than this, its top would count as cliff.
      if (rock[i]! > CLIFF_TOP - high - 0.5 || capTop[i] !== 0 || boulder[i] !== 0) return false;
    }
  }
  return true;
}

/**
 * Leaves a boulder of a fall that landed at column `x`, row `z`. It comes to rest at the first place
 * toward the deep that has room for it. If there is none, the fall has broken it up.
 */
export function leaveBoulder(state: GameState, content: Content, x: number, z: number): void {
  const { world, boulders } = state;
  const { wide, most, search } = content.boulders;
  const half = (wide - 1) / 2;
  const column = Math.max(half, Math.min(WIDTH - 1 - half, x));
  const last = Math.max(DEEP + half, z - search);
  let row = z;
  while (row >= last && !hasRoom(world, column, row, content.boulders)) row--;
  if (row < last) return;
  if (boulders.count === most) {
    const oldX = boulders.x[0]!;
    const oldZ = boulders.z[0]!;
    liftBoulder(world, oldX, oldZ, content.boulders);
    crumble(world, oldX, oldZ, content);
    forget(boulders, 0);
  }
  layBoulder(world, column, row, content.boulders);
  boulders.x[boulders.count] = column;
  boulders.z[boulders.count] = row;
  boulders.count++;
}

/** Takes all boulders off the ground, so that the land can slide. `slideBoulders` puts them back. */
export function liftBoulders({ world, boulders }: GameState, content: BouldersContent): void {
  for (let k = 0; k < boulders.count; k++) {
    liftBoulder(world, boulders.x[k]!, boulders.z[k]!, content);
  }
}

/** Lays them one row nearer the deep. One that comes too near breaks up, as the cliff does there. */
export function slideBoulders({ world, boulders }: GameState, content: Content): void {
  const half = (content.boulders.wide - 1) / 2;
  for (let k = 0; k < boulders.count; ) {
    const x = boulders.x[k]!;
    const z = boulders.z[k]! - 1;
    if (z - half < content.cliff.slide.clearRows) {
      crumble(world, x, z, content);
      forget(boulders, k);
      continue;
    }
    boulders.z[k] = z;
    layBoulder(world, x, z, content.boulders);
    k++;
  }
}
