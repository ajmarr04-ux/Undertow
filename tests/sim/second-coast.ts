import { screen, seas } from '../../src/content';
import { NX, NZ, SEA, TICKS_PER_SECOND } from '../../src/sim/constants';
import type { Sim, Command } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';

// Players in the second sea, with the second moon and without.

export const harbour = seas[1]!;
export const { second: numbers } = harbour;
export const HOLD = { held: true, moveX: 0, moveZ: 0 };
/** Where the hand has the moon on the beat: in the deep, and at the cliff. */
export const [DEEP_ROW, CLIFF_ROW] = [11, 45];
export const PLACES = [['sandstone', 20], ['slate', 240], ['basalt', 480]] as const;
type Place = (typeof PLACES)[number][0] | 'coral-stone';

/** The second sea with what somebody has bought by then. */
export function bay(own = true, seed = 1, rows = 240, layer: Place = 'slate', resonance = 4): GameState {
  const state = createState(harbour, seed, rows);
  Object.assign(state.upgrades, screen.start.layers[layer], { 'second.moon': own ? 1 : 0 });
  state.resonance.level = resonance;
  return state;
}

export const toward = ({ moon }: GameState, x: number, z: number) => ({ held: true, moveX: x - moon.targetX, moveZ: z - moon.targetZ });

/** A hand in time with the water, which knows nothing of the second moon. */
export function beat(state: GameState, pace = 1): () => { held: boolean; moveX: number; moveZ: number } {
  let toCoast = false;
  let turnAt = 0;
  return () => {
    if (state.tick >= turnAt) {
      toCoast = !toCoast;
      turnAt = state.tick + (state.resonance.slosh * pace) / 2;
    }
    return toward(state, NX / 2, toCoast ? CLIFF_ROW : DEEP_ROW);
  };
}

/** A hand that looks out for her: two swings for each of her rounds, so that they meet in every other one. */
export const meet = (state: GameState) => () =>
  toward(state, NX / 2, (2 * state.second.turn + 0.4) % 1 < 0.5 ? CLIFF_ROW : DEEP_ROW);

export interface Played {
  hits: number;
  misses: number;
  springs: number;
  multiplier: number;
  sand: number;
  mostSteps: number;
}

export function play(sim: Sim, input: () => { held: boolean; moveX: number; moveZ: number }, seconds: number): Played {
  const { state } = sim;
  const played: Played = { hits: 0, misses: 0, springs: 0, multiplier: 0, sand: -state.sand, mostSteps: 0 };
  const ticks = seconds * TICKS_PER_SECOND;
  for (let t = 0; t < ticks; t++) {
    for (const { type } of sim.step(input(), [])) {
      if (type === 'hit') played.hits++;
      if (type === 'miss') played.misses++;
      if (type === 'spring') played.springs++;
    }
    played.multiplier += state.multiplier / ticks;
    played.mostSteps = Math.max(played.mostSteps, state.resonance.steps);
  }
  played.sand += state.sand;
  return played;
}

/** How high the water stands over the sea in front of the shore, where it is highest. */
export function highest({ world: { rock, bed, water } }: GameState): number {
  let most = 0;
  for (let x = 3; x < NX - 3; x += 3) {
    let z = 22;
    while (z < NZ - 1 && Math.max(rock[z * NX + x]!, bed[z * NX + x]!) < SEA - 1) z++;
    let mean = 0;
    for (let k = 1; k <= 6; k++) mean += (bed[(z - k) * NX + x]! + water[(z - k) * NX + x]! - SEA) / 6;
    most = Math.max(most, mean);
  }
  return most;
}

export const circle = (x: number, z: number, radius: number): Command => ({ type: 'orbit', x, z, radius });
export const mean = (values: readonly number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length;
