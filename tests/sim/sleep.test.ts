import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { NX, SEA, TILES, TILES_X, TILE_X, TILE_Z } from '../../src/sim/constants';
import { hashState } from '../../src/sim/hash';
import type { MoonInput } from '../../src/sim/moon';
import { Sim } from '../../src/sim/sim';
import { createAwake, wakeTiles, type Runs } from '../../src/sim/sleep';
import { createState, type GameState } from '../../src/sim/state';
import { withPull } from './ten-minutes';

const HOLD: MoonInput = { held: true, moveX: 0, moveZ: 0 };
const { after, speed } = content.sleep;
const at = (x: number, z: number) => z * NX + x;
/** The tile that column (x, z) is in. */
const tileAt = (x: number, z: number) => Math.floor(z / TILE_Z) * TILES_X + Math.floor(x / TILE_X);

/** A coast with no moon, where every tile has gone to sleep. */
function sleepingBay(): Sim {
  const sim = new Sim(withPull(0), createState(content, 1));
  for (let t = 0; t < after; t++) sim.step(HOLD, []);
  return sim;
}

/** The tiles that would be awake in the next step. */
function awakeTiles(state: GameState): number[] {
  const awake = createAwake();
  wakeTiles(state, content.sleep, awake);
  const tiles = [...awake.tiles.keys()].filter((t) => awake.tiles[t] === 1);
  expect(awake.count).toBe(tiles.length);
  return tiles;
}

/** A tile and the ones beside it, corners included. */
function around(tile: number): number[] {
  const [x, z] = [tile % TILES_X, Math.floor(tile / TILES_X)];
  return Array.from({ length: TILES }, (_, t) => t).filter(
    (t) => Math.abs((t % TILES_X) - x) <= 1 && Math.abs(Math.floor(t / TILES_X) - z) <= 1,
  );
}

