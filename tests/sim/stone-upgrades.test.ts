import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { faceRow } from '../../src/sim/coast';
import { DEEP, FLOOR_TOP, NX, NZ, SEA, Z0 } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { mixSeed } from '../../src/sim/noise';
import { bedHeight } from '../../src/sim/land';
import { load } from '../../src/sim/sand';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { stepAbrasives } from '../../src/sim/stone-steps';
import { leaveStone, TO_DEEP, WORN } from '../../src/sim/stones';
import { createTuning } from '../../src/sim/tuning';
import { playOnBeat, stayer } from './players';
import { put } from './stony-coast';

// What the five upgrades of spec 6.9 change in a sim that runs.

const FLINT_CHALK = 220;
const HOLD = { held: true, moveX: 0, moveZ: 0 };
const most = (id: string): number => content.upgrades.list.find((row) => row.id === id)!.max;
type Levels = Readonly<Record<string, number>>;

/** The numbers of the game as those levels make them. */
function having(levels: Levels, base: Content = content): Content {
  const state = createState(base, 1);
  Object.assign(state.upgrades, levels);
  const tuning = createTuning(base);
  tuning.follow(state);
  return tuning.numbers;
}

/** The same with no stones but those of a test. */
const bareOf = (from: Content): Content => ({
  ...from, abrasives: { ...from.abrasives, rocks: {}, drift: { ...from.abrasives.drift, seconds: { min: 1e6, span: 0 } } },
});

/** Water that runs along the bed everywhere at one speed. */
function run({ world }: GameState, alongX: number, alongZ: number): void {
  for (let i = 0; i < world.water.length; i++) {
    if (world.water[i]! < 1) continue;
    world.flowX[i] = alongX;
    world.flowZ[i] = alongZ;
  }
}

describe('Coarse breaks', () => {
  /** What the same rock leaves when all of it comes down in slabs: stones, and sand. */
  const broken = (level: number): { stones: number; inStones: number; sand: number } => {
    const from = having({ 'stone.coarse': level });
    const state = createState(from, 1, FLINT_CHALK);
    let sand = 0;
    for (let i = Z0 * NX; i < NZ * NX; i++) {
      load[0] = 20;
      leaveStone(state, from, i, 100);
      sand += load[0]!;
    }
    return { stones: state.abrasives.made, inStones: state.abrasives.taken, sand };
  };

  it('leaves more stones, and less sand by as much', () => {
    const [none, all] = [broken(0), broken(most('stone.coarse'))];
    console.log(`${none.stones} stones and ${none.sand.toFixed(0)} sand, ${all.stones} and ${all.sand.toFixed(0)} with all levels`);
    expect(all.stones).toBeGreaterThan(none.stones * 1.8);
    expect(all.sand).toBeLessThan(none.sand);
    expect((all.sand + all.inStones) / (none.sand + none.inStones)).toBeCloseTo(1, 5);
  });

  it('does so in a game too', () => {
    /** Stones for each row that 20 s on the beat carve out of flint chalk. */
    const made = (level: number): number => [1, 2].reduce((sum, seed) => {
      const state = createState(content, seed, FLINT_CHALK);
      Object.assign(state.upgrades, { 'stone.coarse': level, 'cliff.salt': 4 });
      const { advance } = playOnBeat(content, seed, 4, 20, stayer, false, state);
      return sum + state.abrasives.made / (advance - FLINT_CHALK);
    }, 0);
    const [none, all] = [made(0), made(most('stone.coarse'))];
    console.log(`${none.toFixed(1)} stones a row, ${all.toFixed(1)} with all levels`);
    expect(all).toBeGreaterThan(none * 1.4);
  });
});

describe('Tough stones', () => {
  /** Steps until the last of 20 flints that roll to and fro has worn to sand. */
  const lasts = (level: number): number => {
    const base = bareOf(having({ 'stone.tough': level }));
    // They only roll, and never lie still.
    const from = { ...base, abrasives: { ...base.abrasives, grind: base.abrasives.grind * (0.02 / content.abrasives.grind), lift: { rate: 0, reach: 1 } } };
    const state = createState(from, 1, FLINT_CHALK);
    for (let k = 0; k < 20; k++) put(state, from, 60 + 4 * k, 24.5, { size: 1 });
    const { stones, news } = state.abrasives;
    let worn = 0;
    let t = 0;
    for (; stones.count > 0 && t < 60 * 900; t++) {
      state.tick++;
      run(state, Math.floor(t / 90) % 2 === 0 ? 36 : -36, 0);
      stepAbrasives(state, from);
      for (let n = 0; n < news.ended; n++) if (news.why[n] === WORN) worn++;
    }
    expect(worn).toBe(20);
    return t;
  };

  it('wears stones down more slowly', () => {
    const [none, one, all] = [lasts(0), lasts(1), lasts(most('stone.tough'))];
    console.log(`20 flints last ${(none / 60).toFixed(0)} s, ${(one / 60).toFixed(0)} s with one level, ${(all / 60).toFixed(0)} s with all`);
    expect(one).toBeGreaterThan(none * 1.05);
    expect(all).toBeGreaterThan(none * 1.7);
  });
});

