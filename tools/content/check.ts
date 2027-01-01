import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import saving from '../../src/content/save.json' with { type: 'json' };
import start from '../../src/content/start.json' with { type: 'json' };
import { CURRENCIES, RESONANCE } from '../../src/sim/upgrades.ts';

// Checks src/content/upgrades.json, so that a mistake in it stops the build rather than the game.

const FILE = 'src/content/upgrades.json';
/** A save holds no higher level. */
const MOST_LEVELS = 1000;
const ID = /^[a-z][a-z0-9]*(\.[a-z0-9]+)+$/;

type Fields = Record<string, unknown>;
type Report = (field: string, problem: string) => void;

const isObject = (v: unknown): v is Fields =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPrice = (v: unknown): boolean => isNumber(v) && v > 0;

/** Reports fields that are not known, so that a misspelt one is not passed over. */
function onlyFields(row: Fields, known: readonly string[], report: Report, within = ''): void {
  for (const key of Object.keys(row)) {
    if (!known.includes(key)) report(within + key, 'is not a known field');
  }
}

/** `max` is left out when the row's is wrong. */
function checkCost(cost: unknown, max: number | undefined, report: Report): void {
  if (!isObject(cost)) return report('cost', 'must be { base, growth } or { levels }');
  if ('levels' in cost) {
    onlyFields(cost, ['levels'], report, 'cost.');
    const { levels } = cost;
    if (!Array.isArray(levels) || !levels.every(isPrice)) {
      report('cost.levels', 'must be a list of numbers above 0');
    } else if (max !== undefined && levels.length !== max) {
      report('cost.levels', `must have one price for each of the ${max} levels, not ${levels.length}`);
    }
    return;
  }
  onlyFields(cost, ['base', 'growth'], report, 'cost.');
  const { base, growth } = cost;
  if (!isPrice(base)) report('cost.base', 'must be a number above 0');
  if (!isNumber(growth) || growth < 1) report('cost.growth', 'must be a number of at least 1');
  else if (isNumber(base) && !Number.isFinite(base * growth ** ((max ?? 1) - 1))) {
    report('cost.growth', 'makes the last level too dear to be a number');
  }
}

function checkEffects(effects: unknown, stats: Fields, report: Report): void {
  if (!Array.isArray(effects) || effects.length === 0) {
    return report('effects', 'must be a list with at least one effect');
  }
  effects.forEach((effect: unknown, k) => {
    const at = `effects[${k}]`;
    if (!isObject(effect)) return report(at, 'must be { stat, add } or { stat, multiply }');
    onlyFields(effect, ['stat', 'add', 'multiply'], report, `${at}.`);
    const { stat, add, multiply } = effect;
    if (typeof stat !== 'string' || !Object.hasOwn(stats, stat)) {
      report(`${at}.stat`, `${JSON.stringify(stat) ?? 'nothing'} is not one of the stats`);
    }
    if ('add' in effect === 'multiply' in effect) report(at, 'must have one of add and multiply');
    else if ('add' in effect && !isNumber(add)) report(`${at}.add`, 'must be a number');
    else if ('multiply' in effect && !isPrice(multiply)) {
      report(`${at}.multiply`, 'must be a number above 0');
    }
  });
}

/** Spec 10 allows no more words in a line. */
const MOST_WORDS = 12;

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** Checks the systems and returns their IDs. */
function checkSystems(systems: unknown, report: Report): Set<unknown> {
  const ids = new Set<unknown>();
  if (!Array.isArray(systems) || systems.length === 0) {
    report('systems', 'must be a list of { id, name, icon }');
    return ids;
  }
  systems.forEach((system: unknown, k) => {
    const at = `systems[${k}]`;
    if (!isObject(system)) return report(at, 'must be { id, name, icon }');
    onlyFields(system, ['id', 'name', 'icon'], report, `${at}.`);
    const { id, name, icon } = system;
    if (!isText(id) || ids.has(id)) report(`${at}.id`, 'must be some text that no other has');
    if (!isText(name)) report(`${at}.name`, 'must be some text');
    if (!isText(icon)) report(`${at}.icon`, 'must be a path');
    ids.add(id);
  });
  return ids;
}

