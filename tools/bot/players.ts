import type { Content, Currency } from '../../src/sim/content';
import { faceRow } from '../../src/sim/coast';
import { NX, TICKS_PER_SECOND } from '../../src/sim/constants';
import type { MoonInput } from '../../src/sim/moon';
import { createRandom, nextRandom, seedRandom } from '../../src/sim/random';
import { offersOf, type Offer } from '../../src/sim/shop';
import type { GameState, World } from '../../src/sim/state';

// Who the balance bot plays as. A player knows only what somebody at the screen can see: how long the
// swell takes to come back, how far the cliff stands out, what the shop offers and what is in the
// purse. What they do was chosen from the spec before any price was tuned. When the game does not fit
// the times of spec 7.1, change the numbers of the game and never the players.

/** From the least to the most, and everything between is as likely. */
type Range = readonly [number, number];

export interface Habits {
  readonly name: string;
  /**
   * Play comes in visits: so many seconds with the moon in hand, and then so many with hands off, while
   * the game stays open. Nobody has the moon in hand for 0 seconds.
   */
  readonly swings: Range;
  readonly rests: Range;
  /**
   * How far off the rhythm they hear in the water can be, as a share of it, the same for a whole visit,
   * and how much each half swing misses even that.
   */
  readonly ear: number;
  readonly hand: number;
  /** The rows where they turn the moon back, on the side of the deep and on that of the cliff. */
  readonly deep: Range;
  readonly cliff: Range;
  /**
   * They go to where the cliff stands out the most: of so many places that they happen to look at. They
   * look when a visit begins, and again after so many swings.
   */
  readonly places: number;
  readonly swingsPerPlace: number;
  /** Seconds between two looks at the shop. */
  readonly looks: Range;
  /**
   * They wait for something they do not have yet, when it costs at most so many times the cheapest thing
   * on offer. Otherwise they take the cheapest.
   */
  readonly patience: number;
  /** What they wait for in the same way at every level, because they know what it is worth. */
  readonly treasures: readonly string[];
}

/**
 * Spec 7.1 is tuned for a player who is active a third of the time, and that is the casual one. The
 * skilled one plays as well as spec 4.1 and 3.1 reward: in time, and where the coast is behind. The
 * swing between rows 10 and 50 is the one of the tempo table. See docs/decisions.md, 1.5.
 */
export const PLAYERS: readonly Habits[] = [
  {
    name: 'idle',
    swings: [0, 0],
    // One turn of the moon that swings by itself: 40 s of work and 80 s of rest.
    rests: [120, 120],
    ear: 0,
    hand: 0,
    deep: [10, 10],
    cliff: [50, 50],
    places: 1,
    swingsPerPlace: 1,
    looks: [20, 40],
    patience: 1,
    treasures: [],
  },
  {
    name: 'casual',
    swings: [10, 30],
    rests: [20, 60],
    ear: 0.15,
    hand: 0.1,
    deep: [6, 16],
    cliff: [42, 54],
    places: 3,
    swingsPerPlace: Infinity,
    looks: [8, 16],
    patience: 3,
    treasures: [],
  },
  {
    name: 'skilled',
    swings: [40, 80],
    rests: [10, 30],
    ear: 0.04,
    hand: 0.03,
    deep: [9, 12],
    cliff: [47, 51],
    places: 24,
    swingsPerPlace: 5,
    looks: [4, 8],
    patience: 5,
    treasures: ['res.level'],
  },
];

/** While the shop is open for one thing, seconds until the next one is chosen. */
const NEXT_LOOK: Range = [2, 4];
/** Columns the hand can carry the moon along the coast in a step. */
const TRAVEL = 1.5;
/** Nobody aims at the very ends of the coast. */
const MARGIN = 14;
/** The stretch of cliff somebody sees as one place, to either side. */
const PLACE = 7;

