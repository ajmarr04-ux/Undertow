import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { placeRows } from '../../src/sim/building-rows';
import { faceRow, stepCoast } from '../../src/sim/coast';
import { DEEP, NX, NZ, SEA } from '../../src/sim/constants';
import type { MoonInput } from '../../src/sim/moon';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { createTuning } from '../../src/sim/tuning';
import { mostWood, piecesOf, stepWood, WOOD_ARRAYS } from '../../src/sim/wood';
import { playOnBeat, stayer } from './players';
import { randomInput } from './random-input';

const { buildings: numbers } = content;
const { floats, sinks } = numbers.wood;
const ALONE: MoonInput = { held: false, moveX: 0, moveZ: 0 };
const at = (x: number, z: number): number => Math.floor(z) * NX + Math.floor(x);

/** Lets a piece float at (x, z), at rest. */
function float(state: GameState, x: number, z: number, gold = 1): void {
  const { wood, world } = state;
  const k = wood.count++;
  for (const name of WOOD_ARRAYS) wood[name][k] = 0;
  wood.x[k] = x;
  wood.z[k] = z;
  wood.y[k] = Math.max(SEA, world.rock[at(x, z)]! + world.sand[at(x, z)]!);
  wood.gold[k] = gold;
}

/** Lets the land slide one row. */
function slideRow(state: GameState): void {
  const { offset } = state;
  state.tick = 0;
  // The face is past where it is kept, whatever the coast looks like.
  stepCoast(state, { ...content, cliff: { ...content.cliff, slide: { ...content.cliff.slide, past: -Infinity } } });
  expect(state.offset).toBe(offset + 1);
}

/** The speed of the water at piece `k`, between the edges of its column as the state has them. */
function waterAt({ wood, world: { flowX, flowZ } }: GameState, k: number): [number, number] {
  const x = wood.x[k]!;
  const z = wood.z[k]!;
  const i = at(x, z);
  const [right, back] = [x % 1, z % 1];
  return [
    flowX[i]! * (1 - right) + (i % NX < NX - 1 ? flowX[i + 1]! : 0) * right,
    flowZ[i]! * (1 - back) + (flowZ[i + NX] ?? 0) * back,
  ];
}

