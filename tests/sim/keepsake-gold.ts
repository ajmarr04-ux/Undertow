import { content } from '../../src/content';
import { NX } from '../../src/sim/constants';
import { Sim } from '../../src/sim/sim';
import type { GameState } from '../../src/sim/state';
import { leavePiece } from '../../src/sim/wood';

const HOLD = { held: true, moveX: 0, moveZ: 0 };

/** What one step pays for this much golden sand and this much golden wood, put into the deep where both are paid. */
export function goldFrom(state: GameState, sand: number, wood: number): number {
  const sim = new Sim(content, state);
  const before = state.gold;
  for (let x = 0; x < NX; x++) {
    state.world.sand[x] = sand / NX;
    state.world.gold[x] = 0.5;
  }
  if (wood > 0) leavePiece(state, content.buildings, 'plank', wood, 0, NX / 2, 2, 0.5);
  sim.step(HOLD, []);
  return state.gold - before;
}
