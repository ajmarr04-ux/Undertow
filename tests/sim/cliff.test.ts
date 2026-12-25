import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { createSlabScratch, stepErosion, stepSlabs } from '../../src/sim/cliff';
import { averageFace, stepCoast } from '../../src/sim/coast';
import { CLIFF_TOP, NX, NZ, SEA, Z0 } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { hashState } from '../../src/sim/hash';
import { stepSand } from '../../src/sim/sand';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';

const at = (x: number, z: number) => z * NX + x;
const total = (array: Float32Array) => array.reduce((sum, v) => sum + v, 0);

/** A coast whose face is straight, at the first row of cliff `line`. */
function straightCoast(seed: number, line: number, numbers = content): GameState {
  const state = createState(numbers, seed);
  const { world } = state;
  for (let i = 0; i < world.rock.length; i++) {
    const isCliff = i >= at(0, line);
    if (!isCliff) world.rock[i] = world.floor[i]!;
    else if (world.rock[i]! <= CLIFF_TOP) world.rock[i] = 38;
    world.health[i] = isCliff ? 1 : 0;
    world.bed[i] = world.rock[i]!;
    world.water[i] = Math.max(0, SEA - world.bed[i]!);
  }
  return state;
}

/** Health lost in one step at (x, `Z0`) when the water in front has energy 13. */
function wear(state: GameState, x = 100): number {
  state.world.energy[at(x, Z0 - 1)] = 13;
  stepErosion(state, content);
  return 1 - state.world.health[at(x, Z0)]!;
}

describe('undercutting', () => {
  it('wears rock by its hardness and by the square root of the multiplier', () => {
    const base = wear(straightCoast(1, Z0));
    expect(base).toBeGreaterThan(0);
    for (const [type, { hardness }] of content.layers.list.entries()) {
      const state = straightCoast(1, Z0);
      state.world.rockType[at(100, Z0)] = type;
      expect(base / wear(state)).toBeCloseTo(hardness, 2);
    }
    const state = straightCoast(1, Z0);
    state.multiplier = 4;
    expect(wear(state) / base).toBeCloseTo(2, 2);
  });

  it('turns broken rock into a notch under a hanging cap', () => {
    const state = straightCoast(1, Z0);
    const { rock, health, capBottom, capTop } = state.world;
    const i = at(100, Z0);
    const top = rock[i]!;
    health[i] = 1e-6;
    wear(state);
    expect(rock[i]).toBeLessThan(SEA - 4);
    expect(capTop[i]).toBe(top);
    expect(capBottom[i]).toBeGreaterThan(SEA);
    expect(averageFace(state.world)).toBe(Z0);
  });

  it('never cuts more than 24 rows behind the average face', () => {
    const damaged = (line: number, z: number) => {
      const state = straightCoast(1, line);
      const { rock, bed, water, energy, floor, health } = state.world;
      for (let k = line; k < z; k++) rock[at(100, k)] = floor[at(100, k)]!;
      const front = at(100, z - 1);
      bed[front] = rock[front]!;
      water[front] = SEA - bed[front]!;
      energy[front] = 40;
      const limit = averageFace(state.world) + 24;
      stepErosion(state, content);
      return { hurt: health[at(100, z)]! < 1, past: z > limit };
    };
    expect(damaged(Z0 - 10, Z0 + 14)).toEqual({ hurt: true, past: false });
    expect(damaged(Z0 - 10, Z0 + 15)).toEqual({ hurt: false, past: true });
  });
});

