import { isBallInHand } from '../../src/sim/ball';
import { averageFace, faceRow } from '../../src/sim/coast';
import { DEEP, NX, NZ, ROWS_PER_METRE, TICKS_PER_SECOND, Z0 } from '../../src/sim/constants';
import { clearBuildings } from '../../src/sim/buildings';
import type { Content, Currency } from '../../src/sim/content';
import { FALLEN, hasCome, LANTERN_ARRAYS, layoutOf } from '../../src/sim/hamlets';
import { clearJetties, keepPosts } from '../../src/sim/jetties';
import { layRock } from '../../src/sim/land';
import { mixSeed } from '../../src/sim/noise';
import { seedsInHand } from '../../src/sim/reefs';
import { Sim, type Command } from '../../src/sim/sim';
import type { Offer } from '../../src/sim/shop';
import { createState, type GameState } from '../../src/sim/state';
import { layAllVeins } from '../../src/sim/stones';
import { buy } from '../../src/sim/upgrades';
import { Player, type Habits } from './players';

/** A moment that a game can reach by itself. The times to reach them at are in milestones.ts. */
export type Moment = 'slab' | 'purchase' | 'resonance' | 'crab' | 'flint' | 'boulder' | 'hamlet' | 'memory' | 'pearl';

export interface Purchase {
  /** Seconds from the start of the game. */
  readonly at: number;
  readonly id: string;
  readonly level: number;
  readonly price: number;
  readonly currency: Currency;
}

/** How far a game was at some moment: all that was earned, and the rows carved. */
export interface Mark {
  readonly at: number;
  readonly sand: number;
  readonly gold: number;
  readonly pearls: number;
  readonly rows: number;
}

/**
 * How a long game is made short. Up to `exact` seconds every step is played. After that one visit of
 * the player is played and the ones after it are skipped: they are taken to earn and to carve as much a
 * second as that one did. The player looks at the shop and buys in them as always, but what is bought
 * then only tells from the next visit that is played. A game changes fastest at its start, so they last
 * as long as `share` of the game so far, but are at most `most` visits.
 */
export interface Shortcut {
  readonly exact: number;
  readonly share: number;
  readonly most: number;
}

export interface GameResult {
  readonly player: string;
  readonly coast: number;
  readonly seconds: number;
  /** Seconds from which on the times are estimates, or Infinity. */
  readonly exact: number;
  readonly moments: Partial<Record<Moment, number>>;
  readonly purchases: readonly Purchase[];
  /** One for each minute. */
  readonly marks: readonly Mark[];
  /** Steps that were played. */
  readonly steps: number;
}

const NOTHING: readonly Command[] = [];
const FLINT = 1;
/** Where they plant reefs: well before the cliff, under wherever the moon then is along the coast. */
const PLANT_ROW = 38;
/** They put the ball so many rows before the cliff, and move it when it is so far from there, or from the moon. */
const BALL = { before: 6, far: 14, aside: 25 } as const;

/** Rows the coast has been carved. */
const carved = ({ offset, world }: GameState): number => offset + averageFace(world) - Z0;

/**
 * Moves the whole coast `rows` deeper into the land without changing its shape, so that its rock is as
 * hard and as rich as it is there.
 */
function deepen(state: GameState, content: Content, rows: number): void {
  const { world } = state;
  const mixed = mixSeed(state.seed);
  const rock = world.rock.slice();
  const health = world.health.slice();
  state.offset += rows;
  for (let i = DEEP * NX; i < NZ * NX; i++) {
    layRock(world, content, mixed, i, i % NX, Math.floor(i / NX) + state.offset);
  }
  world.rock.set(rock);
  world.health.set(health);
  layAllVeins(state, content);
  passHamlets(state, content);
}

/** The hamlets that were in sight, and those that the shift would have brought there, are taken to have fallen. */
function passHamlets(state: GameState, content: Content): void {
  const { hamlets, buildings } = state;
  clearBuildings(buildings);
  hamlets.lanterns.count = 0;
  for (const key of LANTERN_ARRAYS) hamlets.lanterns[key].fill(0);
  content.hamlets.rows.forEach((_, k) => {
    if (hasCome(state, k)) hamlets.stage[k] = FALLEN;
  });
  clearJetties(hamlets.jetties);
  keepPosts(state, content.hamlets);
}

/**
 * The iron ball goes to the foot of the cliff before the moon. Once it lies there a player leaves it alone until it has
 * rolled far from the cliff or the moon plays elsewhere, and then takes it up, to put it down with the next look.
 */
export function moveBall(state: GameState, { abrasives: { ball: numbers } }: Content): readonly Command[] {
  const { ball } = state.abrasives;
  const x = Math.floor(state.moon.x);
  if (isBallInHand(state, numbers)) {
    const half = Math.floor(numbers.wide / 2);
    let face = Infinity;
    for (let c = Math.max(0, x - half); c <= Math.min(NX - 1, x + half); c++) face = Math.min(face, faceRow(state.world, c));
    return [{ type: 'placeBall', x, z: face - BALL.before }];
  }
  if (ball.out === 0) return NOTHING;
  const back = faceRow(state.world, Math.floor(ball.x)) - ball.z;
  if (Math.abs(ball.x - x) <= BALL.aside && back <= BALL.far) return NOTHING;
  return [{ type: 'liftBall', x: Math.floor(ball.x), z: Math.floor(ball.z) }];
}

