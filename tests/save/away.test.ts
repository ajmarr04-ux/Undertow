import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { content, idle, screen, seas } from '../../src/content';
import { markTime, readAway, secondsSince, type Away } from '../../src/save/away';
import { crcOfText } from '../../src/save/bytes';
import { makeCode, readCode, writeCode } from '../../src/save/code';
import { encodeCoast } from '../../src/save/coast';
import { readMark, readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import { newProgress, restoreGame, takeProgress } from '../../src/save/progress';
import { KEY, SaveStore } from '../../src/save/store';
import { createState } from '../../src/sim/state';
import { context, Memory, playedGame } from './games';

// version-1.json and version-1.code.txt were written by the game of session 2.4, from a played game,
// before anything was changed for session 2.5. They are never to be written again.
const fixture = (name: string): string =>
  readFileSync(new URL(name, import.meta.url), 'utf8').trim();
const oldSave = fixture('version-1.json');
const oldCode = fixture('version-1.code.txt');

const HAD = {
  seed: 0, sea: 0, distance: 4, layer: 0, sand: 4321.5, gold: 17.25, pearls: 3, phases: 0,
  upgrades: { 'moon.mass': 4, 'res.level': 3 }, keepsakes: [0, 7], played: 54321, suggested: true,
};

const ok = (text: string): Save => {
  const read = readSave(text, context);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.save;
};

const away: Away = {
  at: 1_800_000_000_000,
  idle: { sand: 4.5, gold: 0.25 },
  best: { sand: 40, gold: 2 },
  touched: true,
};

const written = (kept?: Away): string =>
  writeSave(playedGame(3, 100), newProgress(3), 'facing', context, kept);

describe('a save of version 1', () => {
  it('keeps its coast, currencies and upgrades, and has no time to pay for', () => {
    const file = JSON.parse(oldSave);
    expect(file.version).toBe(1);
    const save = ok(oldSave);
    expect(save.progress).toEqual(HAD);
    expect(save.view).toBe('along');
    expect(save.away).toBeUndefined();
    const state = createState(content, 99);
    restoreGame(state, seas, save.progress, save.coast, screen.start.maxResonance);
    expect(state.resonance.level).toBe(3);
    // Bit for bit.
    expect(encodeCoast(state)).toEqual(file.coast);

    const again = writeSave(state, takeProgress(state, save.progress), 'along', context, away);
    expect(JSON.parse(again).version).toBe(VERSION);
    expect(VERSION).toBeGreaterThan(1);
    // Nobody could have crabs then.
    expect(state.crabs.count).toBe(0);
    expect(ok(again).progress).toEqual(HAD);
    expect(ok(again).away).toEqual(away);
  });

  it('is taken over by the store, and becomes the backup', () => {
    const memory = new Memory();
    memory.kept.set(KEY, oldSave);
    const store = new SaveStore(memory, context);
    expect(store.load()).toMatchObject({ from: 'save', save: { progress: HAD } });
    expect(store.mark()).toBeNull();
    const state = createState(content, 0);
    expect(store.write(writeSave(state, HAD, 'along', context, away))).toBe(true);
    expect(memory.kept.get('undertow.save.backup')).toBe(oldSave);
    expect(store.mark()).toBe(away.at);
  });

  it('left a code that still works, and codes are as they were', () => {
    expect(readCode(oldCode, context)).toEqual({ kind: 'ok', progress: HAD });
    expect(makeCode(HAD, context)).toBe(oldCode);
    // No time and no rate goes into a code.
    expect(writeCode({ ...HAD, ...away })).toBe(oldCode);
  });
});

describe('what a save keeps for the time away', () => {
  it('comes back as it went', () => {
    expect(ok(written(away)).away).toEqual(away);
    const unknown: Away = { ...away, at: null, idle: null, touched: false };
    expect(ok(written(unknown)).away).toEqual(unknown);
    expect(ok(written()).away).toBeUndefined();
    expect(readMark(written(away))).toBe(away.at);
    for (const text of ['', '{', 'null', written()]) expect(readMark(text)).toBeNull();
  });

  it('is left out when damaged, and costs nothing else', () => {
    const save = JSON.parse(written(away));
    save.away.idle.sand = 1e30;
    const read = ok(JSON.stringify(save));
    expect(read.away).toBeUndefined();
    expect(read.coast).not.toBeNull();
    expect(read.progress).toEqual(newProgress(3));
  });

  it('takes no time or rate that makes no sense, even when the check fits', () => {
    for (const bad of [-1, 0, 1.5, '5', null, undefined, 1e300]) {
      const save = JSON.parse(written(away));
      save.away = { at: bad, idle: { sand: -1, gold: 0 }, best: { sand: null, gold: 0 } };
      save.awayCheck = crcOfText(JSON.stringify(save.away));
      expect(ok(JSON.stringify(save)).away, String(bad)).toEqual({
        at: null, idle: null, best: { sand: 0, gold: 0 }, touched: true,
      });
    }
    expect(readAway(null)).toMatchObject({ at: null, idle: null });
  });

  it('is never written with a number that is not one, or below 0', () => {
    for (const bad of [NaN, -1, Infinity]) {
      for (const kept of [
        { ...away, at: bad },
        { ...away, idle: { sand: bad, gold: 0 } },
        { ...away, best: { sand: 0, gold: bad } },
      ]) {
        const text = written(kept);
        expect(JSON.parse(text).away).toBeUndefined();
        expect(ok(text).progress).toEqual(newProgress(3));
      }
    }
  });
});

describe('the clock', () => {
  const HOUR = 3_600_000;
  const AHEAD = idle.aheadHours * HOUR;
  const T = 1_800_000_000_000;

  /** The seconds that a visit at `now` pays for, and the time it then keeps. */
  const visit = (at: number | null, now: number) =>
    [secondsSince(at, now), markTime(at, now, AHEAD)] as const;

  it('pays for the time since the game last ran', () => {
    expect(visit(T, T + HOUR)).toEqual([3600, T + HOUR]);
    expect(visit(null, T)).toEqual([0, T]);
  });

  it('gives 0 when set backwards, and does not pay the same hours again', () => {
    const [none, mark] = visit(T, T - HOUR);
    expect(none).toBe(0);
    expect(mark).toBe(T);
    // Forward again to the right time: nothing has passed.
    expect(visit(mark, T)).toEqual([0, T]);
    // And it earns as before from then on.
    expect(visit(T, T + HOUR)[0]).toBe(3600);
  });

  it('pays no hour twice after being set back as far as a day', () => {
    const [, mark] = visit(T, T - 23 * HOUR);
    expect(visit(mark, T)).toEqual([0, T]);
  });

  it('does not stop the earnings for long after it was far ahead', () => {
    const year = 365 * 24 * HOUR;
    const [none, mark] = visit(T + year, T);
    expect(none).toBe(0);
    expect(mark).toBe(T + AHEAD);
    expect(visit(mark, T + AHEAD + HOUR)[0]).toBe(3600);
  });

  it('makes nothing of a time that is none', () => {
    for (const now of [NaN, -1, 0, Infinity]) {
      expect(secondsSince(T, now)).toBe(0);
      expect(markTime(T, now, AHEAD)).toBe(T);
    }
  });

  it('is kept the same by an idle tab, so that it does not write over another', () => {
    const memory = new Memory();
    const state = createState(content, 0);
    const text = writeSave(state, newProgress(0), 'along', context, away);
    const idleTab = new SaveStore(memory, context);
    idleTab.load();
    idleTab.write(text);
    const other = writeSave(state, { ...newProgress(0), sand: 9 }, 'along', context, away);
    new SaveStore(memory, context).write(other);
    idleTab.write(writeSave(state, newProgress(0), 'along', context, away));
    expect(memory.kept.get(KEY)).toBe(other);
  });
});
