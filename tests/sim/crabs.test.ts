import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { faceRow } from '../../src/sim/coast';
import { CLIFF_TOP, DEEP, NX, SEA } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import {
  CARRIES, createLoosened, DIGS, homeOf, POURS, RESTS, RETURNS, stepCrabs, SWIMS,
} from '../../src/sim/crabs';
import { hashState } from '../../src/sim/hash';
import { stepSand } from '../../src/sim/sand';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { createTuning } from '../../src/sim/tuning';
import { Bay } from '../../tools/bench/bays';

const FREE = { held: false, moveX: 0, moveZ: 0 };
const HOLD = { held: true, moveX: 0, moveZ: 0 };
const { crabs: numbers } = content;
const { value } = content.sand;

const at = (x: number, z: number): number => z * NX + x;
const total = (array: Float32Array): number => array.reduce((sum, v) => sum + v, 0);

/** A coast that no wave wears, so that every grain of sand on it comes from crabs or from the test. */
const HARD: Content = {
  ...content,
  cliff: {
    ...content.cliff,
    undercut: { ...content.cliff.undercut, rate: 0 },
    shelf: { ...content.cliff.shelf, rate: 0 },
  },
};
/** The same, with no rock that crabs may loosen: they have only the sand that lies there. */
const NO_BURROWS: Content = { ...HARD, crabs: { ...numbers, burrow: { ...numbers.burrow, lowest: 1e6 } } };

function start(content: Content, crabs: number, seed = 1, levels: Readonly<Record<string, number>> = {}): Sim {
  const state = createState(content, seed);
  Object.assign(state.upgrades, { 'crab.count': crabs, ...levels });
  return new Sim(content, state);
}

/** All sand there is: on the coast, on the backs of crabs, and delivered with no multiplier. */
const allSand = ({ world, crabs, sand }: GameState): number =>
  total(world.sand) + total(crabs.load) + sand / value;
const allGold = ({ world, crabs, gold }: GameState): number =>
  world.sand.reduce((sum, n, i) => sum + n * world.gold[i]!, 0) +
  crabs.load.reduce((sum, n, k) => sum + n * crabs.gold[k]!, 0) +
  gold / content.sand.goldValue;

/** Fills hollows on top of the cliff with sand, behind the homes of some crabs. Returns the columns. */
function layDrySand({ world }: GameState, crabs: number): number[] {
  const laid: number[] = [];
  for (let k = 0; k < crabs; k++) {
    const home = homeOf(k, numbers.home);
    for (let x = Math.max(0, home - 4); x <= home + 4 && x < NX; x++) {
      const face = faceRow(world, x);
      for (let z = face + 3; z < face + 8; z++) {
        const i = at(x, z);
        if (world.sand[i]! > 0) continue;
        world.rock[i]! -= 6;
        world.sand[i] = 6;
        world.gold[i] = 0.1;
        laid.push(i);
      }
    }
  }
  return laid;
}

