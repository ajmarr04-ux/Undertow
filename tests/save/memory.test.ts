import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { crcOfText } from '../../src/save/bytes';
import { readCode, writeCode } from '../../src/save/code';
import { encodeCoast } from '../../src/save/coast';
import { readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import type { SavedMemory } from '../../src/save/memory';
import { newProgress, restoreGame, takeProgress } from '../../src/save/progress';
import { hashState } from '../../src/sim/hash';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { crabsNow } from './before-stones';
import { context, play } from './games';

const MOST = screen.start.maxResonance;
const LET_GO = { held: false, moveX: 0, moveZ: 0 };

const ok = (text: string): Save => {
  const read = readSave(text, context);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.save;
};

/** Plays on the beat for so many steps, from wherever the swing is at that tick. */
function swing(state: GameState, steps: number): void {
  const sim = new Sim(content, state);
  const { moon } = state;
  for (let t = 0; t < steps; t++) {
    const z = 28 - 17 * Math.cos((2 * Math.PI * state.tick) / 135);
    sim.step({ held: true, moveX: 110 + 4 * Math.sin(state.tick / 50) - moon.targetX, moveZ: z - moon.targetZ }, []);
  }
}

function leave(state: GameState, steps: number): void {
  const sim = new Sim(content, state);
  for (let t = 0; t < steps; t++) sim.step(LET_GO, []);
}

const restored = ({ progress, coast, memory }: Save): GameState => {
  // Another game, with a recording of its own, so that nothing can be right by chance.
  const fresh = createState(content, 99);
  fresh.upgrades['memory.unlock'] = 1;
  swing(fresh, 200);
  fresh.memory.points.fill(7);
  fresh.memory.playing = true;
  restoreGame(fresh, seas, progress, coast, MOST, memory);
  return fresh;
};

const save = (state: GameState): string =>
  writeSave(state, takeProgress(state, newProgress(0)), 'corner', context);

const game = (): GameState => {
  const state = createState(content, 7);
  state.resonance.level = 2;
  state.upgrades['memory.unlock'] = 1;
  return state;
};

describe('a save of version 7', () => {
  // Written by the code of session 4.2, from a coast played into its flint, with 48 boulders that falls have
  // left, 2 that were placed, 2 reefs with a third seed in the hand, 4 crabs at work and the moon in the
  // player's hand. It is never to be written again.
  const fixture = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8').trim();
  const file = fixture('version-7.json');

  it('keeps all it had, to the last bit, and the moon can learn a swing in it', () => {
    const old = JSON.parse(file);
    expect([old.version, old.memory]).toEqual([7, undefined]);
    const read = ok(file);
    expect(read.progress).toEqual(old.progress);
    expect(read.view).toBe('facing');
    expect(read.learned).toEqual(old.learned);
    expect(read.away).toMatchObject({ at: 1766770000000, idle: { sand: 6, gold: 0.3 } });
    expect(read.coast!.crabs).toEqual(crabsNow(old.crabs));
    expect(read.coast!.placed).toEqual(old.placed);
    expect(read.coast!.reefs).toEqual(old.reefs);
    expect(read.memory).toBeNull();
    const back = restored(read);
    expect(encodeCoast(back)).toEqual(old.coast);
    expect([back.boulders.count, back.placed.count, back.reefs.count, back.crabs.count]).toEqual([48, 2, 2, 4]);
    expect(back.memory).toEqual(createState(content, 1).memory);

    // A game goes on exactly as it did in the version before, as long as nothing is bought.
    back.upgrades['memory.unlock'] = 1;
    swing(back, 135 * 6);
    leave(back, 60);
    expect(back.memory.playing).toBe(true);
    const again = JSON.parse(save(back));
    expect([again.version, again.memory.beats.length]).toEqual([VERSION, 4]);
  });

  it('has a code that still works', () => {
    const read = readCode(fixture('version-7.code.txt'), context);
    expect(read).toEqual({ kind: 'ok', progress: JSON.parse(file).progress });
  });
});

describe('the recording in a save', () => {
  /** Saved while the moon repeats, and halfway through a swing of the player. */
  let repeating: GameState;
  let swinging: GameState;
  let written: string;
  beforeAll(() => {
    repeating = game();
    swing(repeating, 135 * 7 + 40);
    swinging = createState(content, 0);
    const read = ok(save(repeating));
    restoreGame(swinging, seas, read.progress, read.coast, MOST, read.memory);
    leave(repeating, 500);
    written = save(repeating);
  }, 5 * 60_000);

  it('survives a reload, and the moon goes on with it as if the game had never been closed', () => {
    expect(repeating.memory.playing).toBe(true);
    expect(repeating.memory.count).toBe(4);
    const back = restored(ok(written));
    expect(back.memory).toEqual(repeating.memory);
    expect(hashState(back)).toBe(hashState(repeating));
    const never = restored(ok(written));
    // One is saved and read again on the way, more than once round the loop.
    leave(never, 900);
    leave(back, 450);
    const twice = restored(ok(save(back)));
    leave(twice, 450);
    expect(hashState(twice)).toBe(hashState(never));
    expect(twice.memory.playing).toBe(true);
    // The hand takes over in the same way in both.
    for (const state of [never, twice]) {
      swing(state, 400);
      leave(state, 100);
    }
    expect(hashState(twice)).toBe(hashState(never));
    expect(twice.memory.next).not.toBe(repeating.memory.next);
  });

  it('is saved in the middle of a swing too, and that swing goes on', () => {
    expect(swinging.memory.tracked).toBeGreaterThan(5);
    const back = restored(ok(save(swinging)));
    expect(hashState(back)).toBe(hashState(swinging));
    for (const state of [back, swinging]) {
      swing(state, 300);
      leave(state, 200);
    }
    expect(hashState(back)).toBe(hashState(swinging));
  });

  it('takes little room', () => {
    const { memory } = JSON.parse(written);
    expect(JSON.stringify(memory).length).toBeLessThan(5000);
    expect(JSON.stringify(JSON.parse(save(swinging)).memory).length).toBeLessThan(6000);
    // And hardly any before it is bought.
    expect(JSON.stringify(JSON.parse(save(createState(content, 1))).memory).length).toBeLessThan(120);
  });

  const changed = (change: (memory: Record<keyof SavedMemory, number[]> & Record<string, unknown>) => unknown, sign = true): string => {
    const file = JSON.parse(written);
    change(file.memory);
    if (sign) file.memoryCheck = crcOfText(JSON.stringify(file.memory));
    return JSON.stringify(file);
  };

  it('is all that is lost when it is damaged', () => {
    const texts = [
      changed((m) => (m.points[0]! += 1), false),
      changed((m) => (m.points[0] = 0.5)),
      changed((m) => (m.points[1] = -400)),
      changed((m) => (m.points[1] = 1e9)),
      changed((m) => (m.points[2] = NaN)),
      changed((m) => m.points.pop()),
      changed((m) => (m.beats[0] = 0)),
      changed((m) => (m.beats[1] = 1e6)),
      changed((m) => m.beats.push(1)),
      changed((m) => (m.reached[0] = 25)),
      changed((m) => (m.reached[0] = -1)),
      changed((m) => ((m.next as unknown) = 4)),
      changed((m) => (m.track = Array(5000).fill(100))),
      changed((m) => (m.hand[6] = 9)),
      changed((m) => m.hand.pop()),
      changed((m) => (m.loop[0] = 1.5)),
      changed((m) => (m.loop[1] = 1)),
      changed((m) => (m.loop[2] = null as never)),
      changed((m) => ((m.loop as unknown) = 'round')),
      changed((m) => delete (m as Partial<typeof m>).loop),
      JSON.stringify({ ...JSON.parse(written), memory: 'gone' }),
      JSON.stringify({ ...JSON.parse(written), memory: undefined }),
    ];
    for (const [k, text] of texts.entries()) {
      const read = ok(text);
      expect(read.memory, `damage ${k}`).toBeNull();
      expect(read.progress).toEqual(takeProgress(repeating, newProgress(0)));
      const back = restored(read);
      expect(encodeCoast(back)).toEqual(JSON.parse(written).coast);
      expect(back.memory).toEqual(createState(content, 1).memory);
      // She drifts again, and learns the next swings.
      if (k > 0) continue;
      leave(back, 200);
      expect(back.memory.playing).toBe(false);
      swing(back, 135 * 6);
      leave(back, 40);
      expect(back.memory.playing).toBe(true);
    }
  });

  it('outlives a damaged coast, and the moon goes on where the new one puts her', () => {
    const file = JSON.parse(written);
    const back = restored(ok(JSON.stringify({ ...file, coast: null })));
    const { points, beats, reached, count, next } = repeating.memory;
    expect(back.memory).toMatchObject({ points, beats, reached, count, next, playing: false, tracked: 0 });
    leave(back, 300);
    expect(back.memory.playing).toBe(true);
    expect(Math.abs(back.moon.targetX - 120)).toBeLessThan(10);
  });

  it('is not in a save code, which holds only what was earned and bought', () => {
    const progress = takeProgress(repeating, newProgress(0));
    const read = readCode(writeCode(progress), context);
    if (read.kind !== 'ok') throw new Error(read.kind);
    const moved = restored({ ...ok(written), progress: read.progress, coast: null, memory: null });
    expect(moved.memory).toEqual(createState(content, 1).memory);
    expect(moved.upgrades['memory.unlock']).toBe(1);
    // Swinging a few times teaches her again.
    swing(moved, 900);
    expect(moved.memory.count).toBe(content.memory.swings);
  });

  it('is never in a game without the upgrade', () => {
    const none = createState(content, 3);
    play(none, 5, 900);
    expect(none.memory).toEqual(createState(content, 1).memory);
  });
});
