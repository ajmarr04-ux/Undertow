import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { leaveBoulder } from '../../src/sim/boulders';
import { stepCoast } from '../../src/sim/coast';
import { CLIFF_TOP, DEEP, NX, NZ, SEA, Z0 } from '../../src/sim/constants';
import type { ReefContent } from '../../src/sim/content';
import { isFloor } from '../../src/sim/crab-paths';
import { CLIMBS } from '../../src/sim/crabs';
import { hashState } from '../../src/sim/hash';
import { putDown } from '../../src/sim/placed';
import { createRandom, nextRandom, seedRandom } from '../../src/sim/random';
import {
  createReefNews, growTo, isGrown, plant, plantedSeeds, reefAt, reefHalfX, reefHalfZ, reefHeight, sandForHeight,
  seedRestFor, seedsInHand, stepReefs, uproot,
} from '../../src/sim/reefs';
import { Sim, type Command } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { createTuning } from '../../src/sim/tuning';
import { randomInput } from './random-input';

const { reef } = content;
/** The numbers with every level of Reef seed, and with Living reef too. */
const FIVE: ReefContent = { ...reef, count: reef.most };
const SPILL: ReefContent = { ...FIVE, chip: { ...reef.chip, spill: true } };
const HOLD = { held: true, moveX: 0, moveZ: 0 };
const at = (x: number, z: number): number => z * NX + x;
const total = (array: Float32Array): number => array.reduce((sum, v) => sum + v, 0);
/** All the loose sand and what the reefs have bound. */
const allSand = ({ world, reefs }: GameState): number => total(world.sand) + total(reefs.sand);
const allGold = ({ world, reefs }: GameState): number =>
  world.sand.reduce((sum, n, i) => sum + n * world.gold[i]!, 0) +
  reefs.sand.reduce((sum, n, k) => sum + n * reefs.gold[k]!, 0);
const heightOf = ({ reefs }: GameState, k = 0): number => reefHeight(reef, reefs.sand[k]!);

/** A coast at rest with reefs that high at these places, and no sand. */
function withReefs(places: readonly (readonly [number, number])[], height = reef.high, seed = 1): GameState {
  const state = createState(content, seed);
  state.upgrades['reef.seed'] = 5;
  state.world.sand.fill(0);
  places.forEach(([x, z], k) => {
    expect(plant(state, FIVE, x, z)).toBe(true);
    if (height > reef.seed) growTo(state, reef, k, sandForHeight(reef, height));
  });
  settle(state);
  return state;
}

/** Lets the bed the water feels be where the ground is, with the sea at rest on it. */
function settle({ world }: GameState): void {
  const { bed, rock, sand, water } = world;
  for (let i = 0; i < bed.length; i++) {
    bed[i] = rock[i]! + sand[i]!;
    water[i] = Math.max(0, SEA - bed[i]!);
  }
}

/** Water over the whole bay that stands so high over the still sea, and goes so fast. */
function sea({ world }: GameState, high: number, speed: number): void {
  const { bed, water, flowX, flowZ } = world;
  for (let i = 0; i < bed.length; i++) water[i] = Math.max(0, SEA + high - bed[i]!);
  flowX.fill(0);
  flowZ.fill(speed);
}

