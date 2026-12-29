import { DEEP, DT, LOOSE_END, NX, TICKS_PER_SECOND } from './constants';
import type { Content } from './content';
import { GOES, PUSHES, WANDERS, type Loosened } from './crabs';
import { isFloor } from './crab-paths';
import type { GameState } from './state';

// Trails. A crab that walks wears the sea floor a little. Water runs faster over worn floor, sand on it moves more
// easily, stones roll on it with less friction, and crabs rather walk there. So a way that many go becomes a channel.
// Left alone it heals. The floor itself, which nothing can erode, stays as it is: only the rock on it is lower.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const FIRST = DEEP;
const END = LOOSE_END;
const FIRST_CELL = FIRST * WIDTH;
const END_CELL = END * WIDTH;

/** Lowers the bare floor of column `i` to its trail. What lies there is left alone. */
function lay({ world, abrasives }: GameState, i: number): void {
  const { rock, floor, boulder, coral, ruin, post } = world;
  if (rock[i]! > floor[i]! || boulder[i] !== 0 || coral[i] !== 0 || ruin[i] !== 0 || post[i] !== 0) return;
  rock[i] = floor[i]! - abrasives.trail[i]!;
}

/** Fills all trails up, before the land slides. */
export function liftTrails({ world: { rock, floor }, abrasives }: GameState): void {
  const { trail } = abrasives;
  for (let i = FIRST_CELL; i < END_CELL; i++) if (trail[i]! > 0 && rock[i]! < floor[i]!) rock[i] = floor[i]!;
}

/** Takes the trails along when the land has slid one row toward the deep, and lays them again. */
export function slideTrails(state: GameState): void {
  const { trail } = state.abrasives;
  trail.copyWithin(FIRST_CELL, FIRST_CELL + WIDTH, END_CELL);
  trail.fill(0, END_CELL - WIDTH, END_CELL);
  for (let i = FIRST_CELL; i < END_CELL; i++) if (trail[i]! > 0) lay(state, i);
}

/** Leaves no trail, as when a new coast comes in. */
export function clearTrails(state: GameState): void {
  liftTrails(state);
  state.abrasives.trail.fill(0);
}

/** Wears the floor under crabs that walk, heals the rest, and lets water and sand feel it. */
export function stepTrails(state: GameState, content: Content, loosened: Loosened): void {
  const { world, crabs, tick } = state;
  const { trail } = state.abrasives;
  const { deepest, wear, half, seconds, everyTicks, least, smooth, loosens } = content.abrasives.trails;
  const { flowX, flowZ } = world;
  const { ease } = loosened;
  const worn = wear * DT;
  for (let k = 0; k < crabs.count; k++) {
    const doing = crabs.doing[k]!;
    if (doing !== GOES && doing !== PUSHES && doing !== WANDERS) continue;
    const column = Math.floor(crabs.x[k]!);
    const row = Math.floor(crabs.z[k]!);
    for (let c = Math.max(0, column - half); c <= column + half && c < WIDTH; c++) {
      const i = row * WIDTH + c;
      if (!isFloor(world, i)) continue;
      // The deeper it is the slower it wears.
      trail[i]! += worn * (1 - trail[i]! / deepest);
      lay(state, i);
    }
  }
  if (tick % everyTicks === 0) {
    const keeps = 1 - everyTicks / (seconds * TICKS_PER_SECOND);
    for (let i = FIRST_CELL; i < END_CELL; i++) {
      if (trail[i] === 0) continue;
      const left = trail[i]! * keeps;
      trail[i] = left < least ? 0 : left;
      lay(state, i);
    }
  }
  // Less friction than elsewhere: it gives back a part of what the bed takes from the water.
  const { maxSpeed, friction: { base } } = content.water;
  const gives = (smooth * base * DT) / deepest;
  const looser = loosens / deepest;
  for (let i = FIRST_CELL; i < END_CELL; i++) {
    const t = trail[i]!;
    if (t === 0) continue;
    const quicker = 1 + gives * t;
    flowX[i] = Math.max(-maxSpeed, Math.min(maxSpeed, flowX[i]! * quicker));
    flowZ[i] = Math.max(-maxSpeed, Math.min(maxSpeed, flowZ[i]! * quicker));
    ease[i]! *= 1 + looser * t;
    loosened.any = true;
  }
}
