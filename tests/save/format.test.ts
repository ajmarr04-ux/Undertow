import { beforeAll, describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { leaveBoulder } from '../../src/sim/boulders';
import { NX } from '../../src/sim/constants';
import { crc32, crcOfText, packChars, unpackChars } from '../../src/save/bytes';
import { decodeCoast, encodeCoast } from '../../src/save/coast';
import { readOldGame, readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import { newProgress, restoreGame, takeProgress, type Progress } from '../../src/save/progress';
import { hashState } from '../../src/sim/hash';
import { createState, type GameState } from '../../src/sim/state';
import { metresCarved } from '../../src/ui/hud';
import { context, play, playedGame } from './games';

const MOST = screen.start.maxResonance;

const bought: Progress = {
  ...newProgress(7),
  pearls: 12,
  phases: 3,
  upgrades: { 'moon.mass': 4, 'crab.count': 9 },
  keepsakes: [0, 17, 35],
  played: 12345,
  suggested: true,
};

let state: GameState;
let progress: Progress;
let written: string;
/** The same coast, carved and in its flint, with boulders on the bed. */
let carved: GameState;

beforeAll(() => {
  state = own(playedGame(7, 1500));
  state.sand = 1234.56789;
  state.gold = 8.25;
  progress = takeProgress(state, bought);
  written = writeSave(state, progress, 'facing', context);
  // Flint chalk, worn soft, with boulders on the bed, mud in the water and slabs coming down.
  carved = own(playedGame(7, 0, 100, 0.05));
  for (let x = 20; x < 220; x += 25) leaveBoulder(carved, content, x, 40);
  play(carved, 8, 1500);
  for (let x = 0; x < NX; x++) carved.world.cloud[30 * NX + x] = 0.5;
  play(carved, 9, 60);
}, 10 * 60_000);

/** Puts into a game what `bought` says was bought, as a game that had bought it would hold it. */
const own = (game: GameState): GameState => {
  game.pearls = bought.pearls;
  game.phases = bought.phases;
  Object.assign(game.upgrades, bought.upgrades);
  return game;
};

const ok = (text: string): Save => {
  const read = readSave(text, context);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.save;
};

const restored = (save: Save): GameState => {
  // Another coast, so that nothing can be right by chance.
  const fresh = createState(content, 99);
  restoreGame(fresh, seas, save.progress, save.coast, MOST);
  return fresh;
};

interface Written {
  app: unknown;
  version: unknown;
  progress: Record<string, unknown> & { upgrades: Record<string, number> };
  check: number;
  coast: { check: number; data: string } | null | undefined;
}

/** The save with one of its parts changed, and the progress check made to fit again. */
const changed = (change: (save: Written) => void, sign = true): string => {
  const save = JSON.parse(written) as Written;
  change(save);
  if (sign) save.check = crcOfText(JSON.stringify(save.progress));
  return JSON.stringify(save);
};

describe('text for storage', () => {
  it('gives back every length of numbers', () => {
    for (let n = 0; n < 70; n++) {
      const numbers = Uint16Array.from({ length: n }, (_, k) => (k * 40503 + n) % 65536);
      expect(unpackChars(packChars(numbers))).toEqual(numbers);
    }
    const all = Uint16Array.from({ length: 65536 }, (_, k) => k);
    const text = packChars(all);
    expect(unpackChars(text)).toEqual(all);
    expect(JSON.stringify(text)).toHaveLength(text.length + 2);
    expect(unpackChars('plain')).toBeNull();
  });

  it('checks as CRC-32 does', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});

describe('a save', () => {
  it('keeps currencies, upgrades and the coast over a round trip', () => {
    const save = ok(written);
    expect(save.view).toBe('facing');
    expect(save.progress).toEqual(progress);
    expect(save.progress.upgrades).toEqual({ 'moon.mass': 4, 'crab.count': 9, 'res.level': 3 });
    const back = restored(save);
    expect(back.sand).toBe(1234.56789);
    expect(back.resonance.level).toBe(3);
    // Every field of the state, to the last bit.
    expect(hashState(back)).toBe(hashState(state));
  });

  it('carries on as a game that was never saved, with boulders and mud too', () => {
    expect(carved.boulders.count).toBeGreaterThan(0);
    expect(carved.world.cloud.some((mud) => mud > 0)).toBe(true);
    expect(carved.world.capTop.some((top) => top > 0)).toBe(true);
    for (const game of [state, carved]) {
      const text = writeSave(game, takeProgress(game, bought), 'corner', context);
      const back = restored(ok(text));
      expect(hashState(back)).toBe(hashState(game));
      const on = createState(content, 7);
      restoreGame(on, seas, ok(text).progress, ok(text).coast, MOST);
      play(back, 5, 900);
      play(on, 5, 900);
      expect(hashState(back)).toBe(hashState(on));
    }
    // One that was never saved, against one that stopped halfway.
    const straight = own(playedGame(11, 900));
    const stopped = restored(ok(writeSave(straight, takeProgress(straight, bought), 'corner', context)));
    play(straight, 5, 900);
    play(stopped, 5, 900);
    expect(hashState(stopped)).toBe(hashState(straight));
  });

  it('is small enough to keep twice', () => {
    for (const game of [state, carved, playedGame(3, 0)]) {
      const text = writeSave(game, takeProgress(game, bought), 'corner', context);
      // Characters, of which browsers allow about 5 million.
      expect(text.length).toBeLessThan(600_000);
    }
  });

  it('cannot be read at all when it is cut off', () => {
    for (const share of [0, 0.001, 0.2, 0.5, 0.9, 0.9999]) {
      const cut = written.slice(0, Math.floor(written.length * share));
      expect(readSave(cut, context)).toEqual({ kind: 'damaged' });
    }
    expect(readSave(written.slice(0, -1), context)).toEqual({ kind: 'damaged' });
  });

  it('is refused, without a throw, when anything in it makes no sense', () => {
    const texts = [
      'null', '7', '[]', '"undertow"', '{}', 'nonsense',
      changed((s) => (s.app = 'other')),
      changed((s) => (s.version = '1')),
      changed((s) => (s.version = 0)),
      changed((s) => ((s.progress as unknown) = null)),
      // A number that was changed by itself.
      changed((s) => (s.progress.sand = 9e9), false),
      changed((s) => (s.progress.sand = -1)),
      // As NaN and Infinity are written.
      changed((s) => (s.progress.gold = NaN)),
      changed((s) => (s.progress.gold = '8')),
      changed((s) => (s.progress.seed = 1.5)),
      changed((s) => (s.progress.sea = 3)),
      changed((s) => (s.progress.distance = 1e300)),
      changed((s) => (s.progress.layer = 99)),
      changed((s) => ((s.progress.upgrades as unknown) = [1])),
      changed((s) => (s.progress.upgrades['moon.mass'] = -2)),
      changed((s) => (s.progress.upgrades['Moon Mass'] = 2)),
      changed((s) => (s.progress.keepsakes = [36])),
      changed((s) => delete s.progress.played),
      changed((s) => (s.progress.suggested = 1)),
    ];
    for (const text of texts) expect(readSave(text, context).kind, text.slice(0, 90)).toBe('damaged');
  });

  it('knows a save from a newer game', () => {
    const newer = changed((s) => (s.version = VERSION + 1));
    expect(readSave(newer, context)).toEqual({ kind: 'newer' });
    expect(readSave(`{"app":"undertow","version":9,"other":true}`, context)).toEqual({ kind: 'newer' });
  });

  it('keeps everything but the coast when only the coast is damaged', () => {
    const data = JSON.parse(written).coast.data as string;
    const other = String.fromCharCode(data.charCodeAt(500) ^ 1);
    const texts = [
      changed((s) => (s.coast!.data = data.slice(0, 500) + other + data.slice(501))),
      changed((s) => (s.coast!.data = data.slice(0, 1000))),
      changed((s) => (s.coast!.data = 'not a coast')),
      changed((s) => (s.coast!.check = 0)),
      changed((s) => delete s.coast),
      changed((s) => (s.coast = null)),
    ];
    for (const text of texts) {
      const save = ok(text);
      expect(save.coast).toBeNull();
      expect(save.progress).toEqual(progress);
    }
  });

  it('refuses a coast with a number in it that is not one, though its check fits', () => {
    const broken = [
      (s: GameState) => (s.world.water[100] = NaN),
      (s: GameState) => (s.moon.x = Infinity),
      (s: GameState) => (s.tick = -1),
      (s: GameState) => (s.layer = 99),
      (s: GameState) => (s.boulders.count = 1000),
      (s: GameState) => (s.world.rockType[5] = 200),
    ];
    for (const harm of broken) {
      const bad = playedGame(7, 0);
      harm(bad);
      expect(decodeCoast(encodeCoast(bad), content)).toBeNull();
    }
    expect(decodeCoast(encodeCoast(state), content)).not.toBeNull();
  });

  it('builds a damaged coast again from seed, sea and distance, and loses nothing earned', () => {
    const game = playedGame(7, 0, 300);
    game.sand = 500;
    game.gold = 20;
    game.resonance.level = 3;
    const kept = takeProgress(game, bought);
    const back = createState(content, 1);
    restoreGame(back, seas, kept, null, MOST);
    expect(back.seed).toBe(7);
    expect(back.sand).toBe(500);
    expect(back.gold).toBe(20);
    expect(back.resonance.level).toBe(3);
    expect(back.layer).toBe(game.layer);
    expect(Math.abs(metresCarved(back) - metresCarved(game))).toBeLessThanOrEqual(1);
    expect(takeProgress(back, kept).upgrades).toEqual(kept.upgrades);
    // And again, without creeping.
    let again = takeProgress(back, kept);
    for (let k = 0; k < 5; k++) {
      restoreGame(back, seas, again, null, MOST);
      again = takeProgress(back, again);
    }
    expect(Math.abs(again.distance - kept.distance)).toBeLessThanOrEqual(2);
  });
});

describe('version 0, the game before saves', () => {
  it('is what the old key held, and becomes a new game in the chosen view', () => {
    // As session 2.1 wrote it: the name of the view under `undertow.view`, and nothing else.
    const read = readOldGame('along', context);
    expect(read).toEqual({
      kind: 'ok',
      save: { view: 'along', progress: newProgress(screen.start.seed), coast: null },
    });
  });
});

describe('what has been bought', () => {
  it('comes back into the game from a save, and stays when it is saved again', () => {
    const save = ok(writeSave(state, { ...progress, upgrades: { ...progress.upgrades, 'old.thing': 2 } }, 'corner', context));
    const back = restored(save);
    expect([back.pearls, back.phases]).toEqual([12, 3]);
    expect([back.upgrades['moon.mass'], back.upgrades['crab.count']]).toEqual([4, 9]);
    back.pearls = 2;
    back.upgrades['moon.mass'] = 5;
    const again = takeProgress(back, save.progress);
    expect(again.pearls).toBe(2);
    expect(again.upgrades).toEqual({ 'moon.mass': 5, 'crab.count': 9, 'res.level': 3, 'old.thing': 2 });
    // A game without them takes them away from the state, not the other way round.
    restoreGame(back, seas, newProgress(1), null, MOST);
    expect([back.pearls, back.upgrades['moon.mass']]).toEqual([0, 0]);
  });
});
