import { stepBed } from './bed';
import { createSlabScratch, stepErosion, stepSlabs, type SlabScratch } from './cliff';
import { createCloudScratch, stepCloud, type CloudScratch } from './cloud';
import { stepCoast } from './coast';
import { NX } from './constants';
import type { Content } from './content';
import { createLoosened, stepCrabs, type Loosened } from './crabs';
import { stepMoon, strengthOf, type MoonInput } from './moon';
import { multiplierOf, stepResonance, type Beat } from './resonance';
import { aimBeams, createBeams, pickUp, putDown, rollPlaced, type Beams } from './placed';
import { stepSand } from './sand';
import { countCalm, createAwake, wakeTiles, type Awake } from './sleep';
import type { GameState } from './state';
import { createTuning, type Tuning } from './tuning';
import { buy, levelOf } from './upgrades';
import { createWaterScratch, stepWater, type WaterScratch } from './water';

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

export type Command = BuyCommand | LiftCommand | PlaceCommand;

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

/** Something that happened, for the UI, audio and hints. */
export type SimEvent = BuyEvent | SlabEvent | LayerEvent | RhythmEvent | BoulderEvent;

const LIFTED: BoulderEvent = { type: 'lifted' };
const PLACED: BoulderEvent = { type: 'placed' };
const REFUSED: BoulderEvent = { type: 'refused' };
const RETURNED: BoulderEvent = { type: 'returned' };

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
  // One for each upgrade, as several can be bought in a step.
  private readonly buyEvents: readonly Writable<BuyEvent>[];

  constructor(content: Content, state: GameState) {
    this.content = content;
    this.tuning = createTuning(content);
    this.state = state;
    this.buyEvents = content.upgrades.list.map(({ id }) => ({ type: 'bought', id, level: 0 }));
  }

  /** The numbers of the sea as the upgrades have made them, from the last step on. */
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
    wakeTiles(state, content.sleep, awake);
    stepMoon(state.moon, content.moon, input, state.tick);
    const { pull } = content.moon;
    const strength = strengthOf(pull, state.multiplier);
    aimBeams(state, content.boulders, this.beams);
    stepWater(state.world, state.moon, content.water, pull, strength, this.waterScratch, awake, this.beams);
    rollPlaced(state, content.boulders);
    stepCloud(state.world, content.cloud, content.water, this.cloudScratch);
    // All that resonance is told about the moon is the column to measure the slosh time at.
    const column = Math.max(0, Math.min(NX - 1, Math.round(state.moon.x)));
    const beat = stepResonance(resonance, state.world, column, state.tick, content.resonance);
    state.multiplier = multiplierOf(resonance, content.resonance);
    if (beat !== null) {
      rhythmEvent.type = beat;
      rhythmEvent.steps = resonance.steps;
      events.push(rhythmEvent);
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
    stepBed(state.world, content.bed);
    if (stepCoast(state, content)) {
      layerEvent.layer = state.layer;
      events.push(layerEvent);
    }
    if (state.placed.hand > hand) events.push(RETURNED);
    countCalm(state, content, this.waterScratch, awake);
    return events;
  }

  private carry(command: Command, { boulders }: Content): void {
    const { state, events } = this;
    if (command.type === 'lift') {
      if (pickUp(state, boulders, command.x, command.z)) events.push(LIFTED);
    } else if (command.type === 'place') {
      events.push(putDown(state, boulders, command.x, command.z) ? PLACED : REFUSED);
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
