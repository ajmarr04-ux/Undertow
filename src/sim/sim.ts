import { stepBed } from './bed';
import { stepBuildings } from './buildings';
import { createSlabScratch, stepErosion, stepSlabs, type SlabScratch } from './cliff';
import { createCloudScratch, stepCloud, type CloudScratch } from './cloud';
import { stepCoast } from './coast';
import { NX } from './constants';
import type { Content } from './content';
import { createHamletNews, stepHamlets, type HamletNews } from './hamlets';
import { breakPosts, slowWater } from './jetties';
import { createLoosened, stepCrabs, type Loosened } from './crabs';
import { holdStreak, recordSwing, repeatSwing } from './memory';
import { stepMoon, strengthOf, type MoonInput } from './moon';
import { multiplierOf, stepResonance, type Beat } from './resonance';
import { aimBeams, createBeams, pickUp, putDown, rollPlaced, type Beams } from './placed';
import { createReefNews, plant, plantedSeeds, stepReefs, uproot, type ReefNews } from './reefs';
import { stepSand } from './sand';
import { countCalm, createAwake, wakeTiles, type Awake } from './sleep';
import type { GameState } from './state';
import { createTuning, type Tuning } from './tuning';
import { buy, levelOf } from './upgrades';
import { createWaterScratch, stepWater, type WaterScratch } from './water';
import { stepWood } from './wood';

/** Something the player does. `buy` takes one level of the upgrade `id`, if it can be paid for. */
export interface BuyCommand {
  readonly type: 'buy';
  readonly id: string;
}

/** Takes the boulder at column `x`, row `z` into the hand. */
export interface LiftCommand {
  readonly type: 'lift';
  readonly x: number;
  readonly z: number;
}

/** Puts a boulder from the hand down at column `x`, row `z`, or as near to it as there is room. */
export interface PlaceCommand {
  readonly type: 'place';
  readonly x: number;
  readonly z: number;
}

/** Plants a reef seed from the hand at column `x`, row `z`, or as near to it as there is room. */
export interface PlantCommand {
  readonly type: 'plant';
  readonly x: number;
  readonly z: number;
}

/** Takes the reef seed at column `x`, row `z` into the hand again, if it has not taken root. */
export interface UprootCommand {
  readonly type: 'uproot';
  readonly x: number;
  readonly z: number;
}

export type Command = BuyCommand | LiftCommand | PlaceCommand | PlantCommand | UprootCommand;

/** One level of the upgrade `id` has been bought, and it now has `level`. */
export interface BuyEvent {
  readonly type: 'bought';
  readonly id: string;
  readonly level: number;
}

/** A slab of `columns` columns has let go of the cliff. It started at column `x`, row `z`. */
export interface SlabEvent {
  readonly type: 'slab';
  readonly columns: number;
  readonly x: number;
  readonly z: number;
}

/** The average cliff face has entered layer number `layer`. */
export interface LayerEvent {
  readonly type: 'layer';
  readonly layer: number;
}

/**
 * A strong crest has reached the coast in time (`hit`) or out of time (`miss`), or none has come
 * for a while (`fade`). `steps` is how long the streak is now. Only with Resonance level 1 or more.
 */
export interface RhythmEvent {
  readonly type: Beat;
  readonly steps: number;
}

/**
 * A boulder has been picked up (`lifted`), or put down (`placed`), or there was no room for it and it is
 * still in the hand (`refused`), or the deep has given it back to the hand (`returned`).
 */
export interface BoulderEvent {
  readonly type: 'lifted' | 'placed' | 'refused' | 'returned';
}

/**
 * A reef seed has been planted, or taken out again (`uprooted`), or there was no room for it and it is still
 * in the hand (`crowded`), or the deep has taken its reef and the seed is in the hand (`washed`).
 */
export interface SeedEvent {
  readonly type: 'planted' | 'uprooted' | 'crowded' | 'washed';
}

/** Reefs have made `pearls` in this step. A hard surge has chipped `chips` of them. */
export interface PearlEvent {
  readonly type: 'pearl';
  readonly pearls: number;
  readonly chips: number;
  /** The middle of the last reef that made any. */
  readonly x: number;
  readonly z: number;
}

/**
 * What happens in hamlet number `hamlet`, counted from the first on this coast: its bell has struck once (`bell`),
 * the last of its people have gone (`left`), or its last building has fallen (`fallen`).
 */