/** Everything that must be true of the reefs and boulders on a coast, whatever has happened. */
function checkReefs(state: GameState): void {
  const { world, reefs, boulders, placed } = state;
  const over = new Uint8Array(NX * NZ);
  for (let k = 0; k < reefs.count; k++) {
    const [x, z] = [reefs.x[k]!, reefs.z[k]!];
    expect(heightOf(state, k)).toBeLessThanOrEqual(reef.high + 0.001);
    expect(heightOf(state, k)).toBeGreaterThanOrEqual(reef.seed);
    expect(x >= reefHalfX(reef) && x < NX - reefHalfX(reef) && z - reefHalfZ(reef) >= DEEP).toBe(true);
    let highest = 0;
    reef.shape.forEach((row, r) => row.forEach((share, c) => {
      if (share === 0) return;
      const i = at(x + c - reefHalfX(reef), z + r - reefHalfZ(reef));
      over[i]!++;
      highest = Math.max(highest, world.coral[i]!);
      // Real rock, under the height where a column would count as cliff.
      expect(world.rock[i]! - world.coral[i]!).toBeGreaterThan(world.floor[i]! - 1.5);
      expect(world.rock[i]).toBeLessThan(CLIFF_TOP);
    }));
    expect(Math.abs(highest - heightOf(state, k))).toBeLessThanOrEqual(reef.tread);
  }
  for (const list of [boulders, placed]) {
    for (let k = 0; k < list.count; k++) {
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const i = at(list.x[k]! + dx, list.z[k]! + dz);
        over[i]! += 10;
        if (!(world.boulder[i]! > 0)) expect([k, i, world.boulder[i]]).toEqual([]);
      }
    }
  }
  for (let i = 0; i < over.length; i++) {
    const right = over[i] === 1 ? world.coral[i]! > 0 : over[i] === 0 || over[i] === 10 ? world.coral[i] === 0 : false;
    if (!right) expect([i, over[i], world.coral[i], world.boulder[i]]).toEqual([]);
  }
}

describe('planting a seed', () => {
  it('takes it from the hand, near where it is let go, and lays it on the bed', () => {
    const state = createState(content, 1);
    const ground = state.world.rock.slice();
    expect(seedsInHand(state, FIVE)).toBe(5);
    expect(plant(state, FIVE, 100, 30)).toBe(true);
    expect(plant(state, FIVE, 101, 30)).toBe(false);
    expect(plant(state, FIVE, 105, 31)).toBe(true);
    expect([plantedSeeds(state), seedsInHand(state, FIVE)]).toEqual([2, 3]);
    checkReefs(state);
    expect(uproot(state, FIVE, 101, 31)).toBe(true);
    expect(uproot(state, FIVE, state.reefs.x[0]!, state.reefs.z[0]!)).toBe(true);
    expect([state.reefs.count, seedsInHand(state, FIVE)]).toEqual([0, 5]);
    expect(state.world.rock).toEqual(ground);
  });

  it('is refused on the cliff, in the deep, outside and with none in the hand, and changes nothing', () => {
    const state = createState(content, 1);
    const before = hashState(state);
    for (const [x, z] of [[100, Z0 + 12], [100, -20], [-40, 30], [NX + 40, 30], [1e9, 1e9], [NaN, 3]] as const) {
      expect(plant(state, FIVE, x, z), `${x}, ${z}`).toBe(false);
    }
    expect(plant(state, reef, 100, 30)).toBe(false);
    expect(hashState(state)).toBe(before);
  });

  it('works through the sim, with one seed for each level bought', () => {
    const state = createState(content, 1);
    state.gold = 100;
    const sim = new Sim(content, state);
    expect(sim.step(HOLD, [{ type: 'plant', x: 100, z: 30 }])).toEqual([{ type: 'crowded' }]);
    expect(sim.step(HOLD, [{ type: 'buy', id: 'reef.seed' }, { type: 'plant', x: 100, z: 30 }])).toEqual([
      { type: 'bought', id: 'reef.seed', level: 1 }, { type: 'planted' },
    ]);
    expect(sim.step(HOLD, [{ type: 'uproot', x: 40, z: 30 }])).toEqual([]);
    expect(sim.step(HOLD, [{ type: 'uproot', x: 100, z: 30 }])).toEqual([{ type: 'uprooted' }]);
    expect(sim.step(HOLD, [{ type: 'plant', x: 100, z: 90 }])).toEqual([{ type: 'crowded' }]);
    expect(seedsInHand(state, sim.numbers.reef)).toBe(1);
  });

  it('can be undone until it has taken root', () => {
    const state = withReefs([[100, 30]], reef.root - 0.2);
    const sand = allSand(state);
    expect(uproot(state, FIVE, 100, 30)).toBe(true);
    expect(allSand(state)).toBeCloseTo(sand, 3);
    const rooted = withReefs([[100, 30]], reef.root + 0.2);
    const before = hashState(rooted);
    expect(uproot(rooted, FIVE, 100, 30)).toBe(false);
    expect(hashState(rooted)).toBe(before);
  });
});

