import { parentPort, workerData } from 'node:worker_threads';
import { playTempo } from './players';

// Runs in a thread of its own, one for each coast. tempo.test.ts starts them.

const { seed, tempos } = workerData as { seed: number; tempos: readonly number[] };
parentPort!.postMessage(tempos.map((half) => playTempo(seed, half)));
