import { Worker } from 'node:worker_threads';
import { expect, it } from 'vitest';
import type { CoastResult } from './even-coast';
import { report } from './players';

const COASTS = [1, 2, 3, 4];

const play = (seed: number): Promise<CoastResult> =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./even-coast.ts', import.meta.url), {
      workerData: seed,
      execArgv: ['--import', 'tsx'],
    });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => reject(new Error(`coast ${seed} stopped with code ${code}`)));
  });

// The even coast check of spec section 12. The coasts play side by side in threads, and not in a
// file each, because the check is on their mean.
it('rewards levelling the coast', async () => {
  const played = await Promise.all(COASTS.map(play));
  const gains = played.map(({ stay, seek }) => seek.sand / stay.sand - 1);
  const paces = played.map(({ stay, seek }) => stay.advance / seek.advance);
  const mean = gains.reduce((sum, gain) => sum + gain, 0) / gains.length;
  const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
  played.forEach(({ stay, seek }, k) => {
    report(`coast ${COASTS[k]}, stays`, stay);
    report(`coast ${COASTS[k]}, seeks`, seek);
    console.log(
      `coast ${COASTS[k]}: seeking earns ${percent(gains[k]!)} more, ` +
        `staying advances ${percent(paces[k]!)} as fast`,
    );
  });
  console.log(`seeking earns ${percent(mean)} more on average`);

  expect(mean).toBeGreaterThanOrEqual(0.15);
  expect(mean).toBeLessThanOrEqual(0.5);
  for (const pace of paces) expect(pace).toBeGreaterThanOrEqual(0.5);
  for (const { stay, seek } of played) {
    expect(seek.uneven).toBeLessThan(stay.uneven);
    expect(stay.loose).toBeLessThan(0.06);
    expect(seek.loose).toBeLessThan(0.06);
  }
}, 1_200_000);
