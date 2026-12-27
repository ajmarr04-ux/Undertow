import { liftBoulders, slideBoulders } from './boulders';
import { slideBuildings } from './buildings';
import { slideHamlets } from './hamlets';
import { liftJetties } from './jetties';
import { liftPlaced, slidePlaced } from './placed';
import { liftReefs, slideReefs } from './reefs';
import { CLIFF_TOP, DEEP, NX, NZ, Z0 } from './constants';
import type { Content } from './content';
import { slideCrabs } from './crabs';
import { layerAtDepth, layRock } from './land';
import { mixSeed } from './noise';
import { addSand, load } from './sand';
import type { GameState, World } from './state';
import { slideWood } from './wood';

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const FIRST = DEEP;
const CLIFF = CLIFF_TOP;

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
  for (let z = FIRST; z < ROWS - 1; z++) {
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
  for (let x = 0; x < WIDTH; x++) {
    const i = (ROWS - 1) * WIDTH + x;
    sand[i] = 0;
    gold[i] = 0;
    ruin[i] = 0;
    capBottom[i] = 0;
    capTop[i] = 0;
    capSpeed[i] = 0;
    layRock(world, content, mixed, i, x, ROWS - 1 + state.offset);
  }
  slideBoulders(state, content);
  slidePlaced(state, content.boulders);
  slideReefs(state, content.reef);
  slideCrabs(state);
  slideBuildings(state);
  slideWood(state);
  slideHamlets(state, content);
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
  if (behind > past) slideRow(state, content);
  if (layer <= state.layer) return false;
  state.layer = layer;
  return true;
}
