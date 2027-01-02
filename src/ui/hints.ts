import { TICKS_PER_SECOND } from '../sim/constants';
import type { MoonInput } from '../sim/moon';
import { plantedSeeds } from '../sim/reefs';
import type { Offer } from '../sim/shop';
import type { SimEvent } from '../sim/sim';
import type { GameState } from '../sim/state';
import { STANDS } from '../sim/wall';
import type { Lesson } from '../save/learned';

// Which one line of help is needed now. A lesson is learned only by what the player does: the free
// moon swings, earns and brings slabs down by itself, and none of that counts. Nothing here touches
// the page or the state.

export interface HintNumbers {
  /** A hint that is not followed goes away after so long in view, until the next visit. */
  readonly seconds: number;
  /** The hint to swing back waits for a slab of more than so many columns. */
  readonly slabColumns: number;
  /** The moon is dragged once the player has moved it this far, in columns and rows. */
  readonly dragDistance: number;
  /** A swing is this many rows toward the cliff or the deep, and then as many back. */
  readonly swingRows: number;
  /** A hit counts as the player's when they turned the moon no longer ago than this. */
  readonly swingSeconds: number;
  /** So many hits in a row show that the player has found the rhythm. */
  readonly hits: number;
  /** The coast is travelled once the player has moved the moon this many columns along it. */
  readonly travelColumns: number;
  /** The hint to travel waits for this much play, over all visits. */
  readonly travelAfterSeconds: number;
}

/** What there is in the game now. */
export interface HintWorld {
  /** Something in the shop can be paid for. */
  readonly affordable: boolean;
  /** Something has been bought. */
  readonly bought: boolean;
  readonly resonance: number;
  /** Boulders that lie on the coast. */
  readonly boulders: number;
  /** Whether there is a reef seed in the hand. */
  readonly seeds: boolean;
  /** Whether there is kelp in the hand. */
  readonly kelp: boolean;
  /** Whether the second moon is there. */
  readonly second: boolean;
  /** The moon can repeat a swing, and whether it does now. */
  readonly remembers: boolean;
  readonly repeats: boolean;
  /** The moon can glide on when she is let go of, and whether she does now. */
  readonly flicks: boolean;
  readonly glides: boolean;
  /** Steps of the game played, over all visits. */
  readonly played: number;
}

/** `played` is in steps, over all visits. `flickSea` is the first sea in which the moon glides on. */
export function worldOf(state: GameState, offers: readonly Offer[], played: number, flickSea = Infinity): HintWorld {
  const { resonance, upgrades, boulders, placed, memory, sea, crossing, flick } = state;
  return {
    affordable: offers.some((offer) => offer.affordable),
    bought: resonance.level > 0 || Object.values(upgrades).some((level) => level > 0),
    resonance: resonance.level,
    boulders: boulders.count + placed.count,
    seeds: (upgrades['reef.seed'] ?? 0) > plantedSeeds(state),
    kelp: (upgrades['kelp.patch'] ?? 0) > state.kelp.count,
    second: state.second.out === 1,
    remembers: (upgrades['memory.unlock'] ?? 0) > 0,
    repeats: memory.playing,
    // Once there is a coast again.
    flicks: sea >= flickSea && crossing.stage === STANDS,
    glides: flick.speedX !== 0 || flick.speedZ !== 0,
    played,
  };
}

/** The order in which they are offered. */
export const ORDER: readonly Lesson[] = [
  'drag', 'back', 'shop', 'rhythm', 'boulder', 'reef', 'memory', 'flick', 'kelp', 'orbit', 'travel',
];

export class Hints {
  private readonly numbers: HintNumbers;
  private readonly done = new Set<string>();
  /** Steps for which each hint has been in view, in this visit. */
  private readonly seen = new Map<Lesson, number>();
  private now: Lesson | null = null;
  private slabFell = false;
  private dragged = 0;
  /** Rows the player has moved the moon, all added up, and the ends of the swing it is in. */
  private rows = 0;
  private low = 0;
  private high = 0;
  /** 1 on the way to the cliff, -1 to the deep, 0 before either. */
  private way = 0;
  private sinceSwing = Infinity;
  private hits = 0;
  private columns = 0;
  private leftmost = 0;
  private rightmost = 0;

  constructor(numbers: HintNumbers) {
    this.numbers = numbers;
  }

