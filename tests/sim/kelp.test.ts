import { describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { layBall } from '../../src/sim/ball';
import { layBoulder } from '../../src/sim/boulders';
import { stepCoast } from '../../src/sim/coast';
import { CLIFF_TOP, DEEP, NX, NZ, SEA, TICKS_PER_SECOND, Z0 } from '../../src/sim/constants';
import type { Content, KelpContent } from '../../src/sim/content';
import { hashState } from '../../src/sim/hash';
import {
  clearInKelp, createKelpNews, kelpAt, kelpInHand, kelpRestFor, plantKelp, slowInKelp, stepKelp,
} from '../../src/sim/kelp';
import { putDown } from '../../src/sim/placed';
import { plant } from '../../src/sim/reefs';
import { stepRegrowth } from '../../src/sim/regrowth';
import { Sim, type Command, type SimEvent } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { createTuning } from '../../src/sim/tuning';
import { randomInput } from './random-input';

const harbour = seas[1]!;
const { kelp: numbers } = harbour;
/** The numbers with every level of Kelp. */
const SIX: KelpContent = { ...numbers, count: numbers.most };
const ALL: Content = { ...harbour, kelp: SIX };
const SANDSTONE = screen.start.layers.sandstone!;
const HOLD = { held: true, moveX: 0, moveZ: 0 };
const at = (x: number, z: number): number => z * NX + x;

/** The second sea with what somebody has bought by then, and with all six patches in the hand. */
function bay(seed = 1, kelp = 6, from: Content = harbour): GameState {
  const state = createState(from, seed, 20);
  Object.assign(state.upgrades, SANDSTONE, { 'kelp.patch': kelp });
  state.resonance.level = 4;
  return state;
}

/** A player on the beat, in front of the middle of the coast. */
class Player {
  readonly sim: Sim;
  readonly state: GameState;
  private toCoast = false;
  private turnAt = 0;

  constructor(state: GameState, from: Content = harbour) {
    this.sim = new Sim(from, state);
    this.state = state;
  }

  swing(commands: readonly Command[] = []): readonly SimEvent[] {
    const { moon, resonance, tick } = this.state;
    if (tick >= this.turnAt) {
      this.toCoast = !this.toCoast;
      this.turnAt = tick + resonance.slosh / 2;
    }
    return this.sim.step({ held: true, moveX: NX / 2 - moon.targetX, moveZ: (this.toCoast ? 45 : 11) - moon.targetZ }, commands);
  }

  rest(seconds: number): SimEvent[] {
    const seen: SimEvent[] = [];
    for (let t = 0; t < seconds * TICKS_PER_SECOND; t++) seen.push(...this.sim.step(HOLD, []).map((event) => ({ ...event })));
    return seen;
  }
}

/** Patches that are grown, at these places. */
function stand(state: GameState, ...places: readonly (readonly [number, number])[]): void {
  for (const [x, z] of places) expect(plantKelp(state, SIX, x, z)).toBe(true);
  state.kelp.grown.fill(1, 0, state.kelp.count);
}

/** Water over the whole bay that stands so high over the still sea, and goes so fast. */
function sea({ world }: GameState, high: number, along: number, toCliff = 0): void {
  const { bed, water, flowX, flowZ } = world;
  for (let i = 0; i < bed.length; i++) water[i] = Math.max(0, SEA + high - bed[i]!);
  flowX.fill(along);
  flowZ.fill(toCliff);
}

const news = createKelpNews();
/** One step of the kelp alone. Returns what it told. */
function step(state: GameState, from: Content = ALL, repeats = false) {
  state.tick++;
  stepKelp(state, from, repeats, news);
  return { ...news };
}

/** A bay where a strong crest can release something: a long streak, and a full charge in the patch at 100, 40. */
function charged(steps = 8, charge = 1): GameState {
  const state = bay();
  stand(state, [100, 40]);
  state.resonance.steps = steps;
  state.multiplier = 1 + steps / 4;
  state.resonance.lastCrest = state.tick;
  state.kelp.charge[0] = charge;
  return state;
}

/** Lets one crest pass over the whole bay. Returns how many steps kelp added. */
function crest(state: GameState, from: Content = ALL, repeats = false): number {
  let steps = 0;
  for (const high of [0, 5, 6, 5, 0, 0]) {
    sea(state, high, 0);
    steps += step(state, from, repeats).steps;
  }
  return steps;
}

describe('planting kelp', () => {
  it('takes it from the hand, near where it is let go, on open and low bed with nothing on it', () => {
    const state = bay();
    expect(kelpInHand(state, SIX)).toBe(6);
    expect(plantKelp(state, SIX, 100, 40)).toBe(true);
    expect([state.kelp.x[0], state.kelp.z[0], kelpInHand(state, SIX)]).toEqual([100, 40, 5]);
    expect(state.kelp.grown[0]).toBeCloseTo(numbers.grow.left, 6);
    // Five by five columns, and the next one beside it.
    expect([kelpAt(state, 102, 38), kelpAt(state, 103, 40), kelpAt(state, 100, 43)]).toEqual([0, -1, -1]);
    expect(plantKelp(state, SIX, 103, 40)).toBe(true);
    expect(state.kelp.x[1]! - state.kelp.x[0]!).toBe(5);
    for (const [x, z] of [[100, 70], [100, 24], [-40, 30], [NaN, 30]] as const) expect(plantKelp(state, SIX, x, z)).toBe(false);
    expect(state.kelp.count).toBe(2);
  });

  it('keeps clear of boulders, reefs and posts, and they keep clear of it', () => {
    const near = { ...SIX, near: 0 };
    const state = bay();
    state.placed.hand = 2;
    expect(putDown(state, harbour.boulders, 60, 42)).toBe(true);
    const reef = { ...harbour.reef, count: 2 };
    expect(plant(state, reef, 80, 42)).toBe(true);
    state.world.post[at(140, 42)] = 3;
    stand(state, [110, 42]);
    for (const x of [60, 63, 80, 84, 110, 114, 138, 142]) expect(kelpRestFor(state, near, x, 42), String(x)).toBe(-1);
    expect(kelpRestFor(state, near, 120, 42)).toBe(at(120, 42));
    for (let x = 105; x <= 115; x++) {
      if (putDown(state, { ...harbour.boulders, hand: { ...harbour.boulders.hand, near: 0 } }, x, 42)) {
        expect(Math.abs(x - 110)).toBeGreaterThan(3);
        break;
      }
    }
    expect(plant(state, { ...reef, near: 1 }, 110, 42)).toBe(false);
  });

  it('can always be taken back, with nothing that it had stored, and there are never more than levels', () => {
    const sim = new Sim(harbour, bay(1, 2));
    const { state } = sim;
    const told = (...commands: Command[]): string[] => sim.step(HOLD, commands).map(({ type }) => type);
    expect(told({ type: 'plantKelp', x: 100, z: 40 }, { type: 'plantKelp', x: 120, z: 40 })).toEqual(['kelpPlanted', 'kelpPlanted']);
    expect(told({ type: 'plantKelp', x: 140, z: 40 })).toEqual(['kelpRefused']);
    state.kelp.charge[0] = 1;
    state.kelp.grown[0] = 1;
    expect(told({ type: 'liftKelp', x: 101, z: 41 })).toEqual(['kelpLifted']);
    expect([state.kelp.count, state.kelp.x[0]]).toEqual([1, 120]);
    expect(told({ type: 'plantKelp', x: 100, z: 40 })).toEqual(['kelpPlanted']);
    expect(state.kelp.charge[1]).toBe(0);
    expect(state.kelp.grown[1]).toBeLessThan(0.25);
    expect(told({ type: 'liftKelp', x: 20, z: 40 })).toEqual([]);
  });
});

describe('the water in kelp', () => {
  it('goes along the coast a third slower, and toward the cliff and back hardly slower', () => {
    const places = [[80, 40], [150, 45]] as const;
    /** How fast the water over each place went, both ways, as the root of the mean square. */
    const moved = (seed: number, planted: boolean): number[][] => {
      const player = new Player(bay(seed));
      const { world } = player.state;
      if (planted) stand(player.state, ...places);
      const sums = places.map(() => [0, 0]);
      for (let t = 0; t < 60 * TICKS_PER_SECOND; t++) {
        player.swing();
        if (t < 20 * TICKS_PER_SECOND) continue;
        places.forEach(([x, z], k) => {
          for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
            sums[k]![0]! += world.flowX[at(x + dx, z + dz)]! ** 2;
            sums[k]![1]! += world.flowZ[at(x + dx, z + dz)]! ** 2;
          }
        });
      }
      expect(player.state.kelp.count).toBe(planted ? 2 : 0);
      return sums.map((each) => each.map(Math.sqrt));
    };
    const less = places.map(() => [0, 0]);
    for (const seed of [1, 2]) {
      const [open, kelp] = [moved(seed, false), moved(seed, true)];
      places.forEach((_, k) => [0, 1].forEach((way) => (less[k]![way]! += (1 - kelp[k]![way]! / open[k]![way]!) / 2)));
    }
    console.log(`less motion in kelp, sideways and forward: ${less.map((each) => each.map((v) => `${(v * 100).toFixed(0)}%`).join(' and ')).join('; ')}`);
    for (const [side, forward] of less) {
      expect(side).toBeGreaterThan(0.3);
      expect(side).toBeLessThan(0.42);
      expect(forward).toBeGreaterThan(0.04);
      expect(forward).toBeLessThan(0.13);
    }
  });

  it('is slowed as much as the kelp stands in it: less when it is short, and not when sand has buried it', () => {
    /** What is left of a flow in the middle of a patch after a step. */
    const left = (grown: number, sand: number): number => {
      const state = bay();
      stand(state, [100, 40]);
      state.kelp.grown[0] = grown;
      state.world.sand.fill(sand);
      sea(state, 0, 10);
      slowInKelp(state, SIX);
      // Nothing around it changes.
      expect(state.world.flowX[at(100, 50)]).toBe(10);
      expect(state.world.flowX[at(110, 40)]).toBe(10);
      return state.world.flowX[at(100, 40)]!;
    };
    expect(left(1, 0)).toBeLessThan(left(0.3, 0));
    expect(left(1, 0)).toBeLessThan(left(1, 3));
    expect(left(1, 3)).toBeLessThan(10);
    expect(left(1, numbers.high)).toBe(10);
  });

  it('is clear of mud at least twice as soon', () => {
    /** Seconds until the water within five columns has lost half of its mud, while the player swings. */
    const halved = (planted: boolean): number[] => {
      // No rock wears, so that no new mud comes.
      const { cliff } = harbour;
      const clean: Content = { ...harbour, cliff: { ...cliff, undercut: { ...cliff.undercut, rate: 0 } } };
      const player = new Player(bay(1, 6, clean), clean);
      const places = [[80, 40], [150, 44], [100, 14]] as const;
      const { world } = player.state;
      if (planted) stand(player.state, ...places);
      for (let t = 0; t < 10 * TICKS_PER_SECOND; t++) player.swing();
      world.cloud.forEach((_, i) => (world.cloud[i] = world.water[i]! > 1 ? 0.8 : 0));
      const seconds = places.map(() => 0);
      for (let t = 1; seconds.includes(0) && t < 60 * TICKS_PER_SECOND; t++) {
        player.swing();
        places.forEach(([x, z], k) => {
          let mud = 0;
          for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) mud += world.cloud[at(x + dx, z + dz)]! / 121;
          if (mud < 0.4 && seconds[k] === 0) seconds[k] = t / TICKS_PER_SECOND;
        });
      }
      return seconds;
    };
    const [open, kelp] = [halved(false), halved(true)];
    console.log(`seconds until half the mud is gone: ${open.map((v) => v.toFixed(1))} without kelp, ${kelp.map((v) => v.toFixed(1))} with it`);
    open.forEach((seconds, k) => expect(seconds).toBeGreaterThan(2 * kelp[k]!));
    for (const seconds of kelp) expect(seconds).toBeGreaterThan(0);
  });

  it('bends it the way it goes', () => {
    const state = bay();
    stand(state, [100, 40]);
    sea(state, 0, 12, -6);
    for (let t = 0; t < 60; t++) step(state);
    expect(state.kelp.swayX[0]).toBeGreaterThan(0.3);
    expect(state.kelp.swayZ[0]).toBeLessThan(-0.15);
    sea(state, 0, -12, 6);
    for (let t = 0; t < 60; t++) step(state);
    expect(state.kelp.swayX[0]).toBeLessThan(-0.3);
  });
});