describe('sleeping tiles', () => {
  it('are 20 by 23 columns, and calm at speeds up to 0.4', () => {
    expect([TILE_X, TILE_Z, TILES, speed]).toEqual([20, 23, 48, 0.4]);
    expect(after).toBeLessThanOrEqual(255);
  });

  it('sleep once the whole bay has been calm for long enough', () => {
    const sim = new Sim(withPull(0), createState(content, 1));
    for (let t = 1; t < after; t++) sim.step(HOLD, []);
    expect(awakeTiles(sim.state)).toHaveLength(TILES);
    sim.step(HOLD, []);
    expect(awakeTiles(sim.state)).toHaveLength(0);
  });

  const place = [70, 30] as const;
  it.each<[string, readonly [number, number], (state: GameState) => void]>([
    ['fast water', place, ({ world }) => (world.flowX[at(...place)] = -0.5)],
    ['water that is higher than beside it', place, ({ world }) => (world.water[at(...place)]! += 0.1)],
    ['sand on a slope', place, ({ world }) => (world.sand[at(...place)] = 2)],
    ['a falling cap', [70, 75], ({ world }) => {
      const i = at(70, 75);
      world.capBottom[i] = world.rock[i]! + 20;
      world.capTop[i] = world.rock[i]! + 30;
      world.capSpeed[i] = 1;
    }],
  ])('wake with their neighbours for %s', (_, [x, z], stir) => {
    const sim = sleepingBay();
    expect(awakeTiles(sim.state)).toHaveLength(0);
    stir(sim.state);
    sim.step(HOLD, []);
    const awake = awakeTiles(sim.state);
    expect(awake).toEqual(expect.arrayContaining(around(tileAt(x, z))));
    expect(awake.length).toBeLessThan(TILES);
  });

  it('sleep with sand that lies and caps that hang, and leave all in them as it is', () => {
    const sim = new Sim(withPull(0), createState(content, 1));
    const { flowX, water, sand, capBottom, capTop, rock } = sim.state.world;
    // On a flat part of the sea bed. Down one of its steps it would slide.
    const flat = Array.from({ length: 100 }, (_, x) => at(60 + x, 15)).find((i) =>
      [i - 1, i + 1, i - NX, i + NX].every((j) => rock[j] === rock[i]),
    )!;
    sand[flat] = 0.1;
    capBottom[at(70, 75)] = rock[at(70, 75)]! + 4;
    capTop[at(70, 75)] = rock[at(70, 75)]! + 9;
    for (let t = 0; t < 3 * after; t++) sim.step(HOLD, []);
    expect(awakeTiles(sim.state)).toHaveLength(0);
    // Slow water does not wake a tile, and friction would have slowed it in one that is awake.
    flowX[at(70, 30)] = 0.3;
    water[at(150, 30)]! += 0.001;
    sim.step(HOLD, []);
    expect(awakeTiles(sim.state)).toHaveLength(0);
    expect(flowX[at(70, 30)]).toBe(Math.fround(0.3));
    expect(sand[flat]).toBe(Math.fround(0.1));
  });

  it('wake when the moon comes near, before it is above them', () => {
    const sim = new Sim(content, createState(content, 1));
    const { state } = sim;
    const { targetX, targetZ } = state.moon;
    sim.step({ held: true, moveX: 20 - targetX, moveZ: 22 - targetZ }, []);
    for (let t = 0; t < 4000; t++) sim.step(HOLD, []);
    const far = tileAt(NX - 30, 22);
    expect(awakeTiles(state)).not.toContain(far);
    expect(awakeTiles(state)).toContain(tileAt(20, 22));
    let woke = 0;
    for (let t = 0; t < 600 && woke === 0; t++) {
      sim.step({ held: true, moveX: 0.4, moveZ: 0 }, []);
      if (awakeTiles(state).includes(far)) woke = state.moon.x;
    }
    expect(woke).toBeGreaterThan(20);
    expect(woke).toBeLessThan(NX - 40);
  });

  it('neither lose water nor let it cross their edges', () => {
    const sim = sleepingBay();
    const { state } = sim;
    const { water } = state.world;
    const total = () => water.reduce((sum, v) => sum + v, 0);
    const before = total();
    // Alone in the middle of the bay, so that awake tiles have sleeping ones on all sides.
    state.world.flowX[at(110, 34)] = 3;
    let mixed = 0;
    for (let t = 0; t < 200; t++) {
      sim.step(HOLD, []);
      const { length } = awakeTiles(state);
      if (length > 0 && length < TILES) mixed++;
    }
    expect(mixed).toBeGreaterThan(100);
    expect(Math.abs(total() / before - 1)).toBeLessThan(1e-6);
    for (let i = 0; i < water.length; i++) expect(water[i]).toBeGreaterThanOrEqual(0);
    expect(Math.max(...water)).toBeLessThan(SEA + 5);
  });

  it('carry on the same from a copy of the state, as a save would', () => {
    const sim = new Sim(content, createState(content, 3));
    for (let t = 0; t < 2400; t++) sim.step(HOLD, []);
    const asleep = TILES - awakeTiles(sim.state).length;
    expect(asleep).toBeGreaterThan(0);
    const copy = new Sim(content, structuredClone(sim.state));
    for (let t = 0; t < 600; t++) {
      const input = { held: true, moveX: 0.1, moveZ: t % 100 < 50 ? 0.5 : -0.5 };
      sim.step(input, []);
      copy.step(input, []);
    }
    expect(hashState(copy.state)).toBe(hashState(sim.state));
  });
});

describe('runs of awake tiles', () => {
  const list = ({ count, from, to, perRow }: Runs, tz: number) =>
    Array.from({ length: count[tz]! }, (_, r) => [from[tz * perRow + r], to[tz * perRow + r]]);

  it('cover the bay when all are awake', () => {
    const { runs, seams } = createAwake();
    for (const tz of [0, 1, 2, 3]) {
      expect(list(runs, tz)).toEqual([[0, NX]]);
      expect(list(seams, tz)).toEqual(tz === 0 ? [] : [[0, NX]]);
    }
  });

  it('leave out sleeping tiles, and seams with one on either side', () => {
    const state = createState(content, 1);
    state.calm.fill(after);
    state.calm[0] = 0;
    state.calm[TILES_X + 5] = 0;
    state.calm[3 * TILES_X + 11] = 0;
    const awake = createAwake();
    wakeTiles(state, content.sleep, awake);
    expect([0, 1, 2, 3].map((tz) => list(awake.runs, tz))).toEqual([
      [[0, 40], [80, 140]],
      [[0, 40], [80, 140]],
      [[80, 140], [200, 240]],
      [[200, 240]],
    ]);
    expect([0, 1, 2, 3].map((tz) => list(awake.seams, tz))).toEqual([
      [],
      [[0, 40], [80, 140]],
      [[80, 140]],
      [[200, 240]],
    ]);
  });
});
