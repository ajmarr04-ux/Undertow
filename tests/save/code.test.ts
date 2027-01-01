import { describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { makeCode, readCode, writeCode } from '../../src/save/code';
import { newProgress, restoreGame, takeProgress, type Progress } from '../../src/save/progress';
import { createState } from '../../src/sim/state';
import { metresCarved } from '../../src/ui/hud';
import { context, playedGame } from './games';

// The IDs of spec 7 and 7.3.
const UPGRADES = [
  'moon.mass', 'moon.reach', 'moon.grip', 'res.level', 'res.ear', 'res.echo', 'res.harmonic',
  'cliff.salt', 'cliff.weight', 'cliff.splash', 'sand.sieve', 'boulder.hold', 'boulder.smooth', 'reef.seed', 'reef.lime',
  'reef.spill', 'kelp.patch', 'kelp.glow', 'memory.unlock', 'memory.keep', 'memory.sleep',
  'second.moon', 'second.mass', 'glass.ring', 'town.salvage', 'town.raft', 'town.wall',
  'town.wheel', 'town.gate', 'flick.glide', 'dip.deep', 'dip.keep', 'ph.sand', 'ph.start',
  'ph.map', 'ph.third', 'ball.iron', 'stone.coarse', 'stone.tough', 'stone.sharp', 'stone.pitted', 'stone.sill',
];

/** More than any game can hold: everything bought to level 1000, every keepsake, huge sums. */
const most: Progress = {
  seed: 0xffffffff,
  sea: 2,
  distance: 9_999_999,
  layer: 3,
  sand: 123456789012.34567,
  gold: 98765432109.87654,
  pearls: 1234567.891011,
  phases: 123456.789,
  upgrades: Object.fromEntries(UPGRADES.map((id) => [id, 1000])),
  keepsakes: Array.from({ length: 36 }, (_, k) => k),
  played: Number.MAX_SAFE_INTEGER,
  suggested: true,
  boulders: 6,
};

const some: Progress = { ...newProgress(3), sand: 4321.5, gold: 12, upgrades: { 'res.level': 2 } };

const read = (text: string) => readCode(text, context);

describe('a save code', () => {
  it('is under 2,000 characters with everything there is in it', () => {
    const code = writeCode(most);
    console.log(`longest save code: ${code.length} characters`);
    expect(code.length).toBeLessThan(screen.saving.longestCode);
    expect(read(code)).toEqual({ kind: 'ok', progress: most });
  });

  it('restores currencies, upgrades, keepsakes, seed and distance on a coast that was not there', () => {
    const game = playedGame(3, 600, 200);
    game.sand = 4321.5;
    const progress = takeProgress(game, { ...some, keepsakes: [4], played: 999 });
    const found = read(writeCode(progress));
    expect(found).toEqual({ kind: 'ok', progress });
    const clean = createState(content, 0);
    restoreGame(clean, seas, progress, null, screen.start.maxResonance);
    expect([clean.seed, clean.sand, clean.resonance.level]).toEqual([3, 4321.5, 3]);
    expect(Math.abs(metresCarved(clean) - metresCarved(game))).toBeLessThanOrEqual(1);
  });

  it('does not mind spaces and line ends from copying', () => {
    const code = writeCode(some);
    const wrapped = ` ${code.slice(0, 20)}\n${code.slice(20, 40)} \r\n\t${code.slice(40)}\n`;
    expect(read(wrapped)).toEqual({ kind: 'ok', progress: some });
  });

  it('is refused with any one character wrong, gone, added or changed with its neighbour', () => {
    const code = writeCode(some);
    const wrong = (text: string) => {
      const found = read(text);
      // The last character of base64 can hold bits that mean nothing. Then it reads the same.
      if (found.kind === 'ok') expect(found.progress, text).toEqual(some);
      return found.kind !== 'ok';
    };
    let passed = 0;
    let tried = 0;
    for (let i = 0; i < code.length; i++) {
      const texts = [code.slice(0, i) + code.slice(i + 1), code.slice(0, i)];
      for (const c of 'abAB019-_.') {
        if (c !== code[i]) texts.push(code.slice(0, i) + c + code.slice(i + 1));
        texts.push(code.slice(0, i) + c + code.slice(i));
      }
      texts.push(code.slice(0, i) + (code[i + 1] ?? '') + code[i] + code.slice(i + 2));
      for (const text of texts) {
        if (text === code) continue;
        tried++;
        if (!wrong(text)) passed++;
      }
    }
    expect(passed / tried).toBeLessThan(0.005);
  });

  it('says that a code is from a newer game', () => {
    expect(read(writeCode(some).replace('UT1', 'UT3'))).toEqual({ kind: 'newer' });
  });

  it('has a new version only when there are boulders in it, and an old one still reads', () => {
    expect(writeCode(some)).toMatch(/^UT1-/);
    const boulders = writeCode({ ...some, boulders: 3 });
    expect(boulders).toMatch(/^UT2-/);
    expect(read(boulders)).toEqual({ kind: 'ok', progress: { ...some, boulders: 3 } });
    // One of a game that has them, as a game without them would write it, and the other way round.
    expect(read(boulders.replace('UT2', 'UT1'))).toEqual({ kind: 'wrong' });
    expect(read(writeCode(some).replace('UT1', 'UT2'))).toEqual({ kind: 'wrong' });
    expect(read(writeCode({ ...some, boulders: 7 }))).toEqual({ kind: 'wrong' });
  });

  it('is not handed out when it would not work', () => {
    expect(makeCode(some, context)).toBe(writeCode(some));
    expect(makeCode(most, context)).toBe(writeCode(most));
    const long = (k: number) => `u${k}.${'a'.repeat(20)}`;
    const bad: Progress[] = [
      { ...some, sand: NaN },
      { ...some, gold: -1 },
      { ...some, upgrades: { 'moon.mass': 1.5 } },
      { ...some, upgrades: { 'Müon.mass': 1 } },
      { ...some, upgrades: Object.fromEntries(Array.from({ length: 49 }, (_, k) => [`a.b${k}`, 1])) },
      // A save can keep this many, but the code would be too long.
      { ...some, upgrades: Object.fromEntries(Array.from({ length: 48 }, (_, k) => [long(k), 1000])) },
    ];
    for (const progress of bad) expect(makeCode(progress, context)).toBeNull();
    expect(writeCode(bad.at(-1)!).length).toBeGreaterThanOrEqual(screen.saving.longestCode);
    // Right at the limit counts as too long.
    const length = writeCode(some).length;
    const at = (longestCode: number) => ({ ...context, limits: { ...screen.saving, longestCode } });
    expect(makeCode(some, at(length))).toBeNull();
    expect(makeCode(some, at(length + 1))).not.toBeNull();
  });

  it('takes no nonsense, though its check fits', () => {
    const texts = [
      '', 'hello', 'UT1-', 'UT1-abc.00000000', 'x'.repeat(100_000),
      writeCode({ ...some, sand: -1 }),
      writeCode({ ...some, sand: NaN }),
      writeCode({ ...some, sea: 7 }),
      writeCode({ ...some, upgrades: { '__proto__x': 1 } }),
    ];
    for (const text of texts) expect(read(text), text.slice(0, 40)).toEqual({ kind: 'wrong' });
  });
});
