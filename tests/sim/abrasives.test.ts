import { describe, expect, it } from 'vitest';
import { screen, seasWithAbrasives } from '../../src/content';
import { ballRestFor, layBall, toHand } from '../../src/sim/ball';
import { blow, FORCE, strikeRock } from '../../src/sim/cliff';
import { faceRow } from '../../src/sim/coast';
import { DEEP, NX, SEA, Z0 } from '../../src/sim/constants';
import type { AbrasivesContent, Content } from '../../src/sim/content';
import { CLIMBS, createLoosened, DIGS, GOES, PUSHES, type Crabs } from '../../src/sim/crabs';
import { heed, wayTo } from '../../src/sim/crab-paths';
import { EMPTY, isLivedOn, LEAVING, LIVED_IN } from '../../src/sim/hamlets';
import type { MoonInput } from '../../src/sim/moon';
import { Sim, type SimEvent } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { stepAbrasives } from '../../src/sim/stone-steps';
import { STONE_ARRAYS, TO_DEEP, WORN } from '../../src/sim/stones';
import { stepTrails } from '../../src/sim/trails';
import { put, strew } from './stony-coast';

// The trial of abrasives. What it leaves alone is in abrasives-off.test.ts, ten minutes of anything in
// abrasives-wild.test.ts, and people in leaving.test.ts.

const content = seasWithAbrasives[0]!;
const numbers = content.abrasives!;
const FLINT_CHALK = 220;
const CLAY = 420;
const MIDDLE = NX / 2;

/** The trial with some of its numbers changed. */
const having = (changed: Partial<AbrasivesContent>): Content => ({ ...content, abrasives: { ...numbers, ...changed } });
/** With nothing that comes in from the deep. */
const alone = having({ drift: { ...numbers.drift, seconds: { min: 1e6, span: 0 } } });

function game(from: Content, rows: number, seed = 1, levels: Record<string, number> = {}): Sim {
  const state = createState(from, seed, rows);
  state.resonance.level = 4;
  Object.assign(state.upgrades, { 'moon.mass': 5, 'cliff.salt': 3, ...levels });
  return new Sim(from, state);
}

/** On the beat, in front of column `x`, so many rows to each side of the middle. */
function onBeat(sim: Sim, x = MIDDLE, far = 17): () => readonly SimEvent[] {
  const { moon, resonance } = sim.state;
  let [turn, toCoast, t] = [0, false, 0];
  return () => {
    if (t >= turn) {
      toCoast = !toCoast;
      turn = t + resonance.slosh / 2;
    }
    t++;
    const input: MoonInput = { held: true, moveX: x - moon.targetX, moveZ: 28 + (toCoast ? far : -far) - moon.targetZ };
    return sim.step(input, []);
  };
}

const sum = (list: Float32Array): number => list.reduce((all, one) => all + one, 0);
/** The sand on the bed and in the stones. */
const sandIn = ({ world, abrasives }: GameState): number => sum(world.sand) + sum(abrasives!.stones.sand);
const stonesOf = ({ abrasives }: GameState): number[] => STONE_ARRAYS.flatMap((name) => [...abrasives!.stones[name]]);

/** Water that runs along the bed everywhere at one speed. */
function run({ world }: GameState, alongX: number, alongZ: number): void {
  for (let i = 0; i < world.water.length; i++) {
    if (world.water[i]! < 1) continue;
    world.flowX[i] = alongX;
    world.flowZ[i] = alongZ;
  }
}

describe('the moon', () => {
  it('moves no stone over still water, wherever it is', () => {
    const states = [30, 200].map((x) => {
      const state = createState(alone, 1, FLINT_CHALK);
      strew(state, alone, MIDDLE);
      put(state, alone, MIDDLE + 0.5, 20.5, { kind: 'pumice', size: 1.5 });
      state.moon.x = state.moon.targetX = x;
      state.moon.z = 25;
      let places: number[] = [];
      for (let t = 0; t < 900; t++) {
        // By then those that lay on the slope of a heap have come to rest.
        if (t === 600) places = [...state.abrasives!.stones.x];
        state.tick++;
        state.world.flowX.fill(0);
        state.world.flowZ.fill(0);
        stepAbrasives(state, alone);
      }
      state.abrasives!.stones.x.forEach((now, k) => expect(Math.abs(now - places[k]!)).toBeLessThan(0.2));
      return state;
    });
    expect(stonesOf(states[0]!)).toEqual(stonesOf(states[1]!));
    // What had room to lie down does.
    const { rests, count } = states[0]!.abrasives!.stones;
    expect(rests.slice(0, count).reduce((n, one) => n + one, 0)).toBeGreaterThan(count * 0.9);
  });
});

