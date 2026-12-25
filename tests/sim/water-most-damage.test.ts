import { it } from 'vitest';
import { content } from '../../src/content';
import { expectVolumeHeld, playRandomly } from './ten-minutes';

// The most damage in the softest rock, with waves too small to clear away what falls: the bay then
// changes faster than with strong waves. See docs/decisions.md, 3.3.
it('keeps its volume over 10 minutes with the most damage and nothing else', () => {
  const played = playRandomly(content, 10, 3, (state) => {
    state.upgrades['cliff.salt'] = 1000;
  });
  expectVolumeHeld('the most damage', played);
});
