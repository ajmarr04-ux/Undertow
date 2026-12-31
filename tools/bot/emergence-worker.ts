import { parentPort, workerData } from 'node:worker_threads';
import { ballHits, hollow, layBeach, play, type Dig, type LaidBeach, type Play, type PlayJob, type Rock } from './emergence-games';

// One of the measurements of spec 6.9 in a thread of its own. emergence.ts and emergence.test.ts start them.

export type Job =
  | PlayJob
  | { readonly kind: 'beach'; readonly coast: number; readonly cover: number; readonly far: number }
  | { readonly kind: 'hollow'; readonly rock: Rock; readonly coast: number; readonly stones: number }
  | { readonly kind: 'ball'; readonly rock: Rock; readonly coast: number; readonly placed: boolean; readonly seconds: number };
export type Result = Play | LaidBeach | Dig | number;

const run = (job: Job): Result => {
  if (job.kind === 'play') return play(job);
  if (job.kind === 'beach') return layBeach(job.coast, job.cover, job.far);
  if (job.kind === 'hollow') return hollow(job.rock, job.coast, job.stones);
  return ballHits(job.rock, job.coast, job.placed, job.seconds);
};
parentPort!.postMessage(run(workerData as Job));
