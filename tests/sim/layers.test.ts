import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { leaveBoulder } from '../../src/sim/boulders';
import { stepErosion } from '../../src/sim/cliff';
import { stepCloud, createCloudScratch } from '../../src/sim/cloud';
import { stepCoast } from '../../src/sim/coast';
import { CLIFF_TOP, N, NX, SEA, Z0 } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { hashState } from '../../src/sim/hash';
import { createResonance, resetResonance, stepResonance } from '../../src/sim/resonance';
import { Sim } from '../../src/sim/sim';
import { buildWorld, createState, type GameState } from '../../src/sim/state';
import { randomInput } from './random-input';
import { STRONGEST, withPull } from './ten-minutes';

// How each layer of the first sea falls, and what it leaves behind that changes the water.

const HOLD = { held: true, moveX: 0, moveZ: 0 };
const NO_PULL = withPull(0);
const [CHALK, FLINT, CLAY, IRONSTONE] = [0, 1, 2, 3];
const { wide, high, most } = content.boulders;

const at = (x: number, z: number) => z * NX + x;
const total = (array: Float32Array) => array.reduce((sum, v) => sum + v, 0);
const capHeight = ({ world }: GameState) => total(world.capTop) - total(world.capBottom);

/** A coast of one kind of rock, whose face is straight at row `Z0`. */
function coastOf(layer: number, seed = 1): GameState {
  const state = createState(content, seed);
  const { world } = state;
  for (let i = 0; i < N; i++) {
    const isCliff = i >= at(0, Z0);
    if (!isCliff) world.rock[i] = world.floor[i]!;
    else if (world.rock[i]! <= CLIFF_TOP) world.rock[i] = 38;
    world.health[i] = isCliff ? 1 : 0;
    world.rockType[i] = layer;
    world.bed[i] = world.rock[i]!;
    world.water[i] = Math.max(0, SEA - world.bed[i]!);
  }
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

/** Lets what hangs too far fall and land, with no moon. Returns the sizes of the slabs. */
function letFall(state: GameState, seconds = 2): number[] {
  const sim = new Sim(NO_PULL, state);
  const slabs: number[] = [];
  for (let t = 0; t < seconds * 60; t++) {
    for (const event of sim.step(HOLD, [])) if (event.type === 'slab') slabs.push(event.columns);
  }
  return slabs;
}

/** `numbers`, with waves that wear this layer as fast as the first chalk. */
function softened(numbers: Content, layer: number): Content {
  const { hardness } = numbers.layers.list[layer]!;
  const { undercut } = numbers.cliff;
  const rate = undercut.rate * hardness;
  return { ...numbers, cliff: { ...numbers.cliff, undercut: { ...undercut, rate } } };
}

/** Plays on the beat for a while in front of the middle. */
function playIn(layer: number, seconds: number, offset: number): { sim: Sim; slabs: number[] } {
  const numbers = softened(content, layer);
  const sim = new Sim(numbers, createState(numbers, 1, offset));
  const { moon, resonance } = sim.state;
  resonance.level = 2;
  const slabs: number[] = [];
  let toCoast = false;
  let turnAt = 0;
  for (let t = 0; t < seconds * 60; t++) {
    if (t >= turnAt) {
      toCoast = !toCoast;
      turnAt = t + resonance.slosh / 2;
    }
    const events = sim.step({ held: true, moveX: 0, moveZ: (toCoast ? 45 : 11) - moon.targetZ }, []);
    for (const event of events) if (event.type === 'slab') slabs.push(event.columns);
  }
  return { sim, slabs };
}

describe('chalk', () => {
  it('falls in clean slabs: they leave sand, and nothing else', () => {
    const { sim, slabs } = playIn(CHALK!, 30, 20);
    expect(slabs.length).toBeGreaterThan(5);
    expect(sim.state.boulders.count).toBe(0);
    expect(total(sim.state.world.boulder)).toBe(0);
    expect(total(sim.state.world.cloud)).toBe(0);
  });
});

describe('flint chalk', () => {
  /** The boulders on a coast, by what is in the grid and not by the list. */
  const boulderColumns = ({ world: { boulder } }: GameState) => boulder.filter((v) => v > 0).length;

  it('leaves boulders where it falls, 3 by 3 columns and 5 high', () => {
    const state = coastOf(FLINT!);
    hang(state, 60, 6);
    const hanging = capHeight(state);
    letFall(state);
    const { boulders, world } = state;
    expect(capHeight(state)).toBeLessThan(hanging / 2);
    expect(boulders.count).toBeGreaterThan(1);
    expect(boulderColumns(state)).toBe(boulders.count * 9);
    expect([wide, high]).toEqual([3, 5]);
    for (let k = 0; k < boulders.count; k++) {
      const [x, z] = [boulders.x[k]!, boulders.z[k]!];
      const tops = new Set<number>();
      let least = Infinity;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const i = at(x + dx, z + dz);
          tops.add(world.rock[i]!);
          least = Math.min(least, world.boulder[i]!);
          expect(world.rock[i]! - world.boulder[i]!).toBeGreaterThanOrEqual(world.floor[i]!);
        }
      }
      expect(tops.size).toBe(1);
      expect(Math.round(least)).toBe(high);
      expect([...tops][0]).toBeLessThanOrEqual(CLIFF_TOP);
    }
  });

  it('leaves them in play too, and the same coast leaves the same ones', () => {
    const { sim, slabs } = playIn(FLINT!, 30, 200);
    expect(slabs.length).toBeGreaterThan(5);
    expect(sim.state.boulders.count).toBeGreaterThan(3);
    expect(hashState(playIn(FLINT!, 30, 200).sim.state)).toBe(hashState(sim.state));
  });

  it('changes the water: waves break over a boulder and hit the rock behind it harder', () => {
    /** How hard the water hits behind a boulder at the foot of the cliff, or where there is none. */
    const force = (boulder: boolean): number => {
      const state = coastOf(FLINT!);
      if (boulder) leaveBoulder(state, content, 120, Z0 - 6);
      // Whole rock, so that only the boulder is different.
      state.world.health.fill(1e9);
      const sim = new Sim(content, state);
      let sum = 0;
      for (let t = 0; t < 600; t++) {
        sim.step({ held: true, moveX: 0, moveZ: (t % 140 < 70 ? 45 : 11) - state.moon.targetZ }, []);
        for (let x = 119; x <= 121; x++) sum += state.world.energy[at(x, Z0 - 1)]! ** 2;
      }
      return sum;
    };
    const share = force(true) / force(false);
    console.log(`behind a boulder water hits with ${share.toFixed(2)} times the force`);
    expect(share).toBeGreaterThan(1.2);
  });

  it('leaves boulders that waves do not wear down', () => {
    const { sim } = playIn(FLINT!, 25, 200);
    const { boulders, world } = sim.state;
    expect(boulders.count).toBeGreaterThan(0);
    const heights = Array.from({ length: boulders.count }, (_, k) =>
      world.boulder[at(boulders.x[k]!, boulders.z[k]!)]!);
    for (const height of heights) expect(height).toBeGreaterThanOrEqual(high - 0.5);
  });

  it('does not change what the bay calls its slosh time', () => {
    const slosh = (boulder: boolean): number => {
      const state = coastOf(FLINT!);
      if (boulder) leaveBoulder(state, content, 120, Z0 - 6);
      const { world } = state;
      world.bed.set(world.rock);
      const resonance = createResonance();
      resetResonance(resonance, content.resonance);
      for (let t = 1; t < 1500; t += 30) stepResonance(resonance, world, 120, t, content.resonance);
      return resonance.slosh;
    };
    expect(slosh(true)).toBeCloseTo(slosh(false), 3);
  });

  it('lets boulders slide with the land, and they break up before the open sea', () => {
    const state = coastOf(FLINT!);
    leaveBoulder(state, content, 100, 30);
    leaveBoulder(state, content, 140, 40);
    const { boulders, world } = state;
    // The rest of the coast is far enough back that the land slides.
    for (let i = at(0, Z0); i < at(0, Z0 + 20); i++) world.rock[i] = world.floor[i]!;
    const before = world.floor.slice();
    let sand = 0;
    for (let row = 1; row <= 8; row++) {
      state.tick = row * content.cliff.slide.everyTicks;
      stepCoast(state, content);
      expect(state.offset).toBe(row);
      const old = boulders.count === 2 ? 1 : 0;
      expect(boulders.z[old]).toBe(40 - row);
      expect(boulderColumns(state)).toBe(boulders.count * 9);
      if (boulders.count === 1 && sand === 0) sand = total(world.sand);
    }
    expect(boulders.count).toBe(1);
    expect(sand).toBeCloseTo(9 * high * content.cliff.slide.clearYield, 3);
    expect(world.floor).toEqual(before);
    // Under a boulder that has gone, the sea bed is what it was.
    for (let i = at(0, 0); i < at(0, 30); i++) expect(world.rock[i]).toBe(world.floor[i]);
  });

  it('never has more boulders than the limit: the oldest makes room', () => {
    const state = coastOf(FLINT!);
    for (let k = 0; k <= most; k++) leaveBoulder(state, content, 4 + 4 * (k % 50), 46 - 4 * Math.floor(k / 50));
    const { boulders } = state;
    expect(boulders.count).toBe(most);
    expect(boulderColumns(state)).toBe(most * 9);
    expect(boulders.x[0]).toBe(8);
    expect(boulders.x[most - 1]).toBe(4 + 4 * most);
    buildWorld(state, content, 7);
    expect(hashState(state)).toBe(hashState(createState(content, 7)));
  });
});

