import { describe, expect, it } from 'vitest';
import { seas } from '../../src/content';
import { layBall } from '../../src/sim/ball';
import { blow, FORCE, HIGH, LOW, stepErosion, strikeRock } from '../../src/sim/cliff';
import { averageFace, faceRow } from '../../src/sim/coast';
import { CLIFF_TOP, N, NX, NZ, SEA, Z0 } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { hashState } from '../../src/sim/hash';
import { plant } from '../../src/sim/reefs';
import { createResonance, resetResonance, stepResonance } from '../../src/sim/resonance';
import { stepRegrowth } from '../../src/sim/regrowth';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { stepAbrasives } from '../../src/sim/stone-steps';
import { kindOf, layAllVeins } from '../../src/sim/stones';
import { put, withBall } from './stony-coast';
import { withPull } from './ten-minutes';

// How each layer of the second sea falls, and what it does that changes the water.

const HOLD = { held: true, moveX: 0, moveZ: 0 };
const harbour = withBall(seas[1]!);
const [SANDSTONE, SLATE, BASALT, CORAL_STONE] = [0, 1, 2, 3] as const;
const MIDDLE = NX / 2;
const { list } = harbour.layers;

const at = (x: number, z: number) => z * NX + x;
const sum = (array: Float32Array) => array.reduce((all, v) => all + v, 0);
const sandIn = ({ world, abrasives }: GameState) => sum(world.sand) + sum(abrasives.stones.sand);

/** The second sea with no swell, no moon, and no stones that drift in, so that only what a test does moves the water. */
const quiet: Content = {
  ...harbour,
  swell: null,
  moon: withPull(0).moon,
  abrasives: { ...harbour.abrasives, drift: { ...harbour.abrasives.drift, seconds: { min: 1e6, span: 0 } } },
};

/** With one layer that has none of the properties that make it what it is. */
function plain(from: Content, layer: number): Content {
  const { id, metres, hardness } = list[layer]!;
  return { ...from, layers: { ...from.layers, list: list.map((one, k) => (k === layer ? { id, metres, hardness } : one)) } };
}

/** A coast of one kind of rock, whose face is straight at row `row`. */
function coastOf(layer: number, from: Content = quiet, row = Z0): GameState {
  const state = createState(from, 1);
  const { world } = state;
  for (let i = 0; i < N; i++) {
    const isCliff = i >= at(0, row);
    if (!isCliff) world.rock[i] = world.floor[i]!;
    else if (world.rock[i]! <= CLIFF_TOP) world.rock[i] = 38;
    world.health[i] = isCliff ? 1 : 0;
    world.rockType[i] = layer;
    world.bed[i] = world.rock[i]!;
    world.water[i] = Math.max(0, SEA - world.bed[i]!);
  }
  layAllVeins(state, from);
  return state;
}

/** Hangs caps on the face from column 90 on, `long` columns by `deep` rows. */
function hang({ world }: GameState, long: number, deep: number): void {
  const { rock, floor, capBottom, capTop } = world;
  for (let z = Z0; z < Z0 + deep; z++) {
    for (let x = 90; x < 90 + long; x++) {
      capTop[at(x, z)] = rock[at(x, z)]!;
      capBottom[at(x, z)] = SEA + 4;
      rock[at(x, z)] = floor[at(x, z)]!;
    }
  }
}

/** Lets caps fall on a coast. Returns it, how high all that fell was together, and the sand that came of it. */
function fall(from: Content, layer: number): { state: GameState; high: number; sand: number } {
  const state = coastOf(layer, from);
  hang(state, 60, 6);
  const hanging = () => sum(state.world.capTop) - sum(state.world.capBottom);
  const before = hanging();
  const sim = new Sim(from, state);
  for (let t = 0; t < 120; t++) sim.step(HOLD, []);
  // What has gone into the deep since is earned.
  return { state, high: before - hanging(), sand: sandIn(state) + state.sand / from.sand.value };
}

/** `numbers`, with waves that wear this layer as fast as the first chalk. */
function softened(numbers: Content, layer: number): Content {
  const { undercut } = numbers.cliff;
  return { ...numbers, cliff: { ...numbers.cliff, undercut: { ...undercut, rate: undercut.rate * list[layer]!.hardness } } };
}

