import { describe, expect, it } from 'vitest';
import { content, seas } from '../../src/content';
import { stepCoast } from '../../src/sim/coast';
import { NX, NZ, SEA, WATER_END, Z0 } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { EMPTY, FALLEN, layoutOf, LIVED_IN } from '../../src/sim/hamlets';
import { hashState } from '../../src/sim/hash';
import { Sim, type Command, type SimEvent } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { FALLS, STANDS, wallRow } from '../../src/sim/wall';
import { carveTo, HOLD } from './hamlet-coast';
import { AT_WALL, atWall, nearFall, onBeat, REST, STRONG, strangeBed } from './wall-coast';

const wall = content.wall!;
const FREE = { held: false, moveX: 0, moveZ: 0 };
const WALL_EVENTS: readonly string[] = ['cracks', 'struck', 'heals', 'falls', 'link', 'opens', 'arrives'];
const about = (events: readonly SimEvent[]): string[] =>
  events.filter(({ type }) => WALL_EVENTS.includes(type)).map((event) => ('crests' in event && event.crests > 0 ? `${event.type} ${event.crests}` : event.type));

/** Plays until `done`, and returns what the steps said about the wall. */
function playUntil(sim: Sim, input: () => { held: boolean; moveX: number; moveZ: number }, done: (said: string[]) => boolean, seconds = 120): string[] {
  const said: string[] = [];
  for (let t = 0; t < seconds * 60; t++) {
    said.push(...about(sim.step(input(), [])));
    if (done(said)) return said;
  }
  return said;
}

describe('the wall', () => {
  it('is the last 14 rows of the first sea, along its whole length, and only there', () => {
    expect(content.layers.list.reduce((rows, { metres }) => rows + metres * 2, 0)).toBe(720);
    for (const seed of [0, 1, 2]) {
      const state = createState(content, seed, AT_WALL);
      const front = wallRow(state);
      expect(front).toBe(REST);
      expect(front + state.offset + wall.rows).toBe(Z0 + 720);
      const { rock, floor } = state.world;
      for (let z = front; z < NZ; z++) {
        for (let i = z * NX; i < (z + 1) * NX; i++) {
          expect(rock[i]).toBe(z < front + wall.rows ? wall.high : floor[i]!);
        }
      }
    }
    expect(createState(seas[1]!, 1, 700).crossing.wall).toBe(0);
    expect(createState(content, 1, 0).crossing.wall).toBeGreaterThan(NZ);
  });

  it('comes with the land as a new coast there would have it', () => {
    const state = createState(content, 4, AT_WALL - 40);
    expect(wallRow(state)).toBe(NZ);
    while (state.offset < AT_WALL) {
      // The sea has been up to the wall, or as far as it gets.
      carveTo(state, Math.min(wallRow(state), WATER_END));
      state.tick = 0;
      stepCoast(state, content);
    }
    expect(wallRow(state)).toBe(REST);
    const there = createState(content, 4, AT_WALL);
    for (const name of ['floor', 'rock', 'bed', 'water', 'health', 'rockType'] as const) {
      for (let i = wallRow(state) * NX; i < NZ * NX; i++) expect(state.world[name][i], `${name} ${i}`).toBe(there.world[name][i]);
    }
  });

  it('stands well behind the last hamlet', () => {
    for (let seed = 0; seed < 40; seed++) {
      const state = createState(content, seed);
      const last = content.hamlets.rows.length - 1;
      expect(state.crossing.wall - state.hamlets.row[last]! - layoutOf(state, content, last).back).toBeGreaterThan(20);
    }
  });

  it('holds the next sea, which stands 4 higher and does not move', () => {
    const state = atWall(2);
    const { bed, water, flowX, flowZ } = state.world;
    const sim = new Sim(content, state);
    const beat = onBeat(state, 120);
    for (let t = 0; t < 900; t++) sim.step(beat(), []);
    for (let i = (REST + wall.rows) * NX; i < NZ * NX; i++) {
      expect(bed[i]! + water[i]!).toBeCloseTo(SEA + wall.higher, 5);
      expect([flowX[i], flowZ[i]]).toEqual([0, 0]);
    }
  });
});

