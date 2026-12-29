import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { leaveBoulder } from '../../src/sim/boulders';
import { stepCoast } from '../../src/sim/coast';
import { CLIFF_TOP, DEEP, NX, NZ, Z0 } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { isFloor } from '../../src/sim/crab-paths';
import { GOES, PUSHES } from '../../src/sim/crabs';
import { hashState } from '../../src/sim/hash';
import { gripAt, ownedBoulders, pickUp, putDown, restFor, rollPlaced } from '../../src/sim/placed';
import { createRandom, nextRandom, seedRandom } from '../../src/sim/random';
import { Sim, type Command } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { createTuning } from '../../src/sim/tuning';
import { randomInput } from './random-input';

const { boulders: numbers } = content;
const HOLD = { held: true, moveX: 0, moveZ: 0 };
const at = (x: number, z: number): number => z * NX + x;
const total = (array: Float32Array): number => array.reduce((sum, v) => sum + v, 0);

/** The numbers with every level of Boulder hand. */
const FULL: Content = {
  ...content,
  boulders: { ...numbers, hand: { ...numbers.hand, placed: numbers.hand.most } },
};

/** A coast with these boulders placed on it. */
function withPlaced(places: readonly (readonly [number, number])[], seed = 1): GameState {
  const state = createState(content, seed);
  state.upgrades['boulder.hold'] = 5;
  for (const [x, z] of places) {
    state.placed.hand++;
    expect(putDown(state, numbers, x, z)).toBe(true);
  }
  return state;
}

/** Everything that must be true of the boulders on a coast, whatever has happened. */
function checkBoulders({ world, boulders, placed }: GameState): void {
  const over = new Uint8Array(NX * NZ);
  for (const list of [boulders, placed]) {
    for (let k = 0; k < list.count; k++) {
      const tops = new Set<number>();
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [x, z] = [list.x[k]! + dx, list.z[k]! + dz];
          expect(x >= 0 && x < NX && z >= DEEP && z < NZ).toBe(true);
          const i = at(x, z);
          over[i]!++;
          tops.add(world.rock[i]!);
          expect(world.boulder[i]).toBeGreaterThan(0);
          // Low rock that slides over a sea bed that is not flat can come to lie a little under it.
          expect(world.rock[i]! - world.boulder[i]!).toBeGreaterThan(world.floor[i]! - 1.5);
        }
      }
      expect(tops.size).toBe(1);
    }
  }
  // None lies over another, and no column of one is left that nobody knows of.
  for (let i = 0; i < over.length; i++) {
    if (over[i]! > 1 || over[i]! > 0 !== world.boulder[i]! > 0) expect([i, over[i], world.boulder[i]]).toEqual([]);
  }
}

