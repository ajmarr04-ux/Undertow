import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { crcOfText } from '../../src/save/bytes';
import { readCode, writeCode } from '../../src/save/code';
import { encodeCoast } from '../../src/save/coast';
import { readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import { newProgress, restoreGame, takeProgress } from '../../src/save/progress';
import { hashState } from '../../src/sim/hash';
import { ownedBoulders } from '../../src/sim/placed';
import {
  growTo, plant, plantedSeeds, REEF_ARRAYS, reefHeight, sandForHeight, seedsInHand,
} from '../../src/sim/reefs';
import { createState, type GameState } from '../../src/sim/state';
import { crabsNow } from './before-stones';
import { context, play, playedGame } from './games';

const MOST = screen.start.maxResonance;
const { reef } = content;
const FIVE = { ...reef, count: 5 };

const ok = (text: string): Save => {
  const read = readSave(text, context);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.save;
};

const restored = ({ progress, coast }: Save): GameState => {
  // Another coast, with reefs of its own, so that nothing can be right by chance.
  const fresh = createState(content, 99);
  for (let x = 50; x < 90; x += 10) expect(plant(fresh, FIVE, x, 30)).toBe(true);
  restoreGame(fresh, seas, progress, coast, MOST);
  return fresh;
};

const save = (state: GameState): string =>
  writeSave(state, takeProgress(state, newProgress(0)), 'corner', context);

const COLUMNS = reef.shape.flat().filter((share) => share > 0).length;
/** How many columns have coral on them. */
const columns = ({ world }: GameState): number => world.coral.reduce((n, v) => n + Number(v > 0), 0);

describe('a save of version 6', () => {
  // Written by the code of session 4.1, from a coast played into its flint, with 44 boulders that falls have
  // left, 3 that were placed, 1 in the hand and 6 crabs at work. It is never to be written again.
  const fixture = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8').trim();
  const file = fixture('version-6.json');

  it('keeps all it had, to the last bit, and a reef can be planted on its coast', () => {
    const old = JSON.parse(file);
    expect([old.version, old.reefs]).toEqual([6, undefined]);
    const read = ok(file);
    expect(read.progress).toEqual(old.progress);
    expect(read.view).toBe('facing');
    expect(read.learned).toEqual(old.learned);
    expect(read.away).toMatchObject({ at: 1766760000000, idle: { sand: 4, gold: 0.2 } });
    expect(read.coast!.crabs).toEqual(crabsNow(old.crabs));
    expect(read.coast!.placed).toEqual(old.placed);
    const back = restored(read);
    expect(encodeCoast(back)).toEqual(old.coast);
    expect([back.boulders.count, back.placed.count, back.placed.hand]).toEqual([44, 3, 1]);
    expect([back.reefs.count, columns(back), seedsInHand(back, reef)]).toEqual([0, 0, 0]);
    // Nor did any wait for a feature that was not there.
    expect(back.pearls).toBe(0);

    back.upgrades['reef.seed'] = 2;
    expect(plant(back, FIVE, 60, 26)).toBe(true);
    play(back, 1, 120);
    const again = JSON.parse(save(back));
    expect([again.version, again.reefs.length]).toEqual([VERSION, 1]);
    const next = restored(ok(save(back)));
    expect(hashState(next)).toBe(hashState(back));
    expect(ownedBoulders(next)).toBe(4);
  });

  it('has a code that still works', () => {
    const read = readCode(fixture('version-6.code.txt'), context);
    expect(read).toEqual({ kind: 'ok', progress: JSON.parse(file).progress });
  });
});

describe('the reefs in a save', () => {
  /** A coast with a grown reef, one that a surge has chipped, a seed and a wild one, and one more seed in the hand. */
  let state: GameState;
  let written: string;
  beforeAll(() => {
    state = playedGame(7, 60, 100);
    Object.assign(state.upgrades, { 'reef.seed': 4, 'reef.spill': 1, 'reef.lime': 2 });
    for (const x of [60, 100, 140, 180]) expect(plant(state, FIVE, x, 30)).toBe(true);
    growTo(state, reef, 0, sandForHeight(reef, 6.3));
    growTo(state, reef, 1, sandForHeight(reef, 4.4));
    growTo(state, reef, 3, sandForHeight(reef, 1.2));
    state.reefs.scar[1] = 2.1;
    state.reefs.wild[3] = 1;
    play(state, 8, 500);
    written = save(state);
  }, 5 * 60_000);

  const changed = (change: (save: { reefs: number[][]; coast: unknown }) => unknown, sign = true): string => {
    const file = JSON.parse(written);
    change(file);
    if (sign) file.reefsCheck = crcOfText(JSON.stringify(file.reefs));
    return JSON.stringify(file);
  };
  const on = (name: (typeof REEF_ARRAYS)[number]): number => REEF_ARRAYS.indexOf(name);

  it('come back as they were, and go on as those of a game that was never closed', () => {
    expect([state.reefs.count, plantedSeeds(state)]).toEqual([4, 3]);
    const back = restored(ok(written));
    expect(back.reefs).toEqual(state.reefs);
    expect(hashState(back)).toBe(hashState(state));
    expect(seedsInHand(back, { ...reef, count: 4 })).toBe(1);
    const other = restored(ok(written));
    play(back, 4, 400);
    play(other, 4, 400);
    expect(hashState(other)).toBe(hashState(back));
    expect(columns(back)).toBe(COLUMNS * back.reefs.count);
  });

  it('are seeds in the hand when they are damaged, and cost neither coast nor progress', () => {
    const texts = [
      changed((file) => (file.reefs[0]![0]! += 1), false),
      changed((file) => (file.reefs[0]![0] = -3)),
      changed((file) => (file.reefs[1]![1] = 1.5)),
      changed((file) => (file.reefs[1]![on('wild')] = 2)),
      changed((file) => (file.reefs[1]![on('sand')] = 9000)),
      changed((file) => (file.reefs[1]![on('sand')] = NaN)),
      changed((file) => (file.reefs[1]![on('gold')] = -1)),
      changed((file) => (file.reefs[1]![on('surging')] = 0.5)),
      changed((file) => file.reefs[2]!.pop()),
      changed((file) => file.reefs.push(...file.reefs, ...file.reefs)),
      changed((file) => ((file.reefs as unknown) = 'three')),
      changed((file) => delete (file as { reefs?: unknown }).reefs),
    ];
    for (const text of texts) {
      const read = ok(text);
      expect(read.progress).toEqual(takeProgress(state, newProgress(0)));
      expect(read.coast).not.toBeNull();
      const back = restored(read);
      expect([back.reefs.count, columns(back), seedsInHand(back, { ...reef, count: 4 })]).toEqual([0, 0, 4]);
      // The ground they grew on is free again, and their coral lies on it as sand.
      const under = back.world.rock.findIndex((top, i) => top !== state.world.rock[i]! && state.world.coral[i] === 0);
      expect(under).toBe(-1);
      const sum = (array: Float32Array): number => array.reduce((all, v) => all + v, 0);
      const more = sum(back.world.sand) - sum(state.world.sand);
      expect(more).toBeGreaterThan(sum(state.reefs.sand) * 0.9);
      // A little more, for the seeds themselves.
      expect(more).toBeLessThan(sum(state.reefs.sand) + 4 * 2.5);
      play(back, 1, 30);
      expect(plant(back, FIVE, 100, 30)).toBe(true);
    }
  });

  it('go one by one when the coast has none where they say they are, or there is no seed for them', () => {
    const back = restored(ok(changed((file) => {
      file.reefs[0]![1] = 40;
      file.reefs.push(file.reefs[1]!);
    })));
    expect([back.reefs.count, plantedSeeds(back), columns(back)]).toEqual([3, 2, 3 * COLUMNS]);
    const { progress, coast } = ok(written);
    const poor = createState(content, 5);
    restoreGame(poor, seas, { ...progress, upgrades: { ...progress.upgrades, 'reef.seed': 1 } }, coast, MOST);
    expect([poor.reefs.count, plantedSeeds(poor), columns(poor)]).toEqual([2, 1, 2 * COLUMNS]);
    expect(reefHeight(reef, poor.reefs.sand[0]!)).toBe(reefHeight(reef, state.reefs.sand[0]!));
  });

  it('are seeds in the hand when the coast is damaged, or left behind for a code', () => {
    const lost = restored(ok(changed((file) => (file.coast = null))));
    const code = readCode(writeCode(takeProgress(state, newProgress(0))), context);
    if (code.kind !== 'ok') throw new Error(code.kind);
    const moved = createState(content, 5);
    restoreGame(moved, seas, code.progress, null, MOST);
    for (const back of [lost, moved]) {
      expect([back.reefs.count, columns(back), seedsInHand(back, { ...reef, count: 4 })]).toEqual([0, 0, 4]);
    }
  });

  it('keep the pearls, which are progress', () => {
    const rich = createState(content, 3);
    rich.pearls = 17;
    expect(restored(ok(save(rich))).pearls).toBe(17);
  });

  it('take no room in the save of a game that has none', () => {
    const none = playedGame(3, 10);
    const file = JSON.parse(save(none));
    expect(file.reefs).toEqual([]);
    const back = restored(ok(save(none)));
    expect(back.reefs).toEqual(none.reefs);
    expect(hashState(back)).toBe(hashState(none));
  });
});
