import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { keepsakes } from '../../src/content';
import hamlets from '../../src/content/hamlets.json';
import text from '../../src/content/text.json';
import upgrades from '../../src/content/upgrades.json';

const all = keepsakes.sets.flat();

/** Every string anywhere in `value`. */
const strings = (value: unknown): string[] =>
  typeof value === 'string' ? [value] : Object.values((value ?? {}) as object).flatMap(strings);

/** All that the player can read. */
const PLAYER_TEXT: readonly string[] = [
  ...strings(text),
  ...upgrades.systems.map(({ name }) => name),
  ...upgrades.list.flatMap(({ name, shop }) => [name, ...(shop ? [shop.line, shop.label, shop.value] : [])]),
  ...strings(hamlets.names),
  ...all.flatMap(({ name, line }) => [name, line]),
  readFileSync('index.html', 'utf8').match(/<title>(.*)<\/title>/)![1]!,
];

/** Words that would tell what the chain is, what the moon wants, or how it ends, wherever they stood. */
const TELLING: readonly RegExp[] = [
  /\bwhy\b/i, /\bwho(m|se)?\b/i, /\bshe\b/i, /\bher(s|self)?\b/i, /\bheld\b/i, /\bfree(s|d|ing|dom)?\b/i,
  /\blift(s|ed|ing)?\b/i, /\b(rise[sn]?|rose|rising|ascend\w*)\b/i, /\bescape\w*/i, /\bprison\w*|\bcaptive\w*|\btrap(s|ped)?\b/i,
  /\b(bound|binds?|shackle\w*|tether\w*|moor(ed|ing))\b/i, /\bsky\b/i, /\bsea[ -]?(bed|floor)\b.*\bchain/i,
  /\bchain(s|ed)?\b.*\b(moon|city|tide)/i, /\bmoon\b.*\b(wants?|needs?|longs?|waits?|misses|free|home|away|chain)/i,
  /\b(last|final) link\b/i, /\bthe end\b/i, /\bset (it|the moon) \w+/i,
];
/** In the lines of the keepsakes, where the pictures may show them, these are not even named. */
const UNSAID = /\b(moons?|chain(s|ed)?|links?|tides?|hold(s|ing)?|wants?|wanted|up there)\b/i;

const telling = (line: string): boolean => TELLING.some((word) => word.test(line));

describe('the words of the game', () => {
  it('are read by the check, which would find what it looks for', () => {
    expect(PLAYER_TEXT.length).toBeGreaterThan(200);
    for (const line of [
      'Why does it hang there?', 'Who made it.', 'Lift her.', 'She was held.', 'Set it free.', 'The moon wants to go.',
      'A chain to the moon.', 'Watch it rise.',
    ]) expect(telling(line), line).toBe(true);
    expect(UNSAID.test('It holds the moon.')).toBe(true);
    expect(telling('Hold still on a boulder, then carry it over the bed.')).toBe(false);
  });

  it('never say what the chain is, what the moon wants, or how it ends', () => {
    expect(PLAYER_TEXT.filter(telling)).toEqual([]);
    expect(all.filter(({ line }) => UNSAID.test(line)).map(({ line }) => line)).toEqual([]);
  });
});

describe('the keepsakes', () => {
  it('are 36, in three sets of 12, each with a name of its own and one line of at most 12 words', () => {
    expect(keepsakes.sets.map((set) => set.length)).toEqual([12, 12, 12]);
    expect(new Set(all.map(({ name }) => name)).size).toBe(36);
    expect(new Set(all.map(({ line }) => line)).size).toBe(36);
    for (const { name, line } of all) {
      expect(name.trim().length).toBeGreaterThan(0);
      expect(line).not.toMatch(/\n/);
      expect(line.split(/\s+/).length, line).toBeLessThanOrEqual(12);
    }
    for (const words of [text.shelf.count, text.shelf.full, text.shop.shelfFull, text.shelf.open]) {
      expect(words.split(/\s+/).length).toBeLessThanOrEqual(12);
    }
  });

  it('are tiny things of boxes, on a grid of at most 12, in paints there are, none inside another', () => {
    for (const { name, boxes } of all) {
      const taken = new Set<string>();
      for (const [x, y, z, wide, high, deep, paint] of boxes) {
        expect([x, y, z, wide, high, deep].every(Number.isInteger), name).toBe(true);
        expect(Math.min(x, y, z), name).toBeGreaterThanOrEqual(0);
        expect(Math.min(wide, high, deep), name).toBeGreaterThan(0);
        expect(Math.max(x + wide, y + high), name).toBeLessThanOrEqual(12);
        expect(z + deep, name).toBeLessThanOrEqual(4);
        expect(keepsakes.paints[paint], `${name}: ${paint}`).toHaveLength(3);
        for (let i = x; i < x + wide; i++) {
          for (let j = y; j < y + high; j++) {
            for (let k = z; k < z + deep; k++) {
              expect(taken.has(`${i},${j},${k}`), name).toBe(false);
              taken.add(`${i},${j},${k}`);
            }
          }
        }
      }
    }
    expect(new Set(all.map(({ boxes }) => JSON.stringify(boxes))).size).toBe(36);
  });
});
