import { parseArgs } from 'node:util';
import { inThreads } from '../../tests/sim/threads';
import { DENSE, type Beach, type Cove, type Dig, type LaidBeach, type Play, type Rock } from './emergence-games';
import type { Job, Result } from './emergence-worker';

// The report on what arises by itself in a game with stones: `npm run emergence`. It measures each target of spec 6.9 in
// ordinary play by the players of the balance bot, and prints it beside the target. It is no part of `npm run check`.
//
//   npm run emergence                    4 coasts, 3 minutes a game. It takes about 8 minutes on 4 cores
//   npm run emergence -- --minutes=5
//   npm run emergence -- --coasts=5,6
//   npm run emergence -- --all           also names each game, beach and cove

const { values: options } = parseArgs({
  options: {
    minutes: { type: 'string', default: '3' },
    coasts: { type: 'string', default: '1,2,3,4' },
    all: { type: 'boolean', default: false },
  },
});
const coasts = options.coasts.split(',').map(Number);
const seconds = Number(options.minutes) * 60;
if (!coasts.every((coast) => Number.isSafeInteger(coast) && coast >= 0) || !(seconds >= 60)) {
  throw new Error('that is no list of coasts, such as 1,2, or not a number of minutes');
}
const BALL_SECONDS = 120;
const ROCKS: readonly Rock[] = ['flint', 'clay'];

const jobs: Job[] = coasts.flatMap((coast): Job[] => [
  ...ROCKS.flatMap((rock): Job[] => [
    { kind: 'play', rock, player: 'skilled', coast, seconds, probes: ['beaches', 'coves', 'trails'] },
    { kind: 'play', rock, player: 'casual', coast, seconds, probes: ['beaches', 'coves', 'trails'] },
    { kind: 'play', rock, player: 'idle', coast, seconds },
    { kind: 'play', rock, player: 'idle', coast, seconds, waits: true },
    ...[0, 50].map((stones): Job => ({ kind: 'hollow', rock, coast, stones })),
    ...[true, false].map((placed): Job => ({ kind: 'ball', rock, coast, placed, seconds: BALL_SECONDS })),
  ]),
  ...[0, 0.25, 0.75].flatMap((cover) => [10, 17].map((far): Job => ({ kind: 'beach', coast, cover, far }))),
  ...[true, false].map((drawn): Job => ({ kind: 'crowd', coast, drawn })),
]);

const began = Date.now();
const results = await inThreads<Result>('../../tools/bot/emergence-worker.ts', jobs);
const of = <T extends Result>(wanted: (job: Job) => boolean): T[] => results.filter((_, k) => wanted(jobs[k]!)) as T[];
const mean = (list: readonly number[]): number => list.reduce((sum, one) => sum + one, 0) / list.length;
const share = (value: number): string => `${(value * 100).toFixed(0)}%`;
const lines: [string, string, string, string][] = [['What', 'Target', 'Measured', '']];
const tell = (what: string, target: string, measured: string, met: boolean): void => {
  lines.push([what, target, measured, met ? 'met' : 'MISSED']);
};

const plays = of<Play>((job) => job.kind === 'play');
const ordinary = plays.filter(({ job }) => job.player !== 'idle');

// Beaches.
const laid = (cover: number, far: number): number =>
  mean(of<LaidBeach>((job) => job.kind === 'beach' && job.cover === cover && job.far === far).map(({ lost }) => lost));
const cut = 1 - laid(0.75, 10) / laid(0, 10);
tell('A dense beach shelters the cliff in a moderate sea', 'loss cut by 20%', `cut by ${share(cut)}`, cut >= 0.2);
const more = laid(0.25, 17) / laid(0, 17);
tell('A few loose stones are tools on the beat', 'more loss than bare', `×${more.toFixed(1)}`, more > 1);
const left = (far: number): number =>
  mean(of<LaidBeach>((job) => job.kind === 'beach' && job.cover === 0.75 && job.far === far).map((one) => one.left)) / 0.75;
tell('16 s on the beat strip it, and a moderate sea does not', 'to half', `leave ${share(left(17))} and ${share(left(10))}`, left(17) <= 0.5 && left(10) > 0.5);
/** One that is dense for less than so many seconds is a heap that a fall has left. */
const STANDS = 5;
const isStripped = ({ stripped, crests }: Beach): boolean => stripped <= 60 && crests >= 4;
for (const rock of ROCKS) {
  const beaches = coasts.map((coast) => ordinary.filter(({ job }) => job.rock === rock && job.coast === coast).flatMap((game) => game.beaches.filter(({ lasted }) => lasted >= STANDS)));
  const formed = beaches.filter((list) => list.length > 0).length;
  const stripped = beaches.filter((list) => list.some(isStripped)).length;
  const best = coasts.map((coast) => Math.max(...ordinary.filter(({ job }) => job.rock === rock && job.coast === coast).map((game) => game.best)));
  tell(`A dense beach forms, ${rock}`, 'on every coast', `${formed} of ${coasts.length} coasts, cover up to ${best.map((one) => one.toFixed(2)).join(' ')}`, formed === coasts.length);
  tell(`Strong crests strip it, ${rock}`, 'on every coast', `${stripped} of ${coasts.length} coasts, ${beaches.flat().filter(isStripped).length} of ${beaches.flat().length} beaches`, stripped === coasts.length);
}
const shelters = ordinary.flatMap((game) => game.shelters);
if (shelters.length > 0) {
  const kept = 1 - mean(shelters.map((one) => one.with)) / mean(shelters.map((one) => one.without));
  tell('A beach that formed in play shelters its cliff', 'loss cut by 20%', `cut by ${share(kept)}, ${shelters.length} beaches`, kept >= 0.2);
}

