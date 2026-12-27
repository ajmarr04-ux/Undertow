import { expect, it } from 'vitest';
import { usesSave } from '../../src/start';

it('plays the own game, unless a tester asks for another', () => {
  for (const search of ['', '?utm_source=a', '?save', '?debug&save', '?seed=3&save']) {
    expect(usesSave(search), search).toBe(true);
  }
  for (const search of ['?seed=3', '?resonance=2', '?metres=100', '?buildings=20', '?wall', '?debug', '?debug=paused']) {
    expect(usesSave(search), search).toBe(false);
  }
});
