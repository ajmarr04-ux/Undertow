import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { crc32, packChars, unpackChars } from '../../src/save/bytes';
import { readCode } from '../../src/save/code';
import { encodeCoast } from '../../src/save/coast';
import { readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import { newProgress, restoreGame, takeProgress } from '../../src/save/progress';
import { placeRows } from '../../src/sim/building-rows';
import { BUILDING_ARRAYS } from '../../src/sim/buildings';
import { hashState } from '../../src/sim/hash';
import { createState, type GameState } from '../../src/sim/state';
import { WOOD_ARRAYS } from '../../src/sim/wood';
import { context, play, playedGame } from './games';

const MOST = screen.start.maxResonance;

const ok = (text: string): Save => {
  const read = readSave(text, context);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.save;
};

const restored = ({ progress, coast, memory }: Save): GameState => {
  // Another coast, with buildings of its own that have begun to fall, so that nothing can be right by chance.
  const fresh = createState(content, 99);
  placeRows(fresh, content.buildings, 50);
  for (let k = 0; k < 20; k++) fresh.buildings.base[k]! += 20;
  play(fresh, 2, 60);
  restoreGame(fresh, seas, progress, coast, MOST, memory);
  return fresh;
};

const save = (state: GameState): string =>
  writeSave(state, takeProgress(state, newProgress(0)), 'corner', context);

const total = (array: Float32Array): number => array.reduce((sum, v) => sum + v, 0);

describe('a save of version 8', () => {
  // Written by the code of session 4.3, from a coast played into its flint, with boulders of falls and placed ones,
  // two reefs, crabs at work and four swings that the moon repeats. It is never to be written again.
  const fixture = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8').trim();
  const file = fixture('version-8.json');

  it('keeps all it had, to the last bit, and buildings can stand on its coast', () => {
    const old = JSON.parse(file);
    expect([old.version, old.buildings]).toEqual([8, undefined]);
    const read = ok(file);
    expect(read.progress).toEqual(old.progress);
    expect(read.view).toBe('facing');
    const back = restored(read);
    // What the code of then said of the same state, which had no buildings.
    expect(encodeCoast(back)).toEqual(old.coast);
    expect([back.placed.count, back.reefs.count, back.crabs.count, back.memory.count]).toEqual([2, 2, 6, 4]);
    expect(back.boulders.count).toBeGreaterThan(5);
    expect([back.buildings.count, back.wood.count, total(back.buildings.over), total(back.world.ruin)]).toEqual([0, 0, 0, 0]);

    expect(placeRows(back, content.buildings, 40)).toBe(40);
    play(back, 1, 120);
    const again = JSON.parse(save(back));
    expect(again.version).toBe(VERSION);
    expect(hashState(restored(ok(save(back))))).toBe(hashState(back));
  });

  it('has a code that still works', () => {
    const read = readCode(fixture('version-8.code.txt'), context);
    expect(read).toEqual({ kind: 'ok', progress: JSON.parse(file).progress });
  });
});

describe('the buildings in a save', () => {
  /** A coast with some that stand, some that fall, pieces that float, and stone that has sunk. */
  let state: GameState;
  let written: string;
  beforeAll(() => {
    state = playedGame(7, 60, 100);
    placeRows(state, content.buildings, 260);
    const raise = (from: number, to: number): void => {
      for (let k = from; k < to; k++) state.buildings.base[k]! += 20;
    };
    raise(0, 90);
    play(state, 8, 400);
    raise(0, 30);
    play(state, 9, 20);
    written = save(state);
  }, 5 * 60_000);

  /** The save with another word in the packed numbers, and a check that is right for them again. */
  const changed = (at: number, to: number, float = false): string => {
    const file = JSON.parse(written);
    const words = unpackChars(file.buildings.data)!;
    const numbers = float ? new Float32Array(words.buffer) : new Int32Array(words.buffer);
    numbers[at] = to;
    file.buildings = { check: crc32(new Uint8Array(words.buffer)), data: packChars(words) };
    return JSON.stringify(file);
  };
  const house = (name: (typeof BUILDING_ARRAYS)[number], k = 0): number =>
    2 + BUILDING_ARRAYS.indexOf(name) * state.buildings.count + k;
  const piece = (name: (typeof WOOD_ARRAYS)[number], k = 0): number =>
    2 + BUILDING_ARRAYS.length * state.buildings.count + WOOD_ARRAYS.indexOf(name) * state.wood.count + k;

  it('come back standing, falling and floating, and go on as those of a game that was never closed', () => {
    const { buildings, wood, world } = state;
    const falling = buildings.falling.filter((steps) => steps > 0).length;
    expect(falling).toBeGreaterThan(10);
    expect(buildings.count - falling).toBeGreaterThan(50);
    expect(wood.count).toBeGreaterThan(100);
    expect(total(world.ruin)).toBeGreaterThan(0);
    const back = restored(ok(written));
    expect(back.buildings).toEqual(buildings);
    expect(back.wood).toEqual(wood);
    expect(back.world.ruin).toEqual(world.ruin);
    expect(hashState(back)).toBe(hashState(state));
    // The next save is the same to the letter, and the one after has all of 400 more steps right.
    expect(save(back)).toBe(written);
    const other = restored(ok(written));
    play(back, 4, 400);
    play(other, 4, 200);
    const later = restored(ok(save(other)));
    expect(hashState(later)).toBe(hashState(other));
    expect(back.wood.count).toBeGreaterThan(0);
  });

  it('are gone when they are damaged, and cost neither coast nor progress', () => {
    const file = JSON.parse(written);
    const { most } = content.buildings;
    const texts = [
      JSON.stringify({ ...file, buildings: { ...file.buildings, check: file.buildings.check + 1 } }),
      JSON.stringify({ ...file, buildings: { ...file.buildings, data: file.buildings.data.slice(0, -4) } }),
      JSON.stringify({ ...file, buildings: undefined }),
      JSON.stringify({ ...file, buildings: null }),
      JSON.stringify({ ...file, buildings: 'many' }),
      JSON.stringify({ ...file, buildings: { check: 0, data: '' } }),
      changed(0, most + 1),
      changed(0, -1),
      changed(1, state.wood.count + 1),
      changed(house('style'), content.buildings.styles.length),
      changed(house('size'), 3),
      changed(house('x'), 239),
      changed(house('z'), -1),
      changed(house('home'), 2),
      changed(house('base'), NaN, true),
      changed(house('midX'), 500, true),
      changed(house('falling'), 1e6),
      changed(piece('kind'), content.buildings.pieces.length),
      changed(piece('x'), 240, true),
      changed(piece('z'), -0.5, true),
      changed(piece('turn'), Infinity, true),
      changed(piece('gold'), -1, true),
      changed(piece('age'), 1e6),
    ];
    for (const text of texts) {
      const read = ok(text);
      expect(read.progress).toEqual(takeProgress(state, newProgress(0)));
      const back = restored(read);
      expect([back.buildings.count, back.wood.count, total(back.buildings.over)]).toEqual([0, 0, 0]);
      expect(back.world).toEqual(state.world);
      expect(back.crabs).toEqual(state.crabs);
      play(back, 1, 20);
    }
    expect(restored(ok(changed(piece('gold'), 5, true))).wood.gold[0]).toBe(5);
  });

  it('never stand in one another', () => {
    const { buildings } = state;
    const standing = Array.from({ length: buildings.count }, (_, k) => k).filter((k) => buildings.falling[k] === 0);
    const [first, second] = standing as [number, number];
    const file = JSON.parse(changed(house('x', second), buildings.x[first]!));
    const words = unpackChars(file.buildings.data)!;
    new Int32Array(words.buffer)[house('z', second)] = buildings.z[first]!;
    file.buildings = { check: crc32(new Uint8Array(words.buffer)), data: packChars(words) };
    const back = restored(ok(JSON.stringify(file)));
    expect(back.buildings.count).toBe(buildings.count - 1);
    play(back, 1, 20);
  });

  it('go with a damaged coast, on which they stood', () => {
    const back = restored(ok(JSON.stringify({ ...JSON.parse(written), coast: null })));
    // What stands there is the hamlet that belongs to that land, and none of those of the save.
    expect(back.buildings).toEqual(createState(content, 7, back.offset).buildings);
    expect(back.buildings.count).toBeLessThan(10);
    expect(back.wood.count).toBe(0);
    expect(back.gold).toBe(state.gold);
  });

  it('take next to no room in the save of a game that has none', () => {
    const none = playedGame(3, 10);
    const file = JSON.parse(save(none));
    expect(file.buildings.data.length).toBeLessThan(10);
    expect(hashState(restored(ok(save(none))))).toBe(hashState(none));
  });
});