/** Plays on the beat in front of the middle of a coast, which begins in one layer. */
function play(from: Content, layer: number, seconds: number, each: (state: GameState) => void = () => {}): GameState {
  const metres = list.slice(0, layer).reduce((all, one) => all + one.metres, 0);
  const sim = new Sim(from, createState(from, 1, metres * 2 + 10));
  const { moon, resonance } = sim.state;
  resonance.level = 4;
  let [toCoast, turnAt] = [false, 0];
  for (let t = 0; t < seconds * 60; t++) {
    if (t >= turnAt) {
      toCoast = !toCoast;
      turnAt = t + resonance.slosh / 2;
    }
    sim.step({ held: true, moveX: MIDDLE - moon.targetX, moveZ: (toCoast ? 45 : 11) - moon.targetZ }, []);
    each(sim.state);
  }
  return sim.state;
}

describe('sandstone', () => {
  it('leaves twice the sand, and mud in the water as clay does', () => {
    const [sandy, once] = [fall(quiet, SANDSTONE), fall(plain(quiet, SANDSTONE), SANDSTONE)];
    expect(once.high).toBeGreaterThan(1000);
    expect(once.sand / once.high).toBeCloseTo(quiet.cliff.slab.yield, 2);
    expect(sandy.sand / sandy.high).toBeCloseTo(2 * quiet.cliff.slab.yield, 2);
    expect(sum(once.state.world.cloud)).toBe(0);
    expect(sum(sandy.state.world.cloud)).toBeGreaterThan(50);
  });

  it('builds a bar before the cliff, and the next wave comes over it later and lower', () => {
    const numbers = softened(harbour, SANDSTONE);
    /** The sand that lies between the face and the deep in the columns before the moon. */
    const barOf = ({ world }: GameState): number => {
      let all = 0;
      for (let x = MIDDLE - 15; x <= MIDDLE + 15; x++) for (let z = 20; z < faceRow(world, x); z++) all += world.sand[at(x, z)]!;
      return all;
    };
    let most = 0;
    const kept = { bar: 0, sand: new Float32Array(N), state: createState(numbers, 1) };
    play(numbers, SANDSTONE, 60, (state) => {
      if (state.tick % 60 !== 0 || barOf(state) <= most) return;
      most = barOf(state);
      kept.state = structuredClone(state);
    });
    let less = 0;
    play(plain(numbers, SANDSTONE), SANDSTONE, 60, (state) => {
      if (state.tick % 60 === 0) less = Math.max(less, barOf(state));
    });
    console.log(`most sand before the cliff: ${most.toFixed(0)}, and ${less.toFixed(0)} from rock that leaves once as much`);
    expect(most).toBeGreaterThan(1.3 * less);

    /**
     * One wave from the deep over the bed as it was then, with the sand on it or without: how high it is before the
     * cliff, and the slosh time in seconds that the game itself finds there, which is the time a wave needs.
     */
    const wave = (sandy: boolean): { peak: number; slosh: number } => {
      const state = structuredClone(kept.state);
      const { world } = state;
      if (!sandy) world.sand.fill(0);
      world.cloud.fill(0);
      world.flowX.fill(0);
      world.flowZ.fill(0);
      for (let i = 0; i < N; i++) {
        world.bed[i] = Math.max(world.rock[i]! + world.sand[i]!, 0);
        world.water[i] = Math.max(0, SEA + (i < at(0, 12) ? 5 : 0) - world.bed[i]!);
      }
      // In a cove as deep as this one the game counts no more than `maxTicks`, which would hide the difference.
      const ear = { ...quiet.resonance, slosh: { ...quiet.resonance.slosh, maxTicks: 1000 } };
      let slosh = 0;
      for (let x = MIDDLE - 15; x <= MIDDLE + 15; x++) {
        const resonance = createResonance();
        resetResonance(resonance, ear);
        // It eases toward the new value, so ask many times.
        for (let k = 0; k < 60; k++) stepResonance(resonance, world, x, k * ear.slosh.everyTicks + 1, ear);
        slosh += resonance.slosh / 60 / 31;
      }
      const sim = new Sim({ ...plain(quiet, SANDSTONE), cliff: { ...quiet.cliff, undercut: { ...quiet.cliff.undercut, rate: 0 } } }, state);
      let peak = 0;
      for (let t = 0; t < 150; t++) {
        sim.step(HOLD, []);
        let high = 0;
        for (let x = MIDDLE - 15; x <= MIDDLE + 15; x++) {
          const i = at(x, faceRow(world, x) - 2);
          high += Math.max(0, world.bed[i]! + world.water[i]! - SEA) / 31;
        }
        peak = Math.max(peak, high);
      }
      return { peak, slosh };
    };
    const [over, clear] = [wave(true), wave(false)];
    console.log(`a wave over the bar: ${over.peak.toFixed(2)} high, T ${over.slosh.toFixed(2)} s, without ${clear.peak.toFixed(2)} and ${clear.slosh.toFixed(2)} s`);
    expect(over.slosh).toBeGreaterThan(1.02 * clear.slosh);
    expect(over.peak).toBeLessThan(0.97 * clear.peak);
  });
});