export class Player {
  readonly habits: Habits;
  /** How many visits have begun. */
  visits = 0;
  private readonly content: Content;
  private readonly rng = createRandom();
  private readonly input = { held: false, moveX: 0, moveZ: 0 };
  private swinging = false;
  /** Steps of the simulation at which the swinging, the visit and the half swing end. */
  private restAt = 0;
  private visitEnds = 0;
  private turnAt = 0;
  private turnedAt = 0;
  private toCliff = false;
  private from = 0;
  private to = 0;
  private x = NX / 2;
  private swingsHere = 0;
  /** What they take the length of a half swing for, as a share of the right one. */
  private feel = 1;

  constructor(content: Content, habits: Habits, coast: number) {
    this.content = content;
    this.habits = habits;
    // So that the players do not have the same luck, nor the coasts.
    seedRandom(this.rng, (coast + 1) * 1009 + [...habits.name].reduce((n, c) => n * 31 + c.charCodeAt(0), 7));
  }

  private between([least, most]: Range): number {
    return least + (most - least) * nextRandom(this.rng);
  }

  /** What the hand does in this step. */
  move(state: GameState): MoonInput {
    const { input, habits } = this;
    const { moon, tick } = state;
    if (tick >= this.visitEnds) {
      this.visits++;
      this.restAt = tick + Math.round(this.between(habits.swings) * TICKS_PER_SECOND);
      this.visitEnds = this.restAt + Math.round(this.between(habits.rests) * TICKS_PER_SECOND);
      this.feel = 1 + this.between([-habits.ear, habits.ear]);
      this.swinging = false;
    }
    input.held = tick < this.restAt;
    input.moveX = input.moveZ = 0;
    if (!input.held) return input;
    if (!this.swinging) {
      this.swinging = true;
      this.toCliff = false;
      this.swingsHere = 0;
      this.turnAt = tick;
      this.to = moon.targetZ;
    }
    if (tick >= this.turnAt) this.turn(state);
    const way = (tick + 1 - this.turnedAt) / (this.turnAt - this.turnedAt);
    // A hand slows down where it turns back.
    const z = this.from + (this.to - this.from) * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, way)));
    input.moveZ = z - moon.targetZ;
    input.moveX = Math.max(-TRAVEL, Math.min(TRAVEL, this.x - moon.targetX));
    return input;
  }

  /** Begins the next half swing. */
  private turn({ world, resonance, tick }: GameState): void {
    const { habits } = this;
    this.toCliff = !this.toCliff;
    if (this.toCliff && this.swingsHere++ % habits.swingsPerPlace === 0) this.x = this.choosePlace(world);
    this.from = this.to;
    this.to = this.between(this.toCliff ? habits.cliff : habits.deep);
    // They see how long the swell takes to come back, and half of that is half a swing.
    const half = (resonance.slosh / 2) * this.feel * (1 + this.between([-habits.hand, habits.hand]));
    this.turnedAt = tick;
    this.turnAt = tick + Math.max(1, Math.round(half));
  }

  /** Where the cliff stands out the most, of the places they look at. */
  private choosePlace(world: World): number {
    let best = this.x;
    let nearest = Infinity;
    for (let k = 0; k < this.habits.places; k++) {
      const x = Math.round(this.between([MARGIN, NX - 1 - MARGIN]));
      let sum = 0;
      for (let d = -PLACE; d <= PLACE; d++) sum += faceRow(world, x + d);
      if (sum >= nearest) continue;
      nearest = sum;
      best = x;
    }
    return best;
  }

  /** What they buy now, or null. They look at each currency by itself. */
  choose(state: GameState): Offer | null {
    const offers = offersOf(state, this.content.upgrades).filter(({ price }) => price !== null);
    const { patience, treasures } = this.habits;
    for (const currency of new Set<Currency>(offers.map((offer) => offer.currency))) {
      const mine = offers.filter((offer) => offer.currency === currency);
      mine.sort((a, b) => a.price! - b.price!);
      const cheapest = mine[0]!;
      const wanted = mine.find(({ id, level }) => level === 0 || treasures.includes(id));
      const goal = wanted && wanted.price! <= patience * cheapest.price! ? wanted : cheapest;
      if (goal.affordable) return goal;
    }
    return null;
  }

  /** Seconds until they look at the shop again, after they have bought something or not. */
  nextLook(bought: boolean): number {
    return this.between(bought ? NEXT_LOOK : this.habits.looks);
  }
}