describe('floating wood', () => {
  it('goes where the water goes, in all directions, and nowhere on still water', () => {
    const speed = 5;
    for (const [flowX, flowZ] of [[speed, 0], [-speed, 0], [0, speed], [0, -speed], [speed, -speed], [0, 0]] as const) {
      const state = createState(content, 1);
      state.world.flowX.fill(flowX);
      state.world.flowZ.fill(flowZ);
      float(state, 120, 25);
      for (let t = 0; t < 60; t++) stepWood(state, content);
      const [dx, dz] = [state.wood.x[0]! - 120, state.wood.z[0]! - 25];
      // As fast as the water once it has caught up with it, and toward the coast at the share that sand has too.
      const caught = 1 - (1 - Math.exp(-numbers.wood.grip)) / numbers.wood.grip;
      expect(dx).toBeCloseTo(flowX * caught, 0);
      expect(dz).toBeCloseTo((flowZ > 0 ? content.sand.carry.towardCoast : 1) * flowZ * caught, 0);
      expect([Math.sign(dx), Math.sign(dz)]).toEqual([Math.sign(flowX), Math.sign(flowZ)]);
    }
  });

  it('follows the actual current of a sea that is played', () => {
    for (const seed of [1, 2]) {
      const state = createState(content, seed);
      state.resonance.level = 2;
      const sim = new Sim(content, state);
      const input = randomInput(seed);
      for (let t = 0; t < 1200; t++) sim.step(input(state.moon, t), []);
      for (let x = 20; x < 220; x += 5) float(state, x + 0.5, 20.5 + (x % 25));
      let [with_, against, turned] = [0, 0, 0];
      const { wood } = state;
      for (let t = 0; t < 1200; t++) {
        const { count } = wood;
        const where = [...wood.x.subarray(0, count)].map((x, k) => [x, wood.z[k]!] as const);
        const was = [...wood.alongX.subarray(0, count)].map((v, k) => [v, wood.alongZ[k]!] as const);
        sim.step(input(state.moon, t), []);
        // A slide moves everything, and a piece that is gone gives its number away.
        if (wood.count < count || where.some(([x, z], k) => Math.abs(wood.x[k]! - x) + Math.abs(wood.z[k]! - z) > 0.9)) continue;
        for (let k = 0; k < count; k++) {
          const [x, z] = where[k]!;
          const [nowX, nowZ] = [wood.x[k]!, wood.z[k]!];
          [wood.x[k], wood.z[k]] = [x, z];
          const [waterX, waterZ] = waterAt(state, k);
          const wet = state.world.water[at(x, z)]! > 1;
          [wood.x[k], wood.z[k]] = [nowX, nowZ];
          if (!wet || Math.hypot(waterX, waterZ) < 3) continue;
          // What it gained in this step points from its own speed to that of the water.
          const wantX = waterX - was[k]![0];
          const wantZ = waterZ * (waterZ > 0 ? content.sand.carry.towardCoast : 1) - was[k]![1];
          const gain = (wood.alongX[k]! - was[k]![0]) * wantX + (wood.alongZ[k]! - was[k]![1]) * wantZ;
          if (wood.alongX[k] !== 0 && wood.alongZ[k] !== 0 && gain < -1e-6) turned++;
          const goes = (nowX - x) * waterX + (nowZ - z) * waterZ;
          if (goes > 0) with_++;
          else against++;
        }
      }
      const share = with_ / (with_ + against);
      console.log(`coast ${seed}: wood went with the water in ${(share * 100).toFixed(1)}% of ${with_ + against} steps`);
      expect(with_ + against).toBeGreaterThan(5000);
      expect(turned).toBe(0);
      expect(share).toBeGreaterThan(0.85);
    }
  });

  it('is stopped by rock and by a cap that hangs low over the water', () => {
    const state = createState(content, 1);
    const { rock, capTop, flowZ } = state.world;
    flowZ.fill(20);
    rock.fill(5);
    rock.fill(40, at(0, 40));
    capTop.fill(38, at(0, 30), at(100, 30));
    float(state, 50.5, 25.5);
    float(state, 150.5, 25.5);
    for (let t = 0; t < 600; t++) stepWood(state, content);
    expect(state.wood.z[0]).toBeGreaterThan(29);
    expect(state.wood.z[0]).toBeLessThan(30);
    expect(state.wood.z[1]).toBeGreaterThan(39);
    expect(state.wood.z[1]).toBeLessThan(40);
  });

  it('is paid as gold in the deep, by the levels of town.gold, and a slide takes it there too', () => {
    const state = createState(content, 1);
    const tuning = createTuning(content);
    tuning.follow(state);
    state.world.flowZ.fill(-20);
    float(state, 100, 6, 2);
    float(state, 120, 6, 3);
    for (let t = 0; t < 120; t++) stepWood(state, tuning.numbers);
    expect([state.wood.count, state.gold]).toEqual([0, 5]);
    // Everything worth 20% more a level, once there is an upgrade with that. Now by the stat alone.
    const rich = { ...content, buildings: { ...numbers, gold: 1.4 } };
    float(state, 100, 6, 5);
    for (let t = 0; t < 120; t++) stepWood(state, rich);
    expect(state.gold).toBeCloseTo(12, 5);

    const other = createState(content, 1);
    float(other, 100, DEEP + 0.5, 4);
    slideRow(other);
    stepWood(other, content);
    expect([other.wood.count, other.gold]).toEqual([0, 4]);
  });

  it('has room for all that all buildings can break into', () => {
    const most = Math.max(...numbers.styles.map(({ sizes }, style) => piecesOf(numbers, style, sizes.length - 1)));
    expect(mostWood(numbers)).toBe(numbers.most * most);
    expect(createState(content, 1).wood.x).toHaveLength(mostWood(numbers));
  });
});

