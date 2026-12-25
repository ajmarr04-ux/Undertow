import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readSave, VERSION, writeSave } from '../../src/save/format';
import { newProgress, takeProgress } from '../../src/save/progress';
import { BACKUP, browserStorage, DAMAGED, KEY, SaveStore } from '../../src/save/store';
import { context, Memory, playedGame } from './games';
import { NX } from '../../src/sim/constants';

/** Three saves of one game, each with more sand than the last. */
let first: string;
let second: string;
let third: string;

beforeAll(() => {
  const state = playedGame(0, 0);
  [first, second, third] = [1, 2, 3].map((sand) => {
    state.sand = sand;
    return writeSave(state, takeProgress(state, newProgress(0)), 'corner', context);
  }) as [string, string, string];
});

afterEach(() => vi.unstubAllGlobals());

const cut = (text: string): string => text.slice(0, text.length / 2);

/** What the next visit finds. */
const load = (memory: Memory) => new SaveStore(memory, context).load();
const sandOf = (memory: Memory) => load(memory).save?.progress.sand;

const stored = (main?: string, backup?: string): Memory => {
  const memory = new Memory();
  if (main !== undefined) memory.kept.set(KEY, main);
  if (backup !== undefined) memory.kept.set(BACKUP, backup);
  return memory;
};