describe('growth', () => {
  /** How high a seed is after so many seconds in water of that speed, with that much sand on the bed. */
  const grown = (speed: number, sand: number, seconds = 90, numbers = content): number => {
    const state = withReefs([[100, 30]], 0);
    const news = createReefNews();
    for (let t = 0; t < seconds * 60; t++) {
      state.tick++;
      // More sand settles all the time.
      if (t % 60 === 0) {
        state.world.sand.fill(sand, 0, at(0, Z0 - 10));
        sea(state, 0, speed);
      }
      stepReefs(state, numbers, news);
    }
    return heightOf(state);
  };

  it('happens in calm water where sand settles, up to 7, and nowhere else', () => {
    const { speed } = reef.grow;
    const heights = {
      'calm with sand': grown(1, 0.5),
      'just calm with sand': grown(speed - 0.2, 0.5),
      'calm without sand': grown(1, 0),
      'just fast with sand': grown(speed + 0.2, 0.5),
      'fast with sand': grown(20, 0.5),
      'fast without sand': grown(20, 0),
    };
    console.log(Object.entries(heights).map(([name, height]) => `${name} ${height.toFixed(2)}`).join(', '));
    expect(heights['calm with sand']).toBeCloseTo(reef.high, 2);
    expect(heights['just calm with sand']).toBeCloseTo(reef.high, 2);
    for (const where of ['calm without sand', 'just fast with sand', 'fast with sand', 'fast without sand'] as const) {
      expect(heights[where], where).toBe(reef.seed);
    }
  });

  it('happens in the real sea too: beside a moon at rest with sand, and not where it swings', () => {
    /** A reef in a sea that the solver moves, with sand that the water carries. */
    const inSea = (swings: boolean, sand: number): number => {
      const state = withReefs([[120, 30]], 0, 2);
      state.world.health.fill(1e9);
      const sim = new Sim(content, state);
      for (let t = 0; t < 60 * 60; t++) {
        if (t % 300 === 0) for (let i = at(0, 24); i < at(0, 37); i++) state.world.sand[i] = Math.max(state.world.sand[i]!, sand);
        const toCoast = Math.floor(t / 65) % 2 === 0;
        const moveZ = (swings ? (toCoast ? 45 : 11) : 11) - state.moon.targetZ;
        sim.step({ held: true, moveX: 120 - state.moon.targetX, moveZ }, []);
      }
      return heightOf(state);
    };
    const [calm, bare, fast] = [inSea(false, 0.6), inSea(false, 0), inSea(true, 0.6)];
    console.log(`a minute in the real sea: calm with sand ${calm.toFixed(2)}, calm and bare ${bare.toFixed(2)}, swings over sand ${fast.toFixed(2)}`);
    expect(calm).toBeGreaterThan(reef.grown);
    expect(bare).toBeLessThan(1);
    expect(fast).toBeLessThan(1);
  }, 5 * 60_000);

  it('is faster with Lime, by what the shop says', () => {
    const after = (level: number): number => {
      const state = createState(content, 1);
      state.upgrades['reef.lime'] = level;
      const tuning = createTuning(content);
      tuning.follow(state);
      return grown(1, 0.5, 10, tuning.numbers) - reef.seed;
    };
    const plain = after(0);
    expect(after(1) / plain).toBeCloseTo(1.25, 1);
    expect(after(5) / plain).toBeCloseTo(2.25, 1);
  });

  it('takes the sand it is made of from the bed, and gives it back when it goes, gold and all', () => {
    const state = withReefs([[100, 30], [112, 31]], 0);
    const { world, reefs } = state;
    for (let i = at(0, DEEP); i < at(0, Z0 - 8); i++) {
      world.sand[i] = 0.3 + 0.2 * ((i * 7) % 5);
      world.gold[i] = 0.05 * ((i * 3) % 7);
    }
    const [sand, gold] = [allSand(state), allGold(state)];
    const news = createReefNews();
    const right = (): void => {
      expect(Math.abs(allSand(state) - sand)).toBeLessThan(0.02);
      expect(Math.abs(allGold(state) - gold)).toBeLessThan(0.02);
      checkReefs(state);
    };
    const run = (steps: number, high: number, speed: number): void => {
      sea(state, high, speed);
      for (let t = 0; t < steps; t++) {
        state.tick++;
        stepReefs(state, { ...content, reef: SPILL }, news);
      }
      right();
    };
    run(60 * 60, 0, 1);
    expect(total(reefs.sand)).toBeGreaterThan(20);
    for (let k = 0; k < 6; k++) {
      run(5, 6, reef.chip.speed + 12);
      run(20 * 60, 0, 1);
    }
    expect(reefs.count).toBeGreaterThan(2);
    // Through the slide of the land, down into the deep, where the sand counts as brought there.
    // No other rock, because that turns into sand where it slides into the open sea.
    const clear = (): void => world.rock.forEach((_, i) => {
      if (world.coral[i] === 0) world.rock[i] = world.floor[i]!;
    });
    clear();
    world.sand.fill(0);
    const bound = total(reefs.sand);
    const all = reefs.count;
    let washed = false;
    for (let row = 1; row <= 60; row++) {
      clear();
      state.tick = row * content.cliff.slide.everyTicks;
      stepCoast(state, content);
      expect(state.offset).toBe(row);
      checkReefs(state);
      if (washed) continue;
      // Up to the moment when the first one breaks up. After that some lies in the deep.
      washed = reefs.count < all;
      expect(Math.abs(allSand(state) - bound), `row ${row}`).toBeLessThan(0.01);
    }
    expect([washed, reefs.count, seedsInHand(state, FIVE)]).toEqual([true, 0, 5]);
    expect(total(world.coral)).toBe(0);
  });
});

