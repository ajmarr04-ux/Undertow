import { content } from '../../src/content';
import { hashState } from '../../src/sim/hash';
import { Sim, type Command } from '../../src/sim/sim';
import { createState } from '../../src/sim/state';
import { randomInput } from './random-input';

/** Games that use every part of a step: `rows` is how far the coast has been carved, and `steps` how long they last. */
export const GAMES = [
  { seed: 3, rows: 0, resonance: 0, steps: 1200, levels: {} },
  { seed: 1, rows: 220, resonance: 4, steps: 2400, levels: { 'moon.mass': 8, 'cliff.salt': 8, 'crab.count': 12 } },
  { seed: 2, rows: 420, resonance: 3, steps: 1800, levels: { 'moon.mass': 6, 'cliff.salt': 6, 'crab.count': 8, 'boulder.hold': 1 } },
  { seed: 5, rows: 701, resonance: 5, steps: 1500, levels: { 'moon.mass': 5, 'cliff.salt': 8, 'crab.count': 24 } },
] as const;

/** The state after one of them, as one number. */
export function playGame({ seed, rows, resonance, steps, levels }: (typeof GAMES)[number]): number {
  const state = createState(content, seed, rows);
  state.resonance.level = resonance;
  Object.assign(state.upgrades, levels);
  state.placed.hand = 1;
  const sim = new Sim(content, state);
  const input = randomInput(seed);
  const place: Command[] = [{ type: 'place', x: 120, z: 34 }];
  for (let t = 1; t <= steps; t++) sim.step(input(state.moon, t), t === 60 ? place : []);
  return hashState(state);
}