describe('packed clay', () => {
  /** Wears one column of the face with steady waves until it is gone. */
  function wearDown(layer: number) {
    // Without luck, so that two kinds of rock can be compared.
    const { undercut } = content.cliff;
    const luck = { min: 1, span: 0 };
    const numbers = { ...content, cliff: { ...content.cliff, undercut: { ...undercut, luck } } };
    const state = coastOf(layer);
    const { world } = state;
    const i = at(100, Z0);
    const front = at(100, Z0 - 1);
    const tops: number[] = [];
    let steps = 0;
    for (; world.health[i]! > 0 && steps < 1e5; steps++) {
      world.energy[front] = 13;
      state.tick++;
      stepErosion(state, numbers);
      tops.push(world.rock[i]!);
    }
    return { state, tops, steps, i, front };
  }

  it('slumps without undercutting: it sinks as it wears, and no cap ever hangs', () => {
    const { state, tops, i } = wearDown(CLAY!);
    const { rock, capTop, health } = state.world;
    const start = coastOf(CLAY!).world.rock[i]!;
    // Every blow makes it lower, and it is cliff until it is gone.
    for (let k = 1; k < tops.length; k++) expect(tops[k]).toBeLessThan(tops[k - 1]!);
    expect(tops[Math.floor(tops.length / 2)]).toBeLessThan(start - 4);
    expect(tops.at(-2)).toBeGreaterThan(CLIFF_TOP);
    expect(health[i]).toBeLessThanOrEqual(0);
    expect(rock[i]).toBeLessThan(SEA - 4);
    expect(total(capTop)).toBe(0);

    const { sim, slabs } = playIn(CLAY!, 30, 400);
    expect(sim.state.world.rock.some((top, k) => top < createState(content, 1, 400).world.rock[k]! - 10)).toBe(true);
    expect(slabs).toEqual([]);
    expect(total(sim.state.world.capTop)).toBe(0);
  });

  it('is as hard as the spec says, and gives as much sand as a falling cap', () => {
    const clay = wearDown(CLAY!);
    const chalk = wearDown(CHALK!);
    expect(clay.steps / chalk.steps).toBeCloseTo(3.6, 1);
    // Down to 4 above the sea it is what a cap yields, and the rest is what a notch does.
    const start = coastOf(CLAY!).world.rock[clay.i]!;
    const { slab, undercut } = content.cliff;
    expect(total(clay.state.world.sand)).toBeCloseTo((start - SEA - 4) * slab.yield + undercut.yield, 3);
  });

  it('clouds the water, which carries the mud along until it settles', () => {
    const worn = wearDown(CLAY!);
    expect(worn.state.world.cloud[worn.front]).toBeGreaterThan(0.5);
    expect(total(wearDown(CHALK!).state.world.cloud)).toBe(0);
    const { sim } = playIn(CLAY!, 20, 400);
    const { cloud } = sim.state.world;
    const clouded = (from: number, to: number): number =>
      cloud.slice(at(0, from), at(0, to)).filter((v) => v > 0.1).length;
    console.log(`clouded columns: ${clouded(0, 78)}, ${clouded(0, Z0 - 10)} of them far from the cliff`);
    expect(clouded(0, 78)).toBeGreaterThan(200);
    // Mud is only made at the cliff, so out here the water has brought it.
    expect(clouded(0, Z0 - 10)).toBeGreaterThan(20);
    expect(Math.max(...cloud)).toBeLessThanOrEqual(1);
    // Nothing more slumps while the water does what it does now.
    const scratch = createCloudScratch();
    const steps = 6 * content.cloud.settleSeconds * 60;
    for (let t = 0; t < steps; t++) stepCloud(sim.state.world, content.cloud, content.water, scratch);
    // Not a trace is left, so the bay is as clear as before.
    expect(total(cloud)).toBe(0);
  });

  it('makes waves lose 15% more energy while the water is clouded', () => {
    const numbers: Content = { ...NO_PULL, cloud: { ...content.cloud, settleSeconds: 1e9 } };
    /** Logarithm of the share of its energy that a wave has left after 2 s in a flat bay. */
    const lost = (mud: number, moving = true): number => {
      const state = createState(numbers, 1);
      const { world } = state;
      for (const ground of [world.floor, world.rock, world.bed]) ground.fill(6);
      world.health.fill(0);
      world.cloud.fill(mud);
      for (let i = 0; i < N; i++) {
        world.water[i] = SEA - 6 + 0.5 * Math.cos((Math.PI * ((i % NX) + 0.5)) / 60);
      }
      const energy = (): number => {
        let sum = 0;
        for (let i = 0; i < 78 * NX; i++) {
          sum += 180 * (world.water[i]! - 12) ** 2 + 12 * (world.flowX[i]! ** 2 + world.flowZ[i]! ** 2);
        }
        return sum;
      };
      const before = energy();
      const sim = new Sim(numbers, state);
      for (let t = 0; t < 120 && moving; t++) sim.step(HOLD, []);
      return -Math.log(energy() / before);
    };
    const clear = lost(0);
    const clouded = lost(1);
    console.log(`energy lost in 2 s: ${clear.toFixed(3)} clear, ${clouded.toFixed(3)} clouded`);
    expect(clouded / clear).toBeGreaterThan(1.12);
    expect(clouded / clear).toBeLessThan(1.18);
    // Half the mud, half as much more.
    expect((lost(0.5) - clear) / (clouded - clear)).toBeCloseTo(0.5, 1);
  });

  it('leaves clear water alone, to the last bit', () => {
    const { world } = coastOf(CLAY!);
    world.flowX.fill(3);
    const before = world.flowX.slice();
    stepCloud(world, content.cloud, content.water, createCloudScratch());
    expect(world.flowX).toEqual(before);
  });
});

