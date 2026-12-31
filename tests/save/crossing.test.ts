import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { crcOfText } from '../../src/save/bytes';
import { makeCode, readCode } from '../../src/save/code';
import { encodeCoast } from '../../src/save/coast';
import { readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import { newProgress, restoreGame, takeProgress } from '../../src/save/progress';
import { NX, NZ, WATER_END, Z0 } from '../../src/sim/constants';
import { hashState } from '../../src/sim/hash';
import { putDown } from '../../src/sim/placed';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { FALLS, SLIDES, STANDS, wallRow } from '../../src/sim/wall';
import { AT_WALL, atWall, levelOf, nearFall, onBeat, strangeBed, wrongNumber } from '../sim/wall-coast';
import { bare, hashBeforeStones, paidBack } from './before-stones';
import { context, play } from './games';

const MOST = screen.start.maxResonance;

const ok = (text: string): Save => {
  const read = readSave(text, context);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.save;
};
const restored = ({ progress, coast, memory, beforeKeepsakes }: Save): GameState => {
  const fresh = createState(content, 0);
  restoreGame(fresh, seas, progress, coast, MOST, memory, beforeKeepsakes);
  return fresh;
};
const save = (state: GameState): string => writeSave(state, takeProgress(state, newProgress(0)), 'corner', context);
const fixture = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8').trim();

describe('a save of version 11', () => {
  // Written by the code of session 4.6, before there was a wall, and never to be written again. The numbers were worked
  // out by that code too: the hash of the state as it loads it. That after 900 steps is from the code of session 4.10, with
  // all crabs sold, and played here where no rock holds a stone. Crabs have left the game since, and their gold is put
  // aside for both.
  const games = [
    { name: 'version-11', loaded: 2774021767, played: 4198300086, wall: Z0 + 720 - content.wall!.rows },
    // This one has gone past the rows where the wall now is.
    { name: 'version-11-past', loaded: 2323352622, played: 3476937112, wall: Z0 + 720 - content.wall!.rows + 80 },
  ];
  /** The state without what it did not have then. */
  const without = (state: GameState, levels: Record<string, number>, crabs?: number[][]): number => {
    const { sea, crossing, flick, ...rest } = state;
    expect([sea, crossing.stage, crossing.ready, flick.speedX, flick.speedZ]).toEqual([0, STANDS, 0, 0, 0]);
    return hashBeforeStones(rest, levels, crabs);
  };

  it.each(games)('$name keeps all it had, and plays on as it did, to the last bit', ({ name, loaded, played, wall }) => {
    const file = fixture(`${name}.json`);
    const old = JSON.parse(file);
    expect([old.version, old.crossing]).toEqual([11, undefined]);
    const read = ok(file);
    expect(read.progress).toEqual({ ...paidBack(old.progress), keepsakes: old.keepsakes });
    const back = restored(read);
    expect(encodeCoast(back)).toEqual(old.coast);
    const { gold, upgrades } = old.progress;
    back.gold = gold;
    expect(without(back, upgrades, old.crabs)).toBe(loaded);
    // Its wall is on land that nobody has seen yet.
    expect(back.crossing.wall).toBe(wall);
    expect(wallRow(back)).toBe(NZ);
    play(back, 5, 900, bare);
    expect(without(back, { ...upgrades, 'crab.count': 0 })).toBe(played);

    const again = JSON.parse(save(restored(ok(file))));
    expect(again.version).toBe(VERSION);
    expect(hashState(restored(ok(JSON.stringify(again))))).toBe(hashState(restored(ok(file))));
  });

  it.each(games)('$name has a code that still works', ({ name }) => {
    const { progress, keepsakes } = JSON.parse(fixture(`${name}.json`));
    const read = readCode(fixture(`${name}.code.txt`), context);
    expect(read).toEqual({ kind: 'ok', progress: { ...paidBack(progress), keepsakes } });
    const back = createState(content, 0);
    if (read.kind === 'ok') restoreGame(back, seas, read.progress, null, MOST);
    // The coast is built in front of its wall.
    expect(wallRow(back)).toBeGreaterThanOrEqual(Z0);
    play(back, 1, 300);
    expect(wrongNumber(back)).toBe('');
  });

  it('comes to its wall in time, however far it had gone', () => {
    const back = restored(ok(fixture('version-11-past.json')));
    const sim = new Sim(content, back);
    const last = back.crossing.wall - content.cliff.slide.past - Z0;
    // The sea wears the cliff in no time here.
    for (let t = 0; back.offset < last && t < 60 * 60 * 5; t++) {
      if (t % 60 === 0) back.world.health.forEach((h, i) => (back.world.health[i] = i < wallRow(back) * NX ? h * 0.2 : h));
      sim.step(HOLD_AT(back, t), []);
    }
    expect(back.offset).toBe(last);
    const { rock } = back.world;
    for (let x = 0; x < NX; x++) expect(rock[wallRow(back) * NX + x]).toBe(content.wall!.high);
  });
});

const HOLD_AT = (state: GameState, t: number): { held: boolean; moveX: number; moveZ: number } => ({
  held: true,
  moveX: (120 + 90 * Math.sin(t / 900) - state.moon.targetX) * 0.1,
  moveZ: 30 + 22 * Math.sin((2 * Math.PI * t) / state.resonance.slosh) - state.moon.targetZ,
});

describe('a save made in the middle of a crossing', () => {
  /** The same game when the wall is ready and hurt, as it falls, while the next coast comes, and when it is there. */
  const texts: Record<'hurt' | 'falls' | 'slides' | 'there', string> = { hurt: '', falls: '', slides: '', there: '' };
  const states: Partial<Record<keyof typeof texts, GameState>> = {};
  let had: ReturnType<typeof takeProgress>;
  const STEPS = 700;

  /** Plays on, always in the same way. */
  const playOn = (state: GameState): number => {
    play(state, 9, STEPS);
    return hashState(state);
  };

  beforeAll(() => {
    const state = atWall(8, 100, 112);
    Object.assign(state.upgrades, { 'memory.unlock': 1, 'cliff.salt': 3, 'boulder.hold': 1 });
    Object.assign(state, { sand: 1234.5, gold: 67.25, pearls: 8 });
    state.placed.seen = true;
    state.placed.hand = 2;
    putDown(state, new Sim(content, state).numbers.boulders, 60, 40);
    nearFall(state);
    state.crossing.crests = 2;
    const keep = (name: keyof typeof texts): void => {
      texts[name] = save(state);
      states[name] = restored(ok(texts[name]));
      expect(hashState(states[name]), name).toBe(hashState(state));
    };
    const sim = new Sim(content, state);
    const beat = onBeat(state, 60);
    keep('hurt');
    had = takeProgress(state, newProgress(0));
    const until = (done: () => boolean): void => {
      for (let t = 0; !done(); t++) {
        if (t > 60 * 60) throw new Error('it does not come');
        if (state.crossing.stage === STANDS && state.sea === 0) {
          state.crossing.crests = content.wall!.crests - 1;
          state.resonance.steps = Math.max(12, state.resonance.steps);
        }
        sim.step(beat(), []);
      }
    };
    until(() => state.crossing.stage === FALLS && state.crossing.ticks === 25);
    keep('falls');
    until(() => state.crossing.stage === SLIDES && state.crossing.ticks === 555);
    keep('slides');
    until(() => state.crossing.stage === STANDS);
    keep('there');
  });

  it('goes on as if it had never stopped, to the last bit', () => {
    for (const name of ['hurt', 'falls', 'slides', 'there'] as const) {
      const [once, twice] = [restored(ok(texts[name])), restored(ok(texts[name]))];
      const played = playOn(once);
      // Saved and loaded again on the way.
      play(twice, 9, 0);
      expect(playOn(twice), name).toBe(played);
      expect(wrongNumber(once)).toBe('');
      if (name === 'falls' || name === 'slides') {
        const middle = restored(ok(texts[name]));
        const first = new Sim(content, middle);
        const second = restored(ok(texts[name]));
        const other = new Sim(content, second);
        for (let t = 0; t < 300; t++) first.step(HOLD_AT(middle, t), []);
        for (let t = 0; t < 140; t++) other.step(HOLD_AT(second, t), []);
        const loaded = restored(ok(save(second)));
        const third = new Sim(content, loaded);
        for (let t = 140; t < 300; t++) third.step(HOLD_AT(loaded, t), []);
        expect(hashState(loaded), name).toBe(hashState(middle));
      }
    }
  });

  it('comes to the next coast with all that the player had', () => {
    for (const name of ['falls', 'slides'] as const) {
      const back = restored(ok(texts[name]));
      play(back, 3, 1900);
      expect([back.sea, back.offset >= 0, back.crossing.stage]).toEqual([1, true, STANDS]);
      expect(levelOf(back, WATER_END)).toBeGreaterThan(17);
      expect(levelOf(back, WATER_END)).toBeLessThan(19);
      const progress = takeProgress(back, newProgress(0));
      expect(progress.sea).toBe(1);
      expect(progress.upgrades).toEqual(had.upgrades);
      expect(progress.sand).toBeGreaterThanOrEqual(had.sand);
      expect(progress.keepsakes).toHaveLength(content.keepsakes.size);
      expect(progress.boulders).toBeGreaterThanOrEqual(had.boulders!);
    }
  });

  it('is never lost with a part of it that is damaged, and what was earned and bought never is', () => {
    const wrong = [
      (file: Record<string, unknown>) => (file.crossingCheck = 1),
      (file: Record<string, unknown>) => delete file.crossing,
      (file: Record<string, unknown>) => (file.crossing = null),
      (file: Record<string, unknown>) => (file.crossing = 'falls'),
      (file: Record<string, unknown>) => {
        const list = [...(file.crossing as number[])];
        list[1] = 1 + ((list[1]! + 1) % 3);
        file.crossing = list;
        file.crossingCheck = crcOfText(JSON.stringify(list));
      },
      (file: Record<string, unknown>) => (file.coast = null),
    ];
    for (const name of ['hurt', 'falls', 'slides', 'there'] as const) {
      const whole = ok(texts[name]);
      for (const [k, harm] of wrong.entries()) {
        const file = JSON.parse(texts[name]);
        harm(file);
        const read = ok(JSON.stringify(file));
        const what = `${name}, damage ${k}`;
        expect(read.progress, what).toEqual(whole.progress);
        const back = restored(read);
        expect(back.crossing.stage, what).toBe(STANDS);
        expect(back.offset, what).toBeGreaterThanOrEqual(0);
        if (name === 'slides' || name === 'there') expect([back.sea, strangeBed(back)], what).toEqual([1, 0]);
        else {
          expect(back.sea, what).toBe(0);
          // It is a coast with a wall that begins with whole rock, in front of which the cliff may have come back.
          const front = wallRow(back);
          expect(front, what).toBeGreaterThanOrEqual(Z0);
          if (front < NZ) for (let x = 0; x < NX; x++) expect(back.world.rock[front * NX + x], what).toBe(content.wall!.high);
        }
        play(back, 2, 200);
        expect(wrongNumber(back), what).toBe('');
      }
    }
  });

  it('keeps the whole coast without that part, as long as the wall is not in sight', () => {
    const far = createState(content, 4, 300);
    play(far, 1, 200);
    const file = JSON.parse(save(far));
    file.crossing = [1, 2, 3];
    const back = restored(ok(JSON.stringify(file)));
    expect(encodeCoast(back)).toEqual(file.coast);
    expect(back.crossing).toEqual(far.crossing);
    // And that of the second sea, which has none yet.
    const second = createState(seas[1]!, 4, 100);
    const other = JSON.parse(save(second));
    delete other.crossing;
    expect(encodeCoast(restored(ok(JSON.stringify(other))))).toEqual(other.coast);
  });

  it('has a code, which puts the wall back or begins the next sea', () => {
    for (const [name, sea] of [['falls', 0], ['slides', 1], ['there', 1]] as const) {
      const whole = ok(texts[name]);
      const read = readCode(makeCode(whole.progress, context)!, context);
      expect(read).toEqual({ kind: 'ok', progress: whole.progress });
      const back = restored({ ...whole, coast: null });
      expect([back.sea, back.crossing.stage]).toEqual([sea, STANDS]);
      expect(sea === 0 ? wallRow(back) <= Z0 + content.cliff.slide.past : back.offset === 0, name).toBe(true);
    }
    expect(takeProgress(states.falls!, newProgress(0)).distance).toBeLessThanOrEqual(AT_WALL + content.cliff.slide.past);
  });
});
