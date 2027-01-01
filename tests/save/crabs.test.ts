import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { crcOfText } from '../../src/save/bytes';
import { readCode, writeCode } from '../../src/save/code';
import { withoutCrabs } from '../../src/save/crabs';
import { readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import { newProgress, restoreGame, type Progress } from '../../src/save/progress';
import { createState, type GameState } from '../../src/sim/state';
import { hashBeforePits, paidBack } from './before-stones';
import { context, play } from './games';

// Crabs left the game in session 4.13. Saves and codes from before that give back what the player paid for them.

const fixture = (name: string): string => readFileSync(new URL(name, import.meta.url), 'utf8').trim();
const ok = (text: string): Save => {
  const read = readSave(text, context);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.save;
};
const restored = ({ progress, coast, memory, beforeKeepsakes }: Save): GameState => {
  const fresh = createState(content, 99);
  restoreGame(fresh, seas, progress, coast, screen.start.maxResonance, memory, beforeKeepsakes);
  return fresh;
};

describe('a save of version 13', () => {
  // Written by the code of session 4.11, the last with crabs, from 25 minutes of the balance bot on coast 1 and some more
  // purchases: a crab with 3 levels of strength and one of speed, 486 columns of trails, 250 stones, the ball on the bed, a
  // sill of two levels and a reef. It is never to be written again.
  const file = fixture('version-13.json');
  const old = JSON.parse(file) as Record<string, unknown> & { progress: Progress; keepsakes: number[]; coast: { data: string }; crabs?: number[][] };
  /** One crab, three levels of strength at half more each time, and one of speed. */
  const PAID = 15 + 30 + 45 + 67.5 + 60;
  /** The hash of the state without crabs and trails and with the gold, worked out by the code that wrote the file. */
  const WITHOUT = 2333879006;
  // That code had no Pitted stones yet.
  const hashState = hashBeforePits;

  it('gives back exactly the gold that crabs cost, and keeps all else', () => {
    expect([old.version, old.crabs?.length]).toEqual([13, 1]);
    expect(old.progress.upgrades).toMatchObject({ 'crab.count': 1, 'crab.carry': 3, 'crab.grip': 1 });
    const save = ok(file);
    expect(save.progress.gold).toBe(old.progress.gold + PAID);
    expect(Object.keys(save.progress.upgrades).filter((id) => id.includes('crab'))).toEqual([]);
    const kept = Object.fromEntries(Object.entries(old.progress.upgrades).filter(([id]) => !id.includes('crab')));
    expect(save.progress).toEqual({ ...old.progress, gold: old.progress.gold + PAID, upgrades: kept, keepsakes: old.keepsakes });
    expect(old.keepsakes).toHaveLength(3);
    expect([save.view, save.learned]).toEqual(['along', ['drag', 'back', 'shop', 'rhythm', 'push', 'boulder']]);
    const back = restored(save);
    expect([back.abrasives.stones.count, back.abrasives.ball.out, back.abrasives.sill, back.reefs.count]).toEqual([250, 1, 3, 1]);
    expect(hashState(back)).toBe(WITHOUT);
    play(back, 3, 900);
    expect(hashState(back)).not.toBe(WITHOUT);
  });

  it('is then saved without them, and pays only once', () => {
    const save = ok(file);
    const text = writeSave(restored(save), save.progress, save.view!, context, save.away ?? undefined, save.learned);
    const again = JSON.parse(text);
    expect(again.version).toBe(VERSION);
    for (const name of ['crabs', 'crabsCheck']) expect(again).not.toHaveProperty(name);
    expect(ok(text).progress).toEqual(save.progress);
    expect(ok(text).away).toEqual(save.away);
    expect(hashState(restored(ok(text)))).toBe(WITHOUT);
    // The packed coast is smaller by the trails.
    expect(again.coast.data.length).toBeLessThan(old.coast.data.length);
  });

  it('has a code that gives back the same', () => {
    const code = fixture('version-13.code.txt');
    const read = readCode(code, context);
    if (read.kind !== 'ok') throw new Error(read.kind);
    expect(read.progress).toEqual(ok(file).progress);
    // The code of now has nothing more to give back.
    expect(readCode(writeCode(read.progress), context)).toEqual(read);
  });

  it('is as safe from damage as before', () => {
    const changed = (change: (save: typeof old) => void): Save => {
      const save = JSON.parse(file) as typeof old;
      change(save);
      return ok(JSON.stringify(save));
    };
    // Crabs do not matter any more, damaged or gone.
    for (const save of [changed((one) => (one.crabs![0]![3] = 1e9)), changed((one) => delete one.crabs)]) {
      expect(hashState(restored(save))).toBe(WITHOUT);
    }
    // A coast that cannot be read is a new one, and the player is paid all the same.
    const coastless = changed((one) => (one.coast.data = `${one.coast.data.slice(0, 5000)}${one.coast.data.slice(5001)}`));
    expect(coastless.coast).toBeNull();
    expect(coastless.progress.gold).toBe(old.progress.gold + PAID);
    // Progress that was tampered with is found out as before.
    const cheat = JSON.parse(file) as typeof old;
    (cheat.progress.upgrades as Record<string, number>)['crab.count'] = 24;
    const tampered = readSave(JSON.stringify(cheat), context);
    expect(tampered.kind).not.toBe('ok');
  });

  it('has a floor as high as it was before crabs wore it down', () => {
    const { world } = restored(ok(file));
    let low = 0;
    for (let i = 0; i < world.rock.length; i++) if (world.rock[i]! < world.floor[i]! - 1e-6) low++;
    expect(low).toBe(0);
  });
});

describe('what is given back', () => {
  const progress = (upgrades: Record<string, number>): Progress => ({ ...newProgress(0), gold: 7, upgrades });
  const paid = (upgrades: Record<string, number>): number =>
    (withoutCrabs({ ...progress(upgrades) }) as unknown as Progress).gold - 7;

  it('is what each level cost, up to the last that there was', () => {
    expect(paid({ 'moon.mass': 5 })).toBe(0);
    expect(paid({ 'crab.count': 1 })).toBe(15);
    expect(paid({ 'crab.count': 3 })).toBeCloseTo(15 + 18 + 21.6, 9);
    expect(paid({ 'crab.grip': 2, 'crab.carry': 2 })).toBeCloseTo(60 + 84 + 30 + 45, 9);
    // Nobody could buy these.
    expect(paid({ 'crab.surf': 1, 'ph.crab': 1 })).toBe(0);
    expect(paid({ 'crab.count': 1000 })).toBeCloseTo((15 * (1.2 ** 24 - 1)) / 0.2, 6);
  });

  it('comes with every other upgrade as it was', () => {
    const had = progress({ 'moon.mass': 5, 'crab.count': 4, 'crab.surf': 0, 'ball.iron': 1, 'ph.crab': 0 });
    expect(withoutCrabs({ ...had })).toEqual(paidBack(had));
    expect((withoutCrabs({ ...had }) as unknown as Progress).upgrades).toEqual({ 'moon.mass': 5, 'ball.iron': 1 });
  });

  it('is nothing for progress that makes no sense', () => {
    for (const upgrades of [{ 'crab.count': -1 }, { 'crab.count': 1.5 }, { 'crab.count': NaN }]) {
      const had = { ...progress(upgrades) };
      expect(withoutCrabs(had)).toBe(had);
    }
  });

  it('needs progress that is sound: a sum that does not fit is not made to fit', () => {
    const save = JSON.parse(fixture('version-13.json'));
    save.progress.gold = 1e6;
    expect(readSave(JSON.stringify(save), context).kind).not.toBe('ok');
    save.check = crcOfText(JSON.stringify(save.progress));
    expect(ok(JSON.stringify(save)).progress.gold).toBe(1e6 + 217.5);
  });
});