describe('fast water', () => {
  it('tears kelp down to the stump above speed 30, with what it had stored, and it grows again', () => {
    const state = bay();
    stand(state, [100, 40]);
    state.kelp.charge[0] = 1;
    sea(state, 0, 0, 29.9);
    expect(step(state).torn).toBe(0);
    expect([state.kelp.grown[0], state.kelp.charge[0]]).toEqual([1, 1]);
    sea(state, 0, 18, 24.5);
    expect(step(state).torn).toBe(1);
    expect(state.kelp.grown[0]).toBeCloseTo(numbers.grow.left, 6);
    expect(state.kelp.charge[0]).toBe(0);
    // As long as it goes on there is nothing more to tear, and nothing grows.
    for (let t = 0; t < 60; t++) expect(step(state).torn).toBe(0);
    expect(state.kelp.grown[0]).toBeCloseTo(numbers.grow.left, 6);
    sea(state, 0, 0, 10);
    let seconds = 0;
    for (; state.kelp.grown[0]! < 1 && seconds < 100; seconds += 1 / TICKS_PER_SECOND) step(state);
    expect(seconds).toBeCloseTo(numbers.grow.seconds * (1 - numbers.grow.left), 0);
    expect(state.kelp.count).toBe(1);
  });

  it('is told of in a step of the game', () => {
    const sim = new Sim(harbour, bay());
    sim.step(HOLD, [{ type: 'plantKelp', x: 100, z: 40 }]);
    sim.state.kelp.grown[0] = 1;
    sea(sim.state, 0, 0, 60);
    expect(sim.step(HOLD, []).map(({ type }) => type)).toContain('kelpTorn');
  });
});

