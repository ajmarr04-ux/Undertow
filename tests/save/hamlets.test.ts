import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { crcOfText } from '../../src/save/bytes';
import { readCode } from '../../src/save/code';
import { encodeCoast } from '../../src/save/coast';
import { readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import type { SavedHamlets } from '../../src/save/hamlets';
import { newProgress, restoreGame, takeProgress } from '../../src/save/progress';
import { NX, NZ } from '../../src/sim/constants';
import { buildingsOf, EMPTY, FALLEN, LEAVING, LIVED_IN, nameOf, NEVER } from '../../src/sim/hamlets';
import { hashState } from '../../src/sim/hash';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { carveTo, frontOf, HOLD, seeOut, slideTo } from '../sim/hamlet-coast';
import { paidBack } from './before-stones';
import { context, play } from './games';

const MOST = screen.start.maxResonance;
const { hamlets: numbers } = content;

const ok = (text: string): Save => {
  const read = readSave(text, context);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.save;
};

/** Into the arrays of another game, whose hamlet is leaving, so that nothing can be right by chance. */
const restored = ({ progress, coast, memory }: Save): GameState => {
  const fresh = createState(content, 98, createState(content, 98).hamlets.row[1]! - 72);
  carveTo(fresh, 66);
  play(fresh, 2, 200);
  restoreGame(fresh, seas, progress, coast, MOST, memory);
  return fresh;
};

const save = (state: GameState): string =>
  writeSave(state, takeProgress(state, newProgress(0)), 'corner', context);
const posts = ({ world }: GameState): number => world.post.reduce((n, high) => n + Number(high !== 0), 0);

describe('a save of version 9', () => {
  // Written by the code of session 4.4, from a coast played well into its flint, where the second hamlet would stand by
  // now, with a tester's buildings and what is left of them, boulders, a reef, crabs, and a moon that repeats four
  // swings. It is never to be written again.
  const fixture = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8').trim();
  const file = fixture('version-9.json');

  it('keeps all it had, to the last bit, and has no hamlet where the player looks', () => {
    const old = JSON.parse(file);
    expect([old.version, old.hamlets]).toEqual([9, undefined]);
    const read = ok(file);
    expect(read.progress).toEqual(paidBack(old.progress));
    expect(read.view).toBe('facing');
    const back = restored(read);
    expect(encodeCoast(back)).toEqual(old.coast);
    expect([back.placed.count, back.reefs.count, back.memory.count]).toEqual([2, 1, 4]);
    expect([back.buildings.count, back.wood.count, posts(back)]).toEqual([4, 54, 0]);
    const written = JSON.parse(save(back));
    expect(written.version).toBe(VERSION);
    expect(written.buildings).toEqual(old.buildings);

    const { hamlets } = back;
    // One of those that are left out would have been in the picture.
    const would = numbers.rows.map((_, k) => frontOf(back, k));
    expect(would.some((front) => front < NZ && front > 40)).toBe(true);
    would.forEach((front, k) => expect(hamlets.stage[k]).toBe(front < NZ ? NEVER : LIVED_IN));
    expect(hamlets.lanterns.count).toBe(0);
    expect(hashState(restored(ok(save(back))))).toBe(hashState(back));
  });

  it('gets its hamlets on the land still to come, and the first of them has the first name', () => {
    const back = restored(ok(file));
    const next = [...back.hamlets.stage].indexOf(LIVED_IN);
    expect(next).toBe(2);
    expect(nameOf(back.hamlets, numbers, next)).toMatch(/^[A-Z][a-z]+$/);
    back.buildings.count = 0;
    back.buildings.over.fill(0);
    slideTo(back, next, 72);
    expect(buildingsOf(back, content, next)).toBeGreaterThanOrEqual(6);
    expect(back.hamlets.stage[1]).toBe(NEVER);
  });

  it('has a code that still works', () => {
    const read = readCode(fixture('version-9.code.txt'), context);
    expect(read).toEqual({ kind: 'ok', progress: paidBack(JSON.parse(file).progress) });
  });
});

describe('hamlets in a save', () => {
  /** The third hamlet in the middle of leaving, with most of its jetty in the water. */
  let state: GameState;
  let written: string;
  const K = 2;
  beforeAll(() => {
    state = createState(content, 7, createState(content, 7).hamlets.row[K]! - 78);
    const sim = new Sim(content, state);
    for (let t = 0; t < 700; t++) sim.step(HOLD, []);
    slideTo(state, K, 71);
    const { x } = state.hamlets;
    carveTo(state, frontOf(state, K) - 7, x[K]! - 6, x[K]! + 6);
    const { lanterns } = state.hamlets;
    const walking = (): number => lanterns.wait.subarray(0, lanterns.count).filter((wait) => wait === 0).length;
    for (let t = 0; t < 1000 && walking() < 3; t++) sim.step(HOLD, []);
    written = save(state);
  }, 5 * 60_000);

  it('go on leaving after a reload, as those of a game that was never closed', () => {
    const { hamlets } = state;
    const { lanterns } = hamlets;
    expect(hamlets.stage[K]).toBe(LEAVING);
    const waiting = lanterns.wait.subarray(0, lanterns.count).filter((wait) => wait > 0).length;
    expect(waiting).toBeGreaterThan(2);
    expect(lanterns.count - waiting).toBeGreaterThan(1);
    expect(posts(state)).toBeGreaterThan(8);
    const back = restored(ok(written));
    expect(back.hamlets).toEqual(hamlets);
    expect(back.world.post).toEqual(state.world.post);
    expect(hashState(back)).toBe(hashState(state));
    expect(save(back)).toBe(written);
    const other = restored(ok(written));
    play(back, 4, 700);
    play(other, 4, 300);
    const later = restored(ok(save(other)));
    play(later, 4, 0);
    expect(hashState(later)).toBe(hashState(other));
    expect(back.hamlets.stage[K]).toBeGreaterThanOrEqual(EMPTY);
  });

  /** The save with other hamlets, and a check that is right for them again. */
  const changed = (change: (hamlets: { name: number[]; list: number[][]; lanterns: number[][] }) => void): string => {
    const file = JSON.parse(written);
    change(file.hamlets);
    file.hamletsCheck = crcOfText(JSON.stringify(file.hamlets));
    return JSON.stringify(file);
  };

  it('stand on when they are damaged, which costs neither coast nor progress, and nobody is left at the edge', () => {
    const file = JSON.parse(written);
    const { hamlets } = file as { hamlets: SavedHamlets };
    const texts = [
      JSON.stringify({ ...file, hamletsCheck: file.hamletsCheck + 1 }),
      JSON.stringify({ ...file, hamlets: undefined }),
      JSON.stringify({ ...file, hamlets: 'many' }),
      JSON.stringify({ ...file, hamlets: { ...hamlets, name: [0, 0, 0] } }),
      changed((h) => (h.name[0] = numbers.names.first.length)),
      changed((h) => (h.name[1] = -1)),
      changed((h) => h.list.pop()),
      changed((h) => (h.list[K]![0] = NX)),
      changed((h) => (h.list[K]![1] = 0.5)),
      changed((h) => (h.list[K]![2] = 5)),
      changed((h) => (h.list[5]![2] = LIVED_IN)),
      changed((h) => (h.list[K]![4] = 40)),
      changed((h) => (h.list[K]![5] = -1)),
      changed((h) => (h.lanterns[0]![0] = 0)),
      changed((h) => (h.lanterns[0]![1] = 3)),
      changed((h) => (h.lanterns[0]![3] = NX)),
      changed((h) => (h.lanterns[0]![4] = -1)),
      changed((h) => (h.lanterns[0]![5] = -1)),
      changed((h) => h.lanterns[0]!.pop()),
      changed((h) => h.lanterns.push(...Array.from({ length: numbers.lanterns.most }, () => h.lanterns[0]!))),
    ];
    for (const text of texts) {
      const read = ok(text);
      expect(read.progress).toEqual(takeProgress(state, newProgress(0)));
      const back = restored(read);
      expect(back.buildings.count).toBe(state.buildings.count);
      // The cliff is near, so they are taken to have left.
      expect([...back.hamlets.stage]).toEqual([FALLEN, FALLEN, EMPTY, LIVED_IN, LIVED_IN, NEVER]);
      expect([back.hamlets.lanterns.count, back.buildings.home.some((home) => home === 1)]).toEqual([0, false]);
      expect([...back.hamlets.row]).toEqual([...state.hamlets.row]);
      // The posts would belong to nobody, and nothing of them stays in the rock.
      expect(posts(back)).toBe(0);
      expect(back.world.rock.every((top, i) => top >= back.world.floor[i]!)).toBe(true);
      expect(nameOf(back.hamlets, numbers, 3)).toBe(nameOf(state.hamlets, numbers, 3));
      play(back, 1, 20);
    }
  });

  it('are lived in when they are damaged long before the cliff comes', () => {
    const early = createState(content, 7, createState(content, 7).hamlets.row[K]! - 74);
    const file = JSON.parse(save(early));
    const back = restored(ok(JSON.stringify({ ...file, hamletsCheck: 0 })));
    expect(back.hamlets.stage[K]).toBe(LIVED_IN);
    expect(back.buildings).toEqual(early.buildings);
  });

  it('have nobody when their buildings are damaged, and no posts that the coast does not have', () => {
    const file = JSON.parse(written);
    const bare = restored(ok(JSON.stringify({ ...file, buildings: undefined })));
    expect([bare.buildings.count, bare.hamlets.lanterns.count, bare.hamlets.stage[K]]).toEqual([0, 0, FALLEN]);
    expect(bare.hamlets.stage[3]).toBe(LIVED_IN);
    play(bare, 1, 20);
    const other = restored(ok(changed((h) => (h.list[K]![6]! += 1))));
    expect(posts(other)).toBeLessThan(posts(state));
    expect(other.world.rock.every((top, i) => top >= other.world.floor[i]!)).toBe(true);
    play(other, 1, 20);
  });

  it('are built again with a damaged coast, and those that it has gone past count for the names', () => {
    const back = restored(ok(JSON.stringify({ ...JSON.parse(written), coast: null })));
    expect([...back.hamlets.stage.subarray(0, 2)]).toEqual([FALLEN, FALLEN]);
    expect(back.hamlets.lanterns.count).toBe(0);
    expect(nameOf(back.hamlets, numbers, 3)).toBe(nameOf(state.hamlets, numbers, 3));
  });
});

it('gives the name on from each hamlet to the next over all five, with a reload in each and after each', () => {
  let state = createState(content, 0);
  const first = nameOf(state.hamlets, numbers, 0);
  const signs: string[] = [];
  for (const k of [0, 1, 2, 3, 4]) {
    slideTo(state, k, 74);
    state = restored(ok(save(state)));
    const sim = new Sim(content, state);
    const heard = new Set<string>();
    seeOut(sim, k, (events) => {
      for (const event of events) if (event.type === 'bell') heard.add(nameOf(state.hamlets, numbers, event.hamlet));
    });
    signs.push(...heard);
    state = restored(ok(save(state)));
    expect(state.hamlets.stage[k]).toBe(FALLEN);
  }
  expect(signs).toEqual([first, `New ${first}`, `Upper ${first}`, `High ${first}`, `Far ${first}`]);
});
