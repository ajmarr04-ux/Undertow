import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { placeRows } from '../../src/sim/building-rows';
import { canPlace, emptyBuilding, goneUnder, placeBuilding, stepBuildings } from '../../src/sim/buildings';
import { createSlabScratch, stepSlabs } from '../../src/sim/cliff';
import { faceRow, stepCoast } from '../../src/sim/coast';
import { CLIFF_TOP, NX, NZ, SEA, Z0 } from '../../src/sim/constants';
import type { BuildingsContent } from '../../src/sim/content';
import { isFloor } from '../../src/sim/crab-paths';
import { hashState } from '../../src/sim/hash';
import { plant } from '../../src/sim/reefs';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { piecesOf } from '../../src/sim/wood';
import { playOnBeat, stayer } from './players';
import { randomInput } from './random-input';

const { buildings: numbers } = content;
const HOLD = { held: true, moveX: 0, moveZ: 0 };
const at = (x: number, z: number): number => z * NX + x;
const total = (array: Float32Array): number => array.reduce((sum, v) => sum + v, 0);
const styleOf = (id: string): number => numbers.styles.findIndex((style) => style.id === id);

/** A coast with a straight, level cliff from `Z0`, and the sea at rest in front of it. */
function levelCoast(top = 38): GameState {
  const state = createState(content, 1);
  const { rock, floor, bed, water, health, sand } = state.world;
  for (let i = 0; i < rock.length; i++) {
    rock[i] = i >= at(0, Z0) ? top : floor[i]!;
    health[i] = Number(i >= at(0, Z0));
    sand[i] = 0;
    bed[i] = rock[i]!;
    water[i] = Math.max(0, SEA - bed[i]!);
  }
  return state;
}

/** Lets the land slide one row. */
function slideRow(state: GameState): void {
  const { offset } = state;
  state.tick = 0;
  // The face is past where it is kept, whatever the coast looks like.
  stepCoast(state, { ...content, cliff: { ...content.cliff, slide: { ...content.cliff.slide, past: -Infinity } } });
  expect(state.offset).toBe(offset + 1);
}

/** Puts one building at (100, z). */
function build(state: GameState, id: string, size = 0, z = 60, from: BuildingsContent = numbers): number {
  return placeBuilding(state, from, { style: styleOf(id), size, x: 100, z, look: 5, home: true });
}

/** Takes the first `count` columns under the building away, from the front. */
function dig(state: GameState, count: number, k = 0): void {
  const { x, z, style, size } = state.buildings;
  const { wide } = numbers.styles[style[k]!]!.sizes[size[k]!]!;
  for (let n = 0; n < count; n++) {
    const i = at(x[k]! + (n % wide), z[k]! + Math.floor(n / wide));
    state.world.rock[i] = state.world.floor[i]!;
  }
}

