import { expect, it } from 'vitest';
import { content } from '../../src/content';
import { playOnBeat, report, stayer } from './players';

// Digging one cove leaves more loose sand than levelling the coast does.
it('keeps loose sand under 6% of the bay after 5 minutes of a new game', () => {
  const run = playOnBeat(content, 1, 0, 300, stayer);
  report('new game', run);
  expect(run.sand).toBeGreaterThan(0);
  expect(run.loose).toBeLessThan(0.06);
}, 1_200_000);
