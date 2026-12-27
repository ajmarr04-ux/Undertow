import { NX, NZ, ROWS_PER_METRE, Z0 } from './constants';
import type { Content } from './content';
import { latticeHash, mixSeed } from './noise';
import type { GameState } from './state';

// Where the wall at the end of a sea stands, and how far a coast is on its way through it. See crossing.ts.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;

/** The wall stands, or there is none. */
export const STANDS = 0;
/** It has fallen or is falling, and the next sea pours in. */
export const FALLS = 1;
/** The next coast is coming. */
export const SLIDES = 2;

/** The link in the wall. */
export interface Link {
  /** The column and the row of its middle, and the height of its lower side. */
  x: number;
  z: number;
  y: number;
  /** How fast it falls. */
  down: number;
  /** Steps since the wall let go of it. 0 as long as it is held, or when there is none. */
  age: number;
}

export interface Crossing {
  /** The row of the land where the wall begins. The land slides and this does not. 0 when there is no wall. */
  wall: number;
  /** One of the numbers above. */
  stage: number;
  /** Steps since that began. Not counted while the wall stands. */
  ticks: number;
  /** 1 once enough of the coast has reached the wall. */
  ready: number;
  /** Strong crests in a row since. */
  crests: number;
  /** The column that it began to fall at. */
  from: number;
  readonly link: Link;
}

export const createCrossing = (): Crossing => (
  { wall: 0, stage: STANDS, ticks: 0, ready: 0, crests: 0, from: 0, link: { x: 0, z: 0, y: 0, down: 0, age: 0 } }
);

/** The first row of the wall as long as it stands, or `NZ` where none is in sight. */
export const wallRow = ({ crossing: { wall, stage }, offset }: Pick<GameState, 'crossing' | 'offset'>): number =>
  wall === 0 || stage !== STANDS ? ROWS : Math.min(ROWS, wall - offset);

/** Rows there are for a coast between the resting line of the cliff and the back of the land. */
const AGAIN = ROWS - Z0;

/**
 * Where the wall of a coast that has slid `offset` rows begins: at the end of the last layer. The coast of an old game
 * may have gone past that. Its wall is then some rows further on, where it is at least `least` rows from the deep.
 */
export function wallFor({ wall, layers }: Content, offset: number, least: number): number {
  if (wall === null) return 0;
  let rows = 0;
  for (const { metres } of layers.list) rows += metres * ROWS_PER_METRE;
  let row = Z0 + rows - wall.rows;
  while (row - offset < least) row += AGAIN;
  return row;
}

/** Begins again with a wall that stands at row `wall` of the land, or with none. */
export function resetCrossing({ crossing, seed }: GameState, content: Content, wall: number): void {
  const { link } = crossing;
  crossing.wall = wall;
  crossing.stage = STANDS;
  crossing.ticks = crossing.ready = crossing.crests = crossing.from = 0;
  link.x = link.z = link.y = link.down = link.age = 0;
  if (wall === 0) return;
  const { place, bottom } = content.wall!.link;
  link.x = Math.round(WIDTH * (place.min + place.span * latticeHash(mixSeed(seed), wall, PLACE)));
  link.y = bottom;
}
/** Apart from all else that is drawn from the seed. */
const PLACE = 0x3c71;