describe('slate', () => {
  const sheet = kindOf(harbour.abrasives, 'sheet');

  it('splits into sheets, and no sand is lost or won by it', () => {
    const { state, high, sand } = fall(quiet, SLATE);
    const { stones } = state.abrasives;
    expect(stones.count).toBeGreaterThan(20);
    for (let k = 0; k < stones.count; k++) expect(stones.kind[k]).toBe(sheet);
    expect(sand / high).toBeCloseTo(quiet.cliff.slab.yield, 2);
  });

  it('skims: a sheet thrown low over the water skips and lands much farther out than a flint', () => {
    /** Rows a stone comes toward the deep, and how often it goes up again from the water. */
    const thrown = (kind: string): { far: number; skips: number } => {
      const state = coastOf(SLATE);
      const k = put(state, quiet, MIDDLE + 0.5, Z0 - 2, { kind, size: 1.5, alongZ: -20, y: SEA + 5 });
      const { stones } = state.abrasives;
      const sim = new Sim(quiet, state);
      let [skips, rising] = [0, false];
      for (let t = 0; t < 180; t++) {
        sim.step(HOLD, []);
        const up = stones.up[k]! > 1;
        if (up && !rising) skips++;
        rising = up;
      }
      return { far: Z0 - 2 - stones.z[k]!, skips };
    };
    const [slate, flint] = [thrown('sheet'), thrown('flint')];
    console.log(`a sheet: ${slate.far.toFixed(1)} rows and ${slate.skips} skips, a flint: ${flint.far.toFixed(1)} and ${flint.skips}`);
    expect(slate.skips).toBeGreaterThanOrEqual(3);
    expect(flint.skips).toBe(0);
    expect(slate.far).toBeGreaterThan(1.5 * flint.far);
  });

  it('gives the water the speed that it loses when it skips', () => {
    const state = coastOf(SLATE);
    put(state, quiet, MIDDLE + 0.5, 40, { kind: 'sheet', size: 2, alongZ: -40, y: SEA - 0.1 });
    state.abrasives.stones.up[state.abrasives.stones.count - 1] = -3;
    expect(sum(state.world.flowZ)).toBe(0);
    stepAbrasives(state, quiet);
    expect(sum(state.world.flowZ)).toBeLessThan(0);
  });
});

