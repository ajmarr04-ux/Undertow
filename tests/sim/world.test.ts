import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { DEEP, G, MOON_Y, N, NX, NZ, SEA, Z0 } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { hashState } from '../../src/sim/hash';
import { nextRandom } from '../../src/sim/random';
import { buildWorld, createState, type GameState } from '../../src/sim/state';
import { prototypeLand } from './prototype-land';

const SEEDS = Array.from({ length: 40 }, (_, i) => i);
type Column = Float32Array | Uint8Array;
const columns = (state: GameState) => Object.entries(state.world) as [string, Column][];
const hashOf = (seed: number, offset = 0) => hashState(createState(content, seed, offset));

/** Leaves no array or number as the build made it. */
function wreck(state: GameState): void {
  for (const [, array] of columns(state)) array.fill(7);
  state.tick = 999;
  Object.assign(state.moon, { x: 1, z: 2, speedX: 3, speedZ: 4, targetX: 5, targetZ: 6, idle: 7 });
  for (let i = 0; i < 50; i++) nextRandom(state.rng);
}

describe('world constants', () => {
  it('match the table in spec section 3', () => {
    expect({ NX, NZ, Z0, SEA, DEEP, MOON_Y, G }).toEqual({
      NX: 240,
      NZ: 92,
      Z0: 52,
      SEA: 18,
      DEEP: 3,
      MOON_Y: 50,
      G: 180,
    });
  });
});

describe('state hash', () => {
  it('is the same for the same seed', () => {
    for (const seed of [0, 1, 12345, 0xffffffff]) expect(hashOf(seed)).toBe(hashOf(seed));
  });

  it('is the same after a rebuild as for a new state', () => {
    const state = createState(content, 5, 30);
    wreck(state);
    buildWorld(state, content, 77);
    expect(hashState(state)).toBe(hashOf(77));
  });

  it('differs between seeds and between distances', () => {
    expect(new Set(SEEDS.map((seed) => hashOf(seed))).size).toBe(SEEDS.length);
    expect(hashOf(1, 10)).not.toBe(hashOf(1, 0));
  });

  it('notices a change to any single column of any array', () => {
    const state = createState(content, 1);
    const before = hashState(state);
    for (const [name, array] of columns(state)) {
      for (const i of [0, 12345, N - 1]) {
        const old = array[i]!;
        array[i] = old + 1;
        expect(hashState(state), `${name}[${i}]`).not.toBe(before);
        array[i] = old;
      }
    }
    expect(hashState(state)).toBe(before);
  });

  it('notices a change to any number and to the random generator', () => {
    const state = createState(content, 1);
    const before = hashState(state);
    for (const key of ['seed', 'tick', 'offset'] as const) {
      state[key] += 1;
      expect(hashState(state), key).not.toBe(before);
      state[key] -= 1;
    }
    expect(hashState(state)).toBe(before);
    nextRandom(state.rng);
    expect(hashState(state)).not.toBe(before);
  });

  it('covers fields that are added later, and refuses types it does not know', () => {
    const state = createState(content, 1);
    const later = (extra: unknown) => hashState({ ...state, extra } as GameState);
    expect(later({ x: 1, on: true })).not.toBe(later({ x: 2, on: true }));
    expect(later({ x: 1, on: true })).not.toBe(later({ x: 1, on: false }));
    expect(later({ x: 1, on: true })).toBe(later({ on: true, x: 1 }));
    expect(() => later(new Map())).toThrow('state.extra');
    expect(() => later(undefined)).toThrow('state.extra');
  });
});

describe('arrays', () => {
  it('hold one value per column', () => {
    for (const [name, array] of columns(createState(content, 1))) {
      expect(array.length, name).toBe(240 * 92);
    }
  });

  it('are the same objects after every rebuild', () => {
    const state = createState(content, 1);
    const { world, rng } = state;
    const before = columns(state);
    for (const seed of [2, 3, 1]) {
      buildWorld(state, content, seed, seed * 10);
      expect(state.world).toBe(world);
      expect(state.rng).toBe(rng);
      const after = columns(state);
      expect(after.length).toBe(before.length);
      after.forEach(([name, array], k) => {
        expect(name).toBe(before[k]![0]);
        expect(array === before[k]![1], name).toBe(true);
      });
    }
  });

  it('are not shared between two states', () => {
    const a = createState(content, 1);
    const b = createState(content, 1);
    const arrays = [...columns(a), ...columns(b)].map(([, array]) => array.buffer);
    expect(new Set(arrays).size).toBe(arrays.length);
  });
});