describe('matter', () => {
  it('is only moved: what becomes a stone does not become sand', () => {
    const without = having({ rocks: {} });
    const all = having({
      rocks: { 'packed-clay': { kind: 'flint', chance: 1, size: { min: 1, span: 0.5 }, crowd: 1, vein: 0 } },
    });
    const [plain, stony] = [without, all].map((from) => {
      const state = createState(from, 1, CLAY);
      // Once without a blow, so that it knows how far there is water to wear rock.
      new Sim(from, state).step({ held: false, moveX: 0, moveZ: 0 }, []);
      for (let x = 60; x < 180; x += 4) {
        blow[FORCE] = 1000;
        strikeRock(state, from, faceRow(state.world, x) * NX + x);
      }
      return state;
    }) as [GameState, GameState];
    expect(stony.abrasives!.stones.count).toBeGreaterThan(30);
    expect(plain.abrasives!.stones.count).toBe(0);
    expect(sum(stony.world.sand)).toBeLessThan(sum(plain.world.sand));
    expect(sandIn(stony) / sandIn(plain)).toBeCloseTo(1, 5);
    expect([...stony.world.rock]).toEqual([...plain.world.rock]);
  });

  it('comes out of a stone as sand while it grinds along the bed, until nothing is left', () => {
    // Water that rolls them and never lifts them.
    const rough = { ...alone, abrasives: { ...alone.abrasives!, grind: 0.02, lift: { rate: 0, reach: 1 } } };
    const state = createState(rough, 1, FLINT_CHALK);
    for (let k = 0; k < 20; k++) put(state, rough, 60 + 4 * k, 24.5, { size: 1 + k / 20 });
    // It would break rock, which leaves sand of its own.
    toHand(state, state.abrasives!.ball);
    const before = sandIn(state);
    const { stones, news } = state.abrasives!;
    let [worn, blunted] = [0, 1];
    for (let t = 0; t < 60 * 60 && stones.count > 0; t++) {
      state.tick++;
      const there = Math.floor(t / 90) % 2 === 0 ? 36 : -36;
      run(state, there, 0);
      stepAbrasives(state, rough);
      for (let n = 0; n < news.ended; n++) if (news.why[n] === WORN) worn++;
      if (t === 300) blunted = Math.min(...stones.sharp.slice(0, stones.count));
    }
    expect(blunted).toBeLessThan(0.99);
    expect(worn).toBe(20);
    expect(sandIn(state)).toBeCloseTo(before, 2);
  });

  it('is banked as sand when a stone goes into the deep', () => {
    const sim = game(alone, 0);
    const { state } = sim;
    sim.step({ held: false, moveX: 0, moveZ: 0 }, []);
    const calm = state.sand;
    const k = put(state, alone, MIDDLE + 0.5, DEEP + 0.2, { size: 1.8, alongZ: -20 });
    const worth = state.abrasives!.stones.sand[k]!;
    let why = 0;
    for (let t = 0; t < 120; t++) {
      sim.step({ held: false, moveX: 0, moveZ: 0 }, []);
      if (state.abrasives!.news.ended > 0) why = state.abrasives!.news.why[0]!;
    }
    expect(why).toBe(TO_DEEP);
    expect(state.sand - calm).toBeGreaterThan(worth * content.sand.value * 0.9);
  });

  it('keeps to the cap, and the most worn stone goes first', () => {
    const state = createState(alone, 1, FLINT_CHALK);
    strew(state, alone, MIDDLE);
    const { stones, news } = state.abrasives!;
    expect(stones.count).toBe(numbers.most);
    stones.size[17] = 0.6;
    const before = sandIn(state);
    put(state, alone, 30.5, 30.5, { size: 1 });
    expect(stones.count).toBe(numbers.most);
    expect(news.ended).toBe(1);
    expect([...stones.size.slice(0, stones.count)].some((size) => Math.abs(size - 0.6) < 0.01)).toBe(false);
    expect(sandIn(state)).toBeCloseTo(before + numbers.kinds[0]!.sand, 2);
  });
});

