import { expect, it } from 'vitest';
import type { Moon, MoonInput } from '../../src/sim/moon';
import { Sim } from '../../src/sim/sim';
import { createState, type World } from '../../src/sim/state';
import { asPrototype, prototypeCoast } from './prototype-coast';
import { randomInput } from './random-input';
import { expectSame } from './same-array';

/** On the beat, but for a rest that lets the streak fade. */
const swing = (moon: Moon, tick: number): MoonInput => ({
  held: true,
  moveX: 0,
  moveZ: tick % 2000 > 1600 ? 0 : (Math.floor(tick / 70) % 2 ? 11 : 45) - moon.targetZ,
});

// Whole steps: moon, water, resonance, undercutting, slabs, sand, beds and the sliding land.
it.each([
  { chain: 0, offset: 10, input: 1 },
  { chain: 6, offset: 90, input: 2 },
  { chain: 24, offset: 140, input: 3 },
  // Here the streak is what the water makes it. In the others it is held, to be sure of long ones.
  { chain: null, offset: 10, input: 4 },
])('is the prototype step by step: %o', ({ chain, offset, input: seed }) => {
  const sim = new Sim(asPrototype, createState(asPrototype, 0, offset));
  const { state } = sim;
  const { resonance } = state;
  resonance.level = chain === null ? 2 : Math.ceil(chain / 4);
  const old = prototypeCoast(state);
  const input = chain === null ? swing : randomInput(seed);
  let slabs = 0;
  let longest = 0;
  for (let t = 0; t < 4000; t++) {
    const move = input(state.moon, t);
    if (chain !== null) {
      resonance.steps = chain;
      state.multiplier = 1 + chain / 4;
    }
    for (const event of sim.step(move, [])) {
      if (event.type === 'slab' && event.columns > 8) slabs++;
    }
    old.step(move, chain);
    longest = Math.max(longest, resonance.steps);
    if (t % 50 !== 49) continue;
    for (const [name, was] of Object.entries(old.arrays)) {
      expectSame(state.world[name as keyof World], was, `${name}, step ${t}`);
    }
    expect(state.rng).toEqual(old.rng);
    expect(resonance).toEqual({ level: resonance.level, ...old.beat() });
    expect(state.offset).toBe(old.totals.off);
    expect(state.sand).toBe(old.totals.sand);
    expect(state.gold).toBe(old.totals.gold);
    expect(slabs).toBe(old.thumps());
  }
  console.log(`offset ${offset}: ${slabs} slabs, ${state.sand} sand, slid ${state.offset - offset}`);
  expect(slabs).toBeGreaterThan(3);
  expect(longest).toBeGreaterThanOrEqual(chain ?? 8);
  expect(state.sand).toBeGreaterThan(10);
});
