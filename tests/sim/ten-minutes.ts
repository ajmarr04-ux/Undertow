import { expect } from 'vitest';
import { content } from '../../src/content';
import { SEA } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { Sim } from '../../src/sim/sim';
import { createState } from '../../src/sim/state';
import { randomInput } from './random-input';

/** The game's numbers, with another moon. */
export const withPull = (height: number, radius = content.moon.pull.radius): Content => ({
  ...content,
  moon: { ...content.moon, pull: { ...content.moon.pull, height, radius } },
});

/**
 * The strongest pull in the game: `moon.mass` at level 20 is +5% of the base for each level, and
 * Resonance 6 caps the streak at 24 steps, a multiplier of ×7, which adds 10% for each ×1 over ×1.
 */
export const STRONGEST = content.moon.pull.height * (1 + 20 * 0.05) * (1 + (7 - 1) * 0.1);
/** `moon.reach` at level 6. */
export const WIDEST = content.moon.pull.radius + 6;

function total(array: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < array.length; i++) sum += array[i]!;
  return sum;
}

/** The water that would lie still in the bay as it is now. At the start, all there is. */
function stillWater(bed: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < bed.length; i++) sum += Math.max(0, SEA - bed[i]!);
  return sum;
}

/** Fails if any number in the state is NaN, infinite or faster than the limit. */
function checkNumbers({ state }: Sim, tick: number): void {
  for (const [name, array] of Object.entries(state.world) as [string, Float32Array][]) {
    // A sum of 32-bit numbers cannot overflow, so it is finite only if they all are.
    if (!Number.isFinite(total(array))) throw new Error(`${name} is not finite at step ${tick}`);
  }
  for (const [name, value] of Object.entries({ ...state.moon, sand: state.sand, gold: state.gold })) {
    if (!Number.isFinite(value)) throw new Error(`${name} is not finite at step ${tick}`);
  }
  for (const speeds of [state.world.flowX, state.world.flowZ]) {
    for (let i = 0; i < speeds.length; i++) {
      if (Math.abs(speeds[i]!) > content.water.maxSpeed) throw new Error(`too fast, step ${tick}`);
    }
  }
}

/**
 * Plays random input on the whole bay and checks every number each second. Returns the least and
 * the most water there was after any step, as a share of still water in the same bay, and the rows the
 * land slid.
 */
export function playRandomly(numbers: Content, minutes: number, seed: number) {
  const sim = new Sim(numbers, createState(numbers, seed));
  const { water, bed } = sim.state.world;
  const input = randomInput(seed);
  const ticks = minutes * 60 * 60;
  let least = 1;
  let most = 1;
  for (let t = 1; t <= ticks; t++) {
    sim.step(input(sim.state.moon, t), []);
    const share = total(water) / stillWater(bed);
    if (!Number.isFinite(share)) throw new Error(`water is not finite at step ${t}`);
    least = Math.min(least, share);
    most = Math.max(most, share);
    if (t % 60 === 0) checkNumbers(sim, t);
  }
  expect(sim.state.tick).toBe(ticks);
  return { least, most, slid: sim.state.offset };
}

export function expectVolumeHeld(name: string, { least, most }: { least: number; most: number }) {
  const percent = (share: number) => `${((share - 1) * 100).toFixed(2)}%`;
  console.log(`water volume, ${name}: ${percent(least)} to +${percent(most)}`);
  expect(least).toBeGreaterThan(0.97);
  expect(most).toBeLessThan(1.03);
}
