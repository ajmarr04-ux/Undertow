import { describe, expect, it } from 'vitest';
import { content, seas } from '../../src/content';
import { FALLEN, NEVER } from '../../src/sim/hamlets';
import { foundIn, fullSets, leaveKeepsakes, createFinds } from '../../src/sim/keepsakes';
import { Sim, type SimEvent } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { seeOut } from './hamlet-coast';
import { goldFrom } from './keepsake-gold';

const HAMLETS = content.hamlets.rows.length;
const { size, total, bonus } = content.keepsakes;
const state = createState(content, 0);

/** The five hamlets of a coast fall one after another, and what each leaves. */
function fiveFall(seed: number, of = content, found: readonly number[] = []): number[][] {
  state.seed = seed;
  state.keepsakes.fill(0);
  for (const n of found) state.keepsakes[n] = 1;
  return Array.from({ length: HAMLETS }, (_, k) => {
    const finds = createFinds(of);
    leaveKeepsakes(state, of, k, HAMLETS - 1 - k, finds);
    return [...finds.keepsake.subarray(0, finds.count)];
  });
}

const numbers = (from: number): number[] => Array.from({ length: size }, (_, n) => from + n);
const sorted = (list: readonly number[]): number[] => [...list].sort((a, b) => a - b);

describe('what the towns leave', () => {
  it('is 36 things in three sets of 12, one for each sea', () => {
    expect([size, total, bonus]).toEqual([12, 36, 0.1]);
    expect(seas.map(({ keepsakes }) => keepsakes.first)).toEqual([0, 12, 24]);
  });

  it('is 2 to 4 of the set of the sea, none of them twice, and the five hamlets complete it, over 1,000 seeds', () => {
    const counts = new Set<number>();
    const orders = new Set<string>();
    for (let seed = 0; seed < 1000; seed++) {
      const sea = seed % 3;
      const falls = fiveFall(seed, seas[sea]!);
      const all = falls.flat();
      expect(new Set(all).size).toBe(all.length);
      expect(sorted(all)).toEqual(numbers(sea * size));
      let had = 0;
      for (const found of falls) {
        // Fewer than 2 only when fewer than that are missing.
        expect(found.length).toBeGreaterThanOrEqual(Math.min(2, size - had));
        expect(found.length).toBeLessThanOrEqual(4);
        had += found.length;
        counts.add(found.length);
      }
      orders.add(all.join());
    }
    expect([...counts].sort()).toEqual([0, 1, 2, 3, 4]);
    expect(orders.size).toBeGreaterThan(990);
  });

  it('goes on from what has been found, and is nothing once the set is full', () => {
    for (let seed = 0; seed < 100; seed++) {
      const had = [0, 3, 4, 7, 11, 13];
      const all = fiveFall(seed, content, had).flat();
      expect(sorted([...all, ...had])).toEqual([...numbers(0), 13]);
      expect(fiveFall(seed, content, numbers(0)).flat()).toEqual([]);
    }
  });

  it('is the same for the same seed, and differs between seeds', () => {
    expect(fiveFall(5)).toEqual(fiveFall(5));
    expect(fiveFall(5)).not.toEqual(fiveFall(6));
  });
});

describe('a hamlet that falls in the game', () => {
  const run = (seed: number): { coast: GameState; told: SimEvent[] } => {
    const coast = createState(content, seed);
    const sim = new Sim(content, coast);
    const told: SimEvent[] = [];
    for (let k = 0; k < HAMLETS; k++) {
      if (coast.hamlets.stage[k] === NEVER) continue;
      seeOut(sim, k, (events) => told.push(...events.filter(({ type }) => type === 'keepsake').map((e) => ({ ...e }))));
      expect(coast.hamlets.stage[k]).toBe(FALLEN);
    }
    return { coast, told };
  };

  it('says each one that is found, once, and all twelve of the sea are there after the fifth', () => {
    const { coast, told } = run(3);
    const found = told.map((event) => (event.type === 'keepsake' ? event.keepsake : -1));
    expect(sorted(found)).toEqual(numbers(0));
    expect(foundIn(coast.keepsakes, 0, size)).toBe(size);
    expect(fullSets(coast.keepsakes, size)).toBe(1);
    for (let k = 0; k < HAMLETS; k++) {
      expect(told.some((event) => event.type === 'keepsake' && event.hamlet === k)).toBe(true);
    }
  });
});

describe('a full set', () => {
  /** A coast with these found. */
  const with_ = (found: readonly number[]): GameState => {
    const coast = createState(content, 2);
    for (const n of found) coast.keepsakes[n] = 1;
    return coast;
  };

  it.each([[800, 0], [0, 30], [800, 30]])('adds a tenth to the gold of %d sand and %d wood, and only when full', (sand, wood) => {
    const none = goldFrom(with_([]), sand, wood);
    expect(none).toBeGreaterThan(1);
    expect(goldFrom(with_(numbers(0).slice(1)), sand, wood)).toBe(none);
    expect(goldFrom(with_(numbers(0)), sand, wood) / none).toBeCloseTo(1.1, 6);
    expect(goldFrom(with_([...numbers(0), 12, 35]), sand, wood) / none).toBeCloseTo(1.1, 6);
    expect(goldFrom(with_([...numbers(0), ...numbers(12)]), sand, wood) / none).toBeCloseTo(1.2, 6);
  });

  it('counts from the step after its last one is found, in a game that is running', () => {
    const coast = with_(numbers(0).slice(1));
    const none = goldFrom(coast, 500, 0);
    coast.keepsakes[0] = 1;
    const full = goldFrom(coast, 500, 0);
    expect(full / none).toBeCloseTo(1.1, 6);
    expect(goldFrom(coast, 500, 0) / none).toBeCloseTo(1.1, 6);
  });
});