describe('land', () => {
  // The one number that was changed to suit the wide coast, put back.
  const { ore } = content.land;
  const asPrototype: Content = {
    ...content,
    land: { ...content.land, ore: { ...ore, vein: { ...ore.vein, sizeX: 8 } } },
  };

  it.each([0, 37])('with seed 0 and the prototype ore size is the prototype, %i rows in', (offset) => {
    const old = prototypeLand(offset);
    const { world } = createState(asPrototype, 0, offset);
    const pairs = [
      ['floor', old.floor, world.floor],
      ['rock', old.rk, world.rock],
      ['health', old.hp, world.health],
      ['ore', old.ore, world.ore],
      ['bed', old.b, world.bed],
      ['water', old.d, world.water],
    ] as const;
    expect(old.NX).toBe(116);
    for (const [name, was, is] of pairs) {
      for (let z = 0; z < NZ; z++) {
        const oldRow = was.slice(z * old.NX, (z + 1) * old.NX);
        expect(is.slice(z * NX, z * NX + old.NX), `${name}, row ${z}`).toEqual(oldRow);
      }
    }
  });

  it('starts as still water in front of a whole cliff, on any seed', () => {
    for (const seed of SEEDS) {
      const { world } = createState(content, seed);
      const wrong: string[] = [];
      for (let i = 0; i < N; i++) {
        const z = Math.floor(i / NX);
        const isCliff = world.health[i] === 1;
        const top = world.rock[i]!;
        const ok =
          (z < Z0 - 6 ? !isCliff : z > Z0 + 6 ? isCliff : true) &&
          (isCliff
            ? top > SEA + 3 && top < MOON_Y && world.water[i] === 0
            : top === world.floor[i] && top + world.water[i]! === SEA && world.ore[i] === 0);
        if (!ok) wrong.push(`seed ${seed}, x ${i % NX}, z ${z}`);
      }
      expect(wrong).toEqual([]);
    }
  });

  /** For each column, the row where the cliff starts. */
  const cliffLine = ({ world: { health } }: GameState): number[] =>
    Array.from({ length: NX }, (_, x) => {
      let z = 0;
      while (health[z * NX + x] === 0) z++;
      return z;
    });
  const oreRow = ({ world }: GameState): number[] => {
    const row = (Z0 + 20) * NX;
    return Array.from(world.ore.slice(row, row + NX));
  };

  it('gives unrelated coasts to different seeds, neighbours included', () => {
    const coasts = SEEDS.map((seed) => createState(content, seed));
    const lines = coasts.map(cliffLine);
    const ores = coasts.map(oreRow);
    for (const rows of [lines, ores]) {
      let total = 0;
      for (let k = 1; k < rows.length; k++) {
        const r = correlation(rows[k - 1]!, rows[k]!);
        expect(Math.abs(r)).toBeLessThan(0.8);
        total += r;
      }
      expect(Math.abs(total / (rows.length - 1))).toBeLessThan(0.15);
    }
  });

  it('varies ore and coves along x on a scale of 40 to 70 columns', () => {
    // Columns between the starts of two rich stretches, or of two coves, averaged over seeds.
    const spacing = (rows: number[][], over: number): number => {
      let starts = 0;
      for (const row of rows) {
        row.forEach((v, x) => (starts += x > 0 && v > over && row[x - 1]! <= over ? 1 : 0));
      }
      return (rows.length * NX) / starts;
    };
    const coasts = Array.from({ length: 100 }, (_, seed) => createState(content, seed));
    for (const s of [spacing(coasts.map(oreRow), 0), spacing(coasts.map(cliffLine), Z0)]) {
      expect(s).toBeGreaterThan(40);
      expect(s).toBeLessThan(70);
    }
  });
});

function correlation(a: number[], b: number[]): number {
  const mean = (v: number[]) => v.reduce((s, n) => s + n, 0) / v.length;
  const [ma, mb] = [mean(a), mean(b)];
  let ab = 0;
  let aa = 0;
  let bb = 0;
  a.forEach((v, i) => {
    ab += (v - ma) * (b[i]! - mb);
    aa += (v - ma) ** 2;
    bb += (b[i]! - mb) ** 2;
  });
  return ab / Math.sqrt(aa * bb);
}