describe('a building', () => {
  it('stands only on whole, level cliff with room for it', () => {
    const state = levelCoast();
    const plan = { style: styleOf('hut'), size: 0, x: 100, z: 60, look: 1, home: false };
    expect(placeBuilding(state, numbers, plan)).toBe(0);
    expect(state.buildings.base[0]).toBe(38);
    // On it, beside it, over the edge, out of the coast, at half a column, and of no kind.
    const canAt = (more: object): boolean => canPlace(state, numbers, { ...plan, ...more });
    expect(canAt({ x: 104 })).toBe(false);
    expect(canAt({ x: 105 })).toBe(true);
    expect(canAt({ x: 150, z: Z0 - 1 })).toBe(false);
    expect(canAt({ x: 150, z: Z0 })).toBe(true);
    expect(canAt({ x: NX - 4 })).toBe(false);
    expect(canAt({ x: -1 })).toBe(false);
    expect(canAt({ x: 150, z: NZ - 3 })).toBe(false);
    expect(canAt({ x: 150.5 })).toBe(false);
    expect(canAt({ x: 150, style: 99 })).toBe(false);
    expect(canAt({ x: 150, size: 3 })).toBe(false);
    // Steps under it, a cap and sand.
    state.world.rock[at(151, 61)] = 38 - numbers.slack;
    expect(canAt({ x: 150 })).toBe(true);
    state.world.rock[at(151, 61)]! -= 0.5;
    expect(canAt({ x: 150 })).toBe(false);
    state.world.capTop[at(171, 61)] = 38;
    expect(canAt({ x: 170 })).toBe(false);
    state.world.sand[at(191, 61)] = 1;
    expect(canAt({ x: 190 })).toBe(false);
    expect(placeBuilding(state, numbers, { ...plan, x: 103 })).toBe(-1);
    expect(state.buildings.count).toBe(1);
  });

  it('stands on the coast of no game by itself, and up to 260 fit on one', () => {
    for (const seed of [0, 1, 2]) {
      const state = createState(content, seed);
      expect([state.buildings.count, state.wood.count]).toEqual([0, 0]);
      expect(placeRows(state, numbers, 1000)).toBe(260);
      expect(placeRows(state, numbers, 1)).toBe(0);
    }
  });

  // 5 by 4 columns are 20: 9 are just under half. 9 columns are an odd number, whose half is 4.5.
  const odd: BuildingsContent = {
    ...numbers,
    styles: numbers.styles.map((style) => ({ ...style, sizes: [{ wide: 3, deep: 3, high: 3 }] })),
  };
  for (const [name, list, all, most] of [['20', numbers, 20, 9], ['an odd number of', odd, 9, 4]] as const) {
    it(`falls when half of ${name} columns under it are gone, and not one sooner`, () => {
      const own = { ...content, buildings: list };
      const state = levelCoast();
      build(state, 'hut', 0, 60, list);
      expect(numbers.styles[styleOf('hut')]!.sizes[0]).toMatchObject({ wide: 5, deep: 4 });
      const wide = all / (list === odd ? 3 : 4);
      const take = (n: number): void => {
        const i = at(100 + (n % wide), 60 + Math.floor(n / wide));
        state.world.rock[i] = state.world.floor[i]!;
      };
      for (let n = 0; n < most; n++) take(n);
      expect(goneUnder(state, list, 0)).toBe(most);
      for (let t = 0; t < 300; t++) stepBuildings(state, own);
      expect([state.buildings.count, state.buildings.falling[0]]).toEqual([1, 0]);
      take(most);
      stepBuildings(state, own);
      expect(state.buildings.falling[0]).toBeGreaterThan(0);
      for (let t = 0; t < 300; t++) stepBuildings(state, own);
      expect([state.buildings.count, state.wood.count]).toEqual([0, piecesOf(list, 0, 0)]);
    });
  }

  it('counts a column as gone when its cap falls or it has slumped, and not while the cap hangs', () => {
    const state = levelCoast();
    build(state, 'hut');
    const { rock, capTop, capBottom, capSpeed, floor } = state.world;
    const i = at(101, 60);
    capTop[i] = rock[i]!;
    capBottom[i] = SEA + 4;
    rock[i] = floor[i]!;
    expect(goneUnder(state, numbers, 0)).toBe(0);
    capSpeed[i] = 1;
    expect(goneUnder(state, numbers, 0)).toBe(1);
    rock[at(102, 60)] = 38 - numbers.drop;
    expect(goneUnder(state, numbers, 0)).toBe(1);
    rock[at(102, 60)]! -= 0.1;
    expect(goneUnder(state, numbers, 0)).toBe(2);
  });

  it('puts out its fire when the ground begins to go, or when it is told to', () => {
    const state = levelCoast();
    build(state, 'house');
    stepBuildings(state, content);
    expect(state.buildings.home[0]).toBe(1);
    dig(state, 1);
    stepBuildings(state, content);
    expect([state.buildings.count, state.buildings.home[0]]).toEqual([1, 0]);
    const other = levelCoast();
    emptyBuilding(other, build(other, 'house'));
    expect(other.buildings.home[0]).toBe(0);
  });

  it('turns over toward the ground that has gone, and goes down with the slab into the water', () => {
    const state = levelCoast();
    build(state, 'house', 0, Z0);
    const sim = new Sim(content, state);
    const { world, buildings, wood } = state;
    // A wide overhang under it that is too long to hang.
    for (let z = Z0; z < Z0 + 6; z++) {
      for (let x = 90; x < 116; x++) {
        const i = at(x, z);
        world.capTop[i] = world.rock[i]!;
        world.capBottom[i] = SEA + 4;
        world.rock[i] = world.floor[i]!;
      }
    }
    const seen: number[][] = [];
    let sped = 0;
    for (let t = 0; t < 240 && wood.count === 0; t++) {
      const before = total(world.flowX.map(Math.abs));
      sim.step(HOLD, []);
      if (buildings.count > 0) seen.push([buildings.tilt[0]!, buildings.midY[0]!, buildings.midZ[0]!, buildings.headZ[0]!]);
      else sped = total(world.flowX.map(Math.abs)) - before;
    }
    const falling = seen.filter(([, y]) => y! > 0);
    expect(falling.length).toBeGreaterThan(15);
    for (let t = 1; t < falling.length; t++) {
      expect(falling[t]![0]).toBeGreaterThanOrEqual(falling[t - 1]![0]!);
      expect(falling[t]![1]).toBeLessThanOrEqual(falling[t - 1]![1]!);
    }
    const last = falling.at(-1)!;
    expect(last[0]).toBeGreaterThan(0.3);
    // Toward the deep, where the slab has gone.
    expect(last[2]).toBeLessThan(falling[0]![2]!);
    expect(wood.count).toBe(piecesOf(numbers, styleOf('house'), 0));
    expect(buildings.count).toBe(0);
    // It pushes the real water aside.
    expect(sped).toBeGreaterThan(20);
  });
});