describe('what kelp stores', () => {
  it('fills only while the bay is calm', () => {
    const player = new Player(bay());
    const { state } = player;
    stand(state, [98, 14], [140, 44], [30, 40]);
    // The patch far from the moon lies in slow water all the while, but the bay is not calm.
    for (let t = 0; t < 40 * TICKS_PER_SECOND; t++) {
      player.swing();
      // Until the first crest comes, the bay is calm.
      if (t === 8 * TICKS_PER_SECOND) state.kelp.charge.fill(0);
    }
    expect([...state.kelp.charge.subarray(0, 3)]).toEqual([0, 0, 0]);
    expect(state.multiplier).toBeGreaterThan(2);
    // It takes a while without crests, in which the streak runs out: what is stored is never for nothing.
    player.rest(4);
    expect(state.kelp.charge[0]).toBe(0);
    player.rest(30);
    for (let k = 0; k < 3; k++) expect(state.kelp.charge[k]).toBe(1);
    expect(state.multiplier).toBeLessThan(2);
  });

  it('fills in so many seconds, not while fast water is near, not when it is short, and up to a limit', () => {
    const fill = (change: (state: GameState) => void, seconds: number, from = ALL): number => {
      const state = bay();
      stand(state, [100, 40]);
      state.resonance.lastCrest = -9999;
      change(state);
      for (let t = 0; t < seconds * TICKS_PER_SECOND; t++) step(state, from);
      return state.kelp.charge[0]!;
    };
    const { seconds, speed } = numbers.charge;
    expect(fill((state) => sea(state, 0, speed / 2), seconds / 2)).toBeCloseTo(0.5, 2);
    expect(fill((state) => sea(state, 0, speed / 2), seconds * 3)).toBe(1);
    expect(fill((state) => sea(state, 0, speed * 1.1), seconds * 3)).toBe(0);
    expect(fill((state) => {
      sea(state, 0, 0);
      state.world.sand.fill(numbers.high * 0.8);
    }, seconds)).toBe(0);
    expect(fill((state) => {
      sea(state, 0, 0);
      state.resonance.lastCrest = state.tick + 1e6;
    }, seconds)).toBe(0);
  });

  it('is released by a strong crest at ×3 or more, which makes the streak one step longer, once', () => {
    const state = charged();
    expect(state.multiplier).toBe(3);
    expect(crest(state)).toBe(1);
    expect([state.resonance.steps, state.kelp.charge[0]]).toEqual([9, 0]);
    expect(state.kelp.light[0]).toBeGreaterThan(0.9);
    for (let k = 0; k < 5; k++) {
      for (let t = 0; t < 200; t++) step(state);
      state.resonance.lastCrest = state.tick;
      expect(crest(state)).toBe(0);
    }
    expect(state.resonance.steps).toBe(9);
    expect(state.kelp.light[0]).toBe(0);
  });

  it('stays below ×3, with less than a whole charge, when no crest comes, and while the moon repeats', () => {
    for (const [state, repeats] of [[charged(7), false], [charged(8, 0.9), false], [charged(), true]] as const) {
      const { steps } = state.resonance;
      const kept = state.kelp.charge[0];
      expect(crest(state, ALL, repeats)).toBe(0);
      expect([state.resonance.steps, state.kelp.charge[0]]).toEqual([steps, kept]);
    }
    const low = charged();
    for (const high of [0, 3, 0]) {
      sea(low, high, 0);
      expect(step(low).steps).toBe(0);
    }
  });

  it('adds one step for a crest, however many patches it passes over', () => {
    const state = charged();
    stand(state, [120, 40], [140, 40]);
    state.kelp.charge.fill(1, 0, 3);
    expect(crest(state)).toBe(1);
    expect([...state.kelp.charge.subarray(0, 3)]).toEqual([0, 1, 1]);
    for (let t = 0; t < state.resonance.slosh; t++) step(state);
    state.resonance.lastCrest = state.tick;
    expect(crest(state)).toBe(1);
    expect([...state.kelp.charge.subarray(0, 3)]).toEqual([0, 0, 1]);
  });

  it('never makes the streak longer than Resonance allows', () => {
    const state = charged(16);
    expect(crest(state)).toBe(1);
    expect(state.resonance.steps).toBe(16);
    state.resonance.level = 2;
    state.kelp.charge[0] = 1;
    state.kelp.wait = 0;
    crest(state);
    expect(state.resonance.steps).toBe(16);
  });

  it('is released in a game that is played, and told with the new length of the streak', () => {
    const player = new Player(bay());
    const { state } = player;
    stand(state, [92, 44], [140, 44]);
    state.kelp.charge.fill(1, 0, 2);
    const glows: { at: number; from: number; to: number; multiplier: number }[] = [];
    for (let t = 0; t < 60 * TICKS_PER_SECOND; t++) {
      const before = state.resonance.steps;
      for (const event of player.swing()) {
        if (event.type === 'glow') glows.push({ at: t, from: before, to: event.steps, multiplier: state.multiplier });
      }
    }
    expect(glows).toHaveLength(2);
    for (const { from, to, multiplier } of glows) {
      expect([from >= 8, to, multiplier]).toEqual([true, from + 1, 1 + (from + 1) / 4]);
    }
    expect(Math.max(...state.kelp.charge)).toBe(0);
  });
});

