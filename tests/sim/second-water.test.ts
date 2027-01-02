import { expect, it } from 'vitest';
import { screen, seas } from '../../src/content';
import { setOrbit } from '../../src/sim/second';
import { expectVolumeHeld, holdStreak, playRandomly } from './ten-minutes';

// The 10-minute runs have a file each, so that they run side by side. See water-most-upgrades.test.ts.
it('has no NaN and keeps its volume over 10 minutes with both moons and the longest streak, as often in line as can be', () => {
  const sea = seas[1]!;
  let inLine = 0;
  const played = playRandomly(sea, 10, 1, (state) => {
    // What somebody has at the end of the second sea, with every level of her weight.
    if (state.tick === 0) {
      Object.assign(state.upgrades, screen.start.layers['coral-stone'], { 'second.moon': 1, 'second.mass': 5 });
      state.resonance.level = 6;
    }
    holdStreak(state);
    const { second, moon } = state;
    // Her circle goes wherever the first moon goes, and is as small as it can be.
    if (state.tick % 30 === 0) setOrbit(state, sea.second, moon.x, moon.z, sea.second.orbit.least);
    if (second.joined > 0.5) inLine++;
  });
  console.log(`in line for ${Math.round(inLine / 360)}% of the time`);
  expectVolumeHeld('both moons and the longest streak', played);
  expect(inLine).toBeGreaterThan(36_000 * 0.25);
});
