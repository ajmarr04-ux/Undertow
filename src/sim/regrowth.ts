import { CLIFF_TOP, DT, NX, NZ, WATER_END, Z0 } from './constants';
import { averageFace } from './coast';
import type { Content, RegrowContent } from './content';
import { isLivedOn } from './hamlets';
import { kelpAt } from './kelp';
import { groundAt } from './land';
import { mixSeed } from './noise';
import { reefHalfX, reefHalfZ } from './reefs';
import type { GameState, World } from './state';
import { STANDS, wallRow } from './wall';

// Rock that grows back where the sea leaves it alone. Only the water decides where that is: a place is calm when no wave
// has run over it lately. A swell is not enough to stop it, and a swing of the moon is.
//
// What grows is rock like all other: it fills the bed, the water has to go around it, waves plane it while it is low,
// and it takes what lies there for rock. So it grows only where nothing lies and nobody lives. It grows out of whole rock
// behind it, where such rock was before: under what still hangs there, until it carries that again, and in the open no
// farther than the coast is on average. So a place that has been cleared up to other rock or to the wall stays clear, and
// the coast comes back by no more than what it had been undercut.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const CLIFF = CLIFF_TOP;
const FRONT = Z0;
const END = Math.min(WATER_END, NZ - 1);

/** Whether the water before column `i`, and over it, has been slow for a while. */
function isCalm({ water, energy, foam }: World, { calm, rows }: RegrowContent, i: number): boolean {
  for (let n = 0, j = i; n <= rows; n++, j -= WIDTH) {
    if (water[j]! > 0 && (energy[j]! > calm || foam[j]! > 0)) return false;
  }
  return true;
}

/** Whether nothing lies on the bed in column `x`, row `z`, or floats over it. */
function isFree(state: GameState, { reef }: Content, x: number, z: number): boolean {
  const { world, abrasives, reefs, wood } = state;
  const i = z * WIDTH + x;
  if (world.boulder[i] !== 0 || world.coral[i] !== 0 || world.ruin[i] !== 0 || world.post[i] !== 0) return false;
  if (abrasives.raised[i] !== 0 || kelpAt(state, x, z) >= 0) return false;
  // A seed will grow as wide as its reef.
  const halfX = reefHalfX(reef);
  const halfZ = reefHalfZ(reef);
  for (let k = 0; k < reefs.count; k++) {
    if (Math.abs(reefs.x[k]! - x) <= halfX && Math.abs(reefs.z[k]! - z) <= halfZ) return false;
  }
  const { stones } = abrasives;
  for (let k = 0; k < stones.count; k++) {
    if (Math.floor(stones.x[k]!) === x && Math.floor(stones.z[k]!) === z) return false;
  }
  for (let k = 0; k < wood.count; k++) {
    if (Math.floor(wood.x[k]!) === x && Math.floor(wood.z[k]!) === z) return false;
  }
  return true;
}

/** The health of a column that has grown up to `top` and will be `full` high. Above the cliff line it always has some. */
const shareOf = (top: number, full: number): number => Math.min(1, (top - CLIFF) / Math.max(1, full - CLIFF));

/** Lets rock that is alive heal and grow. Without any there is nothing to do. */
export function stepRegrowth(state: GameState, content: Content): void {
  const { list } = content.layers;
  if (state.crossing.stage !== STANDS) return;
  for (let k = 0; k < list.length; k++) {
    const { regrow } = list[k]!;
    if (regrow !== undefined && state.tick % regrow.everyTicks === 0) regrowLayer(state, content, regrow, k);
  }
}

function regrowLayer(state: GameState, content: Content, regrow: RegrowContent, layer: number): void {
  const { world, seed, offset, buildings } = state;
  const { rock, rockType, sand, health, ore, capBottom, capTop, capSpeed } = world;
  const seconds = regrow.everyTicks * DT;
  const heals = regrow.heals * seconds;
  const rise = regrow.rise * seconds;
  const mixed = mixSeed(seed);
  const end = Math.min(END, wallRow(state));
  const first = Math.max(FRONT, Math.ceil(averageFace(world)));
  for (let z = FRONT; z < end; z++) {
    for (let x = 0; x < WIDTH; x++) {
      const i = z * WIDTH + x;
      if (rockType[i] !== layer) continue;
      const hangs = capTop[i] !== 0;
      const top = rock[i]!;
      if (!hangs && top > CLIFF) {
        if (health[i] === 1 || !isCalm(world, regrow, i)) continue;
        // One that grows is as whole as it is high, and then heals like the others.
        const full = buildings.over[i] === 0 ? groundAt(content.land, mixed, x, z + offset) : top;
        if (top < full) {
          rock[i] = Math.min(full, top + rise);
          health[i] = Math.max(health[i]!, shareOf(rock[i]!, full));
        } else health[i] = Math.min(1, health[i]! + heals);
        continue;
      }
      // It closes its undercuts wherever they are, and grows out no farther than the coast is. The wall is not alive.
      if (hangs ? capSpeed[i] !== 0 : z < first) continue;
      const behind = i + WIDTH;
      if (z + 1 >= end || rock[behind]! <= CLIFF || capTop[behind] !== 0) continue;
      if (rockType[behind] !== layer || health[behind]! < regrow.sound || sand[i]! > regrow.sand) continue;
      if (!isCalm(world, regrow, i) || !isFree(state, content, x, z)) continue;
      if (isLivedOn(state, content, content.abrasives.hit.clear, x, z)) continue;
      rock[i] = top + rise;
      if (hangs) {
        if (rock[i]! < capBottom[i]!) continue;
        // It has come up to what hangs there, and carries it again.
        rock[i] = capTop[i]!;
        capTop[i] = capBottom[i] = 0;
        health[i] = regrow.sound;
        continue;
      }
      // No gold grows.
      ore[i] = 0;
      if (rock[i]! > CLIFF) health[i] = shareOf(rock[i]!, groundAt(content.land, mixed, x, z + offset));
    }
  }
}