describe('the two upgrades', () => {
  it('give one patch a level, and half a charge more', () => {
    const tuning = createTuning(harbour);
    const state = createState(harbour, 1);
    const read = (): number[] => {
      tuning.follow(state);
      return [tuning.numbers.kelp.count, tuning.numbers.kelp.charge.most];
    };
    expect(read()).toEqual([0, 1]);
    state.upgrades['kelp.patch'] = 2;
    state.upgrades['kelp.glow'] = 1;
    expect(read()).toEqual([2, 1.5]);
    state.upgrades['kelp.patch'] = 99;
    state.upgrades['kelp.glow'] = 4;
    expect(read()).toEqual([6, 3]);
  });

  it('are paid for in a step, and let a patch release its light three times', () => {
    const state = bay(1, 0);
    state.gold = 100;
    state.pearls = 1000;
    const sim = new Sim(harbour, state);
    sim.step(HOLD, [{ type: 'buy', id: 'kelp.patch' }, { type: 'plantKelp', x: 100, z: 40 }]);
    expect([state.gold, state.kelp.count]).toEqual([0, 1]);
    for (let k = 0; k < 4; k++) sim.step(HOLD, [{ type: 'buy', id: 'kelp.glow' }]);
    expect(state.pearls).toBe(1000 - 25 - 50 - 100 - 200);
    const { kelp: full } = sim.numbers;
    state.kelp.grown[0] = 1;
    state.resonance.lastCrest = -9999;
    sea(state, 0, 0);
    for (let t = 0; t < 70 * TICKS_PER_SECOND; t++) step(state, { ...harbour, kelp: full });
    expect(state.kelp.charge[0]).toBe(3);
    state.resonance.steps = 8;
    state.multiplier = 3;
    let steps = 0;
    for (let k = 0; k < 5; k++) {
      state.resonance.lastCrest = state.tick;
      steps += crest(state, { ...harbour, kelp: full });
      for (let t = 0; t < 200; t++) step(state, { ...harbour, kelp: full });
    }
    expect(steps).toBe(3);
  });
});