describe('Sharp edges', () => {
  /** The health that the cliff loses to one stone that flies at it, and how sharp it is after that. */
  const hit = (level: number): { struck: number; sharp: number } => {
    const from = bareOf(having({ 'stone.sharp': level }));
    const state = createState(from, 1, FLINT_CHALK);
    new Sim(content, state).step(HOLD, []);
    state.world.flowX.fill(0);
    state.world.flowZ.fill(0);
    const k = put(state, from, NX / 2 + 0.5, faceRow(state.world, NX / 2) - 0.05, { size: 1.5, alongZ: 14, y: 20 });
    for (let t = 0; t < 4; t++) stepAbrasives(state, from);
    return { struck: state.abrasives.struck, sharp: state.abrasives.stones.sharp[k]! };
  };
  /** How far the same water rolls stones. */
  const rolls = (level: number): number => {
    const from = bareOf(having({ 'stone.sharp': level }));
    const state = createState(from, 1, FLINT_CHALK);
    for (let k = 0; k < 20; k++) put(state, from, 60.5 + 4 * k, 24.5, { size: 1.5 });
    const { stones } = state.abrasives;
    const start = stones.x.slice(0, 20);
    for (let t = 0; t < 90; t++) {
      state.tick++;
      run(state, 24, 0);
      stepAbrasives(state, from);
    }
    return stones.x.slice(0, 20).reduce((sum, x, k) => sum + Math.abs(x - start[k]!), 0) / 20;
  };

  it('bites more and stays sharp longer', () => {
    const [none, one, all] = [hit(0), hit(1), hit(most('stone.sharp'))];
    console.log(`a hit takes ${none.struck.toFixed(3)}, ${one.struck.toFixed(3)} with one level, ${all.struck.toFixed(3)} with all; sharp ${none.sharp.toFixed(3)} and ${all.sharp.toFixed(3)} after it`);
    expect(none.struck).toBeGreaterThan(0);
    expect(one.struck).toBeGreaterThan(none.struck);
    expect(all.struck).toBeGreaterThan(none.struck * 1.3);
    expect(1 - all.sharp).toBeLessThan((1 - none.sharp) * 0.6);
  });

  it('rolls less far in the same water', () => {
    const [none, all] = [rolls(0), rolls(most('stone.sharp'))];
    console.log(`rolled ${none.toFixed(1)} columns in 1.5 s, ${all.toFixed(1)} with all levels`);
    expect(none).toBeGreaterThan(2);
    expect(all).toBeLessThan(none * 0.85);
  });
});

describe('Pitted stones', () => {
  const kind = content.abrasives.kinds[0]!;
  /** How fast 20 flints go and how far they have come after `steps` in water that begins to run all at once. */
  const carried = (level: number, alongZ: number, steps: number): { speed: number; way: number } => {
    const from = bareOf(having({ 'stone.pitted': level }));
    const state = createState(from, 1, FLINT_CHALK);
    for (let k = 0; k < 20; k++) put(state, from, 60.5 + 4 * k, 28.5, { size: 2 });
    const { stones } = state.abrasives;
    run(state, 0, 0);
    stepAbrasives(state, from);
    for (let t = 0; t < steps; t++) {
      state.tick++;
      run(state, 0, alongZ);
      stepAbrasives(state, from);
    }
    const mean = (list: readonly number[]): number => list.reduce((sum, one) => sum + one, 0) / list.length;
    return {
      speed: Math.abs(mean([...stones.alongZ.subarray(0, 20)])), way: Math.abs(mean([...stones.z.subarray(0, 20)]) - 28.5),
    };
  };

  it('are gripped harder by the water with each level, whatever kind they are', () => {
    const drags = [0, 1, most('stone.pitted')].map((level) => having({ 'stone.pitted': level }).abrasives.kinds.map(({ drag }) => drag));
    expect(drags[0]).toEqual(content.abrasives.kinds.map(({ drag }) => drag));
    drags[0]!.forEach((drag, k) => {
      expect(drags[1]![k]!).toBeGreaterThan(drag);
      expect(drags[2]![k]!).toBeGreaterThan(drag * 1.5);
    });
    // The content itself stays as it is.
    expect(kind.drag).toBe(drags[0]![0]);
  });

  it('are thrown harder by the front of the same wave', () => {
    const [none, one, all] = [0, 1, most('stone.pitted')].map((level) => carried(level, 16, 2).speed) as [number, number, number];
    console.log(`thrown at ${none.toFixed(1)}, ${one.toFixed(1)} with one level, ${all.toFixed(1)} with all`);
    expect(one).toBeGreaterThan(none);
    expect(all).toBeGreaterThan(none * 1.25);
  });

  it('are carried off farther by the same water on its way out', () => {
    const [none, all] = [0, most('stone.pitted')].map((level) => carried(level, -14, 45).way) as [number, number];
    console.log(`carried ${none.toFixed(1)} rows out in 45 steps, ${all.toFixed(1)} with all levels`);
    expect(all).toBeGreaterThan(none * 1.25);
  });
});