  /** For another game in the same page, or a new visit. */
  reset(learned: Iterable<string>): void {
    this.done.clear();
    for (const name of learned) this.done.add(name);
    this.seen.clear();
    this.now = null;
    this.slabFell = false;
    this.dragged = this.rows = this.low = this.high = this.way = this.hits = 0;
    this.columns = this.leftmost = this.rightmost = 0;
    this.sinceSwing = Infinity;
  }

  /** All that has been learned, to be saved. */
  learned(): string[] {
    return [...this.done];
  }

  learn(lesson: Lesson): void {
    this.done.add(lesson);
  }

  /**
   * Follows one step. `movedX` and `movedZ` are how far the step moved where the moon is wanted,
   * which is the player's doing only if `input` moves it. `visible` is whether the line can be seen.
   */
  step(
    input: MoonInput,
    movedX: number,
    movedZ: number,
    events: readonly SimEvent[],
    visible: boolean,
  ): void {
    this.sinceSwing++;
    if (input.moveX !== 0 || input.moveZ !== 0) this.move(movedX, movedZ);
    for (const event of events) {
      if (event.type === 'slab') {
        if (this.done.has('drag') && event.columns > this.numbers.slabColumns) this.slabFell = true;
      } else if (event.type === 'hit') {
        const swinging = this.sinceSwing <= this.numbers.swingSeconds * TICKS_PER_SECOND;
        this.hits = swinging ? this.hits + 1 : 0;
        if (this.hits >= this.numbers.hits) this.learn('rhythm');
      } else if (event.type === 'miss' || event.type === 'fade') {
        this.hits = 0;
      } else if (event.type === 'lifted') {
        this.learn('boulder');
      } else if (event.type === 'planted') {
        this.learn('reef');
      } else if (event.type === 'kelpPlanted') {
        this.learn('kelp');
      } else if (event.type === 'orbited') {
        this.learn('orbit');
      }
    }
    if (!visible || this.now === null) return;
    const seen = (this.seen.get(this.now) ?? 0) + 1;
    this.seen.set(this.now, seen);
    // Boulders can wait.
    if (this.now === 'boulder' && seen >= this.numbers.seconds * TICKS_PER_SECOND) {
      this.learn(this.now);
    }
  }

  private move(x: number, z: number): void {
    const { dragDistance, swingRows, travelColumns } = this.numbers;
    this.dragged += Math.abs(x) + Math.abs(z);
    if (this.dragged >= dragDistance) this.learn('drag');

    this.columns += x;
    this.leftmost = Math.min(this.leftmost, this.columns);
    this.rightmost = Math.max(this.rightmost, this.columns);
    if (this.rightmost - this.leftmost >= travelColumns) this.learn('travel');

    this.rows += z;
    this.low = Math.min(this.low, this.rows);
    this.high = Math.max(this.high, this.rows);
    if (this.way !== 1 && this.rows - this.low >= swingRows) {
      // Turned toward the cliff.
      if (this.way === -1) this.sinceSwing = 0;
      this.way = 1;
      this.high = this.rows;
    } else if (this.way === 1 && this.high - this.rows >= swingRows) {
      // Out to the cliff and back.
      this.learn('back');
      this.sinceSwing = 0;
      this.way = -1;
      this.low = this.rows;
    }
  }

  /** The lesson whose hint is wanted now, or null. */
  choose(world: HintWorld): Lesson | null {
    if (world.bought) this.learn('shop');
    if (world.repeats) this.learn('memory');
    if (world.glides) this.learn('flick');
    const limit = this.numbers.seconds * TICKS_PER_SECOND;
    this.now =
      ORDER.find(
        (lesson) =>
          !this.done.has(lesson) &&
          // The first line stays until it is followed, as nothing else matters before it.
          (lesson === 'drag' || (this.seen.get(lesson) ?? 0) < limit) &&
          this.needed(lesson, world),
      ) ?? null;
    return this.now;
  }

  private needed(lesson: Lesson, world: HintWorld): boolean {
    switch (lesson) {
      case 'drag':
        return true;
      case 'back':
        return this.slabFell;
      case 'shop':
        return world.affordable;
      case 'rhythm':
        return world.resonance > 0;
      case 'boulder':
        return world.boulders > 0;
      case 'reef':
        return world.seeds;
      case 'kelp':
        return world.kelp;
      case 'orbit':
        return world.second;
      case 'memory':
        return world.remembers;
      case 'flick':
        return world.flicks;
      case 'travel':
        return (
          this.done.has('drag') &&
          world.played >= this.numbers.travelAfterSeconds * TICKS_PER_SECOND
        );
    }
  }
}