describe('a hit', () => {
  /** The health that the cliff loses to one stone that flies at it. */
  function hitWith(what: { size?: number; speed?: number; kind?: string; sharp?: number }, rows = CLAY): number {
    const state = createState(alone, 1, rows);
    new Sim(alone, state).step({ held: false, moveX: 0, moveZ: 0 }, []);
    state.world.flowX.fill(0);
    state.world.flowZ.fill(0);
    const { size = 0.8, speed = 14, kind = 'flint', sharp = 1 } = what;
    const k = put(state, alone, MIDDLE + 0.5, faceRow(state.world, MIDDLE) - 0.05, { size, kind, alongZ: speed, y: 20 });
    state.abrasives!.stones.sharp[k] = sharp;
    for (let t = 0; t < 4; t++) stepAbrasives(state, alone);
    return state.abrasives!.struck;
  }

  it('does more the faster, the heavier, the harder and the sharper the stone is', () => {
    const plain = hitWith({});
    expect(plain).toBeGreaterThan(0);
    expect(hitWith({ speed: 20 })).toBeGreaterThan(plain * 1.3);
    expect(hitWith({ size: 1.1 })).toBeGreaterThan(plain * 1.3);
    expect(hitWith({ kind: 'rubble' })).toBeLessThan(plain * 0.7);
    expect(hitWith({ sharp: numbers.kinds[0]!.blunt })).toBeLessThan(plain * 0.7);
    expect(hitWith({ speed: numbers.hit.least - 1 })).toBe(0);
    expect(hitWith({ speed: numbers.hit.breaks - 1 })).toBe(0);
  });

  it('leaves nothing behind for the water, which goes on to break rock at the tide line only', () => {
    expect(hitWith({})).toBeGreaterThan(numbers.hit.chip);
    expect([...blow].slice(1)).toEqual([SEA, SEA]);
  });

  it('is turned back at the edge of the cliff, however high it is thrown', () => {
    const state = createState(alone, 1, FLINT_CHALK);
    const k = put(state, alone, MIDDLE + 0.5, faceRow(state.world, MIDDLE) - 2, { alongZ: 60, y: 45 });
    const health = state.world.health.slice();
    const { stones } = state.abrasives!;
    for (let t = 0; t < 60; t++) {
      stepAbrasives(state, alone);
      expect(stones.z[k]!).toBeLessThan(faceRow(state.world, Math.floor(stones.x[k]!)));
      if (stones.y[k]! > 40) expect(state.world.health).toEqual(health);
    }
  });

  it('does nothing to the ground of a hamlet and before it, until the last one has left', () => {
    const { row } = createState(content, 1).hamlets;
    const state = createState(content, 1, row[0]! - 84);
    const { hamlets, world } = state;
    const x = hamlets.x[0]!;
    // Its first row, and as far out as where the bell rings and a crater more.
    const rows = [84, 84 - content.hamlets.rings - numbers.hit.clear];
    const strikes = (z: number): number => {
      blow[FORCE] = 5;
      strikeRock(state, content, z * NX + x);
      return blow[FORCE]!;
    };
    // After a step of erosion, or nothing is worn anywhere.
    game(content, row[0]! - 84).step({ held: false, moveX: 0, moveZ: 0 }, []);
    const health = world.health.slice();
    for (const stage of [LIVED_IN, LEAVING]) {
      hamlets.stage[0] = stage;
      for (const z of rows) expect(isLivedOn(state, content, numbers.hit.clear, x, z)).toBe(true);
      expect(rows.map(strikes)).toEqual([0, 0]);
    }
    expect(world.health).toEqual(health);
    // While they leave it does nothing anywhere, as the land slides by what is worn on the whole coast.
    const before = (): boolean => isLivedOn(state, content, numbers.hit.clear, x, rows[1]! - 1);
    expect(before()).toBe(true);
    hamlets.stage[0] = LIVED_IN;
    expect(before()).toBe(false);
    hamlets.stage[0] = EMPTY;
    for (const z of rows) expect(isLivedOn(state, content, numbers.hit.clear, x, z)).toBe(false);
    expect(strikes(rows[1]!)).toBeGreaterThan(0);
  });

  it('does more to softer rock, and nothing to the wall', () => {
    expect(hitWith({}, 0)).toBeGreaterThan(hitWith({}, 600));
    const state = createState(alone, 1, screen.start.wall.rows);
    new Sim(alone, state).step({ held: false, moveX: 0, moveZ: 0 }, []);
    const row = state.crossing.wall - state.offset;
    const { rock, health } = state.world;
    const before = [...rock, ...health];
    for (let x = 20; x < 220; x += 20) {
      blow[FORCE] = 1e6;
      strikeRock(state, alone, row * NX + x);
      expect(blow[FORCE]).toBe(0);
    }
    expect([...rock, ...health]).toEqual(before);
  });
});