describe('kelp and the rest of the bay', () => {
  it('goes back to the hand when rock comes to lie on it', () => {
    const sim = new Sim(harbour, bay());
    const { state } = sim;
    stand(state, [100, 40], [130, 40]);
    layBoulder(state.world, 102, 41, harbour.boulders);
    expect(sim.step(HOLD, []).map(({ type }) => type)).toContain('kelpReturned');
    expect([state.kelp.count, state.kelp.x[0], kelpInHand(state, SIX)]).toEqual([1, 130, 5]);
  });

  it('lets the iron ball and stones through', () => {
    const state = bay();
    state.upgrades['ball.iron'] = 1;
    stand(state, [100, 40]);
    const sim = new Sim(harbour, state);
    sim.step(HOLD, []);
    expect(layBall(state, sim.numbers.abrasives.ball, 94, 40)).toBe(true);
    const { ball } = state.abrasives;
    Object.assign(ball, { still: 0, alongX: 20 });
    let farthest = 0;
    for (let t = 0; t < 180; t++) {
      for (let z = 34; z < 47; z++) for (let x = 85; x < 115; x++) state.world.flowX[at(x, z)] = 28;
      sim.step(HOLD, []);
      farthest = Math.max(farthest, ball.x);
    }
    expect(farthest).toBeGreaterThan(103);
    expect(state.kelp.count).toBe(1);
  });

  it('is never grown over by living rock', () => {
    const coral = harbour.layers.list.findIndex(({ regrow }) => regrow !== undefined);
    const grown = (planted: boolean): number => {
      const state = createState(harbour, 1);
      const { world } = state;
      for (let z = 0; z < NZ; z++) for (let x = 0; x < NX; x++) {
        const i = at(x, z);
        // A cove in a straight face.
        const isCliff = z >= Z0 && !(x >= 100 && x <= 110 && z < Z0 + 5);
        world.rock[i] = isCliff ? 38 : Math.min(world.floor[i]!, numbers.highest);
        world.health[i] = isCliff ? 1 : 0;
        world.rockType[i] = coral;
        world.sand[i] = world.water[i] = 0;
      }
      if (planted) stand(state, [105, Z0 + 2]);
      const from = { ...ALL, hamlets: { ...harbour.hamlets, rows: [] } };
      for (let t = 0; t < 60 * TICKS_PER_SECOND; t++) {
        state.tick++;
        stepRegrowth(state, from);
      }
      let all = 0;
      for (let z = Z0; z < Z0 + 5; z++) for (let x = 103; x <= 107; x++) all += world.rock[at(x, z)]! > numbers.highest + 0.01 ? 1 : 0;
      return all;
    };
    expect(grown(false)).toBeGreaterThan(0);
    expect(grown(true)).toBe(0);
  });

  it('slides with the land, and the deep gives it back', () => {
    const state = bay();
    stand(state, [100, 40], [140, DEEP + 2]);
    const { world } = state;
    // A coast that has been carved back far enough to slide.
    for (let z = Z0; z < Z0 + 12; z++) for (let x = 0; x < NX; x++) world.rock[at(x, z)] = world.floor[at(x, z)]!;
    expect(world.rock[at(100, Z0 + 14)]).toBeGreaterThan(CLIFF_TOP);
    const { offset } = state;
    while (state.offset === offset) {
      state.tick++;
      stepCoast(state, harbour);
    }
    expect([state.kelp.count, state.kelp.x[0], state.kelp.z[0], kelpInHand(state, SIX)]).toEqual([1, 100, 39, 5]);
  });

  it('is all in the hand once a crossing has brought the next coast', () => {
    const way = content.wall!;
    const state = createState(content, 1, 701);
    Object.assign(state.upgrades, screen.start.wall.upgrades, { 'kelp.patch': 3 });
    const sim = new Sim(content, state);
    sim.step(HOLD, [{ type: 'plantKelp', x: 60, z: 40 }, { type: 'plantKelp', x: 120, z: 8 }, { type: 'plantKelp', x: 180, z: 30 }]);
    expect(state.kelp.count).toBe(3);
    // The wall falls.
    Object.assign(state.crossing, { stage: 1, ticks: 0, from: 120 });
    const told: string[] = [];
    for (let t = 0; t < 120 * TICKS_PER_SECOND && !told.includes('arrives'); t++) {
      for (const { type } of sim.step(HOLD, [])) told.push(type);
    }
    expect([told.includes('arrives'), state.sea, way.slide.rows > 50]).toEqual([true, 1, true]);
    expect([state.kelp.count, kelpInHand(state, sim.numbers.kelp)]).toEqual([0, 3]);
    expect(told.filter((type) => type === 'kelpReturned').length).toBeGreaterThan(0);
    // And it can be planted there.
    expect(sim.step(HOLD, [{ type: 'plantKelp', x: 60, z: 40 }]).map(({ type }) => type)).toContain('kelpPlanted');
  });

  it('changes nothing as long as there is none on the bed', () => {
    const none = bay(3);
    const before = hashState(none);
    slowInKelp(none, SIX);
    clearInKelp(none, SIX, harbour.cloud.least);
    stepKelp(none, ALL, false, news);
    expect(hashState(none)).toBe(before);
    /** What is in the hand changes nothing either. */
    const played = (kelp: number): number => {
      const state = bay(3, kelp);
      const sim = new Sim(harbour, state);
      const input = randomInput(4);
      for (let t = 0; t < 600; t++) sim.step(input(state.moon, state.tick), []);
      state.upgrades['kelp.patch'] = 0;
      return hashState(state);
    };
    expect(played(6)).toBe(played(0));
  });

  it('is the same again with the same commands, whatever is done with it', () => {
    const run = (): number => {
      const state = bay(5, 6);
      const sim = new Sim(harbour, state);
      const input = randomInput(6);
      for (let t = 0; t < 1500; t++) {
        const commands: Command[] = t % 40 === 0
          ? [{ type: t % 120 === 0 ? 'liftKelp' : 'plantKelp', x: (t * 7) % NX, z: 8 + ((t * 3) % 50) }] : [];
        sim.step(input(state.moon, state.tick), commands);
        const { kelp } = state;
        expect(kelp.count + kelpInHand(state, sim.numbers.kelp)).toBe(6);
        for (const name of ['grown', 'charge', 'rush', 'swayX', 'swayZ', 'light'] as const) {
          expect(kelp[name].every(Number.isFinite)).toBe(true);
        }
      }
      expect(state.kelp.count).toBeGreaterThan(2);
      return hashState(state);
    };
    expect(run()).toBe(run());
  });
});