describe('slabs', () => {
  /** Hangs caps on the straight face, `wide` columns by `deep` rows. */
  function overhang(wide: number, deep: number): GameState {
    const state = straightCoast(1, Z0);
    const { rock, floor, capBottom, capTop } = state.world;
    for (let z = Z0; z < Z0 + deep; z++) {
      for (let x = 100; x < 100 + wide; x++) {
        capTop[at(x, z)] = rock[at(x, z)]!;
        capBottom[at(x, z)] = SEA + 4;
        rock[at(x, z)] = floor[at(x, z)]!;
      }
    }
    return state;
  }

  /** Whether a slab lets go within a second. */
  function falls(state: GameState): number {
    const scratch = createSlabScratch();
    let most = 0;
    for (let t = 0; t < 60; t++) {
      state.tick++;
      most = Math.max(most, stepSlabs(state, content, scratch));
    }
    return most;
  }

  it('hang within 2 columns of whole rock, and fall when they are past 4.4', () => {
    expect(falls(overhang(20, 2))).toBe(0);
    expect(falls(overhang(20, 5))).toBeGreaterThan(20);
  });

  it('take connected neighbours within 11 columns with them, in one event', () => {
    const state = overhang(60, 5);
    const size = falls(state);
    expect(size).toBeGreaterThan(50);
    expect(size).toBeLessThanOrEqual(5 * 21);
    const sim = new Sim(content, overhang(60, 5));
    let first;
    for (let t = 0; t < 6; t++) {
      for (const event of sim.step({ held: true, moveX: 0, moveZ: 0 }, [])) first ??= { ...event };
    }
    expect(first).toMatchObject({ type: 'slab', columns: size });
  });

  it('leave 22% of their height as sand, and throw the water toward the deep', () => {
    const state = overhang(8, 5);
    const { capTop, capBottom, sand, flowZ, capSpeed } = state.world;
    const height = total(capTop) - total(capBottom);
    falls(state);
    falls(state);
    expect(total(capTop)).toBe(0);
    expect(total(capSpeed)).toBe(0);
    expect(total(sand) / height).toBeCloseTo(0.22, 4);
    expect(flowZ[at(104, Z0 - 1)]).toBeLessThan(-20);
    expect(Math.min(...flowZ)).toBeGreaterThanOrEqual(-content.water.maxSpeed);
  });
});

describe('sand', () => {
  it('is moved without loss until it reaches the deep, and then counts times the multiplier', () => {
    const state = straightCoast(1, Z0);
    const { sand, gold, flowZ } = state.world;
    state.multiplier = 3;
    for (let x = 90; x < 110; x++) {
      sand[at(x, 30)] = 6;
      gold[at(x, 30)] = 0.1;
    }
    const before = total(sand);
    flowZ.fill(-20);
    let banked = 0;
    for (let t = 0; t < 600; t++) {
      state.tick++;
      stepSand(state, content.sand);
      banked = state.sand / (content.sand.value * 3);
      expect(total(sand) + banked).toBeCloseTo(before, 2);
    }
    expect(banked).toBeGreaterThan(before / 2);
    expect(state.gold / content.sand.goldValue).toBeCloseTo(banked * 0.1, 3);
  });
});

describe('the sliding land', () => {
  it('slides one row when the average face passes Z0 + 5, at most 6 rows a second', () => {
    const slid = (line: number, headlands: number) => {
      const state = straightCoast(1, line);
      // Columns still at Z0. The rest of the coast can be as far back as it likes.
      for (let x = 0; x < headlands; x++) {
        for (let z = Z0; z < line; z++) state.world.rock[at(x, z)] = 38;
      }
      const rows: number[] = [];
      for (let t = 0; t < 60; t++) {
        state.tick++;
        stepCoast(state, content);
        rows.push(state.offset);
      }
      return { most: rows[59]!, each: Math.max(...rows.map((v, t) => v - (rows[t - 1] ?? 0))) };
    };
    expect(slid(Z0 + 5, 0).most).toBe(0);
    expect(slid(Z0 + 6, 0)).toEqual({ most: 1, each: 1 });
    expect(slid(Z0 + 16, 0)).toEqual({ most: 6, each: 1 });
    // A cove 16 rows deep over a quarter of the coast is not enough.
    expect(slid(Z0 + 16, NX * 0.75).most).toBe(0);
    expect(slid(Z0 + 16, NX * 0.5).most).toBeGreaterThan(0);
  });

  it('brings in the same land as a coast that starts further in', () => {
    const state = straightCoast(3, Z0 + 16);
    for (let t = 0; t < 60; t++) {
      state.tick++;
      stepCoast(state, content);
    }
    const further = createState(content, 3, state.offset);
    for (const name of ['rock', 'health', 'rockType', 'ore'] as const) {
      for (let z = Z0 + 12; z < NZ; z++) {
        const row = (s: GameState) => s.world[name].slice(at(0, z), at(0, z + 1));
        expect(row(state), `${name}, row ${z}`).toEqual(row(further));
      }
    }
  });
});