describe('the weight of buildings', () => {
  /** How deep an overhang must be until it falls within a second. */
  function hangs(id: string | null): number {
    for (let deep = 1; deep < 12; deep++) {
      const state = levelCoast();
      if (id) for (let x = 90; x < 130; x += 10) {
        expect(placeBuilding(state, numbers, { style: styleOf(id), size: 2, x, z: Z0, look: 1, home: false })).toBeGreaterThanOrEqual(0);
      }
      const { rock, capTop, capBottom, floor } = state.world;
      for (let z = Z0; z < Z0 + deep; z++) {
        for (let i = at(88, z); i < at(132, z); i++) {
          capTop[i] = rock[i]!;
          capBottom[i] = SEA + 4;
          rock[i] = floor[i]!;
        }
      }
      const scratch = createSlabScratch();
      for (let t = 0; t < 60; t++) {
        state.tick++;
        if (stepSlabs(state, content, scratch) > 0) return deep;
      }
    }
    return Infinity;
  }

  it('lets an overhang below them go sooner, and stone sooner than wood', () => {
    const [bare, house, store] = [hangs(null), hangs('house'), hangs('store')];
    expect(house).toBeLessThan(bare);
    expect(store).toBeLessThan(bare);
    expect(store).toBeLessThanOrEqual(house);
  });

  it('is gone with them', () => {
    const state = levelCoast();
    build(state, 'store');
    expect(state.buildings.over[at(102, 62)]).toBeCloseTo(numbers.styles[styleOf('store')]!.weight, 5);
    expect(state.buildings.over.filter((v) => v > 0)).toHaveLength(25);
    dig(state, 25);
    stepBuildings(state, content);
    expect(total(state.buildings.over)).toBe(0);
  });

  it('makes the coast of a player fall sooner', () => {
    // The same player on the same coasts, with a row of stone and houses at the edge, and without.
    let sooner = 0;
    for (const seed of [1, 2, 3]) {
      const bare = playOnBeat(content, seed, 2, 90, stayer, true).firstSlab;
      const state = createState(content, seed);
      state.resonance.level = 2;
      for (let x = 60; x < 180; x++) {
        let face = 0;
        for (let c = x; c < x + 5; c++) face = Math.max(face, faceRow(state.world, c));
        placeBuilding(state, numbers, { style: styleOf('store'), size: 0, x, z: face, look: x, home: false });
      }
      expect(state.buildings.count).toBeGreaterThan(8);
      const first = playOnBeat(content, seed, 2, 90, stayer, true, state).firstSlab;
      console.log(`coast ${seed}: the first slab after ${bare.toFixed(1)} s, and ${first.toFixed(1)} s under stone`);
      expect(first).toBeLessThanOrEqual(bare);
      sooner += Number(first < bare);
    }
    expect(sooner).toBeGreaterThanOrEqual(2);
  });
});

