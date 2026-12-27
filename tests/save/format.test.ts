import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { leaveBoulder } from '../../src/sim/boulders';
import { NX } from '../../src/sim/constants';
import { crc32, crcOfText, packChars, unpackChars } from '../../src/save/bytes';
import { decodeCoast, encodeCoast } from '../../src/save/coast';
import { readOldGame, readSave, VERSION, writeSave, type Save } from '../../src/save/format';
import { newProgress, restoreGame, takeProgress, type Progress } from '../../src/save/progress';
import { CARRIES, createLoosened, CRAB_ARRAYS, DIGS, PUSHES, stepCrabs } from '../../src/sim/crabs';
import { isFloor } from '../../src/sim/crab-paths';
import { hashState } from '../../src/sim/hash';
import { createState, type GameState } from '../../src/sim/state';
import { createTuning } from '../../src/sim/tuning';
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
  for (const n of bought.keepsakes) game.keepsakes[n] = 1;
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
    expect(readSave(`{"app":"undertow","version":${VERSION + 1},"other":true}`, context)).toEqual({ kind: 'newer' });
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
      save: { view: 'along', progress: newProgress(screen.start.seed), coast: null, memory: null, learned: [] },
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

describe('a save of version 2', () => {
  // Written by the game of session 3.3, played in a browser, before there were crabs. It is never to
  // be written again.
  const file = readFileSync(new URL('version-2.json', import.meta.url), 'utf8').trim();

  it('keeps all it had, and has no crabs', () => {
    const { version, coast } = JSON.parse(file);
    expect(version).toBe(2);
    const save = ok(file);
    expect(save.view).toBe('corner');
    expect(save.progress).toMatchObject({
      seed: 0, distance: 12, sand: 2112.5943290134483, gold: 85.42687649568511, played: 6000,
      upgrades: { 'moon.mass': 2, 'cliff.salt': 2, 'res.level': 1, 'sand.sieve': 1 },
    });
    expect(save.away?.best.sand).toBeCloseTo(12.777, 3);
    const back = restored(save);
    expect(back.crabs.count).toBe(0);
    // Bit for bit.
    expect(encodeCoast(back)).toEqual(coast);
    // Crabs that are bought now begin at once.
    back.upgrades['crab.count'] = 2;
    play(back, 1, 600);
    expect(back.crabs.count).toBe(2);
    expect(JSON.parse(writeSave(back, save.progress, 'corner', context)).version).toBe(VERSION);
  });
});

describe('a save of version 4', () => {
  // Written by the game of session 3.6, with 12 crabs at work, some of them loaded or swimming. It is
  // never to be written again.
  const file = readFileSync(new URL('version-4.json', import.meta.url), 'utf8').trim();
  type Old = { version: number; crabs: number[][]; crabsCheck: number; coast: unknown };
  const old = JSON.parse(file) as Old;
  const loads = old.crabs.reduce((sum, crab) => sum + crab[5]!, 0);
  const golden = old.crabs.reduce((sum, crab) => sum + crab[5]! * crab[6]!, 0);
  const sandOf = ({ world }: GameState): number => world.sand.reduce((sum, n) => sum + n, 0);

  it('keeps all it had, and its crabs begin again on the floor', () => {
    expect([old.version, old.crabs.length]).toEqual([4, 12]);
    expect(loads).toBeGreaterThan(20);
    const save = ok(file);
    expect(save.view).toBe('corner');
    expect(save.learned).toEqual(['drag', 'back', 'shop', 'rhythm', 'crabs']);
    expect(save.progress).toEqual((old as unknown as { progress: Progress }).progress);
    expect(save.progress.upgrades).toMatchObject({ 'crab.count': 12, 'crab.grip': 2, 'crab.carry': 1 });
    const back = restored(save);
    // Bit for bit.
    expect(encodeCoast(back)).toEqual(old.coast);
    expect(back.crabs.count).toBe(12);

    // They arrive with what they had on their backs, and put it down. Nothing else changes.
    const tuning = createTuning(content);
    tuning.follow(back);
    const before = sandOf(back);
    const goldBefore = back.world.sand.reduce((sum, n, i) => sum + n * back.world.gold[i]!, 0);
    stepCrabs(back, tuning.numbers, createLoosened());
    expect(sandOf(back) - before).toBeCloseTo(loads, 1);
    const gold = back.world.sand.reduce((sum, n, i) => sum + n * back.world.gold[i]!, 0);
    expect(gold - goldBefore).toBeCloseTo(golden, 1);
    for (let k = 0; k < 12; k++) {
      expect(back.crabs.load[k]).toBe(0);
      expect(isFloor(back.world, Math.floor(back.crabs.z[k]!) * NX + Math.floor(back.crabs.x[k]!))).toBe(true);
    }
    play(back, 1, 900);
    expect([...back.crabs.doing.subarray(0, 12)].some((doing) => doing === PUSHES)).toBe(true);
    const again = JSON.parse(writeSave(back, save.progress, 'corner', context));
    expect(again.version).toBe(VERSION);
    expect(again.crabs[0]).toHaveLength(CRAB_ARRAYS.length);
  });

  it('loses no more than its crabs when those are damaged', () => {
    for (const damage of [
      (save: Old) => (save.crabs[0]![5]! += 1),
      (save: Old) => {
        save.crabs[3]!.pop();
        save.crabsCheck = crcOfText(JSON.stringify(save.crabs));
      },
    ]) {
      const save = JSON.parse(file) as Old;
      damage(save);
      const read = ok(JSON.stringify(save));
      expect(read.coast!.crabs).toBeUndefined();
      const back = restored(read);
      expect(encodeCoast(back)).toEqual(old.coast);
      play(back, 1, 1);
      expect(back.crabs.count).toBe(12);
    }
  });
});

