import { liftBoulders, slideBoulders } from './boulders';
import { slideBuildings } from './buildings';
import { slideHamlets } from './hamlets';
import { liftJetties } from './jetties';
import { liftPlaced, slidePlaced } from './placed';
import { liftReefs, slideReefs } from './reefs';
import { CLIFF_TOP, DEEP, N, NX, NZ, SEA, WATER_END, Z0 } from './constants';
import type { Content } from './content';
import { slideCrabs } from './crabs';
import { layerAtDepth, layRock, layWall } from './land';
import { mixSeed } from './noise';
import { addSand, load } from './sand';
import type { GameState, World } from './state';
import { wallRow } from './wall';
import { slideBall } from './ball';
import { slideStones } from './stones';
import { liftTrails, slideTrails } from './trails';
import { slideWood } from './wood';

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const FIRST = DEEP;
const CLIFF = CLIFF_TOP;
const LEVEL = SEA;

/** The first row at column `x` with cliff or a cap in it. */
export function faceRow({ rock, capTop }: World, x: number): number {
  let z = FIRST;
  let i = z * WIDTH + x;
  while (z < ROWS && rock[i]! <= CLIFF && capTop[i] === 0) {
    z++;
    i += WIDTH;
  }
  return z;
}

/** Average row of the cliff face over the whole coast. */
export function averageFace(world: World): number {
  let sum = 0;
  for (let x = 0; x < WIDTH; x++) sum += faceRow(world, x);
  return sum / WIDTH;
}

/** Whether enough of the coast has been carved back to the wall. */
export function reachedWall(state: GameState, content: Content): boolean {
  const front = wallRow(state);
  // The sea gets no farther than that.
  if (front > WATER_END) return false;
  let count = 0;
  for (let x = 0; x < WIDTH; x++) if (faceRow(state.world, x) >= front) count++;
  return count >= content.wall!.reached * WIDTH;
}

/** What slides with the bed. The boulders, the reefs and the posts on it are put back one by one. */
const CARRIED = [
  'floor', 'rock', 'sand', 'gold', 'capBottom', 'capTop', 'capSpeed', 'health', 'rockType', 'ore', 'ruin',
  'bed', 'water', 'flowX', 'flowZ', 'energy', 'foam', 'cloud',
] as const satisfies readonly (keyof World)[];

/** Moves everything behind row `first` one row toward the deep, with the bed and the water. */
export function carryRows(world: World, first: number): void {
  for (let n = 0; n < CARRIED.length; n++) world[CARRIED[n]!].copyWithin(first * WIDTH, (first + 1) * WIDTH);
}

/** Clears what lies in the last row, so that new land can be laid there. */
export function clearLastRow({ sand, gold, ruin, capBottom, capTop, capSpeed }: World): void {
  const from = (ROWS - 1) * WIDTH;
  sand.fill(0, from);
  gold.fill(0, from);
  ruin.fill(0, from);
  capBottom.fill(0, from);
  capTop.fill(0, from);
  capSpeed.fill(0, from);
}

/** Lets water that stands at `level` lie still over the ground of the last row. */
export function calmLastRow({ rock, bed, water, flowX, flowZ, energy, foam, cloud }: World, level: number): void {
  for (let i = (ROWS - 1) * WIDTH; i < N; i++) {
    bed[i] = rock[i]!;
    water[i] = Math.max(0, level - bed[i]!);
    flowX[i] = flowZ[i] = energy[i] = foam[i] = cloud[i] = 0;
  }
}

/** Lays the row of the wall, or of the sea behind it, that has come to the back of the land. */
function layWallRow(state: GameState, content: Content, mixed: number): void {
  const { world, crossing, offset } = state;
  const behind = ROWS - 1 - (crossing.wall - offset);
  for (let x = 0; x < WIDTH; x++) layWall(world, content, mixed, (ROWS - 1) * WIDTH + x, x, behind);
  calmLastRow(world, behind < content.wall!.rows ? -Infinity : LEVEL + content.wall!.higher);
}

/** Moves the land one row toward the deep, and brings in a new row of rock at the back. */
function slideRow(state: GameState, content: Content): void {
  const { world } = state;
  const { floor, rock, sand, gold, capBottom, capTop, capSpeed, health, rockType, ore, ruin } = world;
  const { clearRows, clearYield, clearMax } = content.cliff.slide;
  const mixed = mixSeed(state.seed);
  state.offset++;
  liftBoulders(state, content.boulders);
  liftPlaced(state, content.boulders);
  liftReefs(state, content.reef);
  liftJetties(state, content.hamlets);
  liftTrails(state);
  // The wall comes with its bed, and with the sea behind it.
  const front = wallRow(state);
  for (let z = FIRST; z < Math.min(ROWS - 1, front); z++) {
    for (let x = 0; x < WIDTH; x++) {
      const i = z * WIDTH + x;
      const j = i + WIDTH;
      // The sea bed itself stays where it is, and a ruin that lies on it comes along.
      const sunk = ruin[j]!;
      const ground = rock[j]! - sunk;
      rock[i] = (ground <= floor[j]! + (sunk > 0 ? 0.001 : 0) ? floor[i]! : ground) + sunk;
      ruin[i] = sunk;
      sand[i] = sand[j]!;
      gold[i] = gold[j]!;
      capBottom[i] = capBottom[j]!;
      capTop[i] = capTop[j]!;
      capSpeed[i] = capSpeed[j]!;
      health[i] = health[j]!;
      rockType[i] = rockType[j]!;
      ore[i] = ore[j]!;
      const above = rock[i]! - floor[i]!;
      if (z < clearRows && above > 0) {
        load[0] = Math.min(clearMax, above * clearYield);
        addSand(world, i, ore, i);
        rock[i] = floor[i]!;
        ruin[i] = 0;
        capBottom[i] = 0;
        capTop[i] = 0;
        capSpeed[i] = 0;
      }
    }
  }
  if (front < ROWS) carryRows(world, Math.max(FIRST, front));
  clearLastRow(world);
  if (front < ROWS) layWallRow(state, content, mixed);
  else for (let x = 0; x < WIDTH; x++) layRock(world, content, mixed, (ROWS - 1) * WIDTH + x, x, ROWS - 1 + state.offset);
  slideTrails(state);
  slideBoulders(state, content);
  slidePlaced(state, content.boulders);
  slideReefs(state, content.reef);
  slideCrabs(state);
  slideBuildings(state);
  slideWood(state);
  slideHamlets(state, content);
  slideStones(state, content);
  slideBall(state, content);
}

/**
 * Slides the land one row when the whole coast has been carved back far enough on average.
 * Returns whether the average face has just entered a new layer.
 */
export function stepCoast(state: GameState, content: Content): boolean {
  const { past, everyTicks } = content.cliff.slide;
  if (state.tick % everyTicks !== 0) return false;
  const behind = averageFace(state.world) - Z0;
  const layer = layerAtDepth(content.layers, state.offset + behind);
  // Once enough of the coast has reached the wall, it comes to where a coast rests, whatever is left in front of it.
  const comes = behind > past || (wallRow(state) > Z0 + past && reachedWall(state, content));
  if (comes) slideRow(state, content);
  if (layer <= state.layer) return false;
  state.layer = layer;
  return true;
}
