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

function checkRow(row: Fields, stats: Fields, report: Report): void {
  onlyFields(row, ['id', 'name', 'currency', 'max', 'cost', 'effects'], report);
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
  if (!isObject(file)) return ['it must be { stats, list }'];
  const problems: string[] = [];
  const top: Report = (field, problem) => problems.push(`field ${field}: ${problem}`);
  onlyFields(file, ['stats', 'list'], top);
  const { stats, list } = file;
  if (!isObject(stats)) top('stats', 'must name each stat and its value with nothing bought');
  else {
    for (const [stat, value] of Object.entries(stats)) {
      if (!isNumber(value)) top(`stats.${stat}`, 'must be a number');
    }
  }
  if (!Array.isArray(list) || list.length === 0) {
    top('list', 'must be a list of rows');
    return problems;
  }
  if (list.length > saving.mostUpgrades) {
    top('list', `has ${list.length} rows, and a save holds at most ${saving.mostUpgrades}`);
  }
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