describe('before most of the coast has reached it', () => {
  it('nothing hurts it: neither strong crests, nor crabs, nor time', () => {
    // More than a tenth of the coast still has cliff in front of it, of a rock that nothing here can wear.
    const state = atWall(3, 0, 30, { ...STRONG, 'crab.count': 6 });
    const { world } = state;
    const hard: Content = { ...content, cliff: { ...content.cliff, undercut: { ...content.cliff.undercut, rate: 0 } } };
    const sim = new Sim(hard, state);
    const first = wallRow(state) * NX;
    const before = world.rock.slice(first);
    const beat = onBeat(state, 120);
    let strong = 0;
    const said = playUntil(sim, () => {
      if (state.multiplier >= wall.multiplier && state.resonance.lastCrest === state.tick) strong++;
      return beat();
    }, () => false, 90);
    expect(strong).toBeGreaterThan(10);
    expect(said).toEqual([]);
    expect(world.rock.slice(first)).toEqual(before);
    expect(world.health.subarray(first, first + wall.rows * NX).every((h) => h === 1)).toBe(true);
    expect(state.crossing).toMatchObject({ stage: STANDS, ready: 0, crests: 0 });
  });

  it('it waits for a hamlet that has not fallen, also when nobody is left in it', () => {
    const state = atWall(3);
    const sim = new Sim(content, state);
    const last = content.hamlets.rows.length - 1;
    for (const stage of [LIVED_IN, EMPTY]) {
      // Far behind the wall, where nothing happens to it.
      state.hamlets.stage[last] = stage;
      state.hamlets.row[last] = AT_WALL + NZ + 200;
      expect(playUntil(sim, () => HOLD, () => false, 3)).toEqual([]);
    }
    state.hamlets.stage[last] = FALLEN;
    expect(playUntil(sim, () => HOLD, (said) => said.length > 0, 3)).toEqual(['cracks']);
  });
});

describe('once most of the coast is there', () => {
  it('5 strong crests in a row bring it down, along its whole length', () => {
    const state = atWall(3);
    const sim = new Sim(content, state);
    const said = playUntil(sim, onBeat(state, 120), (all) => all.includes(`falls ${wall.crests}`));
    expect(said).toEqual(expect.arrayContaining(['cracks', 'struck 1', 'struck 2', 'struck 3', 'struck 4', 'falls 5']));
    expect(said.slice(-5)).toEqual(['struck 1', 'struck 2', 'struck 3', 'struck 4', 'falls 5']);
    expect(state.crossing.stage).toBe(FALLS);
    for (let t = 0; t < 90; t++) sim.step(HOLD, []);
    const { rock, capTop, capSpeed } = state.world;
    for (let i = REST * NX; i < (REST + wall.rows) * NX; i++) {
      expect(rock[i]! < SEA + wall.higher, `column ${i % NX}`).toBe(true);
      if (capTop[i] !== 0) expect(capSpeed[i]).toBeGreaterThan(0);
    }
  });

  it('weaker crests do nothing, however many', () => {
    const state = atWall(3);
    // At most x2.
    state.resonance.level = 1;
    const sim = new Sim(content, state);
    let hits = 0;
    const beat = onBeat(state, 120);
    const said = playUntil(sim, () => {
      if (state.resonance.lastCrest === state.tick) hits++;
      return beat();
    }, () => false, 60);
    expect(state.multiplier).toBeGreaterThan(1.5);
    expect(state.multiplier).toBeLessThan(wall.multiplier);
    expect(hits).toBeGreaterThan(15);
    expect(said).toEqual(['cracks']);
  });

  it('the row ends with a crest off the beat, or when none comes, and it is as it was', () => {
    for (const rest of [false, true]) {
      const state = atWall(3);
      const sim = new Sim(content, state);
      playUntil(sim, onBeat(state, 120), (all) => all.includes('struck 3'));
      expect(state.crossing.crests).toBe(3);
      // Half as long a swing, or none.
      let t = 0;
      const wild = () => ({ held: true, moveX: 0, moveZ: 30 + 22 * Math.sin((t++ * 4 * Math.PI) / state.resonance.slosh) - state.moon.targetZ });
      const said = playUntil(sim, rest ? () => HOLD : wild, (all) => all.includes('heals'), 30);
      expect(said.at(-1)).toBe('heals');
      expect(state.crossing).toMatchObject({ stage: STANDS, ready: 1, crests: 0 });
    }
  });

  it('what is missing of the keepsakes of this sea comes out with it, each once', () => {
    const state = atWall(3);
    const { first, size } = content.keepsakes;
    for (const n of [0, 3, 7]) state.keepsakes[n] = 1;
    const sim = nearFall(state);
    const told: number[] = [];
    const beat = onBeat(state, 120);
    for (let t = 0; state.crossing.stage === STANDS && t < 1200; t++) {
      state.crossing.crests = wall.crests - 1;
      state.resonance.steps = 14;
      for (const event of sim.step(beat(), [])) if (event.type === 'keepsake') told.push(event.keepsake);
    }
    expect(told).toEqual(Array.from({ length: size }, (_, n) => first + n).filter((n) => ![0, 3, 7].includes(n)));
    expect(state.keepsakes.subarray(first, first + size).every((n) => n === 1)).toBe(true);
    expect(state.keepsakes.subarray(first + size).every((n) => n === 0)).toBe(true);
  });

  it('the moon never does it alone, whether it repeats swings or drifts, and the player can come back to it', () => {
    const cross = (memory: number): void => {
      const state = atWall(3);
      state.upgrades['memory.unlock'] = memory;
      state.resonance.level = 6;
      const sim = new Sim(content, state);
      const beat = onBeat(state, 120);
      // The player leaves before it is ready.
      state.hamlets.stage[4] = EMPTY;
      state.hamlets.row[4] = AT_WALL + NZ + 200;
      for (let t = 0; t < 60 * 60; t++) sim.step(beat(), []);
      state.hamlets.stage[4] = FALLEN;
      state.resonance.steps = 0;
      // The crests of the last swings by hand are still on their way.
      for (let t = 0; t < 2 * state.resonance.slosh; t++) sim.step(FREE, []);
      let strong = 0;
      const alone = playUntil(sim, () => {
        if (state.multiplier >= wall.multiplier && state.resonance.lastCrest === state.tick) strong++;
        return FREE;
      }, () => false, 240);
      // It had crests enough.
      expect(strong).toBeGreaterThan(wall.crests);
      expect(alone.filter((word) => word !== 'cracks' && word !== 'heals')).toEqual([]);
      expect(state.crossing).toMatchObject({ stage: STANDS, ready: 1, crests: 0 });
      expect(playUntil(sim, onBeat(state, 120), (all) => all.includes('falls 5'))).toContain('falls 5');
    };
    cross(1);
    cross(0);
  });

  it('swings with the finger lifted in between count as the player\'s', () => {
    const state = atWall(3);
    const sim = new Sim(content, state);
    const beat = onBeat(state, 120);
    let t = 0;
    const said = playUntil(sim, () => {
      const move = beat();
      // Held for the way in and most of the way out, and let go of for the rest.
      return (t++ % Math.round(state.resonance.slosh)) < 0.8 * state.resonance.slosh ? move : FREE;
    }, (all) => all.includes('falls 5'));
    expect(said).toContain('falls 5');
  });
});

