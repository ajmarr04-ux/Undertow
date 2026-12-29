import { expect, it } from 'vitest';
import { readStartOptions, usesSave } from '../../src/start';

it('plays the own game, unless a tester asks for another', () => {
  for (const search of ['', '?utm_source=a', '?save', '?debug&save', '?seed=3&save']) {
    expect(usesSave(search), search).toBe(true);
  }
  for (const search of ['?seed=3', '?resonance=2', '?metres=100', '?buildings=20', '?wall', '?debug', '?debug=paused']) {
    expect(usesSave(search), search).toBe(false);
  }
});

it('never plays the own game in a trial of abrasives, even when it is asked to save', () => {
  for (const search of ['?abrasives', '?abrasives&save', '?save&abrasives=1&seed=3', '?abrasives&wall']) {
    expect(usesSave(search), search).toBe(false);
    expect(readStartOptions(search).abrasives, search).toBe(true);
  }
  expect('abrasives' in readStartOptions('?wall&metres=3')).toBe(false);
  expect(readStartOptions('?abrasives&metres=210&resonance=4')).toMatchObject({ metres: 210, resonance: 4 });
});