describe('the Sill', () => {
  const { from, shape } = content.abrasives.sill;
  /** A game that has had that level for long enough. */
  const risen = (level: number, rows = FLINT_CHALK, seed = 1): Sim => {
    const state = createState(content, seed, rows);
    state.upgrades['stone.sill'] = level;
    const sim = new Sim(content, state);
    for (let t = 0; t < 60 * 9; t++) sim.step(HOLD, []);
    return sim;
  };

  it('is a low ridge along the deep, which rises slowly and stays as high as it was bought', () => {
    const { state } = risen(0);
    const sim = new Sim(content, state);
    const { world, abrasives } = state;
    const before = world.floor.slice();
    state.upgrades['stone.sill'] = 2;
    let fastest = 0;
    for (let t = 0; t < 60 * 10; t++) {
      const { sill } = abrasives;
      sim.step(HOLD, []);
      fastest = Math.max(fastest, abrasives.sill - sill);
    }
    expect(abrasives.sill).toBe(3);
    expect(fastest).toBeLessThan(0.1);
    for (let z = DEEP; z < 30; z++) {
      const share = shape[z - from] ?? 0;
      for (let x = 0; x < NX; x++) {
        const i = z * NX + x;
        expect(world.floor[i]! - before[i]!).toBeCloseTo(3 * share, 3);
        expect(world.floor[i]!).toBeLessThan(FLOOR_TOP);
        // Whatever lay there lies on it, and there is still water over it.
        expect(world.rock[i]!).toBeGreaterThan(world.floor[i]! - 1e-3);
      }
    }
    expect(world.bed[(from + 1) * NX + 9]).toBeCloseTo(world.rock[(from + 1) * NX + 9]! + world.sand[(from + 1) * NX + 9]!, 1);
    expect(world.water[(from + 1) * NX + 9]!).toBeGreaterThan(SEA / 3);
  });

  it('stays where it is when the land slides, and the land is as it would be without it', () => {
    const { state } = risen(3);
    const plain = risen(0).state;
    expect(state.offset).toBe(plain.offset);
    const sim = new Sim(content, state);
    const { offset, world } = state;
    for (let t = 0; t < 60 * 120 && state.offset < offset + 3; t++) {
      if (t % 60 === 0) world.health.forEach((h, i) => (world.health[i] = h * 0.2));
      sim.step({ held: true, moveX: (t % 1200) / 5 - state.moon.targetX, moveZ: 30 + 20 * Math.sin(t / 25) - state.moon.targetZ }, []);
    }
    expect(state.offset).toBeGreaterThanOrEqual(offset + 3);
    expect(world.floor.every((high, i) => Number.isFinite(high) && (i < NX * (from + shape.length) || high < FLOOR_TOP + 1e-3))).toBe(true);
    for (let x = 0; x < NX; x++) {
      const row = from + 1;
      expect(world.floor[row * NX + x]! - bedHeight(content, mixSeed(state.seed), x, row)).toBeCloseTo(4.5 * shape[1]!, 3);
    }
  });

  /** How many of 200 stones that lie well out go into the deep in 20 s on the beat, on two coasts. */
  const lost = (level: number): number => [1, 2].reduce((sum, seed) => {
    const base = bareOf(content);
    const { state } = risen(level, FLINT_CHALK, seed);
    state.resonance.level = 4;
    state.upgrades['moon.mass'] = 6;
    for (let k = 0; k < 200; k++) put(state, base, 20.5 + k, 11.5 + (k % 5), { size: 1.2 + (k % 5) / 10 });
    const sim = new Sim(base, state);
    const { news } = state.abrasives;
    const { moon, resonance } = state;
    let [gone, turn, toCoast] = [0, 0, false];
    for (let t = 0; t < 60 * 20; t++) {
      if (t >= turn) {
        toCoast = !toCoast;
        turn = t + resonance.slosh / 2;
      }
      sim.step({ held: true, moveX: NX / 2 - moon.targetX, moveZ: (toCoast ? 45 : 11) - moon.targetZ }, []);
      for (let n = 0; n < news.ended; n++) if (news.why[n] === TO_DEEP) gone++;
    }
    return sum + gone;
  }, 0);

  it('turns back some of the stones that the sea takes out, and not all', () => {
    const [none, one, all] = [lost(0), lost(1), lost(3)];
    console.log(`of 400 stones the deep took ${none}, ${one} over the lowest sill and ${all} over the highest`);
    expect(none).toBeGreaterThan(50);
    expect(one).toBeLessThan(none);
    expect(all).toBeLessThan(none * 0.8);
    expect(all).toBeGreaterThan(0);
  });
});