describe('within 60 s wood', () => {
  /** Follows every piece until all are gone, and returns how each one went. */
  function follow(state: GameState, input: (t: number) => MoonInput): { paid: number; faded: number; longest: number; depth: number } {
    const sim = new Sim(content, state);
    const { wood } = state;
    let gone = { paid: 0, faded: 0, longest: 0, depth: Infinity };
    for (let t = 1; t <= 60 * 60; t++) {
      const { gold, wood: { count } } = state;
      const old = [...wood.age.subarray(0, count)].filter((age) => age >= (floats + sinks) * 60);
      // How far under the sea the pieces are that go now. None may be gone while it can still be seen to float.
      for (let k = 0; k < count; k++) {
        if (wood.age[k]! < (floats + sinks) * 60) continue;
        const { rock, sand, bed, water } = state.world;
        const i = at(wood.x[k]!, wood.z[k]!);
        const surface = water[i]! > numbers.wood.draft ? bed[i]! + water[i]! : rock[i]! + sand[i]!;
        gone = { ...gone, depth: Math.min(gone.depth, surface - wood.y[k]!) };
      }
      sim.step(input(t), []);
      const lost = count - wood.count;
      gone.faded += old.length;
      gone.paid += lost - old.length;
      if (lost > old.length) expect(state.gold).toBeGreaterThan(gold);
      if (lost > 0) gone.longest = t / 60;
      if (wood.count === 0) break;
    }
    expect(wood.count).toBe(0);
    return gone;
  }

  /** Pieces all along the coast right in front of the rock, and in the cove if there is one. */
  function alongCoast(seed: number, cove = 0): GameState {
    const state = createState(content, seed);
    const { rock, floor, health, bed, water } = state.world;
    if (cove > 0) {
      const face = faceRow(state.world, 120);
      for (let z = 0; z < face + cove; z++) {
        for (let i = at(112, z); i < at(128, z); i++) {
          rock[i] = floor[i]!;
          health[i] = 0;
          bed[i] = rock[i]!;
          water[i] = SEA - bed[i]!;
        }
      }
    }
    for (let x = 4; x < NX; x += 4) float(state, x + 0.5, faceRow(state.world, x) - 0.6);
    if (cove > 0) for (let x = 113; x < 128; x++) float(state, x + 0.5, faceRow(state.world, x) - 1.5);
    return state;
  }

  it('is gone from the rock and from a cove, with the moon left alone', () => {
    for (const cove of [0, 14]) {
      const gone = follow(alongCoast(1, cove), () => ALONE);
      console.log(`moon alone, cove of ${cove}: ${JSON.stringify(gone)}`);
      expect(gone.longest).toBeLessThanOrEqual(60);
      expect(gone.faded).toBeGreaterThan(0);
      // It has sunk out of sight by then.
      expect(gone.depth).toBeGreaterThan(3);
    }
  });

  it('is gone on dry ground', () => {
    const state = createState(content, 1);
    for (let x = 10; x < NX; x += 10) float(state, x + 0.5, NZ - 5.5);
    const gone = follow(state, () => ALONE);
    expect(gone.longest).toBeLessThanOrEqual(60);
    expect([gone.paid, gone.faded]).toEqual([0, 23]);
    expect(gone.depth).toBeGreaterThan(3);
  });

  it('nearly all reaches the deep and pays in front of a moon on the beat, and some when it is played wildly', () => {
    for (const seed of [1, 2]) {
      const state = createState(content, seed);
      // All that lies within 40 columns of her. What is farther out feels little of her.
      for (let x = NX / 2 - 40; x <= NX / 2 + 40; x += 2) float(state, x + 0.5, faceRow(state.world, x) - 1.5);
      const pieces = state.wood.count;
      playOnBeat(content, seed, 2, 60, stayer, false, state);
      expect(state.wood.count).toBe(0);
      const bare = createState(content, seed);
      playOnBeat(content, seed, 2, 60, stayer, false, bare);
      const share = (state.gold - bare.gold) / pieces;
      console.log(`coast ${seed}, on the beat: ${(share * 100).toFixed(0)}% of ${pieces} pieces were paid`);
      expect(share).toBeGreaterThan(0.85);
    }
    let [paid, faded] = [0, 0];
    for (const seed of [1, 2, 3]) {
      const state = alongCoast(seed);
      state.resonance.level = 2;
      const input = randomInput(seed + 4);
      const gone = follow(state, (t) => input(state.moon, t));
      console.log(`coast ${seed}, played wildly: ${JSON.stringify(gone)}`);
      expect(gone.longest).toBeLessThanOrEqual(60);
      paid += gone.paid;
      faded += gone.faded;
    }
    expect(paid).toBeGreaterThan(0);
    expect(faded).toBeGreaterThan(0);
  });

  it('is all that is left of a village that goes, from its fall on', () => {
    const state = createState(content, 1);
    state.resonance.level = 2;
    placeRows(state, numbers, 60);
    const before = [...state.buildings.style.subarray(0, 60)];
    // The ground goes from under all of them at once.
    for (let k = 0; k < 60; k++) state.buildings.base[k]! += 20;
    const input = randomInput(1);
    const sim = new Sim(content, state);
    const { stone } = Object.fromEntries(numbers.styles.map((style, n) => [style.stone ? 'stone' : style.id, n]));
    let most = 0;
    for (let t = 0; t < 60 * 60 && (t < 60 || state.wood.count + state.buildings.count > 0); t++) {
      sim.step(input(state.moon, t), []);
      most = Math.max(most, state.wood.count);
    }
    expect(before.some((style) => style === stone)).toBe(true);
    expect(most).toBeGreaterThan(100);
    expect([state.buildings.count, state.wood.count]).toEqual([0, 0]);
  });
});