describe('picking a boulder up and putting it down', () => {
  it('moves it, leaves the ground as it was, and keeps the sand on, in and under it', () => {
    const state = createState(content, 3);
    const { world, boulders, placed } = state;
    const ground = world.rock.slice();
    leaveBoulder(state, content, 100, 34);
    // Sand on the boulder, beside it, and where it goes.
    for (const [x, z] of [[100, 34], [101, 35], [103, 34], [140, 28]] as const) world.sand[at(x, z)] = 2.5;
    const sand = total(world.sand);
    expect(gripAt(state, numbers, 101, 33)).toBe('free');
    expect(gripAt(state, numbers, 102, 33)).toBe('none');
    // Any of its columns will do.
    expect(pickUp(state, numbers, 101, 33)).toBe(true);
    expect([boulders.count, placed.count, placed.hand]).toEqual([0, 0, 1]);
    expect(world.rock).toEqual(ground);
    expect(total(world.sand)).toBe(sand);
    expect(putDown(state, numbers, 140, 28)).toBe(true);
    expect([boulders.count, placed.count, placed.hand, placed.x[0], placed.z[0]]).toEqual([0, 1, 0, 140, 28]);
    expect(total(world.sand)).toBe(sand);
    checkBoulders(state);
    // And again, now that it is a placed one.
    expect(pickUp(state, numbers, 140, 28)).toBe(true);
    expect(world.rock).toEqual(ground);
    expect(ownedBoulders(state)).toBe(1);
  });

  it('goes to the nearest place with room, and stays in the hand when there is none', () => {
    const state = withPlaced([[100, 30]]);
    state.placed.hand++;
    // Beside the other one, not over it.
    const rest = restFor(state, numbers, 101, 30);
    expect([rest % NX, Math.floor(rest / NX)]).toEqual([103, 30]);
    expect(putDown(state, numbers, 101, 30)).toBe(true);
    checkBoulders(state);
    state.placed.hand++;
    const before = hashState(state);
    for (const [x, z] of [
      [100, Z0 + 12], [-40, 30], [NX + 40, 30], [100, -20], [100, NZ + 50], [1e9, 1e9], [NaN, 3],
    ] as const) {
      expect(putDown(state, numbers, x, z), `${x}, ${z}`).toBe(false);
    }
    expect(hashState(state)).toBe(before);
    expect(state.placed.hand).toBe(1);
  });

  it('lets the player have one, and one more with each level of Boulder hand, up to six', () => {
    const state = createState(content, 1);
    const sim = new Sim(content, state);
    for (let k = 0; k < 9; k++) leaveBoulder(state, content, 40 + 6 * k, 30);
    for (let level = 0; level <= 5; level++) {
      state.upgrades['boulder.hold'] = level;
      for (let k = 0; k < 9; k++) sim.step(HOLD, [{ type: 'lift', x: 40 + 6 * k, z: 30 }]);
      expect(ownedBoulders(state)).toBe(level + 1);
      expect(sim.numbers.boulders.hand.placed).toBe(level + 1);
    }
    expect(gripAt(state, sim.numbers.boulders, 40 + 6 * 8, 30)).toBe('full');
    for (let k = 0; k < 6; k++) {
      expect(sim.step(HOLD, [{ type: 'place', x: 40 + 6 * k, z: 30 }])).toEqual([{ type: 'placed' }]);
    }
    expect([state.placed.count, state.placed.hand]).toEqual([6, 0]);
    // One of the player's own can always be moved.
    expect(sim.step(HOLD, [{ type: 'lift', x: 40, z: 30 }])).toEqual([{ type: 'lifted' }]);
    expect(sim.step(HOLD, [{ type: 'place', x: 40, z: Z0 + 20 }])).toEqual([{ type: 'refused' }]);
    expect(state.placed.hand).toBe(1);
    checkBoulders(state);
  });

  it('does not touch a coast on which nobody does it', () => {
    const played = (commands: Command[]): GameState => {
      const state = createState(content, 4);
      const sim = new Sim(content, state);
      const input = randomInput(6);
      for (let t = 0; t < 400; t++) sim.step(input(state.moon, state.tick), t === 100 ? commands : []);
      return state;
    };
    const idle = hashState(played([]));
    // Nothing is there, and nothing is in the hand.
    expect(hashState(played([{ type: 'lift', x: 50, z: 30 }, { type: 'place', x: 50, z: 30 }]))).toBe(idle);
  });
});