export interface HamletEvent {
  readonly type: 'bell' | 'left' | 'fallen';
  readonly hamlet: number;
}

/** Hamlet number `hamlet` has left keepsake number `keepsake` behind, which had not been found. */
export interface KeepsakeEvent {
  readonly type: 'keepsake';
  readonly keepsake: number;
  readonly hamlet: number;
}

/** Something that happened, for the UI, audio and hints. */
export type SimEvent =
  | BuyEvent | SlabEvent | LayerEvent | RhythmEvent | BoulderEvent | SeedEvent | PearlEvent | HamletEvent
  | KeepsakeEvent;

const LIFTED: BoulderEvent = { type: 'lifted' };
const PLACED: BoulderEvent = { type: 'placed' };
const REFUSED: BoulderEvent = { type: 'refused' };
const RETURNED: BoulderEvent = { type: 'returned' };
const PLANTED: SeedEvent = { type: 'planted' };
const UPROOTED: SeedEvent = { type: 'uprooted' };
const CROWDED: SeedEvent = { type: 'crowded' };
const WASHED: SeedEvent = { type: 'washed' };

type Writable<T> = { -readonly [K in keyof T]: T[K] };

export class Sim {
  readonly state: GameState;
  private readonly content: Content;
  private readonly tuning: Tuning;
  private readonly waterScratch: WaterScratch = createWaterScratch();
  private readonly cloudScratch: CloudScratch = createCloudScratch();
  private readonly slabScratch: SlabScratch = createSlabScratch();
  private readonly loosened: Loosened = createLoosened();
  private readonly awake: Awake = createAwake();
  private readonly beams: Beams = createBeams();
  private readonly events: SimEvent[] = [];
  // At most one of each happens in a step, so one object of each is enough.
  private readonly slabEvent: Writable<SlabEvent> = { type: 'slab', columns: 0, x: 0, z: 0 };
  private readonly layerEvent: Writable<LayerEvent> = { type: 'layer', layer: 0 };
  private readonly rhythmEvent: Writable<RhythmEvent> = { type: 'hit', steps: 0 };
  private readonly pearlEvent: Writable<PearlEvent> = { type: 'pearl', pearls: 0, chips: 0, x: 0, z: 0 };
  private readonly bellEvent: Writable<HamletEvent> = { type: 'bell', hamlet: 0 };
  private readonly leftEvent: Writable<HamletEvent> = { type: 'left', hamlet: 0 };
  private readonly fallenEvent: Writable<HamletEvent> = { type: 'fallen', hamlet: 0 };
  private readonly hamletNews: HamletNews;
  /** As many as a step can find. */
  private readonly keepsakeEvents: readonly Writable<KeepsakeEvent>[];
  private readonly reefNews: ReefNews = createReefNews();
  // One for each upgrade, as several can be bought in a step.
  private readonly buyEvents: readonly Writable<BuyEvent>[];

  constructor(content: Content, state: GameState) {
    this.content = content;
    this.hamletNews = createHamletNews(content);
    this.keepsakeEvents = Array.from(
      { length: content.keepsakes.total }, () => ({ type: 'keepsake', keepsake: 0, hamlet: 0 }),
    );
    this.tuning = createTuning(content);
    this.tuning.follow(state);
    this.state = state;
    this.buyEvents = content.upgrades.list.map(({ id }) => ({ type: 'bought', id, level: 0 }));
  }

  /** The numbers of the sea as the upgrades have made them, up to the last step. */
  get numbers(): Content {
    return this.tuning.numbers;
  }

