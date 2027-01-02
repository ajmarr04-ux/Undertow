import { expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { createState } from '../../src/sim/state';
import { placeAt, readStartOptions, usesSave } from '../../src/start';

it('plays the own game, unless a tester asks for another', () => {
  for (const search of ['', '?utm_source=a', '?save', '?debug&save', '?seed=3&save']) {
    expect(usesSave(search), search).toBe(true);
  }
  for (const search of ['?seed=3', '?resonance=2', '?metres=100', '?buildings=20', '?wall', '?kelp=3', '?second', '?debug', '?debug=paused']) {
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

it('puts as many patches of kelp in the hand as a tester asks for', () => {
  expect(readStartOptions('?metres=370&kelp=6').kelp).toBe(6);
  for (const search of ['', '?kelp', '?kelp=0', '?kelp=-1', '?kelp=all']) expect('kelp' in readStartOptions(search), search).toBe(false);
});

it('gives a tester the second moon', () => {
  expect(readStartOptions('?metres=480&second').second).toBe(true);
  expect('second' in readStartOptions('?metres=480')).toBe(false);
});

it('counts the metres of a tester from sea to sea', () => {
  // As the second sea is 360 m from the first coastline, and its layers 100, 220 and 350 m from its own.
  const places = ([[200, 0, 'packed-clay'], [380, 1, 'sandstone'], [480, 1, 'slate'], [600, 1, 'basalt'], [730, 1, 'coral-stone'], [820, 2, 'granite']] as const);
  for (const [metres, sea, layer] of places) {
    const place = placeAt(content, metres);
    expect(place.sea).toBe(seas[sea]);
    const state = createState(place.sea, 1, place.rows);
    expect(state.sea).toBe(sea);
    expect(place.sea.layers.list[state.layer]!.id).toBe(layer);
  }
  // Whoever begins there has the levels for it, and each is a level there can be.
  for (const { id } of seas[1]!.layers.list) {
    const levels = Object.entries(screen.start.layers[id]!);
    expect(levels.length).toBeGreaterThan(0);
    for (const [upgrade, level] of levels) {
      expect(level, `${id}, ${upgrade}`).toBeLessThanOrEqual(content.upgrades.list.find((one) => one.id === upgrade)!.max);
    }
  }
});