describe('the crossing', () => {
  /** Plays a whole crossing, on the beat, and then `after` steps. */
  const cross = (seed: number, after = 0, first: readonly Command[] = []): { state: GameState; said: string[]; earned: number } => {
    const state = atWall(seed);
    const sim = nearFall(state);
    const beat = onBeat(state, 120);
    sim.step(beat(), first);
    let [falls, sand] = [false, 0];
    const said = playUntil(sim, () => {
      state.crossing.crests = state.crossing.stage === STANDS && state.sea === 0 ? wall.crests - 1 : state.crossing.crests;
      if (!falls && state.crossing.stage === FALLS) [falls, sand] = [true, state.sand];
      return beat();
    }, (all) => all.includes('arrives'));
    const earned = state.sand - sand;
    for (let t = 0; t < after; t++) sim.step(beat(), []);
    return { state, said: said.filter((word) => !word.startsWith('struck')), earned };
  };

  it('ends on the coast that the second sea begins with, and plays the same each time', () => {
    const { state, said, earned } = cross(5);
    expect(said.filter((word) => word !== 'cracks' && word !== 'heals')).toEqual(['falls 5', 'link', 'opens', 'arrives']);
    expect([state.sea, state.offset, state.layer, state.crossing.wall, state.crossing.stage]).toEqual([1, 0, 0, 0, STANDS]);
    expect(strangeBed(state)).toBe(0);
    expect(state.hamlets.stage.every((stage) => stage === 0)).toBe(true);
    expect(earned).toBeGreaterThan(0);
    const { rock } = state.world;
    const fresh = createState(seas[1]!, 5).world;
    // The sea has only had time to touch the front of it.
    for (let i = 62 * NX; i < NZ * NX; i++) expect(rock[i]).toBe(fresh.rock[i]);
    expect(hashState(cross(5).state)).toBe(hashState(state));
  });

  it('is played on with the numbers of the second sea', () => {
    const { state } = cross(6);
    const sim = new Sim(content, state);
    expect(sim.numbers.layers.list).toEqual(seas[1]!.layers.list);
    const beat = onBeat(state, 120);
    let slabs = 0;
    for (let t = 0; t < 60 * 60; t++) for (const event of sim.step(beat(), [])) if (event.type === 'slab') slabs++;
    expect(slabs).toBeGreaterThan(0);
    let deep = 0;
    for (let i = WATER_END * NX; i < NZ * NX; i++) deep = Math.max(deep, state.world.water[i]!);
    expect(deep).toBe(0);
  });
});
