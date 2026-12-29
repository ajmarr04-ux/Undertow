import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { crcOfText } from '../../src/save/bytes';
import { encodeCoast } from '../../src/save/coast';
import { readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import { newProgress, restoreGame, takeProgress } from '../../src/save/progress';
import { leaveBoulder } from '../../src/sim/boulders';
import { hashState } from '../../src/sim/hash';
import { ownedBoulders, pickUp, putDown } from '../../src/sim/placed';
import { createState, type GameState } from '../../src/sim/state';
import { crabsNow } from './before-stones';
import { context, play, playedGame } from './games';

const MOST = screen.start.maxResonance;
const { boulders: numbers } = content;

const ok = (text: string): Save => {
  const read = readSave(text, context);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.save;
};

const restored = ({ progress, coast }: Save): GameState => {
  // Another coast, with boulders of its own, so that nothing can be right by chance.
  const fresh = createState(content, 99);
  fresh.placed.hand = 5;
  for (let x = 50; x < 90; x += 10) putDown(fresh, numbers, x, 30);
  restoreGame(fresh, seas, progress, coast, MOST);
  return fresh;
};

const save = (state: GameState): string =>
  writeSave(state, takeProgress(state, newProgress(0)), 'corner', context);

/** How many columns have a boulder over them. */
const columns = ({ world }: GameState): number => world.boulder.reduce((n, v) => n + Number(v > 0), 0);

describe('a save of version 5', () => {
  // Written by the code of session 3.8, from a coast played into its flint, with 12 boulders that falls
  // have left and 5 crabs at work. It is never to be written again.
  const file = readFileSync(new URL('version-5.json', import.meta.url), 'utf8').trim();

  it('keeps all it had, to the last bit, and its boulders can be picked up', () => {
    const old = JSON.parse(file);
    expect([old.version, old.placed]).toEqual([5, undefined]);
    const read = ok(file);
    expect(read.progress).toEqual(old.progress);
    expect(read.view).toBe('facing');
    expect(read.learned).toEqual(old.learned);
    expect(read.away).toMatchObject({ at: 1766750000000, idle: { sand: 3, gold: 0.1 } });
    expect(read.coast!.crabs).toEqual(crabsNow(old.crabs));
    const back = restored(read);
    expect(encodeCoast(back)).toEqual(old.coast);
    expect([back.boulders.count, back.placed.count, back.placed.hand]).toEqual([12, 0, 0]);
    // So Boulder hand is in the shop at once.
    expect(back.placed.seen).toBe(true);
    expect(columns(back)).toBe(12 * 9);
    expect(pickUp(back, numbers, back.boulders.x[3]!, back.boulders.z[3]!)).toBe(true);
    expect(putDown(back, numbers, 120, 30)).toBe(true);
    play(back, 1, 120);
    const again = JSON.parse(save(back));
    expect([again.version, again.placed.length, again.progress.boulders]).toEqual([VERSION, 1, 1]);
  });
});

describe('the placed boulders in a save', () => {
  /** A coast with three placed boulders, one more in the hand and some that nobody has moved. */
  let state: GameState;
  let written: string;
  beforeAll(() => {
    state = playedGame(7, 60, 100);
    state.upgrades['boulder.hold'] = 4;
    for (let x = 20; x < 220; x += 25) leaveBoulder(state, content, x, 40);
    state.placed.hand = 4;
    for (const x of [100, 108, 140]) expect(putDown(state, numbers, x, 32)).toBe(true);
    play(state, 8, 500);
    state.placed.rollX[1] = -0.375;
    written = save(state);
  }, 5 * 60_000);

  const changed = (change: (save: { placed: number[][]; coast: unknown }) => unknown, sign = true): string => {
    const file = JSON.parse(written);
    change(file);
    if (sign) file.placedCheck = crcOfText(JSON.stringify(file.placed));
    return JSON.stringify(file);
  };

  it('come back where they were, with how far each had rolled, and the one in the hand too', () => {
    expect([state.placed.count, state.placed.hand]).toEqual([3, 1]);
    const back = restored(ok(written));
    expect(back.placed).toEqual(state.placed);
    expect(hashState(back)).toBe(hashState(state));
    // And go on as those of a game that was never closed.
    const other = restored(ok(written));
    play(back, 4, 400);
    play(other, 4, 400);
    expect(hashState(other)).toBe(hashState(back));
  });

  it('are all in the hand when they are damaged, and cost neither coast nor progress', () => {
    const texts = [
      changed((file) => (file.placed[0]![0]! += 1), false),
      changed((file) => (file.placed[0]![0] = -3)),
      changed((file) => (file.placed[1]![1] = 1.5)),
      changed((file) => (file.placed[1]![4] = NaN)),
      changed((file) => file.placed[2]!.pop()),
      changed((file) => file.placed.push(...file.placed, ...file.placed)),
      changed((file) => ((file.placed as unknown) = 'three')),
      changed((file) => delete (file as { placed?: unknown }).placed),
    ];
    for (const text of texts) {
      const read = ok(text);
      expect(read.progress).toEqual(takeProgress(state, newProgress(0)));
      expect(read.coast).not.toBeNull();
      const back = restored(read);
      expect([back.placed.count, back.placed.hand]).toEqual([0, 4]);
      // The ground they lay on is free again, and the other boulders are still there.
      expect(back.boulders).toEqual(state.boulders);
      expect(columns(back)).toBe(9 * back.boulders.count);
      expect(back.world.sand).toEqual(state.world.sand);
      play(back, 1, 30);
      expect(putDown(back, numbers, 100, 32)).toBe(true);
      expect(ownedBoulders(back)).toBe(4);
    }
  });

  it('go to the hand one by one when the coast has none where they say they are', () => {
    const { boulders } = state;
    const back = restored(ok(changed((file) => {
      // Free ground, a boulder of nobody's, and the same one twice.
      file.placed[0]![1] = 25;
      [file.placed[1]![0], file.placed[1]![1]] = [boulders.x[0]!, boulders.z[0]!];
      file.placed.push(file.placed[2]!);
    })));
    expect([back.placed.count, back.placed.hand]).toEqual([1, 3]);
    expect(columns(back)).toBe(9 * (back.boulders.count + 1));
  });

  it('are all in the hand when the coast is damaged or left behind', () => {
    const back = restored(ok(changed((file) => (file.coast = null))));
    expect([back.placed.count, back.placed.hand, back.placed.seen]).toEqual([0, 4, true]);
    expect(columns(back)).toBe(0);
    // Time and again, without one more or less.
    let text = save(back);
    for (let k = 0; k < 3; k++) {
      const next = restored(ok(text));
      expect(ownedBoulders(next)).toBe(4);
      putDown(next, numbers, 60 + 20 * k, 30);
      text = save(next);
    }
    expect(restored(ok(text)).placed.count).toBe(3);
  });

  it('are none in a game that has none, and the save of it says nothing of them', () => {
    const none = playedGame(3, 10);
    const file = JSON.parse(save(none));
    expect(file.progress).not.toHaveProperty('boulders');
    expect(restored(ok(save(none))).placed).toEqual(none.placed);
  });
});