describe('ironstone', () => {
  it('hangs where chalk falls, and then falls in bigger slabs', () => {
    const fall = (layer: number, deep: number): number => {
      const state = coastOf(layer);
      hang(state, 80, deep);
      return Math.max(0, ...letFall(state));
    };
    expect(fall(CHALK!, 5)).toBeGreaterThan(20);
    // Chalk hangs 2 to 4.4 columns, ironstone 3 to 6.6.
    expect(fall(IRONSTONE!, 3)).toBe(0);
    expect(fall(IRONSTONE!, 7)).toBeGreaterThan(1.5 * fall(CHALK!, 7));

    const mean = (sizes: number[]) => sizes.reduce((sum, n) => sum + n, 0) / sizes.length;
    const iron = playIn(IRONSTONE!, 40, 590).slabs;
    const chalk = playIn(CHALK!, 40, 20).slabs;
    console.log(`slabs: ironstone ${mean(iron).toFixed(0)} columns, chalk ${mean(chalk).toFixed(0)}`);
    expect(mean(iron)).toBeGreaterThan(1.5 * mean(chalk));
  });

  it('throws big splash waves out into the bay', () => {
    /** How high the wave of one fall still is when it has nearly crossed the bay. */
    const wave = (layer: number): number => {
      const state = coastOf(layer);
      hang(state, 40, 7);
      const { water, bed } = state.world;
      const sim = new Sim(NO_PULL, state);
      let highest = 0;
      for (let t = 0; t < 120; t++) {
        sim.step(HOLD, []);
        for (let x = 95; x < 125; x++) {
          const i = at(x, 15);
          highest = Math.max(highest, bed[i]! + water[i]! - SEA);
        }
      }
      return highest;
    };
    const [iron, chalk] = [wave(IRONSTONE!), wave(CHALK!)];
    console.log(`splash waves: ironstone ${iron.toFixed(1)} high, chalk ${chalk.toFixed(1)}`);
    expect(iron).toBeGreaterThan(1.3 * chalk);
  });
});

it.each([[FLINT!, 200], [CLAY!, 400], [IRONSTONE!, 600]])(
  'layer %i keeps the water in the bay at the strongest pull',
  (layer, offset) => {
    const numbers = softened(withPull(STRONGEST), layer);
    const sim = new Sim(numbers, createState(numbers, 1, offset));
    const { water, bed, flowX, flowZ } = sim.state.world;
    const input = randomInput(1);
    for (let t = 1; t <= 2400; t++) {
      sim.step(input(sim.state.moon, t), []);
      if (t % 20 !== 0) continue;
      const still = bed.reduce((sum, height) => sum + Math.max(0, SEA - height), 0);
      // Not a number, or less or more than 3% away.
      expect(Math.abs(total(water) / still - 1)).toBeLessThan(0.03);
      for (const speeds of [flowX, flowZ]) {
        expect(speeds.every((v) => Math.abs(v) <= content.water.maxSpeed)).toBe(true);
      }
    }
    expect(sim.state.offset).toBeGreaterThan(offset);
  },
);
