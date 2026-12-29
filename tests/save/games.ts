import { content, screen, seas } from '../../src/content';
import { ROWS_PER_METRE } from '../../src/sim/constants';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import type { SaveContext } from '../../src/save/format';
import type { Slots } from '../../src/save/store';
import { randomInput } from '../sim/random-input';

export const context: SaveContext = { seas, limits: screen.saving, firstSeed: screen.start.seed };

/** A coast that has been played on for a while, with Resonance, from a seed. */
export function playedGame(seed: number, steps: number, metres = 0, health = 1): GameState {
  const state = createState(content, seed, metres * ROWS_PER_METRE);
  state.resonance.level = 3;
  if (health < 1) state.world.health.forEach((h, i) => (state.world.health[i] = h * health));
  play(state, seed + 1, steps);
  return state;
}

export function play(state: GameState, seed: number, steps: number, sea = content): void {
  const sim = new Sim(sea, state);
  const input = randomInput(seed);
  for (let t = 0; t < steps; t++) sim.step(input(state.moon, state.tick), []);
}

/** Storage in memory. `full` makes writing the keys it names fail, as a full quota does. */
export class Memory implements Slots {
  readonly kept = new Map<string, string>();
  full: (key: string) => boolean = () => false;
  getItem(key: string): string | null {
    return this.kept.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.full(key)) throw new Error('QuotaExceededError');
    this.kept.set(key, value);
  }
  removeItem(key: string): void {
    this.kept.delete(key);
  }
}