  /**
   * Always exactly 1/60 s. The list it returns and the events in it are reused, so read them before
   * the next step.
   */
  step(input: MoonInput, commands: readonly Command[]): readonly SimEvent[] {
    const { tuning, state, awake, events, slabEvent, layerEvent, rhythmEvent } = this;
    const { resonance } = state;
    events.length = 0;
    state.tick++;
    // First, so that what is bought counts from this step on.
    for (let k = 0; k < commands.length; k++) {
      const command = commands[k]!;
      if (command.type === 'buy') this.purchase(command.id);
    }
    tuning.follow(state);
    const content = tuning.numbers;
    for (let k = 0; k < commands.length; k++) this.carry(commands[k]!, content);
    const hand = state.placed.hand;
    const planted = plantedSeeds(state);
    wakeTiles(state, content.sleep, awake);
    const { memory } = content;
    const repeats = repeatSwing(state, memory, input);
    stepMoon(state.moon, content.moon, input, state.tick, repeats);
    if (memory.unlocked) recordSwing(state, memory);
    const { pull } = content.moon;
    const strength = strengthOf(pull, state.multiplier);
    aimBeams(state, content.boulders, this.beams);
    slowWater(state, content.hamlets);
    stepWater(state.world, state.moon, content.water, pull, strength, this.waterScratch, awake, this.beams);
    rollPlaced(state, content.boulders);
    stepCloud(state.world, content.cloud, content.water, this.cloudScratch);
    // Of the moon, resonance is told only the column to measure the slosh time at, and whether the streak is held.
    const column = Math.max(0, Math.min(NX - 1, Math.round(state.moon.x)));
    holdStreak(state, memory, content.resonance.streak.stepsPerLevel);
    const beat = stepResonance(resonance, state.world, column, state.tick, content.resonance, repeats);
    state.multiplier = multiplierOf(resonance, content.resonance);
    if (beat !== null) {
      rhythmEvent.type = beat;
      rhythmEvent.steps = resonance.steps;
      events.push(rhythmEvent);
    }
    const { reefNews, pearlEvent } = this;
    stepReefs(state, content, reefNews);
    if (reefNews.pearls > 0) {
      pearlEvent.pearls = reefNews.pearls;
      pearlEvent.chips = reefNews.chips;
      pearlEvent.x = reefNews.x;
      pearlEvent.z = reefNews.z;
      events.push(pearlEvent);
    }
    stepErosion(state, content, awake);
    stepCrabs(state, content, this.loosened);
    stepSand(state, content.sand, awake, this.loosened.ease);
    const columns = stepSlabs(state, content, this.slabScratch);
    if (columns > 0) {
      const first = this.slabScratch.group[0]!;
      slabEvent.columns = columns;
      slabEvent.x = first % NX;
      slabEvent.z = Math.floor(first / NX);
      events.push(slabEvent);
    }
    const { hamletNews, bellEvent, leftEvent, fallenEvent } = this;
    stepHamlets(state, content, hamletNews);
    if (hamletNews.struck >= 0) {
      bellEvent.hamlet = hamletNews.struck;
      events.push(bellEvent);
    }
    if (hamletNews.left >= 0) {
      leftEvent.hamlet = hamletNews.left;
      events.push(leftEvent);
    }
    if (hamletNews.fallen >= 0) {
      fallenEvent.hamlet = hamletNews.fallen;
      events.push(fallenEvent);
    }
    const { finds } = hamletNews;
    for (let n = 0; n < finds.count; n++) {
      const event = this.keepsakeEvents[n]!;
      event.keepsake = finds.keepsake[n]!;
      event.hamlet = finds.hamlet[n]!;
      events.push(event);
    }
    breakPosts(state, content);
    stepBuildings(state, content);
    stepWood(state, content);
    stepBed(state.world, content.bed);
    if (stepCoast(state, content)) {
      layerEvent.layer = state.layer;
      events.push(layerEvent);
    }
    if (state.placed.hand > hand) events.push(RETURNED);
    if (plantedSeeds(state) < planted) events.push(WASHED);
    countCalm(state, content, this.waterScratch, awake);
    return events;
  }

  private carry(command: Command, { boulders, reef }: Content): void {
    const { state, events } = this;
    if (command.type === 'lift') {
      if (pickUp(state, boulders, command.x, command.z)) events.push(LIFTED);
    } else if (command.type === 'place') {
      events.push(putDown(state, boulders, command.x, command.z) ? PLACED : REFUSED);
    } else if (command.type === 'plant') {
      events.push(plant(state, reef, command.x, command.z) ? PLANTED : CROWDED);
    } else if (command.type === 'uproot') {
      if (uproot(state, reef, command.x, command.z)) events.push(UPROOTED);
    }
  }

  private purchase(id: string): void {
    const { state, events } = this;
    const { upgrades } = this.content;
    const row = buy(state, upgrades, id);
    if (row < 0) return;
    const event = this.buyEvents[row]!;
    event.level = levelOf(state, id);
    events.push(event);
  }
}
