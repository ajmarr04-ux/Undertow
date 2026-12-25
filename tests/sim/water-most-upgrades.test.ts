import { expect, it } from 'vitest';
import { content } from '../../src/content';
import { NX } from '../../src/sim/constants';
import { buyEverything, expectVolumeHeld, holdStreak, playRandomly } from './ten-minutes';

// The 10-minute runs have a file each, so that they run side by side.
it('has no NaN and keeps its volume over 10 minutes with the most of every upgrade and streak', () => {
  expect(NX).toBe(240);
  const played = playRandomly(content, 10, 1, (state) => {
    if (state.tick === 0) buyEverything(state);
    holdStreak(state);
    expect(state.multiplier).toBe(7);
  });
  expectVolumeHeld('the most of every upgrade', played);
  // The coast fell through every layer of the sea while it ran.
  expect(played.slid).toBeGreaterThan(720);
});
