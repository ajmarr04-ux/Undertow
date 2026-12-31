import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { crcOfText } from '../../src/save/bytes';
import { makeCode, readCode, writeCode } from '../../src/save/code';
import { encodeCoast } from '../../src/save/coast';
import { readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import { newProgress, restoreGame, takeProgress } from '../../src/save/progress';
import { FALLEN } from '../../src/sim/hamlets';
import { hashState } from '../../src/sim/hash';
import { foundIn } from '../../src/sim/keepsakes';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { STANDS } from '../../src/sim/wall';
import { seeOut } from '../sim/hamlet-coast';
import { goldFrom } from '../sim/keepsake-gold';
import { bare, hashBeforeStones, paidBack } from './before-stones';
import { context, play } from './games';

const MOST = screen.start.maxResonance;
const { size } = content.keepsakes;
const all = Array.from({ length: size }, (_, n) => n);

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

const save = (state: GameState): string =>
  writeSave(state, takeProgress(state, newProgress(0)), 'corner', context);
const found = (state: GameState): number[] => [...state.keepsakes.keys()].filter((n) => state.keepsakes[n] === 1);
const fixture = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8').trim();

describe('a save of version 10', () => {
  // Written by the code of session 4.5, from a coast on which two hamlets have fallen and the third has been left, with
  // 87.5 gold, crabs, a fine sieve and resonance. It is never to be written again. The numbers were worked out by that
  // code too: the hash of the state as it loads it. That after 900 steps is from the code of session 4.10, with all crabs
  // sold, and played here where no rock holds a stone. Crabs have left the game since, and their gold is put aside for both.
  const file = fixture('version-10.json');
  const LOADED = 3270527568;
  const PLAYED = 171235244;
  const without = (state: GameState, levels: Record<string, number>, crabs?: number[][]): number => {
    // Nor had it a wall, a second sea or Flick. See crossing.test.ts.
    const { keepsakes, sea, crossing, flick, ...rest } = state;
    expect(keepsakes).toHaveLength(36);
    expect([sea, crossing.stage, flick.speedX, flick.speedZ]).toEqual([0, STANDS, 0, 0]);
    return hashBeforeStones(rest, levels, crabs);
  };

  it('keeps all it had, and the hamlets that were down leave theirs now', () => {
    const old = JSON.parse(file);
    expect([old.version, old.keepsakes, old.progress.keepsakes]).toEqual([10, undefined, []]);
    const read = ok(file);
    expect([read.beforeKeepsakes, read.progress]).toEqual([true, paidBack(old.progress)]);
    const back = restored(read);
    expect([...back.hamlets.stage.subarray(0, 2)]).toEqual([FALLEN, FALLEN]);
    const given = found(back);
    // Two hamlets, each 2 to 4.
    expect(given.length).toBeGreaterThanOrEqual(4);
    expect(given.length).toBeLessThanOrEqual(8);
    expect(given.every((n) => n < size)).toBe(true);
    expect(found(restored(ok(file)))).toEqual(given);
    expect(encodeCoast(back)).toEqual(old.coast);
    expect(takeProgress(back, read.progress)).toEqual({ ...paidBack(old.progress), keepsakes: given });

    // Given once: the next load of what is written now gives nothing more.
    const written = JSON.parse(save(back));
    expect([written.version, written.progress.keepsakes, written.keepsakes]).toEqual([VERSION, [], given]);
    const again = ok(JSON.stringify(written));
    expect(again.beforeKeepsakes).toBeUndefined();
    expect(found(restored(again))).toEqual(given);
  });

  it('plays on as it did before there were keepsakes, to the last bit of all else', () => {
    const back = restored(ok(file));
    const { crabs, progress: { gold, upgrades } } = JSON.parse(file);
    back.gold = gold;
    expect(without(back, upgrades, crabs)).toBe(LOADED);
    play(back, 5, 900, bare);
    expect(without(back, { ...upgrades, 'crab.count': 0 })).toBe(PLAYED);
  });

  it('has a code that still works', () => {
    const read = readCode(fixture('version-10.code.txt'), context);
    expect(read).toEqual({ kind: 'ok', progress: paidBack(JSON.parse(file).progress) });
  });
});

describe('keepsakes in a save', () => {
  /** A coast on which two hamlets have fallen in the game. */
  let state: GameState;
  let written: string;
  beforeAll(() => {
    state = createState(content, 11);
    const sim = new Sim(content, state);
    seeOut(sim, 0);
    seeOut(sim, 1);
    written = save(state);
  }, 5 * 60_000);

  it('come back after a reload, and the rest of the set follows without any of them twice', () => {
    const half = found(state);
    expect(half.length).toBeGreaterThanOrEqual(4);
    expect(half.length).toBeLessThan(size);
    const back = restored(ok(written));
    expect(found(back)).toEqual(half);
    expect(hashState(back)).toBe(hashState(state));
    const told: number[] = [];
    const sim = new Sim(content, back);
    for (let k = 2; k < content.hamlets.rows.length; k++) {
      seeOut(sim, k, (events) => {
        for (const event of events) if (event.type === 'keepsake') told.push(event.keepsake);
      });
    }
    expect(told.filter((n) => half.includes(n))).toEqual([]);
    expect([...half, ...told].sort((a, b) => a - b)).toEqual(all);
  });

  /** The save with all of the first set found. */
  const full = (): GameState => {
    const back = restored(ok(written));
    back.keepsakes.fill(1, 0, size);
    return back;
  };

  it('give their tenth once: after a reload, a code, and a hamlet that falls when the set is full', () => {
    const measure = (coast: GameState): number => goldFrom(coast, 600, 20);
    const plain = measure(createState(content, 11));
    expect(plain).toBeGreaterThan(1);
    const before = measure(full()) / plain;
    expect(before).toBeCloseTo(1.1, 6);

    const reloaded = restored(ok(save(restored(ok(save(full()))))));
    expect(measure(reloaded) / plain).toBeCloseTo(1.1, 6);

    const code = makeCode(takeProgress(full(), newProgress(0)), context)!;
    const read = readCode(code, context);
    if (read.kind !== 'ok') throw new Error(read.kind);
    const coded = createState(content, 3);
    restoreGame(coded, seas, read.progress, null, MOST);
    // Twice into the same game.
    restoreGame(coded, seas, read.progress, null, MOST);
    expect(found(coded)).toEqual(all);
    const fresh = createState(content, 11, read.progress.distance);
    expect(measure(coded) / measure(fresh)).toBeCloseTo(1.1, 6);

    const later = full();
    const sim = new Sim(content, later);
    const told: string[] = [];
    seeOut(sim, 2, (events) => told.push(...events.map(({ type }) => type)));
    expect(told).toContain('fallen');
    expect(told).not.toContain('keepsake');
    expect(takeProgress(later, newProgress(0)).keepsakes).toEqual(all);
    later.world.sand.fill(0);
    later.wood.count = 0;
    expect(measure(later) / plain).toBeCloseTo(1.1, 6);
  });

  it('cost nothing but themselves when they are damaged', () => {
    const file = JSON.parse(written);
    const texts = [
      { ...file, keepsakesCheck: file.keepsakesCheck + 1 },
      { ...file, keepsakes: undefined },
      { ...file, keepsakes: 'many' },
      { ...file, keepsakes: null, keepsakesCheck: 0, hamlets: file.hamlets, extra: 1 },
      { ...file, keepsakes: [36], keepsakesCheck: crcOfText('[36]') },
      { ...file, keepsakes: [1.5], keepsakesCheck: crcOfText('[1.5]') },
    ];
    for (const [k, value] of texts.entries()) {
      const read = ok(JSON.stringify(value));
      expect(read.progress).toEqual({ ...takeProgress(state, newProgress(0)), keepsakes: [] });
      expect(read.coast).toEqual(ok(written).coast);
      // Null is what a save from before them says, and only that gives them again.
      if (k !== 3) expect(found(restored(read))).toEqual([]);
    }
  });

  it('are not lost with a damaged coast, and give their tenth then too', () => {
    const file = JSON.parse(save(full()));
    const back = restored(ok(JSON.stringify({ ...file, coast: null })));
    expect(foundIn(back.keepsakes, 0, size)).toBe(size);
  });

  it('fit in a code with everything else there is to have, shorter than the limit', () => {
    const upgrades = Object.fromEntries(content.upgrades.list.map(({ id, max }) => [id, max]));
    const most = {
      ...newProgress(0xffffffff), upgrades, distance: 1e7, layer: seas[2]!.layers.list.length - 1, sea: 2,
      sand: 1.2345678901234568e21, gold: 1.2345678901234568e21, pearls: 1.2345678901234568e21,
      phases: 123456, played: Number.MAX_SAFE_INTEGER, boulders: 6, keepsakes: Array.from({ length: 36 }, (_, n) => n),
    };
    const code = writeCode(most);
    console.log(`longest code: ${code.length} characters of ${screen.saving.longestCode}`);
    expect(code.length).toBeLessThan(screen.saving.longestCode);
    expect(readCode(code, context)).toEqual({ kind: 'ok', progress: most });
  });
});
