import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { crcOfText } from '../../src/save/bytes';
import { readCode } from '../../src/save/code';
import { encodeCoast } from '../../src/save/coast';
import { readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import { newProgress, restoreGame, takeProgress } from '../../src/save/progress';
import { hashState } from '../../src/sim/hash';
import { KELP_ARRAYS, kelpInHand, plantKelp, type Kelp } from '../../src/sim/kelp';
import { isOpen } from '../../src/sim/shop';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { wrongNumber } from '../sim/wall-coast';
import { hashBeforeKelp, hashBeforeSecond } from './before-stones';
import { context, play } from './games';

const MOST = screen.start.maxResonance;
const { kelp: numbers } = seas[1]!;
const SIX = { ...numbers, count: numbers.most };
const HOLD = { held: true, moveX: 0, moveZ: 0 };

const ok = (text: string): Save => {
  const read = readSave(text, context);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.save;
};

const restored = ({ progress, coast, memory }: Save): GameState => {
  // Another coast, with kelp of its own, so that nothing can be right by chance.
  const fresh = createState(content, 99);
  for (const x of [50, 90, 130]) expect(plantKelp(fresh, SIX, x, 42)).toBe(true);
  fresh.kelp.wait = 9;
  restoreGame(fresh, seas, progress, coast, MOST, memory);
  return fresh;
};

const save = (state: GameState): string => writeSave(state, takeProgress(state, newProgress(0)), 'corner', context);
const file = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8').trim();

describe('a save of version 14, from the second sea before there was kelp', () => {
  // Written by the code of session 5.1 after a minute on the beat in sandstone, with a boulder on the bed, a reef and the
  // iron ball. It is never to be written again.
  const old = file('version-14-harbour.json');
  /** The hash of the state as that code had it. */
  const SAVED = 3816910152;

  it('is the same game to the last bit', () => {
    expect([JSON.parse(old).version, JSON.parse(old).kelp, VERSION]).toEqual([14, undefined, 16]);
    const read = ok(old);
    const state = restored(read);
    expect([state.sea, state.placed.count, state.reefs.count, state.abrasives.ball.out]).toEqual([1, 1, 1, 1]);
    expect(encodeCoast(state)).toEqual(JSON.parse(old).coast);
    expect(hashBeforeKelp(state)).toBe(SAVED);
    play(state, 3, 600);
    expect(wrongNumber(state)).toBe('');
  });

  it('is offered kelp, which can be bought, planted and saved', () => {
    const state = restored(ok(old));
    const row = content.upgrades.list.find(({ id }) => id === 'kelp.patch')!;
    expect([state.kelp.count, kelpInHand(state, numbers), isOpen(state, content.upgrades, row)]).toEqual([0, 0, true]);
    const sim = new Sim(content, state);
    const told = sim.step(HOLD, [{ type: 'buy', id: 'kelp.patch' }, { type: 'plantKelp', x: 100, z: 42 }]).map(({ type }) => type);
    expect(told).toEqual(expect.arrayContaining(['bought', 'kelpPlanted']));
    const again = ok(save(state));
    expect(again.progress.upgrades['kelp.patch']).toBe(1);
    expect(hashState(restored(again))).toBe(hashState(state));
  });

  it('has a code that still works', () => {
    expect(readCode(file('version-14-harbour.code.txt'), context)).toMatchObject({
      kind: 'ok', progress: JSON.parse(old).progress,
    });
  });
});

describe('a save of version 15', () => {
  // Written by the code of session 5.2 in sandstone, in the step in which a crest has released the light of a patch. Of
  // the other two one has stored more and one less than that takes. It is never to be written again.
  const old = file('version-15.json');
  const SAVED = 1395614781;

  it('is the same game to the last bit, and the next crests release the rest', () => {
    expect(JSON.parse(old).version).toBe(15);
    const state = restored(ok(old));
    expect([state.kelp.count, state.kelp.light[1]]).toEqual([3, 1]);
    expect(Array.from(state.kelp.charge.subarray(0, 3), (v) => v.toFixed(2))).toEqual(['1.42', '0.42', '0.72']);
    expect(hashBeforeSecond(state)).toBe(SAVED);
    const code = readCode(file('version-15.code.txt'), context);
    if (code.kind !== 'ok') throw new Error(code.kind);
    expect(code.progress.upgrades).toMatchObject({ 'kelp.patch': 3, 'kelp.glow': 1 });
    play(state, 3, 600, content);
    expect(wrongNumber(state)).toBe('');
  });
});

describe('the kelp in a save', () => {
  let state: GameState;
  let written: string;
  beforeAll(() => {
    state = restored(ok(file('version-15.json')));
    state.upgrades['kelp.patch'] = 4;
    play(state, 5, 200);
    written = save(state);
  });

  interface Changed { kelp: { wait: number; patches: number[][] }; coast: unknown }
  const changed = (change: (save: Changed) => unknown, sign = true): string => {
    const copy = JSON.parse(written);
    change(copy);
    if (sign) copy.kelpCheck = crcOfText(JSON.stringify(copy.kelp));
    return JSON.stringify(copy);
  };
  const on = (name: (typeof KELP_ARRAYS)[number]): number => KELP_ARRAYS.indexOf(name);

  it('comes back as it was, and goes on as that of a game that was never closed', () => {
    const back = restored(ok(written));
    expect(back.kelp).toEqual(state.kelp);
    expect(hashState(back)).toBe(hashState(state));
    play(back, 4, 300);
    const kept = structuredClone(state);
    play(kept, 4, 300);
    expect(hashState(back)).toBe(hashState(kept));
  });

  it('holds every number there is of a patch', () => {
    const { kelp } = state;
    const arrays = Object.keys(kelp).filter((name) => ArrayBuffer.isView(kelp[name as keyof Kelp]));
    expect([...KELP_ARRAYS].sort()).toEqual(arrays.sort());
  });

  it('is in the hand when it is damaged, and costs neither coast nor progress', () => {
    const texts = [
      changed(({ kelp }) => (kelp.patches[0]![0]! += 1), false),
      changed(({ kelp }) => (kelp.patches[0]![0] = 1)),
      changed(({ kelp }) => (kelp.patches[0]![1] = 1.5)),
      changed(({ kelp }) => (kelp.patches[1]![on('grown')] = 1.1)),
      changed(({ kelp }) => (kelp.patches[1]![on('charge')] = -1)),
      changed(({ kelp }) => (kelp.patches[1]![on('swayX')] = NaN)),
      changed(({ kelp }) => (kelp.patches[1]![on('light')] = 2)),
      changed(({ kelp }) => kelp.patches[2]!.pop()),
      changed(({ kelp }) => kelp.patches.push(...kelp.patches, ...kelp.patches)),
      changed(({ kelp }) => (kelp.wait = -1)),
      changed((copy) => ((copy.kelp as unknown) = 'three')),
      changed((copy) => ((copy.kelp as unknown) = null)),
      changed((copy) => delete (copy as { kelp?: unknown }).kelp),
    ];
    for (const text of texts) {
      const read = ok(text);
      expect(read.progress).toEqual(takeProgress(state, newProgress(0)));
      const back = restored(read);
      expect(encodeCoast(back)).toEqual(encodeCoast(state));
      expect([back.kelp.count, back.kelp.wait, kelpInHand(back, { ...numbers, count: 4 })]).toEqual([0, 0, 4]);
    }
  });

  it('goes one by one when there is no level for it, or two stand in one place', () => {
    const back = restored(ok(changed(({ kelp }) => (kelp.patches[1] = [...kelp.patches[0]!]))));
    expect(back.kelp.count).toBe(2);
    const { progress, coast } = ok(written);
    const poor = createState(content, 5);
    restoreGame(poor, seas, { ...progress, upgrades: { ...progress.upgrades, 'kelp.patch': 1 } }, coast, MOST);
    expect([poor.kelp.count, poor.kelp.x[0]]).toEqual([1, state.kelp.x[0]]);
  });

  it('is in the hand when the coast is damaged', () => {
    const lost = restored(ok(changed((copy) => (copy.coast = null))));
    expect([lost.sea, lost.kelp.count, kelpInHand(lost, { ...numbers, count: 4 })]).toEqual([1, 0, 4]);
  });
});