describe('a placed boulder', () => {
  /** Water that rushes like that everywhere. */
  const rush = ({ world }: GameState, x: number, z: number): void => {
    world.flowX.fill(x);
    world.flowZ.fill(z);
  };

  it('is rolled only by the strongest surges, slowly, and over real ground', () => {
    const { speed } = numbers.roll;
    const state = withPlaced([[100, 34]]);
    const { placed, world } = state;
    rush(state, 0, speed - 0.5);
    for (let t = 0; t < 1200; t++) rollPlaced(state, numbers);
    expect([placed.x[0], placed.z[0]]).toEqual([100, 34]);
    // Well over it, for a second: a column or two.
    rush(state, -(speed + 10), 0);
    for (let t = 0; t < 60; t++) rollPlaced(state, numbers);
    expect(100 - placed.x[0]!).toBeGreaterThanOrEqual(1);
    expect(100 - placed.x[0]!).toBeLessThanOrEqual(2);
    checkBoulders(state);
    // Not up a step, and not over another.
    const from = placed.x[0]!;
    for (let z = 30; z < 40; z++) world.rock[at(from - 3, z)] = world.floor[at(from - 3, z)]! + 3;
    for (let t = 0; t < 1200; t++) rollPlaced(state, numbers);
    expect(placed.x[0]).toBe(from - 1);
    checkBoulders(state);
  });

  it('stays where it is in the sea of a new player, and moves a little in the strongest sea', () => {
    const farthest = (resonance: number, mass: number): number => {
      const state = withPlaced([[116, 36], [124, 36], [120, 44]]);
      state.world.health.fill(1e9);
      state.resonance.level = resonance;
      state.upgrades['moon.mass'] = mass;
      const sim = new Sim(content, state);
      let far = 0;
      let coast = false;
      let turn = 0;
      for (let t = 0; t < 40 * 60; t++) {
        if (t >= turn) {
          coast = !coast;
          turn = t + state.resonance.slosh / 2;
        }
        sim.step({ held: true, moveX: 120 - state.moon.targetX, moveZ: (coast ? 45 : 11) - state.moon.targetZ }, []);
        const { x, z } = state.placed;
        if (state.placed.count < 3) return Infinity;
        [[116, 36], [124, 36], [120, 44]].forEach(([atX, atZ], k) => {
          far = Math.max(far, Math.abs(x[k]! - atX!) + Math.abs(z[k]! - atZ!));
        });
      }
      return far;
    };
    const [calm, strong] = [farthest(0, 0), farthest(6, 20)];
    console.log(`40 s of surges move a boulder ${calm} columns in the first sea and ${strong} in the strongest`);
    expect(calm).toBe(0);
    expect(strong).toBeGreaterThan(0);
    // Slowly: under one column in two seconds.
    expect(strong).toBeLessThan(20);
  }, 5 * 60_000);

  it('is back in the hand when a surge rolls it into the deep, and the sim says so', () => {
    const state = withPlaced([[100, DEEP + 1]]);
    const sand = (state.world.sand[at(100, DEEP + 1)] = 1);
    const ground = createState(content, 1).world.rock;
    rush(state, 0, -(numbers.roll.speed + 20));
    for (let t = 0; t < 120 && state.placed.count > 0; t++) rollPlaced(state, numbers);
    expect([state.placed.count, state.placed.hand]).toEqual([0, 1]);
    expect(state.world.rock).toEqual(ground);
    expect(total(state.world.sand)).toBe(sand);

    const other = withPlaced([[100, DEEP + 1]]);
    const sim = new Sim(content, other);
    let returned = 0;
    // Nearly over the edge.
    other.placed.rollZ[0] = -0.9;
    for (let t = 0; t < 120; t++) {
      if (other.placed.count > 0) rush(other, 0, -70);
      returned += sim.step(HOLD, []).filter(({ type }) => type === 'returned').length;
    }
    expect([returned, other.placed.hand]).toEqual([1, 1]);
  });

  it('is carried by the slide of the land, past where others break up, and then to the hand', () => {
    const state = withPlaced([[100, 30], [140, 6]]);
    const { placed, world } = state;
    for (let i = at(0, Z0); i < at(0, NZ); i++) world.rock[i] = world.floor[i]!;
    for (let row = 1; row <= 28; row++) {
      for (let i = at(0, Z0); i < at(0, NZ); i++) world.rock[i] = world.floor[i]!;
      state.tick = row * content.cliff.slide.everyTicks;
      stepCoast(state, content);
      expect(state.offset).toBe(row);
      expect(ownedBoulders(state)).toBe(2);
      checkBoulders(state);
      if (row <= 26) expect(placed.z[0]).toBe(30 - row);
    }
    expect([placed.count, placed.hand]).toEqual([0, 2]);
    for (let i = 0; i < at(0, 30); i++) expect(world.rock[i]).toBe(world.floor[i]);
  });

  it('is still there when a fall lands on it, and when the list of boulders is full', () => {
    const state = withPlaced([[100, 40]]);
    // More than there is room for, some right on top of it.
    for (let k = 0; k < numbers.most + 12; k++) leaveBoulder(state, content, k < 5 ? 100 : 4 + 4 * (k % 50), 46 - 4 * (k % 3));
    expect(state.boulders.count).toBe(numbers.most);
    expect([state.placed.count, state.placed.x[0], state.placed.z[0]]).toEqual([1, 100, 40]);
    checkBoulders(state);
    state.world.sand[at(100, 40)] = 9;
    expect(pickUp(state, numbers, 100, 40)).toBe(true);
    checkBoulders(state);
  });

  it('is never lost in random storms with falls, slides and a hand that lifts and drops', () => {
    let [falls, slides, returns, refusals, lifts] = [0, 0, 0, 0, 0];
    for (const seed of [1, 2, 3]) {
      const state = createState(content, seed, 200);
      // Soft rock, the highest surges there can be and flint that leaves boulders.
      const soften = (): void => state.world.health.forEach((h, i) => (state.world.health[i] = Math.min(h, 0.04)));
      state.resonance.level = 6;
      Object.assign(state.upgrades, { 'boulder.hold': 5, 'moon.mass': 25, 'cliff.salt': 14, 'crab.count': 6 });
      for (let x = 30; x < 220; x += 30) leaveBoulder(state, content, x, 40);
      const sim = new Sim(content, state);
      const input = randomInput(seed + 50);
      const rng = createRandom();
      seedRandom(rng, seed);
      const pick = (n: number): number => Math.floor(nextRandom(rng) * n);
      let owned = 0;
      for (let t = 0; t < 70 * 60; t++) {
        const commands: Command[] = [];
        const { placed, boulders } = state;
        const roll = nextRandom(rng);
        if (roll < 0.02) {
          const list = placed.count > 0 && pick(2) === 0 ? placed : boulders;
          if (list.count > 0) {
            const k = pick(list.count);
            commands.push({ type: 'lift', x: list.x[k]! + pick(3) - 1, z: list.z[k]! + pick(3) - 1 });
          }
        } else if (roll < 0.06 && placed.hand > 0) {
          // Often in the shallows of the deep, and sometimes nowhere at all.
          commands.push({ type: 'place', x: pick(NX + 20) - 10, z: pick(3) === 0 ? DEEP + pick(4) : pick(70) });
        }
        const before = placed.hand + placed.count;
        const offset = state.offset;
        let taken = 0;
        for (const { type } of sim.step(input(state.moon, state.tick), commands)) {
          if (type === 'slab') falls++;
          if (type === 'returned') returns++;
          if (type === 'refused') refusals++;
          if (type === 'lifted') lifts++;
          if (type === 'lifted') taken = placed.hand + placed.count - before;
        }
        if (state.offset > offset) slides++;
        // Only a lift of one that was nobody's changes how many there are, and only by one more.
        expect(taken === 0 || taken === 1).toBe(true);
        owned += taken;
        if (ownedBoulders(state) !== owned) expect([t, ownedBoulders(state)]).toEqual([t, owned]);
        if (t % 120 === 0) {
          checkBoulders(state);
          soften();
        }
      }
      expect(owned).toBe(6);
      checkBoulders(state);
    }
    console.log(`${falls} falls, ${slides} slides, ${lifts} lifts, ${refusals} refusals, ${returns} given back by the deep`);
    expect(Math.min(falls, slides, returns, refusals, lifts)).toBeGreaterThan(5);
  }, 10 * 60_000);

  it('gives the same game for the same commands', () => {
    const played = (): number => {
      const state = createState(content, 5, 200);
      for (let x = 60; x < 180; x += 20) leaveBoulder(state, content, x, 38);
      state.upgrades['boulder.hold'] = 2;
      const sim = new Sim(content, state);
      const input = randomInput(9);
      for (let t = 0; t < 900; t++) {
        const commands: Command[] = [];
        if (t % 200 === 50) commands.push({ type: 'lift', x: 60 + (t - 50) / 10, z: 38 });
        if (t % 200 === 90) commands.push({ type: 'place', x: 100 + t / 20, z: 30 });
        sim.step(input(state.moon, state.tick), commands);
      }
      expect(state.placed.count).toBeGreaterThan(1);
      return hashState(state);
    };
    expect(played()).toBe(played());
  });
});