describe('crabs', () => {
  it('earn from sand that waves never reach', () => {
    const play = (crabs: number) => {
      const sim = start(NO_BURROWS, crabs);
      const { state } = sim;
      const laid = layDrySand(state, 4);
      const [sand, gold] = [allSand(state), allGold(state)];
      let wettest = 0;
      for (let t = 0; t < 120 * 60; t++) {
        sim.step(FREE, []);
        for (const i of laid) wettest = Math.max(wettest, state.world.water[i]!);
      }
      expect(state.multiplier).toBe(1);
      // The waves never came near it.
      expect(wettest).toBe(0);
      // Nothing is lost on the way, and nothing is made.
      expect(allSand(state) / sand).toBeCloseTo(1, 4);
      expect(allGold(state) / gold).toBeCloseTo(1, 3);
      return state;
    };
    const none = play(0);
    const some = play(4);
    console.log(`dry sand, 2 minutes: ${none.sand} without crabs, ${some.sand.toFixed(1)} sand and ` +
      `${some.gold.toFixed(2)} gold with 4`);
    expect(none.sand).toBe(0);
    expect(some.sand / value).toBeGreaterThan(100);
    // It has the gold of the sand they carried, and none of any other.
    expect(some.gold / content.sand.goldValue / (some.sand / value)).toBeCloseTo(0.1, 3);
  });

  it('loosen the top of the cliff where no dry sand lies, a voxel of sand for a voxel of rock', () => {
    const sim = start(HARD, 6);
    const { state } = sim;
    const { world } = state;
    const all = () => total(world.rock) + allSand(state);
    const before = all();
    const rock = world.rock.slice();
    for (let t = 0; t < 120 * 60; t++) sim.step(FREE, []);
    expect(state.sand / value).toBeGreaterThan(100);
    expect(all() / before).toBeCloseTo(1, 5);
    let dug = 0;
    world.rock.forEach((height, i) => {
      if (height === rock[i]) return;
      dug += rock[i]! - height;
      // Whole voxels, from the top of the cliff, which stays cliff.
      expect(rock[i]! - height).toBe(Math.round(rock[i]! - height));
      expect(height).toBeGreaterThanOrEqual(SEA + numbers.burrow.lowest);
    });
    expect(dug).toBeGreaterThan(100);
  });

  it('add to what a coast earns by itself, on real coasts', () => {
    const earn = (crabs: number) => {
      const sum = { sand: 0, gold: 0 };
      for (const seed of [0, 1, 2]) {
        const sim = start(content, crabs, seed);
        for (let t = 0; t < 150 * 60; t++) sim.step(FREE, []);
        sum.sand += sim.state.sand;
        sum.gold += sim.state.gold;
      }
      return sum;
    };
    const [none, all] = [earn(0), earn(numbers.most)];
    console.log(`alone for 2.5 minutes on 3 coasts: ${none.sand.toFixed(0)} sand and ${none.gold.toFixed(0)} ` +
      `gold without crabs, ${all.sand.toFixed(0)} and ${all.gold.toFixed(0)} with ${numbers.most}`);
    expect(all.sand).toBeGreaterThan(none.sand * 1.4);
    expect(all.gold).toBeGreaterThan(none.gold * 1.4);
  });

  it('are swept off by a strong swell, and all come back in 6 seconds', () => {
    const sim = start(HARD, 12, 1, { 'moon.mass': 20 });
    const { state } = sim;
    const { crabs, moon } = state;
    state.resonance.level = 6;
    const left = new Int32Array(12).fill(-1);
    const swept = new Int32Array(12);
    const back = new Int32Array(12);
    const watch = (t: number) => {
      for (let k = 0; k < 12; k++) {
        const swims = crabs.doing[k] === SWIMS;
        if (swims && left[k]! < 0) {
          left[k] = t;
          swept[k]!++;
        } else if (!swims && left[k]! >= 0) {
          expect(t - left[k]!).toBe(numbers.swim.seconds * 60);
          left[k] = -1;
          back[k]!++;
        }
      }
    };
    let t = 0;
    // The moon works along the whole coast, on the beat.
    let toCoast = false;
    let turnAt = 0;
    for (; t < 120 * 60; t++) {
      if (t >= turnAt) {
        toCoast = !toCoast;
        turnAt = t + state.resonance.slosh / 2;
      }
      const x = 20 + ((t / 60) * 6) % 200;
      sim.step({ held: true, moveX: x - moon.targetX, moveZ: (toCoast ? 45 : 11) - moon.targetZ }, []);
      watch(t);
    }
    console.log(`swept off in 2 minutes of strong swell: ${swept.join(' ')}`);
    expect(Math.min(...swept)).toBeGreaterThan(0);
    // The sea calms down, and then nobody is missing.
    for (; t < 160 * 60; t++) {
      sim.step(HOLD, []);
      watch(t);
    }
    expect(crabs.count).toBe(12);
    expect(back).toEqual(swept);
    expect([...crabs.doing.subarray(0, 12)]).not.toContain(SWIMS);
    // And they work on, once the moon stirs the water again.
    const earned = state.sand;
    for (; t < 240 * 60; t++) sim.step(FREE, []);
    expect(state.sand).toBeGreaterThan(earned);
  });

  /** One crab at the foot of the cliff with a full load, in water that runs with this speed. */
  function pouring(speed: number, levels: Readonly<Record<string, number>> = {}) {
    const state = createState(HARD, 1);
    Object.assign(state.upgrades, { 'crab.count': 1, ...levels });
    const tuning = createTuning(HARD);
    tuning.follow(state);
    const loosened = createLoosened();
    const step = () => stepCrabs(state, tuning.numbers, loosened);
    step();
    const { crabs, world } = state;
    const x = crabs.burrowX[0]!;
    const z = faceRow(world, x) - 1;
    const i = at(x, z);
    [crabs.x[0], crabs.y[0], crabs.z[0]] = [x + 0.5, SEA + 1, z + 0.5];
    [crabs.doing[0], crabs.left[0], crabs.chuteX[0], crabs.chuteZ[0]] = [POURS, 60, x, z];
    [crabs.load[0], crabs.gold[0]] = [5, 0.25];
    world.flowZ[i] = speed;
    return { state, step, i, x };
  }
  const isSwept = (speed: number, grip = 0): boolean => {
    const { state, step } = pouring(speed, { 'crab.grip': grip });
    step();
    return state.crabs.doing[0] === SWIMS;
  };

  it('let go in water faster than 16, and 4 faster for each level of barnacle feet', () => {
    for (const grip of [0, 1, 5]) {
      const holds = 16 + 4 * grip;
      expect([isSwept(holds - 0.1, grip), isSwept(holds + 0.1, grip)]).toEqual([false, true]);
    }
    // Over their heads or under their feet it does nothing.
    const { state, step } = pouring(40);
    state.crabs.y[0] = SEA + 8;
    step();
    expect(state.crabs.doing[0]).not.toBe(SWIMS);
  });

  it('drop their load where they were, or bring it to the deep once they can surf', () => {
    for (const surf of [0, 1]) {
      const { state, step, i, x } = pouring(20, { 'crab.surf': surf });
      const { world, crabs } = state;
      const load = crabs.load[0]!;
      step();
      expect(crabs.load[0]).toBe(0);
      const [here, deep] = [world.sand[i]!, world.sand[at(x, DEEP - 1)]!];
      expect(surf ? [here, deep] : [deep, here]).toEqual([0, load]);
      stepSand(state, content.sand);
      expect(state.sand).toBeCloseTo(surf ? load * value : 0, 6);
      expect(state.gold).toBeCloseTo(surf ? load * 0.25 * content.sand.goldValue : 0, 6);
    }
  });

  it('carry more with bigger claws, and come as many as were bought', () => {
    const carried = (levels: Readonly<Record<string, number>>) => {
      const sim = start(HARD, 3, 1, levels);
      let most = 0;
      for (let t = 0; t < 1200; t++) {
        sim.step(HOLD, []);
        most = Math.max(most, ...sim.state.crabs.load);
      }
      expect(sim.state.crabs.count).toBe(3);
      return most;
    };
    const base = carried({});
    expect(base).toBeCloseTo(numbers.load, 4);
    expect(carried({ 'crab.carry': 5 }) / base).toBeCloseTo(3, 4);
    const sim = start(content, 1000);
    sim.step(HOLD, []);
    expect(sim.state.crabs.count).toBe(24);
  });

  it('make sand around their burrows move 30% more easily', () => {
    /** How much of a heap goes in a step, with water of that speed over it. */
    const moved = (heap: number, speed: number, crabs: number): number => {
      const state = createState(HARD, 1);
      const { world } = state;
      const loosened = createLoosened();
      stepCrabs(state, { ...HARD, crabs: { ...numbers, count: 1 } }, loosened);
      const x = state.crabs.burrowX[0]!;
      const i = at(x, faceRow(world, x) - 3);
      world.sand[i] = heap;
      world.flowZ[i] = speed;
      stepSand(state, content.sand, undefined, crabs ? loosened.ease : undefined);
      return heap - world.sand[i]!;
    };
    // Low enough to be moved by the water alone, and steep enough to slide in still water.
    for (const [heap, speed] of [[0.5, -10], [3, 0]] as const) {
      expect(moved(heap, speed, 0)).toBeGreaterThan(0);
      expect(moved(heap, speed, 1) / moved(heap, speed, 0)).toBeCloseTo(1.3, 3);
    }
    // And only there: with no crabs, sand is as it always was.
    const loosened = createLoosened();
    stepCrabs(createState(content, 1), content, loosened);
    expect([loosened.any, loosened.ease.every((ease) => ease === 1)]).toEqual([false, true]);
  });

  it('slide with the land, and find a new burrow when theirs has fallen', () => {
    const sim = start(content, 24, 1, { 'moon.mass': 10, 'cliff.salt': 5 });
    const { state } = sim;
    const { crabs, moon, world } = state;
    state.resonance.level = 4;
    const { farthest } = numbers.burrow;
    /** Whether a burrow there is in whole cliff, 1 to `farthest` rows behind its edge as it is now. */
    const stands = (x: number, z: number): boolean => {
      const back = z - faceRow(world, x);
      return back >= 1 && back <= farthest &&
        world.rock[at(x, z)]! > CLIFF_TOP && world.capTop[at(x, z)] === 0;
    };
    const did = new Set<number>();
    const fallen = new Int32Array(24);
    let falls = 0;
    let slides = 0;
    let compared = 0;
    let toCoast = false;
    let turnAt = 0;
    for (let t = 0; t < 120 * 60; t++) {
      if (t >= turnAt) {
        toCoast = !toCoast;
        turnAt = t + state.resonance.slosh / 2;
      }
      const { offset } = state;
      const [doing, xs, zs] = [crabs.doing.slice(), crabs.burrowX.slice(), crabs.burrowZ.slice()];
      sim.step({ held: true, moveX: 0, moveZ: (toCoast ? 45 : 11) - moon.targetZ }, []);
      for (let k = 0; k < crabs.count; k++) {
        did.add(crabs.doing[k]!);
        // A burrow whose cliff has just come down is given up in the next step. The new one may fall too.
        const [x, z] = [crabs.burrowX[k]!, crabs.burrowZ[k]!];
        const same = x === xs[k] && z === zs[k]! - (state.offset - offset);
        fallen[k] = x < 0 || stands(x, z) ? 0 : same ? fallen[k]! + 1 : 1;
        if (fallen[k] === 1) falls++;
        expect(fallen[k]).toBeLessThanOrEqual(1);
      }
      if (state.offset === offset) continue;
      slides++;
      let same = 0;
      for (let k = 0; k < 24; k++) {
        if (xs[k]! < 0) continue;
        // It has another one only if it has just looked for work, or if this one has fallen.
        const looked = crabs.doing[k] !== doing[k] || doing[k] === RESTS;
        if (looked || !stands(xs[k]!, Math.max(DEEP, zs[k]! - 1))) continue;
        expect([crabs.burrowX[k], crabs.burrowZ[k]]).toEqual([xs[k], Math.max(DEEP, zs[k]! - 1)]);
        same++;
      }
      if (same > 0) compared++;
    }
    for (const doing of [DIGS, CARRIES, POURS, RETURNS, SWIMS]) expect(did).toContain(doing);

    // The sea takes the loose sand and calms down, and every crab looks for work again.
    world.sand.fill(0);
    const looked = new Set<number>();
    for (let t = 0; t < 40 * 60; t++) {
      const doing = crabs.doing.slice();
      const left = crabs.left.slice();
      sim.step(HOLD, []);
      if (t < 20 * 60) continue;
      for (let k = 0; k < 24; k++) {
        const now = crabs.doing[k];
        const again = now === RESTS && crabs.left[k]! > left[k]!;
        if ((now === RETURNS && doing[k] !== RETURNS) || again) looked.add(k);
      }
    }
    const housed = Array.from({ length: 24 }, (_, k) => k).filter((k) => crabs.burrowX[k]! >= 0);
    console.log(`${slides} slides, burrows compared in ${compared}, ${falls} burrows fell, ` +
      `${housed.length} crabs have one after a calm`);
    expect(slides).toBeGreaterThan(20);
    expect(compared).toBeGreaterThan(20);
    expect(falls).toBeGreaterThan(0);
    expect(looked.size).toBe(24);
    // Every burrow is in rock, near the edge of the cliff as it is now.
    expect(housed.length).toBeGreaterThanOrEqual(18);
    for (const k of housed) {
      expect(stands(crabs.burrowX[k]!, crabs.burrowZ[k]!), `burrow ${k}`).toBe(true);
    }
  });

  it('do the same each time', () => {
    const play = () => {
      const sim = start(content, 24, 3, { 'moon.mass': 5, 'crab.surf': 1 });
      for (let t = 0; t < 2400; t++) sim.step(FREE, []);
      return hashState(sim.state);
    };
    expect(play()).toBe(play());
  });

  it('cost less than 0.3 ms a step, all 24 of them', () => {
    // A second step of the crabs alone after each step of a busy bay. The median of the seconds, so
    // that neither the compiler nor another program counts.
    const bay = new Bay(1, true, true);
    const loosened = createLoosened();
    const { state } = bay.sim;
    const tuned = createTuning(content);
    for (let t = 0; t < 600; t++) bay.step();
    tuned.follow(state);
    const seconds: number[] = [];
    for (let s = 0; s < 30; s++) {
      let spent = 0;
      for (let t = 0; t < 60; t++) {
        bay.step();
        const before = performance.now();
        stepCrabs(state, tuned.numbers, loosened);
        spent += performance.now() - before;
      }
      seconds.push(spent / 60);
    }
    expect(state.crabs.count).toBe(24);
    const cost = seconds.sort((a, b) => a - b)[15]!;
    console.log(`24 crabs: ${cost.toFixed(3)} ms a step`);
    expect(cost).toBeLessThan(0.3);
  });
});
