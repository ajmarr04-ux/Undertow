import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';
import { checkUpgrades } from '../../tools/content/check';

const at = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const real = readFileSync(at('src/content/upgrades.json'), 'utf8');

interface Row {
  [field: string]: unknown;
  id: string;
}
interface File {
  stats: Record<string, unknown>;
  list: Row[];
}

/** The real file after `change`. */
const changed = (change: (file: File) => void): string => {
  const file = JSON.parse(real) as File;
  change(file);
  return JSON.stringify(file);
};
const row = (file: File, id: string): Row => file.list.find((each) => each.id === id)!;
const shop = (file: File, id: string): Record<string, unknown> =>
  row(file, id).shop as Record<string, unknown>;

/** The ID and name of every row of the two upgrade tables of the spec. */
function specRows(): { id: string; name: string }[] {
  const spec = readFileSync(at('docs/spec.md'), 'utf8');
  const section = spec.slice(spec.indexOf('## 7. Economy'), spec.indexOf('## 8. Look'));
  return [...section.matchAll(/^\| `([a-z.]+)` \| ([^|]+?) \|/gm)].map(([, id, name]) => ({
    id: id!,
    name: name!,
  }));
}

describe('the upgrades file', () => {
  it('has nothing wrong in it', () => {
    expect(checkUpgrades(real)).toEqual([]);
  });

  it('holds every row of section 7, the phase upgrades too', () => {
    const rows = specRows();
    expect(rows).toHaveLength(42);
    expect((JSON.parse(real) as File).list.map(({ id, name }) => ({ id, name }))).toEqual(rows);
  });

  it.each<[string, (file: File) => void, string]>([
    ['a price below 0', (f) => (row(f, 'moon.mass').cost = { base: -1, growth: 2 }), 'row moon.mass, field cost.base'],
    ['falling prices', (f) => (row(f, 'moon.mass').cost = { base: 60, growth: 0.5 }), 'row moon.mass, field cost.growth'],
    ['a price too few', (f) => (row(f, 'res.level').cost = { levels: [1] }), 'row res.level, field cost.levels'],
    ['no level', (f) => (row(f, 'kelp.glow').max = 0), 'row kelp.glow, field max'],
    ['a level a save cannot hold', (f) => (row(f, 'res.level').max = 7), 'row res.level, field max'],
    ['an unknown currency', (f) => (row(f, 'reef.seed').currency = 'shells'), 'row reef.seed, field currency'],
    ['an unknown stat', (f) => (row(f, 'dip.deep').effects = [{ stat: 'dip.pus', add: 1 }]), 'row dip.deep, field effects[0].stat'],
    ['two kinds in one effect', (f) => (row(f, 'dip.deep').effects = [{ stat: 'dip.push', add: 1, multiply: 2 }]), 'row dip.deep, field effects[0]'],
    ['no effect', (f) => (row(f, 'ph.map').effects = []), 'row ph.map, field effects'],
    ['a misspelt field', (f) => (row(f, 'ph.map').nmae = 'Chart'), 'row ph.map, field nmae'],
    ['an ID used twice', (f) => f.list.push({ ...row(f, 'ph.map') }), 'row ph.map, field id'],
    ['no name', (f) => delete row(f, 'town.raft').name, 'row town.raft, field name'],
    ['a stat that is text', (f) => (f.stats['moon.pull'] = '1'), 'field stats.moon.pull'],
    ['a system that is not there', (f) => (shop(f, 'moon.mass').system = 'sun'), 'row moon.mass, field shop.system'],
    ['a row that touches nothing', (f) => (shop(f, 'moon.mass').touches = []), 'row moon.mass, field shop.touches'],
    ['a line too long', (f) => (shop(f, 'moon.mass').line = 'a b c d e f g h i j k l m'), 'row moon.mass, field shop.line'],
    ['no place for the number', (f) => (shop(f, 'moon.mass').value = 'more'), 'row moon.mass, field shop.value'],
    ['no rule to open by', (f) => delete shop(f, 'moon.mass').opens, 'row moon.mass, field shop.opens'],
    ['a rule on an unknown currency', (f) => (shop(f, 'moon.mass').opens = { earned: { shells: 1 } }), 'row moon.mass, field shop.opens.earned.shells'],
    ['a rule on a level too high', (f) => (shop(f, 'res.ear').opens = { levels: { 'res.level': 9 } }), 'row res.ear, field shop.opens.levels.res.level'],
    ['a rule on boulders that is not one', (f) => (shop(f, 'boulder.hold').opens = { boulder: 1 }), 'row boulder.hold, field shop.opens.boulder'],
    ['a rule on a sea that is not one', (f) => (shop(f, 'kelp.patch').opens = { sea: 0 }), 'row kelp.patch, field shop.opens.sea'],
    ['two effects in a row with one value', (f) => (row(f, 'moon.mass').effects = [{ stat: 'moon.pull', add: 1 }, { stat: 'moon.pull', add: 1 }]), 'row moon.mass, field effects'],
  ])('is refused with %s, and says where', (_, change, where) => {
    expect(checkUpgrades(changed(change))).toEqual([expect.stringContaining(`${where}:`)]);
  });

  it('is refused when it is not JSON', () => {
    expect(checkUpgrades(real.slice(0, -3))).toEqual([expect.stringContaining('not JSON')]);
  });

  /** Builds a page of nothing with the game's own settings and `text` as its upgrades file. */
  const buildWith = async (text: string): Promise<void> => {
    const root = mkdtempSync(join(tmpdir(), 'undertow-'));
    try {
      mkdirSync(join(root, 'src/content'), { recursive: true });
      writeFileSync(join(root, 'src/content/upgrades.json'), text);
      writeFileSync(join(root, 'index.html'), '<!doctype html>');
      await build({ root, configFile: at('vite.config.ts'), logLevel: 'silent', build: { write: false } });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it('fails the build when it is wrong, naming file, row and field', async () => {
    await buildWith(real);
    const bad = changed((f) => (row(f, 'moon.mass').max = 'lots'));
    await expect(buildWith(bad)).rejects.toThrow(
      /src\/content\/upgrades\.json is wrong:\s+row moon\.mass, field max: /,
    );
  }, 60_000);
});
