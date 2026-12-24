import { expect, it } from 'vitest';
import { content } from '../../src/content';
import { NX } from '../../src/sim/constants';
import { expectVolumeHeld, playRandomly } from './ten-minutes';

// The 10-minute runs have a file each, so that they run side by side.
it('keeps its volume within 3% over 10 minutes of random input', () => {
  expect(NX).toBe(240);
  expectVolumeHeld('base pull', playRandomly(content, 10, 1));
}, 1_200_000);