describe('crabs and a placed boulder', () => {
  it('one that is put down on a crab lets it climb out, and crabs walk around it', () => {
    const state = createState(content, 2);
    state.world.health.fill(1e9);
    Object.assign(state.upgrades, { 'crab.count': 4, 'boulder.hold': 5 });
    const { crabs, world, placed } = state;
    const sim = new Sim(content, state);
    for (let t = 0; t < 600; t++) sim.step(HOLD, []);
    placed.hand = 4;
    for (let k = 0; k < 4; k++) {
      sim.step(HOLD, [{ type: 'place', x: Math.floor(crabs.x[k]!), z: Math.floor(crabs.z[k]!) }]);
    }
    expect(placed.count).toBe(4);
    const under = (k: number): boolean => world.boulder[at(Math.floor(crabs.x[k]!), Math.floor(crabs.z[k]!))]! > 0;
    expect([0, 1, 2, 3].some(under)).toBe(true);
    for (let t = 0; t < 8 * 60; t++) sim.step(HOLD, []);
    expect([0, 1, 2, 3].filter(under)).toEqual([]);
    // From then on none is on a boulder, though they are lifted, moved and rolled about.
    let on = 0;
    let worked = 0;
    for (let t = 0; t < 90 * 60; t++) {
      const commands: Command[] = [];
      if (t % 300 === 0) commands.push({ type: 'lift', x: placed.x[0]!, z: placed.z[0]! });
      // Something to push, as crabs do not dig for it.
      if (t % 300 === 0) for (let x = 20; x < 220; x += 25) world.sand[at(x + (t % 23), 30)]! += 2;
      if (t % 300 === 40) commands.push({ type: 'place', x: 20 + ((t * 7) % 200), z: 26 + (t % 13) });
      sim.step(HOLD, commands);
      for (let k = 0; k < 4; k++) {
        if (under(k)) on++;
        if (crabs.doing[k] === PUSHES || crabs.doing[k] === GOES) worked++;
      }
    }
    checkBoulders(state);
    expect(on / (90 * 60 * 4)).toBeLessThan(0.01);
    expect(worked / (90 * 60 * 4)).toBeGreaterThan(0.2);
    for (let k = 0; k < 4; k++) {
      const i = at(Math.floor(crabs.x[k]!), Math.floor(crabs.z[k]!));
      expect(isFloor(world, i) || world.rock[i]! > CLIFF_TOP).toBe(true);
    }
  });
});

describe('the upgrades', () => {
  it('change the numbers of the sim: how many there are, and how hard a gap draws', () => {
    const state = createState(content, 1);
    const tuning = createTuning(content);
    tuning.follow(state);
    expect(tuning.numbers.boulders).toEqual(numbers);
    Object.assign(state.upgrades, { 'boulder.hold': 5, 'boulder.smooth': 5 });
    tuning.follow(state);
    expect(tuning.numbers.boulders.hand).toEqual(FULL.boulders.hand);
    expect(tuning.numbers.boulders.beam.focus).toBeCloseTo(1.5, 9);
  });
});
