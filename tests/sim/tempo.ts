import { parentPort, workerData } from 'node:worker_threads';
import { playTempo } from './players';

// Runs in a thread of its own, one for each coast. tempo.test.ts starts them.

const { seed, tempos, ear } = workerData as {
  seed: number;
  tempos: readonly number[];
  ear: number;
};
parentPort!.postMessage(tempos.map((half) => playTempo(seed, half, ear)));