describe('pearls', () => {
  /** Lets water of those heights and speeds pass over a coast, one a step. Returns the pearls and chips of each. */
  const pass = (
    state: GameState, waves: readonly (readonly [height: number, speed: number, steps: number])[], numbers = reef,
  ): { pearls: number; chips: number } => {
    const news = createReefNews();
    let [pearls, chips] = [0, 0];
    for (const [high, speed, steps] of waves) {
      for (let t = 0; t < steps; t++) {
        state.tick++;
        sea(state, high, speed);
        stepReefs(state, { ...content, reef: numbers }, news);
        pearls += news.pearls;
        chips += news.chips;
      }
    }
    expect(state.pearls).toBe(pearls);
    return { pearls, chips };
  };
  /** A strong crest that rises, trembles and falls, and the quiet water after it. */
  const crest = [[2, 10, 5], [5, 12, 5], [6, 12, 4], [5.8, 12, 3], [6.1, 12, 3], [4, 10, 3], [0, 8, 107]] as const;

  it('come one for each strong crest, over a grown reef, at ×2 or more', () => {
    const at2 = (height: number, multiplier: number, waves: Parameters<typeof pass>[1]): number => {
      const state = withReefs([[100, 30]], height);
      state.multiplier = multiplier;
      return pass(state, waves).pearls;
    };
    const five = [crest, crest, crest, crest, crest].flat();
    expect(at2(reef.high, 2, crest)).toBe(1);
    expect(at2(reef.high, 2, five)).toBe(5);
    expect(at2(reef.high, 4, five)).toBe(5);
    expect(at2(reef.grown + 0.1, 2, five)).toBe(5);
    expect(at2(reef.high, 1.75, five)).toBe(0);
    expect(at2(reef.grown - 0.1, 3, five)).toBe(0);
    // Weak ones do not count, nor one that never falls.
    expect(at2(reef.high, 3, [[3, 10, 20], [0, 5, 100], [3, 10, 20], [0, 5, 100]])).toBe(0);
    expect(at2(reef.high, 3, [[6, 10, 600]])).toBe(0);
  });

  it('come once for a crest, though the cliff sends it back, and once for each reef it passes', () => {
    const state = withReefs([[100, 30]]);
    state.multiplier = 2;
    // There, and back half a slosh later. Then the next one, on time.
    const there = [[6, 12, 8], [0, 8, 50], [5, 12, 8], [0, 8, 64]] as const;
    expect(pass(state, [there, there, there].flat()).pearls).toBe(3);
    const two = withReefs([[100, 30], [120, 30]]);
    two.multiplier = 2;
    expect(pass(two, crest).pearls).toBe(2);
  });

  it('burst from a reef that a hard surge chips, once for the surge, with lost height', () => {
    const { speed, height, pearls } = reef.chip;
    expect([speed, pearls]).toEqual([40, 3]);
    const surge = (fastest: number) => [[1, fastest, 30], [1, fastest - 3, 10], [1, fastest, 20], [0, 5, 60]] as const;
    const state = withReefs([[100, 30]]);
    expect(pass(state, surge(speed - 0.5))).toEqual({ pearls: 0, chips: 0 });
    expect(heightOf(state)).toBeCloseTo(reef.high, 3);
    const sand = allSand(state);
    const top = state.world.rock[at(100, 30)]!;
    // It goes on for most of a second, and falls below 40 and rises again within that.
    expect(pass(state, surge(speed + 1))).toEqual({ pearls: 3, chips: 1 });
    expect(heightOf(state)).toBeCloseTo(reef.high - height, 3);
    expect(top - state.world.rock[at(100, 30)]!).toBeCloseTo(height, 0);
    expect(allSand(state)).toBeCloseTo(sand, 3);
    checkReefs(state);
    // It is no longer grown, so it has nothing more to give until it has grown back.
    expect(isGrown(state, reef, 0)).toBe(false);
    state.pearls = 0;
    expect(pass(state, surge(speed + 20))).toEqual({ pearls: 0, chips: 0 });
    growTo(state, reef, 0, sandForHeight(reef, reef.high));
    state.reefs.surgeWait[0] = 0;
    expect(pass(state, surge(speed + 20))).toEqual({ pearls: 3, chips: 1 });
  });

  it('burst once for a surge even where a chip leaves the reef grown', () => {
    const small = { ...reef, chip: { ...reef.chip, height: 0.4 } };
    const state = withReefs([[100, 30]]);
    const surge = [[1, 45, 30], [1, 37, 10], [1, 45, 200], [1, 20, 2], [1, 45, 5], [0, 5, 120]] as const;
    // The second one comes after the water has really fallen, and after the wait.
    expect(pass(state, surge, small)).toEqual({ pearls: 6, chips: 2 });
    expect(isGrown(state, small, 0)).toBe(true);
  });

  it('come in the real sea, one a swing on the beat, and are told of', () => {
    const state = withReefs([[120, 26]]);
    state.world.health.fill(1e9);
    state.resonance.level = 2;
    const sim = new Sim(content, state);
    let [told, turn, swings, toCoast] = [0, 0, 0, false];
    while (swings < 24) {
      if (state.tick >= turn) {
        toCoast = !toCoast;
        turn = state.tick + state.resonance.slosh / 2;
        if (toCoast) swings++;
      }
      const events = sim.step({ held: true, moveX: 120 - state.moon.targetX, moveZ: (toCoast ? 45 : 11) - state.moon.targetZ }, []);
      for (const event of events) {
        if (event.type !== 'pearl') continue;
        told += event.pearls;
        expect([event.x, event.z, event.chips]).toEqual([120, 26, 0]);
      }
    }
    console.log(`24 swings on the beat over a grown reef: ${told} pearls`);
    expect(told).toBe(state.pearls);
    // The first swings build up the streak.
    expect(told).toBeGreaterThan(12);
    expect(told).toBeLessThanOrEqual(24);
  }, 5 * 60_000);
});