/** `rows` holds the most levels of every row, by ID. */
function checkShop(
  shop: unknown,
  systems: Set<unknown>,
  rows: ReadonlyMap<unknown, unknown>,
  report: Report,
): void {
  if (!isObject(shop)) return report('shop', 'must be an object');
  const fields = ['system', 'touches', 'line', 'label', 'value', 'scale', 'base', 'opens'];
  onlyFields(shop, fields, report, 'shop.');
  const { system, touches, line, label, value, scale, base, opens } = shop;
  if (!systems.has(system)) report('shop.system', 'is not one of the systems');
  if (!Array.isArray(touches) || touches.length === 0 || !touches.every((t) => systems.has(t))) {
    report('shop.touches', 'must be a list of systems');
  }
  if (!isText(line) || line.trim().split(/\s+/).length > MOST_WORDS) {
    report('shop.line', `must be some text of at most ${MOST_WORDS} words`);
  }
  if (!isText(label)) report('shop.label', 'must be some text');
  if (!isText(value) || !value.includes('{}')) report('shop.value', 'must have {} in it');
  if (scale !== undefined && !isPrice(scale)) report('shop.scale', 'must be a number above 0');
  if (base !== undefined && !isNumber(base)) report('shop.base', 'must be a number');
  if (!isObject(opens)) return report('shop.opens', 'must be { earned, levels, boulder, sea }');
  onlyFields(opens, ['earned', 'levels', 'boulder', 'sea'], report, 'shop.opens.');
  const { earned = {}, levels = {}, boulder, sea } = opens;
  if (boulder !== undefined && boulder !== true) report('shop.opens.boulder', 'must be true or left out');
  if (sea !== undefined && !(Number.isInteger(sea) && (sea as number) >= 1)) {
    report('shop.opens.sea', 'must be the number of a sea after the first, which is 0');
  }
  if (!isObject(earned)) report('shop.opens.earned', 'must name currencies');
  else {
    for (const [currency, least] of Object.entries(earned)) {
      if (!(CURRENCIES as readonly string[]).includes(currency) || !isPrice(least)) {
        report(`shop.opens.earned.${currency}`, 'must be a currency and a number above 0');
      }
    }
  }
  if (!isObject(levels)) report('shop.opens.levels', 'must name rows');
  else {
    for (const [other, least] of Object.entries(levels)) {
      const max = rows.get(other);
      if (!Number.isInteger(least) || (least as number) < 1 || !((least as number) <= (max as number))) {
        report(`shop.opens.levels.${other}`, 'must be a row and a level it has');
      }
    }
  }
}

function checkRow(row: Fields, stats: Fields, report: Report): void {
  onlyFields(row, ['id', 'name', 'currency', 'max', 'cost', 'effects', 'shop'], report);
  const { id, name, currency, max, cost, effects } = row;
  const long = saving.longestUpgradeId;
  if (typeof id !== 'string' || !ID.test(id) || id.length > long) {
    report('id', `must be like "moon.mass", in small letters, and at most ${long} long`);
  }
  if (typeof name !== 'string' || name.trim() === '') report('name', 'must be some text');
  if (!(CURRENCIES as readonly unknown[]).includes(currency)) {
    report('currency', `must be one of ${CURRENCIES.join(', ')}`);
  }
  // A higher level of resonance would be lost when a save is loaded.
  const most = id === RESONANCE ? start.maxResonance : MOST_LEVELS;
  const sound = Number.isInteger(max) && (max as number) >= 1 && (max as number) <= most;
  if (!sound) report('max', `must be a whole number from 1 to ${most}`);
  checkCost(cost, sound ? (max as number) : undefined, report);
  checkEffects(effects, stats, report);
}

/** Everything wrong with the text of an upgrades file, one line each. */
export function checkUpgrades(text: string): string[] {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch (error) {
    return [`it is not JSON: ${(error as Error).message}`];
  }
  if (!isObject(file)) return ['it must be { stats, systems, list }'];
  const problems: string[] = [];
  const top: Report = (field, problem) => problems.push(`field ${field}: ${problem}`);
  onlyFields(file, ['stats', 'systems', 'list'], top);
  const { stats, systems, list } = file;
  if (!isObject(stats)) top('stats', 'must name each stat and its value with nothing bought');
  else {
    for (const [stat, value] of Object.entries(stats)) {
      if (!isNumber(value)) top(`stats.${stat}`, 'must be a number');
    }
  }
  const known = checkSystems(systems, top);
  if (!Array.isArray(list) || list.length === 0) {
    top('list', 'must be a list of rows');
    return problems;
  }
  if (list.length > saving.mostUpgrades) {
    top('list', `has ${list.length} rows, and a save holds at most ${saving.mostUpgrades}`);
  }
  const most = new Map<unknown, unknown>(list.filter(isObject).map(({ id, max }) => [id, max]));
  const seen = new Set<unknown>();
  list.forEach((row: unknown, k) => {
    if (!isObject(row)) return problems.push(`row ${k + 1}: must be an object`);
    const { id } = row;
    const where = typeof id === 'string' && id !== '' ? `row ${id}` : `row ${k + 1}`;
    const report: Report = (field, problem) =>
      problems.push(`${where}, field ${field}: ${problem}`);
    if (seen.has(id)) report('id', 'is used by an earlier row');
    seen.add(id);
    checkRow(row, isObject(stats) ? stats : {}, report);
    if ('shop' in row) {
      checkShop(row.shop, known, most, report);
      if (Array.isArray(row.effects) && row.effects.length > 1) {
        report('effects', 'can be only one for a row in the shop, which shows one value');
      }
    }
  });
  return problems;
}

/** Fails the build when the upgrades file has something wrong in it. */
export function checkContent(): Plugin {
  let root = '';
  return {
    name: 'undertow:check-content',
    apply: 'build',
    configResolved: (config) => {
      root = config.root;
    },
    buildStart() {
      const problems = checkUpgrades(readFileSync(resolve(root, FILE), 'utf8'));
      if (problems.length > 0) this.error(`${FILE} is wrong:\n  ${problems.join('\n  ')}`);
    },
  };
}