describe('layers', () => {
  it('are the four of the first sea', () => {
    expect(content.layers.list.map(({ metres, hardness }) => [metres, hardness])).toEqual([
      [80, 1], [100, 1.9], [100, 3.6], [80, 7],
    ]);
  });

  /** For each column, the row of the land where layer `k` ends. */
  function edge(seed: number, k: number): number[] {
    const middle = 2 * content.layers.list.slice(0, k + 1).reduce((sum, l) => sum + l.metres, 0);
    const { rockType } = createState(content, seed, middle - 20).world;
    return Array.from({ length: NX }, (_, x) => {
      let z = Z0 + 10;
      while (rockType[at(x, z)] === k) z++;
      expect(rockType[at(x, z)]).toBe(k + 1);
      return z - 20 - Z0;
    });
  }

  it('start 80, 180 and 280 m in, with edges that wander by up to 2 rows', () => {
    for (const seed of [0, 1, 2, 3, 4]) {
      for (const k of [0, 1, 2]) {
        const rows = edge(seed, k);
        expect(Math.min(...rows)).toBeGreaterThanOrEqual(-2);
        expect(Math.max(...rows)).toBeLessThanOrEqual(2);
        expect(new Set(rows).size).toBeGreaterThan(1);
      }
    }
  });

  it('have richer ore at the back', () => {
    const ore = (offset: number) => {
      let sum = 0;
      for (let seed = 0; seed < 20; seed++) {
        const { world } = createState(content, seed, offset);
        for (let i = at(0, Z0 + 6); i < at(0, Z0 + 36); i++) sum += world.ore[i]!;
      }
      return sum;
    };
    // The front and back 30 rows of the second layer, rows 160 to 360.
    expect(ore(160 + 200 - 36 - 3)).toBeGreaterThan(1.5 * ore(160 - 6 + 3));
  });

  it('are announced once, when the average face enters them', () => {
    const thin: Content = {
      ...content,
      layers: {
        ...content.layers,
        list: content.layers.list.map((layer) => ({ ...layer, metres: 5 })),
      },
    };
    const sim = new Sim(thin, straightCoast(1, Z0 + 16, thin));
    const seen: number[] = [];
    for (let t = 0; t < 120; t++) {
      for (const event of sim.step({ held: true, moveX: 0, moveZ: 0 }, [])) {
        if (event.type === 'layer') seen.push(event.layer);
      }
    }
    expect(seen).toEqual([1]);
    expect(sim.state.layer).toBe(1);
    expect(createState(content, 1, 400).layer).toBe(2);
  });
});

it('gives the same coast twice for the same seed and input, slabs included', () => {
  const play = () => {
    const sim = new Sim(content, createState(content, 4));
    for (let t = 0; t < 1500; t++) {
      const { targetZ } = sim.state.moon;
      const z = Math.floor(t / 65) % 2 ? 11 : 45;
      sim.step({ held: true, moveX: 0, moveZ: z - targetZ }, []);
    }
    expect(sim.state.sand).toBeGreaterThan(0);
    return hashState(sim.state);
  };
  expect(play()).toBe(play());
});
