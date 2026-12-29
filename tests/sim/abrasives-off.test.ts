import { expect, it } from 'vitest';
import { content } from '../../src/content';
import { createState } from '../../src/sim/state';
import { GAMES, playGame } from './abrasives-off';

/** What `playGame` gave with the code of commit c548aec, before there were abrasives. */
const BEFORE = [1256853099, 3226343134, 3454371908, 4103889053];

it('plays exactly as before in a game without abrasives', () => {
  expect('abrasives' in createState(content, 1)).toBe(false);
  expect(GAMES.map(playGame)).toEqual(BEFORE);
});