describe('Living reef', () => {
  it('lets a chipped piece grow into a small new reef near by, up to three, and never takes a seed', () => {
    const state = withReefs([[100, 34]]);
    const news = createReefNews();
    const surge = (numbers: ReefContent): void => {
      growTo(state, reef, 0, sandForHeight(reef, reef.high));
      state.reefs.surgeWait[0] = state.reefs.surging[0] = 0;
      sea(state, 1, -45);
      state.tick++;
      stepReefs(state, { ...content, reef: numbers }, news);
      expect(news.chips).toBe(1);
      checkReefs(state);
    };
    surge(FIVE);
    expect(state.reefs.count).toBe(1);
    surge(SPILL);
    expect([state.reefs.count, state.reefs.wild[1], seedsInHand(state, SPILL)]).toEqual([2, 1, 4]);
    // Where the water went.
    expect(state.reefs.z[1]).toBeLessThan(34);
    expect(heightOf(state, 1)).toBe(reef.seed);
    for (let k = 0; k < 8; k++) surge(SPILL);
    expect(plantedSeeds(state)).toBe(1);
    expect(state.reefs.count).toBeGreaterThan(1);
    expect(state.reefs.count).toBeLessThanOrEqual(1 + reef.wild);
    // It is nobody's seed, so it is not picked up.
    expect(uproot(state, SPILL, state.reefs.x[1]!, state.reefs.z[1]!)).toBe(false);
  });

  it('is what the shop says: as many as there is room for', () => {
    const row = content.upgrades.list.find(({ id }) => id === 'reef.spill')!;
    expect(row.shop!.scale).toBe(reef.wild);
  });
});