describe('a building of stone', () => {
  /** Drops one from a cliff into the real water in front of it. */
  function sunk(): GameState {
    const state = levelCoast();
    build(state, 'store', 0, Z0);
    dig(state, 25);
    const sim = new Sim(content, state);
    for (let t = 0; t < 400 && state.buildings.count > 0; t++) sim.step(HOLD, []);
    expect(state.buildings.count).toBe(0);
    return state;
  }

  it('sinks whole, leaves no wood, and is raised rock on the bed that the water feels', () => {
    const state = sunk();
    const { ruin, rock, bed } = state.world;
    const under = [...ruin.keys()].filter((i) => ruin[i]! > 0);
    expect(under).toHaveLength(25);
    expect([state.wood.count, state.gold]).toEqual([0, 0]);
    const sim = new Sim(content, state);
    for (let t = 0; t < 600; t++) sim.step(HOLD, []);
    for (const i of under) {
      expect(ruin[i]).toBe(numbers.stone.stands);
      // On the floor of the bay, and higher than that by all of itself.
      expect(rock[i]).toBeGreaterThanOrEqual(state.world.floor[i]! + ruin[i]! - 0.001);
      expect(rock[i]).toBeLessThan(CLIFF_TOP);
      expect(bed[i]).toBeGreaterThanOrEqual(rock[i]! - 0.01);
      expect(isFloor(state.world, i)).toBe(false);
    }
  });

  it('is a base on which a reef can grow, higher than on the bed beside it', () => {
    const state = sunk();
    state.upgrades['reef.seed'] = 5;
    const { ruin, rock } = state.world;
    const under = [...ruin.keys()].filter((i) => ruin[i]! > 0);
    const x = under.reduce((sum, i) => sum + (i % NX), 0) / 25;
    const z = under.reduce((sum, i) => sum + Math.floor(i / NX), 0) / 25;
    const before = rock[at(x, z)]!;
    expect(plant(state, { ...content.reef, count: 5 }, x, z)).toBe(true);
    expect(rock[at(x, z)]).toBe(before + state.world.coral[at(x, z)]!);
    expect(total(state.world.coral)).toBeGreaterThan(0);
    expect(ruin[at(x, z)]).toBe(numbers.stone.stands);
    // Rock as high as that which is no ruin has no room for one.
    const other = sunk();
    other.upgrades['reef.seed'] = 5;
    for (const i of under) {
      other.world.rock[i] = content.reef.highest + 1;
      other.world.ruin[i] = 0;
    }
    expect(plant(other, { ...content.reef, count: 5 }, x, z)).toBe(false);
    for (const i of under) other.world.ruin[i] = numbers.stone.stands;
    expect(plant(other, { ...content.reef, count: 5 }, x, z)).toBe(true);
  });

  it('slides toward the deep with the land, and is gone there', () => {
    const state = sunk();
    const { ruin, rock } = state.world;
    const rows = (): number[] => [...new Set([...ruin.keys()].filter((i) => ruin[i]! > 0).map((i) => Math.floor(i / NX)))];
    const before = rows();
    expect(before).toHaveLength(5);
    slideRow(state);
    expect(rows()).toEqual(before.map((z) => z - 1));
    for (let k = 0; k < 40; k++) slideRow(state);
    expect(rows()).toEqual([]);
    for (let i = 0; i < at(0, 20); i++) expect(rock[i]).toBe(state.world.floor[i]!);
  });
});

describe('with buildings the coast', () => {
  it('slides, and they keep their ground', () => {
    const state = createState(content, 2);
    placeRows(state, numbers, 60);
    const { buildings, world } = state;
    const ground = (): number[] => Array.from({ length: buildings.count }, (_, k) =>
      Math.max(...Array.from({ length: 2 }, (_, n) => world.rock[at(buildings.x[k]! + n, buildings.z[k]!)]!)));
    const before = ground();
    const rows = [...buildings.z.subarray(0, 60)];
    const weight = total(buildings.over);
    slideRow(state);
    expect([...buildings.z.subarray(0, 60)]).toEqual(rows.map((z) => z - 1));
    expect(ground()).toEqual(before);
    expect(total(buildings.over)).toBeCloseTo(weight, 3);
    for (let k = 0; k < 60; k++) {
      expect(goneUnder(state, numbers, k)).toBe(0);
      expect(buildings.over[at(buildings.x[k]!, buildings.z[k]!)]).toBeGreaterThan(0);
    }
  });

  it('is not dug away under them by crabs', () => {
    // Two minutes with all the crabs and no waves to speak of. Without the rule they dig there.
    const state = createState(content, 1);
    state.upgrades['crab.count'] = content.crabs.most;
    placeRows(state, numbers, 260, false);
    const { buildings, world } = state;
    const high = world.rock.slice();
    const sim = new Sim(content, state);
    let dug = 0;
    let under = 0;
    for (let t = 0; t < 7200 && state.offset === 0; t++) {
      const over = buildings.over.slice();
      const before = world.rock.slice();
      sim.step(HOLD, []);
      if (state.offset > 0) break;
      for (let i = at(0, Z0 + 12); i < over.length; i++) {
        if (world.rock[i]! !== before[i]!) dug++;
        if (over[i]! > 0 && buildings.over[i]! > 0 && world.rock[i] !== high[i]) under++;
      }
    }
    expect(state.tick).toBeGreaterThan(1200);
    expect(dug).toBeGreaterThan(0);
    expect(under).toBe(0);
  });

  it('is the same twice for the same seed and input', () => {
    const run = (): number => {
      const state = createState(content, 4);
      state.resonance.level = 3;
      placeRows(state, numbers, 260);
      const sim = new Sim(content, state);
      const input = randomInput(3);
      for (let t = 0; t < 1800; t++) sim.step(input(state.moon, t), []);
      expect(state.wood.count).toBeGreaterThan(0);
      return hashState(state);
    };
    expect(run()).toBe(run());
  });
});
