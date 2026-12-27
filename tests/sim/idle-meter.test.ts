import { describe, expect, it } from 'vitest';
import { content, idle } from '../../src/content';
import { createState } from '../../src/sim/state';
import { statOf } from '../../src/sim/upgrades';
import { awayEarnings, IdleMeter, NO_RATES, withHours, type Rates } from '../../src/sim/idle';

const { drift } = content.moon;
const ALONE = drift.work.after + 1;
const HELD = 0;
const HOUR = 3600;

/** So many seconds that each earn this much, with the moon untouched for `untouched`. */
function earn(meter: IdleMeter, seconds: number, sand: number, gold: number, untouched: number) {
  for (let t = 0; t < seconds * 60; t++) meter.add(sand / 60, gold / 60, untouched);
}
const meter = (saved?: Rates) => new IdleMeter(idle, drift, saved);

describe('the rates', () => {
  it('has no idle rate before a minute without touch, and then the average', () => {
    const m = meter();
    earn(m, 59, 6, 2, ALONE);
    expect(m.rates()).toEqual(NO_RATES);
    earn(m, 1, 6, 2, ALONE);
    expect(m.rates().idle!.sand).toBeCloseTo(6);
    expect(m.rates().idle!.gold).toBeCloseTo(2);
  });

  it('averages the last 5 minutes without touch, over any play in between', () => {
    const m = meter();
    earn(m, 600, 100, 0, ALONE);
    earn(m, 200, 3, 0, ALONE);
    earn(m, 120, 50, 0, HELD);
    earn(m, 100, 3, 0, ALONE);
    expect(m.rates().idle!.sand).toBeCloseTo(3, 0);
    expect(m.rates().idle!.sand).toBeLessThan(3.5);
  });

  it('counts neither way the seconds after the player lets go', () => {
    const m = meter();
    earn(m, 120, 9, 9, drift.after + 1);
    expect(m.rates()).toEqual(NO_RATES);
  });

  it('keeps the best minute of play as the best active rate', () => {
    const m = meter();
    earn(m, 59, 30, 3, HELD);
    expect(m.rates().best).toEqual({ sand: 0, gold: 0 });
    earn(m, 1, 30, 3, HELD);
    earn(m, 60, 10, 5, HELD);
    expect(m.rates().best.sand).toBeCloseTo(30);
    expect(m.rates().best.gold).toBeCloseTo(5);
  });

  it('goes on from the saved ones until it has measured its own', () => {
    const saved: Rates = { idle: { sand: 4, gold: 1 }, best: { sand: 40, gold: 2 } };
    const m = meter(saved);
    earn(m, 30, 9, 9, ALONE);
    expect(m.rates()).toEqual(saved);
    earn(m, 30, 9, 9, ALONE);
    expect(m.rates().idle!.sand).toBeCloseTo(9);
  });

  it('takes in nothing that is not an amount', () => {
    const m = meter();
    for (const bad of [NaN, -5, Infinity]) {
      for (let t = 0; t < 3600; t++) m.add(bad, bad, ALONE);
      for (let t = 0; t < 3600; t++) m.add(bad, bad, HELD);
    }
    expect(m.rates()).toEqual({ idle: { sand: 0, gold: 0 }, best: { sand: 0, gold: 0 } });
  });
});

describe('time away', () => {
  const rates: Rates = { idle: { sand: 4, gold: 0.5 }, best: { sand: 100, gold: 10 } };
  const nothing = { sand: 0, gold: 0 };

  it('pays half the idle rate', () => {
    expect(awayEarnings(rates, HOUR, idle)).toEqual({ sand: 7200, gold: 900 });
  });

  it('pays for 4 hours at most', () => {
    const most = awayEarnings(rates, 4 * HOUR, idle);
    expect(most).toEqual({ sand: 28800, gold: 3600 });
    for (const seconds of [5 * HOUR, 1e12, Infinity]) {
      expect(awayEarnings(rates, seconds, idle)).toEqual(most);
    }
  });

  it('pays for 2 hours more with each level of Night tide', () => {
    const state = createState(content, 0);
    for (let level = 0; level <= 4; level++) {
      state.upgrades['memory.sleep'] = level;
      const paid = withHours(idle, statOf(state, content.upgrades, 'memory.hours'));
      const most = 4 + 2 * level;
      expect(awayEarnings(rates, 24 * HOUR, paid).sand).toBeCloseTo(4 * most * HOUR * 0.5, 6);
      expect(awayEarnings(rates, 3 * HOUR, paid)).toEqual(awayEarnings(rates, 3 * HOUR, idle));
    }
  });

  it('uses 8% of the best active rate when there is no idle rate', () => {
    const found = awayEarnings({ ...rates, idle: null }, HOUR, idle);
    expect(found.sand).toBeCloseTo(0.08 * 100 * HOUR * 0.5);
    expect(found.gold).toBeCloseTo(0.08 * 10 * HOUR * 0.5);
    expect(awayEarnings(NO_RATES, HOUR, idle)).toEqual(nothing);
  });

  it('pays nothing for a few seconds, a time that went back or none at all', () => {
    for (const seconds of [0, 1, idle.leastSeconds - 1, -1, -1e9, NaN, -Infinity]) {
      expect(awayEarnings(rates, seconds, idle), String(seconds)).toEqual(nothing);
    }
    expect(awayEarnings(rates, idle.leastSeconds, idle).sand).toBeGreaterThan(0);
  });
});
