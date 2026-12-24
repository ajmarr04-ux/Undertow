import { parentPort, workerData } from 'node:worker_threads';
import { content } from '../../src/content';
import type { Content } from '../../src/sim/content';
import { playOnBeat, seeker, stayer, type Result } from './players';

// Runs in a thread of its own, one for each coast. even-coast.test.ts starts them.

export interface CoastResult {
  readonly stay: Result;
  readonly seek: Result;
}

/**
 * What the table in spec 3.1 was measured with: rock twice as soft, and layers 10 rows thick, so
 * that 5 minutes cross several. The hardness of the layers is the game's.
 */
function asMeasured(): Content {
  const { cliff, layers } = content;
  return {
    ...content,
    layers: { ...layers, list: layers.list.map((layer) => ({ ...layer, metres: 5 })) },
    cliff: {
      ...cliff,
      undercut: { ...cliff.undercut, rate: cliff.undercut.rate * 2 },
      shelf: { ...cliff.shelf, rate: cliff.shelf.rate * 2 },
    },
  };
}

const numbers = asMeasured();
const seed = workerData as number;
const result: CoastResult = {
  stay: playOnBeat(numbers, seed, 2, 300, stayer),
  seek: playOnBeat(numbers, seed, 2, 300, seeker),
};
parentPort!.postMessage(result);