describe('on the beat', () => {
  it('flints come out of the cliff, go out and in with the water and strike the rock', () => {
    const coasts = [1, 2];
    let [made, there, hits, struck] = [0, 0, 0, 0];
    for (const seed of coasts) {
      const sim = game(alone, FLINT_CHALK, seed);
      const step = onBeat(sim);
      const { stones, news, ball } = sim.state.abrasives!;
      /** The farthest out that each stone has been since it last came in. */
      const out = new Float32Array(numbers.most).fill(99);
      for (let t = 0; t < 60 * 60; t++) {
        const { offset } = sim.state;
        step();
        expect(stones.count).toBeLessThanOrEqual(numbers.most);
        expect(ball.out === 0 || ball.z > DEEP).toBe(true);
        hits += news.blows;
        // Then another stone may have the number of the one that is gone.
        if (news.ended > 0 || sim.state.offset !== offset) out.fill(99);
        for (let k = 0; k < stones.count; k++) {
          if (stones.z[k]! > out[k]! + 10) {
            there++;
            out[k] = stones.z[k]!;
          }
          out[k] = Math.min(out[k]!, stones.z[k]!);
        }
      }
      made += sim.state.abrasives!.made;
      struck += sim.state.abrasives!.struck;
    }
    // How many there are to strike it differs a lot from coast to coast in the first minute.
    expect(made).toBeGreaterThan(20 * coasts.length);
    expect(there).toBeGreaterThan(5 * coasts.length);
    expect(hits).toBeGreaterThan(20 * coasts.length);
    expect(struck).toBeGreaterThan(50 * coasts.length);
  });

  it('a beach of stones shelters the cliff behind it in a moderate sea', () => {
    // No stones come out of the rock, and the crabs leave those of the beach alone.
    const still = having({ ...alone.abrasives!, rocks: {}, crabs: { ...numbers.crabs, light: 0 } });
    const lost = (seed: number, beach: boolean): number => {
      const sim = game(still, CLAY, seed);
      const { state } = sim;
      if (beach) strew(state, still, MIDDLE, 1);
      toHand(state, state.abrasives!.ball);
      const faces = () => Array.from({ length: 50 }, (_, k) => faceRow(state.world, MIDDLE - 25 + k) + state.offset);
      const before = faces();
      const step = onBeat(sim, MIDDLE, 10);
      for (let t = 0; t < 16 * 60; t++) step();
      return faces().reduce((all, row, k) => all + row - before[k]!, 0) / 50;
    };
    // On one coast it may only seem so.
    for (const seed of [1, 2, 3]) {
      const bare = lost(seed, false);
      expect(bare).toBeGreaterThan(0.8);
      expect(lost(seed, true), `coast ${seed}`).toBeLessThan(bare * 0.8);
    }
  });
});

describe('the iron ball', () => {
  it('lies there from the start, lies still in a calm sea and smashes the foot of the cliff when it is struck', () => {
    const state = createState(alone, 1, FLINT_CHALK);
    const { ball } = state.abrasives!;
    expect(ball.out).toBe(1);
    const { x, z } = ball;
    const sim = new Sim(alone, state);
    for (let t = 0; t < 600; t++) sim.step({ held: true, moveX: 0, moveZ: 0 }, []);
    expect(Math.hypot(ball.x - x, ball.z - z)).toBeLessThan(1.5);
    toHand(state, ball);
    expect(layBall(state, numbers.ball, MIDDLE, faceRow(state.world, MIDDLE) - 6)).toBe(true);
    ball.still = 0;
    ball.alongZ = 14;
    const broke = state.abrasives!.smashed;
    for (let t = 0; t < 60; t++) stepAbrasives(state, alone);
    expect(ball.hits).toBeGreaterThan(0);
    expect(state.abrasives!.smashed - broke).toBeGreaterThan(4);
  });

  it('is picked up and put down with commands, and comes back out of the deep', () => {
    const sim = game(alone, 0);
    const { state } = sim;
    const { ball } = state.abrasives!;
    const rest = { held: false, moveX: 0, moveZ: 0 };
    const does = (command: Parameters<Sim['step']>[1][number]) => sim.step(rest, [command]).map(({ type }) => type);
    expect(does({ type: 'liftBall', x: Math.floor(ball.x), z: Math.floor(ball.z) })).toContain('ballLifted');
    expect(ball.out).toBe(0);
    // There is no room in the cliff.
    expect(ballRestFor(state, numbers.ball, 60, Z0 + 14)).toBe(-1);
    expect(does({ type: 'placeBall', x: 60, z: Z0 + 14 })).toContain('ballRefused');
    expect(does({ type: 'placeBall', x: 60, z: 30 })).toContain('ballPlaced');
    expect([ball.out, ball.x, ball.z]).toEqual([1, 60.5, 30.5]);
    ball.z = DEEP + 0.5;
    ball.still = 0;
    ball.alongZ = -30;
    const seen: string[] = [];
    for (let t = 0; t < 60; t++) seen.push(...sim.step(rest, []).map(({ type }) => type));
    expect(seen).toContain('ballReturned');
    expect(ball.out).toBe(0);
  });
});

