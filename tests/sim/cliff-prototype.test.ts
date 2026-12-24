import { expect, it } from 'vitest';
import { Sim } from '../../src/sim/sim';
import { createState, type World } from '../../src/sim/state';
import { asPrototype, prototypeCoast } from './prototype-coast';
import { randomInput } from './random-input';

// Whole steps: moon, water, undercutting, slabs, sand, beds and the sliding land.
it.each([
  { chain: 0, offset: 10, input: 1 },
  { chain: 6, offset: 90, input: 2 },
  { chain: 24, offset: 140, input: 3 },
])('is the prototype step by step: %o', ({ chain, offset, input: seed }) => {
  const sim = new Sim(asPrototype, createState(asPrototype, 0, offset));
  const { state } = sim;
  state.multiplier = 1 + chain / 4;
  const old = prototypeCoast(state);
  const input = randomInput(seed);
  let slabs = 0;
  for (let t = 0; t < 4000; t++) {
    const move = input(state.moon, t);
    for (const event of sim.step(move, [])) {
      if (event.type === 'slab' && event.columns > 8) slabs++;
    }
    old.step(move, chain);
    if (t % 50 !== 49) continue;
    for (const [name, was] of Object.entries(old.arrays)) {
      expect(state.world[name as keyof World], `${name}, step ${t}`).toEqual(was);
    }
    expect(state.rng).toEqual(old.rng);
    expect(state.offset).toBe(old.totals.off);
    expect(state.sand).toBe(old.totals.sand);
    expect(state.gold).toBe(old.totals.gold);
    expect(slabs).toBe(old.thumps());
  }
  console.log(`offset ${offset}: ${slabs} slabs, ${state.sand} sand, slid ${state.offset - offset}`);
  expect(slabs).toBeGreaterThan(3);
  expect(state.sand).toBeGreaterThan(10);
});