describe('the save and its backup', () => {
  it('keeps the save before as the backup', () => {
    const memory = new Memory();
    const store = new SaveStore(memory, context);
    expect(store.load()).toEqual({ save: null, from: 'new' });
    expect(store.write(first)).toBe(true);
    expect(memory.kept.get(BACKUP)).toBeUndefined();
    expect(store.write(second)).toBe(true);
    expect(store.write(second)).toBe(true);
    expect([memory.kept.get(KEY), memory.kept.get(BACKUP)]).toEqual([second, first]);
    expect(load(memory).from).toBe('save');
  });

  it('falls back to the backup when the save is cut off', () => {
    const memory = stored(cut(second), first);
    expect(load(memory).from).toBe('backup');
    expect(sandOf(memory)).toBe(1);
    expect(load(memory).save!.coast).not.toBeNull();
    expect(sandOf(stored(undefined, first))).toBe(1);
  });

  it('never makes a damaged save the backup', () => {
    for (const bad of [cut(second), 'x', second.replace('"data":"', '"data":"!')]) {
      const memory = stored(bad, first);
      const store = new SaveStore(memory, context);
      store.load();
      expect(store.write(third)).toBe(true);
      expect([memory.kept.get(KEY), memory.kept.get(BACKUP)]).toEqual([third, first]);
    }
  });

  it('keeps the progress of a save whose coast is damaged, though the backup is whole', () => {
    const memory = stored(second.replace('"data":"', '"data":"!'), first);
    expect(load(memory).from).toBe('save');
    expect(sandOf(memory)).toBe(2);
    expect(load(memory).save!.coast).toBeNull();
  });

  it('keeps aside what it cannot read, when there is nothing else', () => {
    const memory = stored(cut(second), 'x');
    const store = new SaveStore(memory, context);
    expect(store.load()).toEqual({ save: null, from: 'new' });
    expect(memory.kept.get(DAMAGED)).toBe(cut(second));
    store.write(first);
    expect(memory.kept.get(DAMAGED)).toBe(cut(second));
  });

  it('leaves a newer game alone', () => {
    const newer = `{"app":"undertow","version":${VERSION + 1}}`;
    for (const [main, backup] of [[newer, first], [first, newer], [newer, 'x']] as const) {
      const memory = stored(main, backup);
      const store = new SaveStore(memory, context);
      store.load();
      expect(store.locked).toBe('newer');
      expect(store.write(third)).toBe(false);
      expect([memory.kept.get(KEY), memory.kept.get(BACKUP)]).toEqual([main, backup]);
    }
  });

  it('does not put an idle game back over one that another tab has played on', () => {
    const memory = new Memory();
    const idle = new SaveStore(memory, context);
    idle.load();
    idle.write(first);
    const other = new SaveStore(memory, context);
    other.load();
    other.write(second);
    // As when the hidden tab is closed.
    idle.write(first);
    expect(sandOf(memory)).toBe(2);
    // Once it has been played on itself, it is the game again.
    idle.write(third);
    expect(sandOf(memory)).toBe(3);
  });

  /** A game saved twice, so that both copies are good. Then a bug puts `harm` in the progress. */
  const saveHarmed = (harm: object) => {
    const state = playedGame(0, 0);
    const memory = new Memory();
    const store = new SaveStore(memory, context);
    store.load();
    const save = (sand: number, extra: object = {}) => {
      state.sand = sand;
      const progress = { ...takeProgress(state, newProgress(0)), ...extra };
      return store.write(writeSave(state, progress, 'corner', context));
    };
    save(1);
    save(2);
    const good = [memory.kept.get(KEY), memory.kept.get(BACKUP)];
    return { memory, good, save, again: () => [3, 4, 5].map((sand) => save(sand, harm)) };
  };

  const many = Object.fromEntries(Array.from({ length: 49 }, (_, k) => [`a.b${k}`, 1]));

  it.each([
    ['sand that is not a number', { sand: NaN }],
    ['endless gold', { gold: Infinity }],
    ['a 49th upgrade', { upgrades: many }],
    ['a level that is not whole', { upgrades: { 'moon.mass': 1.5 } }],
    ['an upgrade ID that is too long', { upgrades: { [`moon.${'m'.repeat(30)}`]: 1 } }],
    ['a keepsake there is not', { keepsakes: [36] }],
  ])('never writes %s over a good save', (_, harm) => {
    const { memory, good, again, save } = saveHarmed(harm);
    expect(again()).toEqual([false, false, false]);
    expect([memory.kept.get(KEY), memory.kept.get(BACKUP)]).toEqual(good);
    expect(load(memory).from).toBe('save');
    expect(sandOf(memory)).toBe(2);
    expect(load(memory).save!.coast).not.toBeNull();
    // Once it is right again, it is saved again.
    expect(save(6)).toBe(true);
    expect(sandOf(memory)).toBe(6);
    expect(memory.kept.get(BACKUP)).toBe(good[0]);
  });

  it('saves the progress of a coast with a number that is not one, and keeps a coast behind it', () => {
    const state = playedGame(0, 0);
    const memory = new Memory();
    const store = new SaveStore(memory, context);
    store.load();
    const save = (sand: number) => {
      state.sand = sand;
      return store.write(writeSave(state, takeProgress(state, newProgress(0)), 'corner', context));
    };
    save(1);
    state.world.water[30 * NX + 7] = NaN;
    expect([2, 3, 4, 5].map(save)).toEqual([true, true, true, true]);
    expect(sandOf(memory)).toBe(5);
    expect(load(memory).save!.coast).toBeNull();
    const behind = readSave(memory.kept.get(BACKUP)!, context);
    expect(behind.kind === 'ok' && behind.save.progress.sand).toBe(1);
    expect(behind.kind === 'ok' && behind.save.coast).toBeTruthy();
    // The next visit builds the coast again, and saves on from there without spoiling the backup.
    const next = new SaveStore(memory, context);
    next.load();
    const whole = playedGame(0, 0);
    whole.sand = 6;
    next.write(writeSave(whole, takeProgress(whole, newProgress(0)), 'corner', context));
    expect(readSave(memory.kept.get(BACKUP)!, context)).toEqual(behind);
  });

  it('stops when a newer game saves in another tab', () => {
    const memory = new Memory();
    const store = new SaveStore(memory, context);
    store.load();
    store.write(first);
    const newer = `{"app":"undertow","version":${VERSION + 1}}`;
    memory.kept.set(KEY, newer);
    expect(store.write(second)).toBe(false);
    expect(memory.kept.get(KEY)).toBe(newer);
  });

  it('leaves at least one good copy wherever writing stops', () => {
    for (const full of [() => true, (k: string) => k === KEY, (k: string) => k === BACKUP]) {
      const memory = stored(second, first);
      const store = new SaveStore(memory, context);
      store.load();
      memory.full = full;
      expect(store.write(third)).toBe(!full(KEY));
      expect(sandOf(memory)).toBeGreaterThanOrEqual(2);
      expect(load(memory).save!.coast).not.toBeNull();
    }
  });

  it('gives up the copy kept aside to make room', () => {
    const memory = stored(first);
    memory.kept.set(DAMAGED, 'x');
    memory.full = (key) => key === KEY && memory.kept.has(DAMAGED);
    const store = new SaveStore(memory, context);
    store.load();
    expect(store.write(second)).toBe(true);
  });

  it('does without storage that is missing or blocked, and writes nothing it could not read', () => {
    expect(new SaveStore(null, context).load()).toEqual({ save: null, from: 'new' });
    expect(new SaveStore(null, context).write(first)).toBe(false);
    vi.stubGlobal(
      'window',
      Object.defineProperty({}, 'localStorage', {
        get: () => {
          throw new Error('blocked');
        },
      }),
    );
    expect(browserStorage()).toBeNull();
    const memory = stored(first);
    memory.getItem = () => {
      throw new Error('not now');
    };
    const store = new SaveStore(memory, context);
    expect(store.load().save).toBeNull();
    expect(store.write(third)).toBe(false);
    expect(memory.kept.get(KEY)).toBe(first);
  });

  it('starts from the old view key when there is no save', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => 'facing' } });
    const loaded = load(new Memory());
    expect(loaded.from).toBe('old');
    expect(loaded.save!.view).toBe('facing');
    // A save knows better.
    expect(load(stored(first)).save!.view).toBe('corner');
  });
});
