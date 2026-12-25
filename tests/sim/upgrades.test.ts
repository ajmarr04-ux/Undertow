import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { hashState } from '../../src/sim/hash';
import { Sim, type Command } from '../../src/sim/sim';
import { createState, buildWorld, type GameState } from '../../src/sim/state';
import { buy, costOf, CURRENCIES, levelOf, statOf } from '../../src/sim/upgrades';

const { upgrades } = content;
const STILL = { held: false, moveX: 0, moveZ: 0 };
const rowOf = (id: string) => upgrades.list.find((row) => row.id === id)!;
const command = (id: string): Command => ({ type: 'buy', id });
const fresh = (): GameState => createState(content, 1);

describe('buying', () => {
  it('takes the price, which grows with each level', () => {
    const state = fresh();
    state.sand = 1000;
    expect(buy(state, upgrades, 'moon.mass')).toBeGreaterThanOrEqual(0);
    expect(state.sand).toBe(940);
    buy(state, upgrades, 'moon.mass');
    expect(state.sand).toBe(940 - 60 * 1.7);
    expect(levelOf(state, 'moon.mass')).toBe(2);
  });

  it('never takes a currency below 0, at any level of any upgrade', () => {
    for (const { id, currency, cost, max } of upgrades.list) {
      const state = fresh();
      for (let level = 0; level < max; level++) {
        const price = costOf(cost, level);
        // Just too little: nothing changes.
        state[currency] = price * (1 - 1e-12);
        const before = hashState(state);
        expect(buy(state, upgrades, id)).toBe(-1);
        expect(hashState(state)).toBe(before);
        state[currency] = price;
        expect(buy(state, upgrades, id)).toBeGreaterThanOrEqual(0);
        expect(state[currency]).toBe(0);
      }
      // There is no level past the last.
      state[currency] = 1e300;
      expect(buy(state, upgrades, id)).toBe(-1);
      expect(state[currency]).toBe(1e300);
      expect(levelOf(state, id)).toBe(max);
    }
  });

  it('buys nothing with a purse that is not a number, or an ID that no row has', () => {
    const state = fresh();
    state.sand = NaN;
    expect(buy(state, upgrades, 'moon.mass')).toBe(-1);
    state.sand = 1e9;
    expect(buy(state, upgrades, 'moon.cheese')).toBe(-1);
    expect(state.sand).toBe(1e9);
  });

  it('is a command of the step, and says what was bought', () => {
    const state = fresh();
    const sim = new Sim(content, state);
    state.sand = 500;
    const bought = () => sim.step(STILL, [command('res.level'), command('moon.grip')]);
    expect(bought().filter((event) => event.type === 'bought')).toEqual([
      { type: 'bought', id: 'res.level', level: 1 },
      { type: 'bought', id: 'moon.grip', level: 1 },
    ]);
    // Resonance keeps its level where it always has.
    expect(state.resonance.level).toBe(1);
    expect(state.upgrades['res.level']).toBeUndefined();
    const left = state.sand;
    expect(left).toBeGreaterThanOrEqual(210);
    expect(bought().filter((event) => event.type === 'bought')).toEqual([
      { type: 'bought', id: 'moon.grip', level: 2 },
    ]);
  });

  it('never leaves a currency below 0 when everything is asked for at every step', () => {
    const state = fresh();
    const sim = new Sim(content, state);
    const everything = upgrades.list.map(({ id }) => command(id));
    for (const currency of CURRENCIES) state[currency] = 5000;
    for (let t = 0; t < 60; t++) {
      sim.step(STILL, everything);
      for (const currency of CURRENCIES) expect(state[currency]).toBeGreaterThanOrEqual(0);
    }
  });

  it('is forgotten on a new coast', () => {
    const state = fresh();
    state.sand = 1000;
    state.pearls = state.phases = 3;
    buy(state, upgrades, 'moon.mass');
    buildWorld(state, content, 1);
    expect([state.pearls, state.phases, levelOf(state, 'moon.mass')]).toEqual([0, 0, 0]);
  });
});

describe('a stat', () => {
  it('starts as the file says, adds for each level and multiplies for each level', () => {
    const state = fresh();
    expect(statOf(state, upgrades, 'moon.pull')).toBe(1);
    expect(statOf(state, upgrades, 'cliff.damage')).toBe(1);
    state.upgrades['moon.mass'] = 10;
    state.upgrades['cliff.salt'] = 3;
    state.resonance.level = 4;
    expect(statOf(state, upgrades, 'moon.pull')).toBeCloseTo(1.5, 12);
    expect(statOf(state, upgrades, 'cliff.damage')).toBeCloseTo(1.2 ** 3, 12);
    expect(statOf(state, upgrades, 'res.cap')).toBe(4);
  });

  it('adds first and then multiplies', () => {
    const state = fresh();
    state.upgrades['moon.mass'] = state.upgrades['cliff.salt'] = 2;
    const both = {
      stats: { one: 10 },
      systems: [],
      list: [
        { ...rowOf('cliff.salt'), effects: [{ stat: 'one', multiply: 2 }] },
        { ...rowOf('moon.mass'), effects: [{ stat: 'one', add: 5 }] },
      ],
    };
    expect(statOf(state, both, 'one')).toBe((10 + 2 * 5) * 2 ** 2);
  });

  it('that no file names is a mistake, not 0', () => {
    expect(() => statOf(fresh(), upgrades, 'moon.cheese')).toThrow('moon.cheese');
  });
});