describe('the crabs in a save', () => {
  type Crabs = { crabs: number[][]; crabsCheck: number };
  /** A game in which nine crabs have been at work, and its save. */
  let busy: GameState;
  let walked: string;
  beforeAll(() => {
    busy = own(playedGame(7, 0));
    play(busy, 3, 700);
    walked = writeSave(busy, takeProgress(busy, bought), 'corner', context);
  });
  /** The save with its crabs changed, and signed again. */
  const crabby = (change: (crabs: number[][]) => unknown, sign = true): string => {
    const save = JSON.parse(walked) as Crabs;
    change(save.crabs);
    if (sign) save.crabsCheck = crcOfText(JSON.stringify(save.crabs));
    return JSON.stringify(save);
  };

  it('are where they were, with what they carried', () => {
    expect(busy.crabs.count).toBe(9);
    expect(busy.crabs.load.some((load) => load > 0)).toBe(true);
    const back = restored(ok(walked));
    expect(back.crabs).toEqual(busy.crabs);
  });

  it('go on exactly as those that were never saved, whatever they were doing', () => {
    const straight = own(playedGame(7, 0));
    const seen = new Set<number>();
    for (let stop = 0; stop < 4; stop++) {
      play(straight, 3 + stop, 350);
      for (const doing of straight.crabs.doing.subarray(0, 9)) seen.add(doing);
      const text = writeSave(straight, takeProgress(straight, bought), 'corner', context);
      const stopped = restored(ok(text));
      play(straight, 9, 250);
      play(stopped, 9, 250);
      expect(stopped.crabs).toEqual(straight.crabs);
      expect(hashState(stopped)).toBe(hashState(straight));
    }
    // Pushing and digging were both among it.
    expect(seen.has(PUSHES)).toBe(true);
    expect(seen.has(DIGS) || seen.has(CARRIES)).toBe(true);
  });

  it('begin again on the floor when they are damaged, and cost neither coast nor progress', () => {
    const texts = [
      crabby((crabs) => (crabs[0]![3]! += 1), false),
      crabby((crabs) => (crabs[0]![0] = 99)),
      crabby((crabs) => (crabs[1]![3] = -5)),
      crabby((crabs) => (crabs[2]![10] = 400)),
      crabby((crabs) => (crabs[2]![14] = crabs[2]![14]! < 0 ? 3 : -1)),
      crabby((crabs) => (crabs[3]![8] = NaN)),
      crabby((crabs) => crabs[3]!.pop()),
      crabby((crabs) => crabs.push(...crabs, ...crabs)),
      crabby((crabs) => ((crabs[4] as unknown) = 'crab')),
    ];
    expect(ok(crabby(() => 0)).coast!.crabs).toHaveLength(9);
    for (const text of texts) {
      const save = ok(text);
      expect(save.progress).toEqual(takeProgress(busy, bought));
      expect(save.coast).not.toBeNull();
      const back = restored(save);
      expect(back.crabs.count).toBe(0);
      play(back, 1, 1);
      expect(back.crabs.count).toBe(9);
    }
  });

  it('are left out when they make no sense, and leave with the coast', () => {
    const bad = playedGame(7, 60);
    bad.upgrades['crab.count'] = 3;
    play(bad, 1, 5);
    bad.crabs.x[1] = NaN;
    const save = ok(writeSave(bad, takeProgress(bad, bought), 'corner', context));
    expect(save.coast).not.toBeNull();
    expect(save.coast!.crabs).toBeUndefined();
    expect(ok(changed((s) => (s.coast = null))).coast).toBeNull();
  });
});