describe('reefs, boulders, crabs and falls on one coast', () => {
  it('boulders are not put, rolled or dropped onto a reef, nor seeds onto a boulder', () => {
    const state = withReefs([[100, 30]], 3);
    state.placed.hand = 2;
    // The nearest room beside it.
    expect(putDown(state, content.boulders, 102, 30)).toBe(true);
    checkReefs(state);
    const { placed } = state;
    expect(reefAt(state, reef, placed.x[0]!, placed.z[0]!)).toBe(-1);
    expect(putDown(state, content.boulders, 100, 30)).toBe(false);
    for (let k = 0; k < 10; k++) leaveBoulder(state, content, 94 + k, 34);
    checkReefs(state);
    for (let x = 90; x < 112; x++) {
      const i = seedRestFor(state, reef, x, 30);
      if (i < 0) continue;
      expect(plant(state, FIVE, x, 30)).toBe(true);
      checkReefs(state);
      expect(uproot(state, FIVE, i % NX, Math.floor(i / NX))).toBe(true);
    }
  });

  it('no wave planes a reef down, and a crab walks around it', () => {
    const state = withReefs([[120, 32], [140, 34]], 4, 2);
    state.world.health.fill(1e9);
    state.upgrades['crab.count'] = 6;
    const sim = new Sim({ ...content, reef: { ...reef, grow: { ...reef.grow, rate: 0 } } }, state);
    const input = randomInput(3);
    let [on, walked] = [0, 0];
    for (let t = 0; t < 60 * 60; t++) {
      sim.step(input(state.moon, state.tick), []);
      const { crabs, world } = state;
      for (let k = 0; k < crabs.count; k++) {
        const i = at(Math.floor(crabs.x[k]!), Math.floor(crabs.z[k]!));
        if (world.coral[i]! > 0) on++;
        if (isFloor(world, i) || crabs.doing[k] === CLIMBS) walked++;
      }
    }
    expect([heightOf(state, 0), heightOf(state, 1)]).toEqual([expect.closeTo(4, 2), expect.closeTo(4, 2)]);
    checkReefs(state);
    expect(walked).toBeGreaterThan(5000);
    expect(on / walked).toBeLessThan(0.01);
  }, 5 * 60_000);

  it('does not touch a coast on which there are none', () => {
    const played = (commands: Command[]): number => {
      const state = createState(content, 4);
      const sim = new Sim(content, state);
      const input = randomInput(6);
      for (let t = 0; t < 400; t++) sim.step(input(state.moon, state.tick), t === 100 ? commands : []);
      return hashState(state);
    };
    expect(played([{ type: 'uproot', x: 50, z: 30 }, { type: 'plant', x: 50, z: 30 }])).toBe(played([]));
  });

  it('no seed is ever lost, in random storms with falls, slides, boulders and a hand that plants', () => {
    const count = { slab: 0, washed: 0, planted: 0, uprooted: 0, crowded: 0, placed: 0, chips: 0, pearls: 0, slides: 0, wild: 0 };
    for (const seed of [1, 2, 3]) {
      const state = createState(content, seed, 200);
      const soften = (): void => state.world.health.forEach((h, i) => (state.world.health[i] = Math.min(h, 0.04)));
      state.resonance.level = 6;
      Object.assign(state.upgrades, {
        'boulder.hold': 5, 'moon.mass': 25, 'cliff.salt': 14, 'crab.count': 6, 'reef.seed': 5, 'reef.lime': 5, 'reef.spill': 1,
      });
      for (let x = 30; x < 220; x += 30) leaveBoulder(state, content, x, 40);
      state.placed.hand = 6;
      const sim = new Sim(content, state);
      const input = randomInput(seed + 70);
      const rng = createRandom();
      seedRandom(rng, seed);
      const pick = (n: number): number => Math.floor(nextRandom(rng) * n);
      for (let t = 0; t < 70 * 60; t++) {
        const commands: Command[] = [];
        const roll = nextRandom(rng);
        if (roll < 0.03) commands.push({ type: 'plant', x: pick(NX + 20) - 10, z: pick(3) === 0 ? 4 + pick(4) : pick(60) });
        else if (roll < 0.035) {
          const k = pick(state.reefs.count + 1);
          commands.push({ type: 'uproot', x: state.reefs.x[k] ?? 0, z: state.reefs.z[k] ?? 0 });
        } else if (roll < 0.05) commands.push({ type: 'place', x: pick(NX), z: pick(60) });
        // Some of them get their full height by magic, or a storm of a minute would see none.
        if (t % 400 === 0) for (let k = 0; k < state.reefs.count; k++) growTo(state, reef, k, sandForHeight(reef, reef.high));
        const { offset, pearls } = state;
        let told = 0;
        for (const event of sim.step(input(state.moon, state.tick), commands)) {
          if (event.type === 'pearl') {
            count.chips += event.chips;
            told = event.pearls;
          } else if (event.type in count) count[event.type as 'washed']++;
        }
        expect(state.pearls - pearls).toBe(told);
        count.pearls += told;
        if (state.offset > offset) count.slides++;
        count.wild = Math.max(count.wild, state.reefs.count - plantedSeeds(state));
        const seeds = plantedSeeds(state) + seedsInHand(state, sim.numbers.reef);
        if (seeds !== 5) expect([t, seeds]).toEqual([t, 5]);
        if (t % 60 === 0) {
          checkReefs(state);
          soften();
        }
      }
      checkReefs(state);
    }
    console.log(JSON.stringify(count));
    expect(Math.min(...Object.values(count))).toBeGreaterThan(0);
  }, 10 * 60_000);

  it('gives the same game for the same commands', () => {
    const played = (): number => {
      const state = withReefs([[100, 36], [130, 30]], 6, 5);
      state.resonance.level = 3;
      const sim = new Sim(content, state);
      const input = randomInput(9);
      for (let t = 0; t < 900; t++) sim.step(input(state.moon, state.tick), t === 300 ? [{ type: 'plant', x: 60, z: 34 }] : []);
      expect(state.reefs.count).toBe(3);
      return hashState(state);
    };
    expect(played()).toBe(played());
  });
});

describe('the upgrades', () => {
  it('change the numbers of the sim, and leave them alone with nothing bought', () => {
    const state = createState(content, 1);
    const tuning = createTuning(content);
    tuning.follow(state);
    expect(tuning.numbers.reef).toEqual(reef);
    Object.assign(state.upgrades, { 'reef.seed': 5, 'reef.lime': 5, 'reef.spill': 1 });
    tuning.follow(state);
    expect(tuning.numbers.reef.count).toBe(reef.most);
    expect(tuning.numbers.reef.grow.rate).toBeCloseTo(reef.grow.rate * 2.25, 9);
    expect(tuning.numbers.reef.chip.spill).toBe(true);
  });
});