describe('basalt', () => {
  const { hurtFrom } = list[BASALT]!;
  /** Nothing before its foot, and water that hits it as hard as it can. */
  const beaten = (multiplier: number): GameState => {
    const state = coastOf(BASALT);
    state.multiplier = multiplier;
    state.world.energy.fill(400);
    return state;
  };
  /** Rows of low rock that waves plane down, too. */
  const shelf = (state: GameState): void => {
    for (let x = 0; x < NX; x++) state.world.rock[at(x, Z0 - 1)] = SEA - 2;
  };
  const rockOf = ({ world }: GameState) => ({ health: world.health.slice(), rock: world.rock.slice(), cap: world.capTop.slice() });

  it('is hurt from x2.5 on, as the spec says', () => expect(hurtFrom).toBe(2.5));

  it.each([1, 1.75, 2.25, 2.49])('takes no damage from any wave at x%f', (multiplier) => {
    const state = beaten(multiplier);
    shelf(state);
    const before = rockOf(state);
    for (let t = 0; t < 1200; t++) stepErosion(state, quiet);
    expect(rockOf(state)).toEqual(before);
  });

  it('nor from stones or the iron ball', () => {
    for (const layer of [BASALT, SLATE]) {
      const state = coastOf(layer);
      state.multiplier = 2.25;
      const before = rockOf(state);
      for (let n = 0; n < 50; n++) {
        blow[FORCE] = 200;
        blow[LOW] = SEA - 2;
        blow[HIGH] = SEA;
        strikeRock(state, quiet, at(20 + n * 4, Z0));
        // A stone that is not stopped by what it broke would not bounce.
        if (layer === BASALT) expect(blow[FORCE]).toBe(0);
      }
      if (layer === BASALT) expect(rockOf(state)).toEqual(before);
      else expect(rockOf(state)).not.toEqual(before);
    }
  });

  it.each([2.5, 4])('and is worn by the same waves and stones at x%f', (multiplier) => {
    const state = beaten(multiplier);
    shelf(state);
    const before = rockOf(state);
    for (let t = 0; t < 60; t++) stepErosion(state, quiet);
    expect(sum(state.world.health)).toBeLessThan(sum(before.health));
    expect(state.world.rock[at(MIDDLE, Z0 - 1)]).toBeLessThan(SEA - 2);
    const struck = coastOf(BASALT);
    struck.multiplier = multiplier;
    blow[FORCE] = 200;
    blow[LOW] = SEA - 2;
    blow[HIGH] = SEA;
    strikeRock(struck, quiet, at(MIDDLE, Z0));
    expect(struck.world.health[at(MIDDLE, Z0)]).toBeLessThan(1);
  });

  it('in play, no basalt loses health in a step below x2.5, with stones and the ball in the water', () => {
    const numbers = softened(harbour, BASALT);
    const sim = new Sim(numbers, createState(numbers, 1, 460));
    const { state } = sim;
    const { moon, resonance, world } = state;
    // It may reach x3, and keeps losing it: every third swing is out of time.
    resonance.level = 2;
    layBall(state, numbers.abrasives.ball, MIDDLE, 40);
    for (let k = 0; k < 60; k++) put(state, numbers, MIDDLE - 30 + k + 0.5, 44.5);
    let [toCoast, turnAt, swings, low, high, hurt] = [false, 0, 0, 0, 0, 0];
    const before = new Float32Array(N);
    for (let t = 0; t < 120 * 60; t++) {
      if (t >= turnAt) {
        toCoast = !toCoast;
        turnAt = t + resonance.slosh * (swings++ % 24 > 17 ? 0.9 : 0.5);
      }
      before.set(world.health);
      const offset = state.offset;
      sim.step({ held: true, moveX: MIDDLE - moon.targetX, moveZ: (toCoast ? 45 : 11) - moon.targetZ }, []);
      let worn = false;
      if (state.offset === offset) for (let i = 0; i < N; i++) if (world.rockType[i] === BASALT && world.health[i]! < before[i]!) worn = true;
      if (state.multiplier < 2.5) {
        low++;
        expect(worn).toBe(false);
      } else {
        high++;
        if (worn) hurt++;
      }
    }
    console.log(`${low} steps below x2.5 and ${high} from there on, in ${hurt} of which basalt was hurt`);
    expect(low).toBeGreaterThan(1000);
    expect(hurt).toBeGreaterThan(100);
  });
});