// Coves.
const ratio = (digs: readonly Dig[], when: 'early' | 'late'): number =>
  mean(digs.map((one) => one[when])) / mean(digs.map((one) => one[`${when}Beside`]));
const digs = (coves: readonly Cove[], stones: boolean): Dig[] => coves.map((cove) => (stones ? cove.with : cove.without));
const cove = (name: string, stony: readonly Dig[], bare: readonly Dig[]): void => {
  const [early, late, without] = [ratio(stony, 'early'), ratio(stony, 'late'), ratio(bare, 'early')];
  tell(name, 'faster than beside it, then slower', `×${early.toFixed(2)}, then ×${late.toFixed(2)}. Without stones ×${without.toFixed(2)}`, early > 1.1 && early > without && late < early);
};
for (const rock of ROCKS) {
  const hollows = (stones: number): Dig[] => of<Dig>((job) => job.kind === 'hollow' && job.rock === rock && job.stones === stones);
  cove(`A hollow with stones, ${rock}`, hollows(50), hollows(0));
  const coves = ordinary.filter(({ job }) => job.rock === rock).flatMap((game) => game.coves);
  if (coves.length > 0) cove(`A cove in play (${coves.length}), ${rock}`, digs(coves, true), digs(coves, false));
}
const farthest = Math.max(...plays.map((game) => game.farthest));
tell('The coast stays inside the limit', '24 rows behind, 26 after a fall', `${farthest.toFixed(1)}, uneven by ${mean(ordinary.map((game) => game.uneven)).toFixed(1)}`, farthest <= 26);

// Trails.
const trails = ordinary.flatMap((game) => game.trails).filter(({ columns }) => columns >= 10);
if (trails.length > 0) {
  const speed = mean(trails.map((one) => one.speed));
  tell('Water along a trail, against the same floor without it', '10% faster', `×${speed.toFixed(3)}, and ×${mean(trails.map((one) => one.flow)).toFixed(3)} as much of it`, speed >= 1.1);
}

// Crabs and the ball.
const crowds = (drawn: boolean): number => mean(of<number>((job) => job.kind === 'crowd' && job.drawn === drawn));
tell('Crabs crowd at a big pile', '×2', `${crowds(true).toFixed(1)} and ${crowds(false).toFixed(1)}`, crowds(true) >= 2 * crowds(false));
for (const rock of ROCKS) {
  const hits = (placed: boolean): number => mean(of<number>((job) => job.kind === 'ball' && job.rock === rock && job.placed === placed));
  tell(`The ball placed well and left alone, ${rock}`, '×5', `${hits(true).toFixed(1)} and ${hits(false).toFixed(1)} hits in ${BALL_SECONDS / 60} min`, hits(true) >= 5 * hits(false));
}

// Playing and waiting.
for (const rock of ROCKS) {
  const pace = (player: string, waits = false): number =>
    mean(plays.filter(({ job }) => job.rock === rock && job.player === player && (job.waits ?? false) === waits).map((game) => game.pace));
  const [beat, casual, first, waiting] = [pace('skilled'), pace('casual'), pace('idle'), pace('idle', true)];
  tell(
    `Metres a minute: beat, casual, idle, ${rock}`, 'in this order',
    `${beat.toFixed(2)}, ${casual.toFixed(2)}, ${waiting.toFixed(2)} (${first.toFixed(2)} from the first touch)`, beat > casual && casual > waiting && casual > first,
  );
}

if (options.all) {
  for (const { job, minutes, struck, uneven, streak, step, best, beaches, shelters, coves } of plays) {
    console.log(`${job.rock} ${job.player}${job.waits ? ' waiting' : ''}, coast ${job.coast}: ${minutes.map((one) => one.toFixed(1)).join(' ')} m, stones did ${share(struck)}, uneven ${uneven.toFixed(1)}, streak ${streak.toFixed(1)}, cover up to ${best.toFixed(2)}, ${step.toFixed(2)} ms a step`);
    for (const one of beaches) console.log(`    beach at ${one.at} s, dense for ${one.lasted} s, up to ${one.most.toFixed(2)}, half gone after ${one.stripped} s with ${one.crests} crests`);
    for (const one of shelters) console.log(`    ${one.cover.toFixed(2)} of cover: in a moderate sea ${one.with.toFixed(1)} rows lost with it and ${one.without.toFixed(1)} without`);
    for (const one of coves) console.log(`    cove at ${one.at}, ${one.deep.toFixed(0)} deep, ${one.stones} stones: ${[one.with, one.without].map((dig) => `${dig.early.toFixed(1)}/${dig.earlyBeside.toFixed(1)} then ${dig.late.toFixed(1)}/${dig.lateBeside.toFixed(1)}`).join(', without ')}`);
  }
}
const widths = [0, 1, 2].map((k) => Math.max(...lines.map((line) => line[k]!.length)));
for (const line of lines) console.log(line.map((cell, k) => cell.padEnd(widths[k] ?? 0)).join('  ').trimEnd());
console.log(`A dense beach covers ${share(DENSE)} of the floor. ${jobs.length} measurements in ${((Date.now() - began) / 60000).toFixed(1)} minutes`);
