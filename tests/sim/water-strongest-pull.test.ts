import { expect, it } from 'vitest';
import { NX } from '../../src/sim/constants';
import { expectVolumeHeld, playRandomly, STRONGEST, withPull } from './ten-minutes';

// The 10-minute runs have a file each, so that they run side by side.
it('has no NaN and keeps its volume over 10 minutes at the strongest pull', () => {
  expect(NX).toBe(240);
  expect(STRONGEST).toBeCloseTo(19.2, 10);
  const played = playRandomly(withPull(STRONGEST), 10, 1);
  expectVolumeHeld('strongest pull', played);
  // The coast fell while it ran, and the bay with it.
  expect(played.slid).toBeGreaterThan(20);
}, 1_200_000);