/** Plays a new game on coast number `coast` with the real simulation, up to `seconds`. */
export function playGame(
  sea: Content,
  habits: Habits,
  coast: number,
  seconds: number,
  shortcut: Shortcut = { exact: Infinity, share: 0, most: 0 },
): GameResult {
  // Visits that are skipped move the coast on many rows at once, which could be past the wall. So it has none here.
  const content: Content = { ...sea, wall: null };
  const state = createState(content, coast);
  const sim = new Sim(content, state);
  const player = new Player(content, habits, coast);
  const moments: Partial<Record<Moment, number>> = {};
  const purchases: Purchase[] = [];
  const marks: Mark[] = [];
  const spent: Record<Currency, number> = { sand: 0, gold: 0, pearls: 0, phases: 0 };
  /** Seconds of visits that were not played. */
  let passed = 0;
  /** Rows carved in them that are not whole yet. */
  let rowsLeft = 0;
  let lookAt = player.nextLook(false);
  const flintAt = content.layers.list[0]!.metres * ROWS_PER_METRE;
  // In visits that are skipped the first hamlet is taken to begin to fall as the average face gets to its first building.
  const hamletAt = state.hamlets.row[0]! - Z0 + Math.min(...layoutOf(state, content, 0).z.subarray(0, layoutOf(state, content, 0).count));

  const now = (): number => state.tick / TICKS_PER_SECOND + passed;
  const reach = (moment: Moment, at = now()): void => {
    moments[moment] ??= at;
  };
  const mark = (at: number): Mark => ({
    at,
    sand: state.sand + spent.sand,
    gold: state.gold + spent.gold,
    pearls: state.pearls + spent.pearls,
    rows: carved(state) + rowsLeft,
  });
  const note = ({ id, level, price, currency }: Offer): void => {
    spent[currency] += price!;
    purchases.push({ at: now(), id, level: level + 1, price: price!, currency });
    reach('purchase');
    if (id === 'res.level') reach('resonance');
    if (id === 'crab.count') reach('crab');
    if (id === 'memory.unlock') reach('memory');
  };

  /** Lets some visits like the one between `from` and `to` pass. */
  const skip = (from: Mark, to: Mark): void => {
    const length = to.at - from.at;
    const skipped = Math.min(shortcut.most, Math.round((shortcut.share * to.at) / length));
    const end = Math.min(seconds, to.at + length * skipped);
    const perSecond = (kind: 'sand' | 'gold' | 'pearls' | 'rows'): number => (to[kind] - from[kind]) / length;
    const [sand, gold, rows] = [perSecond('sand'), perSecond('gold'), Math.max(0, perSecond('rows'))];
    const pearls = perSecond('pearls');
    const start = now();
    for (let at = start; at < end; at = now()) {
      const next = Math.min(end, lookAt, (marks.length + 1) * 60);
      const time = Math.max(0, next - at);
      const deep = carved(state) + rowsLeft;
      state.sand += sand * time;
      state.gold += gold * time;
      state.pearls += pearls * time;
      rowsLeft += rows * time;
      passed += time;
      if (deep < flintAt && deep + rows * time >= flintAt) reach('flint', at + (flintAt - deep) / rows);
      if (deep < hamletAt && deep + rows * time >= hamletAt) reach('hamlet', at + (hamletAt - deep) / rows);
      if (now() >= (marks.length + 1) * 60) marks.push(mark(now()));
      if (now() < lookAt) continue;
      const offer = player.choose(state);
      if (offer && buy(state, content.upgrades, offer.id) >= 0) note(offer);
      lookAt = now() + player.nextLook(offer !== null);
    }
    const whole = Math.floor(rowsLeft);
    if (whole > 0) deepen(state, content, whole);
    rowsLeft -= whole;
  };

  let visit = 0;
  let began = mark(0);
  while (now() < seconds) {
    const input = player.move(state);
    if (player.visits !== visit) {
      const here = mark(now());
      if (visit > 0 && here.at >= shortcut.exact) skip(began, here);
      visit = player.visits;
      began = mark(now());
      if (now() >= seconds) break;
    }
    let commands: readonly Command[] = NOTHING;
    if (now() >= lookAt) {
      const offer = player.choose(state);
      if (offer) {
        commands = [{ type: 'buy', id: offer.id }];
        note(offer);
      } else if (seedsInHand(state, sim.numbers.reef) > 0) {
        commands = [{ type: 'plant', x: Math.floor(state.moon.x), z: PLANT_ROW }];
      } else {
        commands = moveBall(state, sim.numbers);
      }
      lookAt = now() + player.nextLook(offer !== null);
    }
    const events = sim.step(input, commands);
    for (const event of events) {
      if (event.type === 'slab') reach('slab');
      if (event.type === 'layer' && event.layer >= FLINT) reach('flint');
      if (event.type === 'pearl') reach('pearl');
    }
    if (state.boulders.count > 0) reach('boulder');
    // Every building there is belongs to a hamlet, and the first one ends the wait.
    if (moments.hamlet === undefined && state.buildings.falling.some((steps) => steps > 0)) reach('hamlet');
    if (now() >= (marks.length + 1) * 60) marks.push(mark(now()));
  }
  return {
    player: habits.name, coast, seconds, exact: shortcut.exact, moments, purchases, marks, steps: state.tick,
  };
}