describe('coral stone', () => {
  const { regrow } = list[CORAL_STONE]!;
  /** A coast with a cove two rows deep, where the rock has gone down to the bed and its back is half worn. */
  const broken = (row = Z0): GameState => {
    const state = coastOf(CORAL_STONE, quiet, row + 2);
    const { world } = state;
    for (let x = 0; x < NX; x++) {
      if (x > 100 && x < 140) world.health[at(x, row + 2)] = 0.6;
      else {
        for (const z of [row, row + 1]) {
          world.rock[at(x, z)] = world.bed[at(x, z)] = 38;
          world.health[at(x, z)] = 1;
          world.water[at(x, z)] = 0;
        }
      }
    }
    world.ore.fill(1);
    return state;
  };
  const grow = (state: GameState, seconds: number, from: Content = quiet): void => {
    for (let t = 0; t < seconds * 60; t++) {
      state.tick++;
      stepRegrowth(state, from);
    }
  };
  const cove = at(120, Z0 + 1);

  it('grows back where the sea leaves it alone, slowly, up to where the coast is', () => {
    const state = broken();
    const { world } = state;
    const bottom = world.rock[cove]!;
    grow(state, 20);
    expect(world.health[at(120, Z0 + 2)]).toBeGreaterThan(0.6);
    expect(world.rock[cove]).toBeGreaterThan(bottom);
    expect(world.rock[cove]).toBeLessThan(bottom + 5);
    grow(state, 600);
    expect(world.rock[cove]).toBeGreaterThan(CLIFF_TOP);
    expect(world.health[at(120, Z0 + 2)]).toBe(1);
    // What grows holds no gold, and nothing grows out past the average of the coast.
    expect(world.ore[cove]).toBe(0);
    expect(faceRow(world, 120)).toBeGreaterThanOrEqual(Z0);
    expect(averageFace(world)).toBeGreaterThanOrEqual(Z0);
  });

  it('closes its undercuts, and then carries again what hangs there', () => {
    const state = broken();
    const { world } = state;
    // In front of it the last of the rock hangs over a notch.
    world.capTop[cove] = 38;
    world.capBottom[cove] = SEA + 4;
    world.capTop[at(122, Z0 + 1)] = 38;
    world.capBottom[at(122, Z0 + 1)] = SEA + 4;
    world.capSpeed[at(122, Z0 + 1)] = -5;
    const falls = world.rock[at(122, Z0 + 1)];
    grow(state, 20);
    expect(world.capTop[cove]).toBe(38);
    expect(world.rock[cove]).toBeLessThan(world.capBottom[cove]!);
    grow(state, 180);
    expect([world.capTop[cove], world.capBottom[cove]]).toEqual([0, 0]);
    expect(world.rock[cove]).toBe(38);
    expect(world.health[cove]).toBeGreaterThan(0);
    // But not under what is falling.
    expect(world.rock[at(122, Z0 + 1)]).toBe(falls);
  });

  it('does not where waves run over it, and no other rock does', () => {
    const wild = broken();
    wild.world.energy.fill(regrow!.calm + 1);
    const before = wild.world.rock.slice();
    grow(wild, 60);
    expect(wild.world.rock).toEqual(before);
    const other = broken();
    other.world.rockType.fill(SANDSTONE);
    const still = other.world.rock.slice();
    grow(other, 60);
    expect(other.world.rock).toEqual(still);
  });

  it('never grows over what lies there, and never before the wall', () => {
    const state = broken();
    const { world } = state;
    const places = [104, 108, 112, 116, 124, 128, 132, 136];
    const spot = (k: number) => at(places[k]!, Z0 + 1);
    world.boulder[spot(0)] = 2;
    world.coral[spot(1)] = 1;
    world.ruin[spot(2)] = 1;
    world.post[spot(3)] = 1;
    world.sand[spot(4)] = regrow!.sand + 0.1;
    put(state, quiet, places[5]! + 0.5, Z0 + 1.5);
    Object.assign(state.wood, { count: 1 });
    state.wood.x[0] = places[6]! + 0.5;
    state.wood.z[0] = Z0 + 1.5;
    state.abrasives.raised[spot(7)] = 1;
    const before = places.map((_, k) => world.rock[spot(k)]!);
    const free = world.rock[cove]!;
    grow(state, 30);
    expect(places.map((_, k) => world.rock[spot(k)]!)).toEqual(before);
    expect(world.rock[cove]).toBeGreaterThan(free);

    const reefed = broken();
    const seeded: Content = { ...quiet, reef: { ...quiet.reef, count: 1 } };
    // A seed as near to the cliff as one may lie.
    let row = Z0 + 1;
    while (row > 30 && !plant(reefed, seeded.reef, 120, row)) row--;
    expect(reefed.reefs.count).toBe(1);
    const halfZ = (quiet.reef.shape.length - 1) / 2;
    const under = reefed.world.rock.slice(at(0, row - halfZ), at(0, row + halfZ + 1));
    grow(reefed, 60, seeded);
    const after = reefed.world.rock.slice(at(0, row - halfZ), at(0, row + halfZ + 1));
    for (let z = 0; z <= 2 * halfZ; z++) for (let x = 117; x <= 123; x++) expect(after[at(x, z)]).toBe(under[at(x, z)]);

    // The last row before the wall, once it has been cleared, stays clear.
    const last = coastOf(CORAL_STONE, quiet, NZ);
    const metres = list.reduce((all, one) => all + one.metres, 0);
    last.offset = metres * 2 - 60;
    for (let i = at(0, 60); i < N; i++) {
      last.world.rock[i] = 38;
      last.world.health[i] = 1;
    }
    const floor = last.world.rock.slice();
    grow(last, 60);
    expect(last.world.rock).toEqual(floor);
  });

  it('keeps no player from getting on, and the coast falls back little when it is left alone', () => {
    const numbers = softened(harbour, CORAL_STONE);
    const state = play(numbers, CORAL_STONE, 60);
    const reached = state.offset + averageFace(state.world);
    expect(reached).toBeGreaterThan(play(numbers, CORAL_STONE, 1).offset + Z0 + 5);
    const alone = new Sim(still(numbers), state);
    for (let t = 0; t < 5 * 60 * 60; t++) alone.step(HOLD, []);
    const now = state.offset + averageFace(state.world);
    console.log(`left alone for 5 minutes the coast came back ${(reached - now).toFixed(2)} rows of ${reached.toFixed(0)}`);
    expect(reached - now).toBeLessThan(6);
  });

  const still = (from: Content): Content => ({ ...from, moon: withPull(0).moon });
});

it('the same coast of each layer plays the same twice', () => {
  for (const layer of [SANDSTONE, SLATE, BASALT, CORAL_STONE]) {
    const numbers = softened(harbour, layer);
    expect(hashState(play(numbers, layer, 15))).toBe(hashState(play(numbers, layer, 15)));
  }
});
