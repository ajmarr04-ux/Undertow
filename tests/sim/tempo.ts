import { parentPort, workerData } from 'node:worker_threads';
import { seas } from '../../src/content';
import type { Content } from '../../src/sim/content';
import { playTempo } from './players';

// Runs in a thread of its own, one for each coast. tempo.test.ts starts them.

const { seed, tempos, ear, sea = 0 } = workerData as {
  seed: number;
  tempos: readonly number[];
  ear: number;
  sea?: number;
};

/** A sea whose first layer wears as fast as the first chalk. The player of the table has bought nothing for harder rock. */
function softened(numbers: Content): Content {
  const { undercut } = numbers.cliff;
  const rate = undercut.rate * numbers.layers.list[0]!.hardness;
  return { ...numbers, cliff: { ...numbers.cliff, undercut: { ...undercut, rate } } };
}

const numbers = softened(seas[sea]!);
parentPort!.postMessage(tempos.map((half) => playTempo(seed, half, ear, undefined, numbers)));