describe('a trail', () => {
  /** Lets one crab go to and fro along row `row`, for so many steps. */
  function walk(state: GameState, crabs: Crabs, row: number, steps: number): void {
    for (let t = 0; t < steps; t++) {
      state.tick++;
      crabs.doing[0] = GOES;
      crabs.x[0] = 60 + (Math.floor(t / 4) % 60) + 0.5;
      crabs.z[0] = row + 0.5;
      stepTrails(state, content, createLoosened());
    }
  }
  const at = (x: number, z: number): number => z * NX + x;

  it('is worn by crabs that walk one way again and again, guides others and the water, and heals', () => {
    const state = createState(content, 1, 0);
    const { crabs, world } = state;
    const { trail } = state.abrasives!;
    world.sand.fill(0);
    crabs.count = 1;
    walk(state, crabs, 30, 60 * 60);
    expect(trail[at(90, 30)]).toBeGreaterThan(0.4);
    expect(trail[at(90, 34)]).toBe(0);
    expect(world.rock[at(90, 30)]).toBeCloseTo(world.floor[at(90, 30)]! - trail[at(90, 30)]!, 4);

    // Water runs a little faster there than beside it.
    crabs.count = 0;
    run(state, 10, 0);
    for (let t = 0; t < 30; t++) stepTrails(state, content, createLoosened());
    expect(world.flowX[at(90, 30)]).toBeGreaterThan(world.flowX[at(90, 34)]! * 1.001);

    // A crab that walks beside it goes over to it.
    const [start, goal] = [at(58, 34), at(122, 34)];
    heed(null, undefined);
    expect(wayTo(world, start, goal)).toBe(goal);
    heed(state.abrasives!, numbers.trails);
    let here = start;
    let worn = 0;
    for (let n = 0; n < 20 && here !== goal; n++) {
      here = wayTo(world, here, goal);
      if (trail[here]! > 0.2) worn++;
    }
    heed(null, undefined);
    expect(here).toBe(goal);
    expect(worn).toBeGreaterThan(3);

    const deep = trail[at(90, 30)]!;
    state.tick = 0;
    for (; state.tick < 60 * numbers.trails.seconds; state.tick += numbers.trails.everyTicks) stepTrails(state, content, createLoosened());
    expect(trail[at(90, 30)]).toBeLessThan(deep * 0.5);
  });
});

describe('crabs', () => {
  it('only collect, gather at a large pile and leave it when it has shrunk', () => {
    const pile = { x: 150, z: 30, half: 6 };
    /** Most crabs at the pile at once, and how many are there at the end. */
    const crowdOf = (from: Content): { most: number; last: number; dug: boolean } => {
      const sim = game(from, 0, 1, { 'crab.count': 12 });
      const { state } = sim;
      const { crabs, world } = state;
      world.sand.fill(0);
      for (let z = pile.z - pile.half; z <= pile.z + pile.half; z++) {
        for (let x = pile.x - pile.half; x <= pile.x + pile.half; x++) world.sand[z * NX + x] = 0.9;
      }
      // Little ones for the others.
      for (let x = 12; x < NX; x += 16) for (let z = 20; z < 23; z++) world.sand.fill(0.8, z * NX + x, z * NX + x + 3);
      let [most, last, dug] = [0, 0, false];
      for (let t = 0; t < 60 * 60; t++) {
        sim.step({ held: true, moveX: 20 - state.moon.targetX, moveZ: 8 - state.moon.targetZ }, []);
        last = 0;
        for (let k = 0; k < crabs.count; k++) {
          const doing = crabs.doing[k]!;
          if (doing === CLIMBS || doing === DIGS) dug = true;
          if (Math.abs(crabs.x[k]! - pile.x) < 12 && crabs.z[k]! < pile.z + 10 && (doing === GOES || doing === PUSHES)) last++;
        }
        most = Math.max(most, last);
      }
      return { most, last, dug };
    };
    const trial = crowdOf(alone);
    expect(trial.most).toBeGreaterThanOrEqual(4);
    expect(trial.last).toBeLessThan(trial.most);
    expect(trial.dug).toBe(false);
  });
});
