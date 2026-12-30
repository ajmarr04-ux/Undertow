import { writeFileSync } from 'node:fs';
import { availableParallelism, cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { inThreads } from '../../tests/sim/threads';
import type { GameResult, Shortcut } from './game';
import { content } from '../../src/content';
import {
  gapsOf, isInTime, isJudged, JUDGED_UNTIL, middleOf, MILESTONES, timeOf, type Milestone,
} from './milestones';
import { PLAYERS } from './players';
import type { Job } from './worker';

// The balance bot: `npm run bot`. Three players play the first hour of a new game, and the casual one,
// for whom spec 7.1 is tuned, plays the first half hour on several coasts to be held against it. Writes
// report.csv, and exits with 1 when a milestone is off.
//
//   npm run bot -- --hour          only the hour of the three players
//   npm run bot -- --judge         only the half hour on several coasts
//   npm run bot -- --exact         no shortcut in the hour. It then takes 10 to 15 minutes
//   npm run bot -- --coasts=8,9    judge on these coasts
//   npm run bot -- --errors        play each coast with the shortcut too, to see how far off it is
//   npm run bot -- --sea           only the whole first sea with its wall, every step of it: the casual player on
//                                  4 coasts and the skilled one on 1. It takes about 25 minutes on 4 cores
//   npm run bot -- --sea --minutes=60   the same, but no longer than that

/** A new game always has this coast. */
const COAST = 0;
const JUDGED = 'casual';
/** The games of the whole first sea. */
const SEA: readonly (readonly [player: string, coast: number])[] = [
  [JUDGED, 0], [JUDGED, 1], [JUDGED, 2], [JUDGED, 3], ['skilled', COAST],
];
const HOUR = 60 * 60;
/** Late enough for any milestone that is judged to be too late. */
const JUDGED_SECONDS = JUDGED_UNTIL + 2 * 60;
/** The first three milestones come before it. After about 20 minutes 1 visit of 9 is played. */
const SHORTCUT: Shortcut = { exact: 4 * 60, share: 0.5, most: 8 };
/** Between two purchases should pass 30 s to 4 min. */
const GAP = { least: 30, most: 4 * 60 };

const { values: options } = parseArgs({
  options: {
    hour: { type: 'boolean', default: false },
    judge: { type: 'boolean', default: false },
    exact: { type: 'boolean', default: false },
    errors: { type: 'boolean', default: false },
    sea: { type: 'boolean', default: false },
    minutes: { type: 'string', default: '190' },
    coasts: { type: 'string', default: '0,1,2,3,4,5,6,7' },
  },
});
const coasts = options.coasts.split(',').map(Number);
if (!coasts.every((coast) => Number.isSafeInteger(coast) && coast >= 0)) {
  throw new Error(`--coasts=${options.coasts} is not a list of coasts, such as 0,1,2`);
}
if (!(Number(options.minutes) > 0)) throw new Error(`--minutes=${options.minutes} is not a time`);

const isEstimate = ({ exact }: GameResult, at: number): boolean => at > exact;
const written = (seconds: number): string =>
  seconds < 100 ? `${seconds.toFixed(0)} s` : `${(seconds / 60).toFixed(1)} min`;
const targetOf = ({ target: [from, to] }: Milestone): string =>
  from === to ? written(from) : `${from} to ${written(to)}`;
const timeIn = (game: GameResult, milestone: Milestone): string => {
  if (milestone.moment === null) return 'not in the game yet';
  const at = timeOf(game, milestone);
  if (at === Infinity) return `not in ${Math.round(game.seconds / 60)} min`;
  return `${isEstimate(game, at) ? '~' : ''}${written(at)}`;
};

function table(rows: readonly (readonly string[])[]): void {
  const widths = rows[0]!.map((_, k) => Math.max(...rows.map((row) => (row[k] ?? '').length)));
  for (const row of rows) {
    console.log(`  ${row.map((cell, k) => (k ? cell.padStart(widths[k]!) : cell.padEnd(widths[k]!))).join('  ')}`);
  }
}

/** Says how often the player bought, and names every wait of over 4 minutes. */
function showPurchases(game: GameResult): void {
  const { purchases, seconds, player, coast } = game;
  const mark = (at: number): string => `${isEstimate(game, at) ? '~' : ''}${written(at)}`;
  const gaps = gapsOf(purchases, seconds);
  const between = gaps.slice(1, -1).map(({ from, to }) => to - from);
  const quick = between.filter((gap) => gap < GAP.least).length;
  const middle = between.length > 0 ? `, ${written(middleOf(between))} apart in the middle` : '';
  console.log(
    `  ${player}, coast ${coast}: ${purchases.length} purchases${middle}, ${quick} within ${GAP.least} s of the last`,
  );
  for (const [k, { from, to }] of gaps.entries()) {
    if (to - from <= GAP.most) continue;
    const before = k === 0 ? 'the start' : `${purchases[k - 1]!.id} ${purchases[k - 1]!.level}`;
    const after = k === purchases.length ? 'nothing more until the end' : `${purchases[k]!.id} ${purchases[k]!.level}`;
    console.log(`    gap of ${written(to - from)}: ${mark(from)} to ${mark(to)}, from ${before} to ${after}`);
  }
}

/** What was earned in all, and how far the coast was carved, now and then. */
function showProgress(games: readonly GameResult[], at: readonly number[]): void {
  table([
    ['earned in all, and carved', ...at.map((minute) => `${minute} min`)],
    ...games.map(({ player, coast, marks }) => [
      `${player}, coast ${coast}`,
      ...at.map((minute) => {
        const mark = marks[minute - 1];
        if (!mark) return '-';
        const { sand, gold, rows } = mark;
        return `${sand.toFixed(0)} sand, ${gold.toFixed(0)} gold, ${(rows / 2).toFixed(0)} m`;
      }),
    ]),
  ]);
}

async function play(jobs: readonly Job[]): Promise<GameResult[]> {
  const start = performance.now();
  const games = await inThreads<GameResult>(new URL('./worker.ts', import.meta.url).href, jobs);
  const seconds = (performance.now() - start) / 1000;
  const played = games.reduce((sum, { steps }) => sum + steps, 0);
  console.log(
    `  took ${seconds.toFixed(0)} s for ${played} steps in ${Math.min(jobs.length, availableParallelism())} ` +
      `threads, on ${availableParallelism()} cores (${cpus()[0]?.model ?? 'unknown processor'})\n`,
  );
  return games;
}

/** Plays the hour of all three. */
async function playHour(): Promise<GameResult[]> {
  const shortcut = options.exact ? undefined : SHORTCUT;
  console.log(
    `The first hour of a new game, coast ${COAST}, ` +
      (shortcut
        ? `every step played up to ${shortcut.exact / 60} min, and then at least 1 visit of ${shortcut.most + 1}: ~ marks an estimate`
        : 'every step played'),
  );
  if (shortcut) {
    console.log(
      '  An estimate is no measurement. It has been off by two thirds, and by more for the idle player, for whom\n' +
        '  it can name a milestone that he does not reach. Nothing is judged by one. --exact plays every step.',
    );
  }
  const games = await play(PLAYERS.map(({ name }) => ({ player: name, coast: COAST, seconds: HOUR, shortcut })));
  table([
    ['', 'spec 7.1', ...games.map(({ player }) => player)],
    ...MILESTONES.map((each) => [each.name, targetOf(each), ...games.map((game) => timeIn(game, each))]),
  ]);
  console.log(`\n  waits of over ${GAP.most / 60} minutes for the next purchase are listed`);
  games.forEach(showPurchases);
  console.log();
  showProgress(games, [10, 30, 60]);
  return games;
}

/** Plays the casual player's first half hour on each coast, and says whether the times fit. */
async function judge(): Promise<{ games: GameResult[]; passed: boolean }> {
  console.log(`\nThe ${JUDGED} player held against spec 7.1, ${JUDGED_SECONDS / 60} min, every step played`);
  const jobs = coasts.map((coast): Job => ({ player: JUDGED, coast, seconds: JUDGED_SECONDS }));
  const games = await play(jobs);
  const rows = [['', 'spec 7.1', ...coasts.map((coast) => `coast ${coast}`), 'middle', 'in time', 'within 25%']];
  let passed = true;
  for (const milestone of MILESTONES.filter(({ target }) => target[1] <= JUDGED_UNTIL)) {
    const { name } = milestone;
    if (!isJudged(milestone)) {
      rows.push([name, targetOf(milestone), ...coasts.map(() => '-'), '-', '-', 'not judged: not in the game yet']);
      continue;
    }
    const times = games.map((game) => timeOf(game, milestone));
    const middle = middleOf(times);
    const fits = isInTime(milestone, middle);
    passed &&= fits;
    rows.push([
      name, targetOf(milestone), ...games.map((game) => timeIn(game, milestone)),
      middle === Infinity ? 'never' : written(middle),
      `${times.filter((at) => isInTime(milestone, at)).length} of ${times.length}`, fits ? 'yes' : 'NO',
    ]);
  }
  table(rows);
  console.log(`\n  waits of over ${GAP.most / 60} minutes for the next purchase are listed`);
  games.forEach(showPurchases);
  console.log();
  showProgress(games, [5, 10, 20, 30]);
  return { games, passed };
}

/** Who bought each upgrade that is in the shop, and when for the first time. */
function showUpgrades(games: readonly GameResult[]): void {
  const inShop = content.upgrades.list.filter(({ shop }) => shop);
  table([
    ['levels bought, and the first', ...games.map(({ player, coast }) => `${player}, coast ${coast}`)],
    ...inShop.map(({ id }) => [
      id,
      ...games.map(({ purchases }) => {
        const mine = purchases.filter((purchase) => purchase.id === id);
        return mine.length > 0 ? `${mine.length}, ${written(mine[0]!.at)}` : '-';
      }),
    ]),
  ]);
  const never = inShop.filter(({ id }) => games.every(({ purchases }) => purchases.every((each) => each.id !== id)));
  console.log(`\n  bought by nobody: ${never.map(({ id }) => id).join(', ') || 'none'}`);
}

/** Plays the whole first sea, and says whether the casual player's times fit. */
async function playSea(): Promise<{ games: GameResult[]; passed: boolean }> {
  const seconds = Number(options.minutes) * 60;
  console.log(`The first sea of a new game, up to its wall or ${options.minutes} min, every step played`);
  const games = await play(SEA.map(([player, coast]): Job => ({ player, coast, seconds })));
  const judged = games.filter(({ player }) => player === JUDGED);
  let passed = true;
  table([
    ['', 'spec 7.1', ...games.map(({ player, coast }) => `${player}, coast ${coast}`), 'casual, middle', 'within 25%'],
    ...MILESTONES.map((milestone) => {
      const middle = middleOf(judged.map((game) => timeOf(game, milestone)));
      const fits = isInTime(milestone, middle);
      passed &&= fits;
      return [
        milestone.name, targetOf(milestone), ...games.map((game) => timeIn(game, milestone)),
        middle === Infinity ? 'never' : written(middle), fits ? 'yes' : 'NO',
      ];
    }),
  ]);
  console.log(`\n  waits of over ${GAP.most / 60} minutes for the next purchase are listed`);
  games.forEach(showPurchases);
  console.log();
  showUpgrades(games);
  console.log();
  showProgress(games, [10, 25, 40, 70, 105, 140]);
  return { games, passed };
}

/** Says how far estimated times are from those of the same games played in full. */
function showErrors(estimates: readonly GameResult[], games: readonly GameResult[]): void {
  console.log('\nHow far off the shortcut is, against the same game played in full');
  const rows = [['', ...estimates.map(({ coast }) => `coast ${coast}`)]];
  for (const milestone of MILESTONES.filter(isJudged)) {
    rows.push([
      milestone.name,
      ...estimates.map((estimate) => {
        const real = timeOf(games.find(({ coast }) => coast === estimate.coast)!, milestone);
        const at = timeOf(estimate, milestone);
        if (real === Infinity || at === Infinity) return 'not reached';
        const share = (at / real - 1) * 100;
        return isEstimate(estimate, at) ? `${share < 0 ? '' : '+'}${share.toFixed(0)}%` : 'played';
      }),
    ]);
  }
  table(rows);
}

function writeReport(games: readonly GameResult[]): void {
  const lines = ['player,coast,method,milestone,target_from_seconds,target_to_seconds,seconds,verdict'];
  for (const game of games) {
    for (const milestone of MILESTONES) {
      const at = timeOf(game, milestone);
      const verdict =
        milestone.moment === null ? 'not in the game yet'
        : at === Infinity ? `not in ${Math.round(game.seconds)} s`
        : game.player !== JUDGED || !isJudged(milestone) ? 'not judged'
        : isInTime(milestone, at) ? 'within 25%' : 'off';
      const method = at === Infinity ? '' : isEstimate(game, at) ? 'estimated' : 'played';
      const time = at === Infinity ? '' : at.toFixed(1);
      lines.push([game.player, game.coast, method, milestone.name, ...milestone.target, time, verdict].join());
    }
  }
  const report = fileURLToPath(new URL('./report.csv', import.meta.url));
  writeFileSync(report, `${lines.join('\n')}\n`);
  console.log(`\nwrote ${report}`);
}

const hour = options.judge || options.sea ? [] : await playHour();
const { games: judged, passed } =
  options.sea ? await playSea() : options.hour ? { games: [], passed: true } : await judge();
const again = options.exact ? [] : hour.filter(
  ({ player, coast }) => player === JUDGED && judged.some((game) => game.coast === coast),
);
if (options.errors && !options.hour && !options.sea) {
  console.log('\nThe same games with the shortcut');
  const jobs = coasts.map(
    (coast): Job => ({ player: JUDGED, coast, seconds: JUDGED_SECONDS, shortcut: SHORTCUT }),
  );
  showErrors(await play(jobs), judged);
} else if (again.length > 0) showErrors(again, judged);
writeReport([...hour, ...judged]);
if (!passed) {
  console.error('a milestone is off');
  process.exitCode = 1;
}
