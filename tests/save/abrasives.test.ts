import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { readCode } from '../../src/save/code';
import { encodeCoast } from '../../src/save/coast';
import { readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import { newProgress, restoreGame, takeProgress } from '../../src/save/progress';
import { isBallInHand, layBall } from '../../src/sim/ball';
import { averageFace } from '../../src/sim/coast';
import { NX } from '../../src/sim/constants';
import { hashState } from '../../src/sim/hash';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { statOf } from '../../src/sim/upgrades';
import { strew } from '../sim/stony-coast';
import { wrongNumber } from '../sim/wall-coast';
import { hashBeforePits, paidBack } from './before-stones';
import { context, play } from './games';

const MOST = screen.start.maxResonance;
const BALL = { ...content.abrasives.ball, count: 1 };

const ok = (text: string): Save => {
  const read = readSave(text, context);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.save;
};
const restored = ({ progress, coast, memory, beforeKeepsakes }: Save): GameState => {
  const fresh = createState(content, 99);
  restoreGame(fresh, seas, progress, coast, MOST, memory, beforeKeepsakes);
  return fresh;
};
const save = (state: GameState): string => writeSave(state, takeProgress(state, newProgress(0)), 'corner', context);

/** Flint chalk with all the stones there can be, the ball before the cliff and a sill. */
let stony: GameState;
let text: string;
beforeAll(() => {
  stony = createState(content, 5, 220);
  Object.assign(stony.upgrades, { 'moon.mass': 6, 'cliff.salt': 4, 'ball.iron': 1, 'stone.sill': 2, 'stone.sharp': 2 });
  stony.resonance.level = 4;
  strew(stony, { ...content, abrasives: { ...content.abrasives, ball: BALL } }, NX / 2);
  // Long enough for stones to have broken rock.
  play(stony, 3, 1800);
  text = save(stony);
}, 10 * 60_000);

type File = Record<string, unknown> & { abrasives: { check: number; data: string } };
const changed = (change: (file: File) => void): Save => {
  const file = JSON.parse(text) as File;
  change(file);
  return ok(JSON.stringify(file));
};

describe('stones, the ball and the sill', () => {
  it('are all in the game that is saved here', () => {
    const { stones, ball, sill, made, struck } = stony.abrasives;
    expect(stones.count).toBeGreaterThan(100);
    expect(stones.rests.subarray(0, stones.count).some((rests) => rests === 1)).toBe(true);
    expect(stones.rests.subarray(0, stones.count).some((rests) => rests === 0)).toBe(true);
    expect([ball.out, sill > 0, made > 200, struck > 0]).toEqual([1, true, true, true]);
  });

  it('come back to the last bit, and the game goes on as if it had never stopped', () => {
    const back = restored(ok(text));
    expect(hashState(back)).toBe(hashState(stony));
    const straight = restored(ok(text));
    // Saved and loaded again and again, at moments when anything may be going on.
    let stopped = back;
    for (const steps of [1, 7, 100, 233, 400]) {
      play(straight, 8, steps);
      play(stopped, 8, steps);
      stopped = restored(ok(save(stopped)));
      expect(hashState(stopped), `after ${steps} more steps`).toBe(hashState(straight));
    }
    play(stony, 8, 741);
    expect(hashState(stony)).toBe(hashState(straight));
  });

  it('take little room', () => {
    const { abrasives, coast } = JSON.parse(text);
    const all = createState(content, 5, 220);
    strew(all, { ...content, abrasives: { ...content.abrasives, ball: BALL } }, NX / 2);
    const full = JSON.parse(save(all)).abrasives.data.length;
    console.log(`${text.length} characters, ${abrasives.data.length} of them for ${stony.abrasives.stones.count} stones and ${coast.data.length} for the coast; ${full} for ${all.abrasives.stones.count} stones that lie still`);
    expect(abrasives.data.length).toBeLessThan(60_000);
    expect(text.length).toBeLessThan(600_000);
  });

  it('are gone when their part is damaged, and all else stays, with the ball in the hand', () => {
    const data = JSON.parse(text).abrasives.data as string;
    const whole = ok(text);
    const sill = whole.coast!.abrasives && restored(whole).abrasives.sill;
    for (const harm of [
      (file: File) => delete (file as Partial<File>).abrasives,
      (file: File) => ((file.abrasives as unknown) = null),
      (file: File) => ((file.abrasives as unknown) = [1, 2]),
      (file: File) => (file.abrasives.check = 1),
      (file: File) => (file.abrasives.data = data.slice(0, 200)),
      (file: File) => (file.abrasives.data = `${data.slice(0, 99)}!${data.slice(100)}`),
      // That of the coast, which is much longer.
      (file: File) => (file.abrasives = file.coast as File['abrasives']),
    ]) {
      const read = changed(harm);
      expect(read.coast!.abrasives).toBeUndefined();
      expect(read.progress).toEqual(whole.progress);
      const back = restored(read);
      expect(encodeCoast(back)).toEqual(JSON.parse(text).coast);
      const { stones, ball } = back.abrasives;
      expect([stones.count, ball.out, isBallInHand(back, BALL)]).toEqual([0, 0, true]);
      // Measured on the bed, so that it does not rise a second time.
      expect(back.abrasives.sill).toBeCloseTo(sill!, 3);
      play(back, 1, 120);
      expect(wrongNumber(back)).toBe('');
    }
  });

  it('are left out when they make no sense, and never written so', () => {
    const { most, kinds } = content.abrasives;
    for (const harm of [
      ({ stones }) => (stones.x[3] = NaN),
      ({ stones }) => (stones.x[3] = NX),
      ({ stones }) => (stones.z[3] = -1),
      ({ stones }) => (stones.kind[3] = kinds.length),
      ({ stones }) => (stones.size[3] = -1),
      ({ stones }) => (stones.sand[3] = -1),
      ({ stones }) => (stones.count = most + 1),
      ({ ball }) => (ball.x = -4),
      ({ ball }) => (ball.out = 2),
      (abrasives) => (abrasives.wait = 0.5),
      (abrasives) => (abrasives.sill = 1e6),
      (abrasives) => (abrasives.raised[7] = Infinity),
      ({ news }) => (news.blows = 1000),
    ] as ((abrasives: GameState['abrasives']) => unknown)[]) {
      const bad = restored(ok(text));
      harm(bad.abrasives);
      const file = JSON.parse(save(bad));
      expect(file.abrasives, String(harm)).toBeUndefined();
      expect(ok(JSON.stringify(file)).coast).not.toBeNull();
    }
  });

  it('go with the coast, and the ball is in the hand then', () => {
    const back = restored(changed((file) => (file.coast = null)));
    expect([back.abrasives.stones.count, back.abrasives.sill, isBallInHand(back, BALL)]).toEqual([0, 0, true]);
    expect(back.upgrades['ball.iron']).toBe(1);
  });

  it('a ball that was never bought is on no bed', () => {
    const cheat = restored(ok(text));
    cheat.upgrades['ball.iron'] = 0;
    expect(restored(ok(save(cheat))).abrasives.ball.out).toBe(0);
  });
});

describe('a save of version 12', () => {
  // Written by the code of session 4.10, before there were stones, with 14 crabs, two of which carry what they have dug.
  // It is never to be written again.
  const file = readFileSync(new URL('version-12.json', import.meta.url), 'utf8').trim();
  const old = JSON.parse(file) as { version: number; crabs: number[][]; progress: ReturnType<typeof newProgress>; keepsakes: number[]; coast: unknown };

  it('keeps all it had but its crabs, and has no stones', () => {
    expect([old.version, old.crabs.length, 'abrasives' in old]).toEqual([12, 14, false]);
    const read = ok(file);
    expect(read.progress).toEqual({ ...paidBack(old.progress), keepsakes: old.keepsakes });
    const back = restored(read);
    expect(encodeCoast(back)).toEqual(old.coast);
    const { stones, ball, made, sill } = back.abrasives;
    expect([stones.count, ball.out, made]).toEqual([0, 0, 0]);
    expect(sill).toBeCloseTo(0, 5);
    expect(statOf(back, content.upgrades, 'ball.count')).toBe(0);
    expect([back.placed.count, back.reefs.count]).toEqual([1, 1]);
  });

  it('plays on with stones, and is then saved as it is', () => {
    const back = restored(ok(file));
    const start = back.offset + averageFace(back.world);
    for (let k = 0; k < 6 && back.abrasives.made === 0; k++) play(back, 2 + k, 1200);
    expect(back.abrasives.made).toBeGreaterThan(0);
    expect(back.offset + averageFace(back.world)).toBeGreaterThan(start);
    const again = JSON.parse(save(back));
    expect(again.version).toBe(VERSION);
    expect(hashState(restored(ok(JSON.stringify(again))))).toBe(hashState(restored(ok(save(back)))));
    expect(restored(ok(JSON.stringify(again))).abrasives.stones).toEqual(back.abrasives.stones);
  });

  it('has a code that still works', () => {
    const code = readFileSync(new URL('version-12.code.txt', import.meta.url), 'utf8').trim();
    expect(readCode(code, context)).toEqual({ kind: 'ok', progress: { ...paidBack(old.progress), keepsakes: old.keepsakes } });
  });
});

it('buys the ball once, and it is there whatever happens to the save', () => {
  const state = createState(content, 2);
  state.gold = 1e6;
  const sim = new Sim(content, state);
  const HOLD = { held: true, moveX: 0, moveZ: 0 };
  expect(sim.step(HOLD, [{ type: 'placeBall', x: 120, z: 40 }]).map(({ type }) => type)).toEqual(['ballRefused']);
  expect(sim.step(HOLD, [{ type: 'buy', id: 'ball.iron' }]).map(({ type }) => type)).toEqual(['bought']);
  const { gold } = state;
  expect(gold).toBeLessThan(1e6);
  expect(isBallInHand(state, sim.numbers.abrasives.ball)).toBe(true);
  expect(sim.step(HOLD, [{ type: 'buy', id: 'ball.iron' }])).toEqual([]);
  expect(state.gold).toBe(gold);
  // Nobody has a boulder yet, and it goes down all the same.
  expect(state.placed.hand).toBe(0);
  expect(sim.step(HOLD, [{ type: 'placeBall', x: 120, z: 40 }]).map(({ type }) => type)).toEqual(['ballPlaced']);
  for (const loaded of [restored(ok(save(state))), restored(ok(JSON.stringify({ ...JSON.parse(save(state)), coast: null })))]) {
    expect(loaded.upgrades['ball.iron']).toBe(1);
    const { ball } = loaded.abrasives;
    if (ball.out === 0) expect(layBall(loaded, BALL, 120, 40)).toBe(true);
    expect(ball.out).toBe(1);
  }
});

describe('a save of version 14, from before there were Pitted stones', () => {
  // Written by the code of session 4.13 after a minute of the casual bot in flint chalk, with 97 stones, the ball on the bed
  // and a sill of two levels. It is never to be written again.
  const file = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8').trim();
  /** The hash of the state as that code had it. */
  const SAVED = 2584964065;
  const LEVELS = {
    'moon.mass': 4, 'moon.grip': 6, 'cliff.salt': 2, 'boulder.hold': 1, 'ball.iron': 1, 'stone.coarse': 3, 'stone.tough': 2,
    'stone.sharp': 2, 'stone.sill': 2, 'res.level': 3,
  };

  it('is the same game to the last bit, with no level of them, and plays on', () => {
    const old = file('version-14.json');
    expect([JSON.parse(old).version, VERSION]).toEqual([14, 14]);
    const save = ok(old);
    expect(save.progress.upgrades).toEqual(LEVELS);
    const state = restored(save);
    expect(state.upgrades['stone.pitted']).toBe(0);
    expect([state.abrasives.stones.count, state.abrasives.ball.out, state.abrasives.sill]).toEqual([97, 1, 3]);
    expect(hashBeforePits(state)).toBe(SAVED);
    play(state, 3, 900);
    expect(wrongNumber(state)).toBe('');
  });

  it('keeps a level that is bought then, in the save and in its code', () => {
    const state = restored(ok(file('version-14.json')));
    state.gold = 1e4;
    new Sim(content, state).step({ held: false, moveX: 0, moveZ: 0 }, [{ type: 'buy', id: 'stone.pitted' }]);
    const again = ok(save(state));
    expect(again.progress.upgrades).toEqual({ ...LEVELS, 'stone.pitted': 1 });
    expect(hashState(restored(again))).toBe(hashState(state));
    const code = readCode(file('version-14.code.txt'), context);
    if (code.kind !== 'ok') throw new Error(code.kind);
    expect(code.progress.upgrades).toEqual(LEVELS);
  });
});
