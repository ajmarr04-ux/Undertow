import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { crcOfText } from '../../src/save/bytes';
import { encodeCoast } from '../../src/save/coast';
import { readCode } from '../../src/save/code';
import { readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import { newProgress, restoreGame, takeProgress } from '../../src/save/progress';
import { hashState } from '../../src/sim/hash';
import { createSecond, SECOND_FIELDS } from '../../src/sim/second';
import { isOpen } from '../../src/sim/shop';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { wrongNumber } from '../sim/wall-coast';
import { hashBeforeSecond } from './before-stones';
import { context, play } from './games';

const HOLD = { held: true, moveX: 0, moveZ: 0 };
const { orbit } = seas[1]!.second;

const ok = (text: string): Save => {
  const read = readSave(text, context);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.save;
};

const restored = ({ progress, coast, memory }: Save): GameState => {
  // Another game, with a second moon of its own, so that nothing can be right by chance.
  const fresh = createState(seas[1]!, 99);
  fresh.upgrades['second.moon'] = 1;
  new Sim(content, fresh).step(HOLD, []);
  expect(fresh.second.out).toBe(1);
  restoreGame(fresh, seas, progress, coast, screen.start.maxResonance, memory);
  return fresh;
};

const save = (state: GameState): string => writeSave(state, takeProgress(state, newProgress(0)), 'corner', context);
const file = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8').trim();

describe('a save of version 15, from before there was a second moon', () => {
  const old = file('version-15.json');
  /** The hash of the state as the code of session 5.2 had it. See kelp.test.ts. */
  const SAVED = 1395614781;

  it('is the same game to the last bit, and plays on without her', () => {
    expect([JSON.parse(old).version, JSON.parse(old).second, VERSION]).toEqual([15, undefined, 16]);
    const state = restored(ok(old));
    expect(hashBeforeSecond(state)).toBe(SAVED);
    play(state, 3, 300);
    expect(state.second).toEqual(createSecond());
    expect(wrongNumber(state)).toBe('');
  });

  it('is offered her, and she can be bought, moved and saved', () => {
    const state = restored(ok(old));
    const row = content.upgrades.list.find(({ id }) => id === 'second.moon')!;
    expect(isOpen(state, content.upgrades, row)).toBe(true);
    state.pearls = 250;
    const sim = new Sim(content, state);
    sim.step(HOLD, [{ type: 'buy', id: 'second.moon' }]);
    sim.step(HOLD, [{ type: 'orbit', x: 90, z: 30, radius: 12 }]);
    play(state, 4, 200);
    const again = ok(save(state));
    expect(again.progress.upgrades['second.moon']).toBe(1);
    expect(hashState(restored(again))).toBe(hashState(state));
  });
});

describe('a save of version 16', () => {
  // Written by the code of session 5.3 in sandstone, in the step after a spring tide, with her circle on the way to
  // another one. It is never to be written again.
  const old = file('version-16.json');
  const SAVED = 2888756573;

  it('is the same game to the last bit', () => {
    expect(JSON.parse(old).version).toBe(16);
    const state = restored(ok(old));
    expect(hashState(state)).toBe(SAVED);
    expect([state.second.out, state.second.wantX, state.second.echo > 0]).toEqual([1, 128, true]);
    expect(state.second.orbitX).toBeLessThan(128);
    play(state, 3, 600);
    expect(wrongNumber(state)).toBe('');
  });

  it('has a code, with which she comes up again on her first circle', () => {
    const code = readCode(file('version-16.code.txt'), context);
    if (code.kind !== 'ok') throw new Error(code.kind);
    expect(code.progress.upgrades).toMatchObject({ 'second.moon': 1, 'second.mass': 2 });
    const state = createState(content, 5);
    restoreGame(state, seas, code.progress, null, screen.start.maxResonance);
    expect(state.second).toEqual(createSecond());
    play(state, 3, 1);
    expect([state.second.out, state.second.orbitZ, state.second.radius]).toEqual([1, orbit.start.z, orbit.start.radius]);
  });
});

describe('the second moon in a save', () => {
  let state: GameState;
  let written: string;
  beforeAll(() => {
    state = restored(ok(file('version-16.json')));
    play(state, 5, 100);
    written = save(state);
  });

  interface Changed { second: number[]; coast: unknown }
  const changed = (change: (save: Changed) => unknown, sign = true): string => {
    const copy = JSON.parse(written);
    change(copy);
    if (sign) copy.secondCheck = crcOfText(JSON.stringify(copy.second));
    return JSON.stringify(copy);
  };
  const on = (name: (typeof SECOND_FIELDS)[number]): number => SECOND_FIELDS.indexOf(name);

  it('goes on as that of a game that was never closed', () => {
    const back = restored(ok(written));
    expect(back.second).toEqual(state.second);
    play(back, 4, 300);
    const kept = structuredClone(state);
    play(kept, 4, 300);
    expect(hashState(back)).toBe(hashState(kept));
  });

  it('holds every number there is of her', () => {
    expect([...SECOND_FIELDS].sort()).toEqual(Object.keys(createSecond()).sort());
  });

  it('comes up again when it is damaged, and costs neither coast nor progress', () => {
    const texts = [
      changed(({ second }) => (second[on('x')]! += 1), false),
      changed(({ second }) => (second[on('out')] = 2)),
      changed(({ second }) => (second[on('radius')] = 60)),
      changed(({ second }) => (second[on('wantX')] = -4)),
      changed(({ second }) => (second[on('orbitZ')] = 70)),
      changed(({ second }) => (second[on('turn')] = 1.5)),
      changed(({ second }) => (second[on('tide')] = -1)),
      changed(({ second }) => (second[on('echo')] = 0.5)),
      changed(({ second }) => (second[on('x')] = null as never)),
      changed(({ second }) => second.pop()),
      changed((copy) => ((copy.second as unknown) = 'moon')),
      changed((copy) => delete (copy as { second?: unknown }).second),
    ];
    for (const text of texts) {
      const read = ok(text);
      expect(read.progress).toEqual(takeProgress(state, newProgress(0)));
      const back = restored(read);
      expect(encodeCoast(back)).toEqual(encodeCoast(state));
      expect(back.second).toEqual(createSecond());
      play(back, 1, 1);
      expect([back.second.out, back.second.radius]).toEqual([1, orbit.start.radius]);
    }
  });

  it('is not there without the level, nor when the coast is damaged', () => {
    const { progress, coast } = ok(written);
    const poor = createState(content, 5);
    restoreGame(poor, seas, { ...progress, upgrades: { ...progress.upgrades, 'second.moon': 0 } }, coast, screen.start.maxResonance);
    play(poor, 1, 1);
    expect(poor.second.out).toBe(0);
    const lost = restored(ok(changed((copy) => (copy.coast = null))));
    expect([lost.sea, lost.second.out]).toEqual([1, 0]);
  });
});
