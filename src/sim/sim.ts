import { stepBed } from './bed';
import { stepBuildings } from './buildings';
import { createSlabScratch, stepErosion, stepSlabs, type SlabScratch } from './cliff';
import { createCloudScratch, stepCloud, type CloudScratch } from './cloud';
import { stepCoast } from './coast';
import { createCrossingNews, setBasin, stepCrossing, type CrossingNews } from './crossing';
import { NX } from './constants';
import type { Content } from './content';
import { stepFlick } from './flick';
import type { Finds } from './keepsakes';
import { createHamletNews, stepHamlets, type HamletNews } from './hamlets';
import { breakPosts, slowWater } from './jetties';
import {
  clearInKelp, createKelpNews, liftKelp, plantKelp, slowInKelp, stepKelp, type KelpNews,
} from './kelp';
import { holdStreak, recordSwing, repeatSwing } from './memory';
import { stepMoon, strengthOf, type MoonInput } from './moon';
import { multiplierOf, stepResonance, type Beat } from './resonance';
import { aimBeams, createBeams, pickUp, putDown, rollPlaced, type Beams } from './placed';
import { createReefNews, plant, plantedSeeds, stepReefs, uproot, type ReefNews } from './reefs';
import { layBall, liftBall } from './ball';
import { stepRegrowth } from './regrowth';
import { aimPulls, createPulls, liftOf, noteCrest, setOrbit, stepSecond, type Pulls } from './second';
import { stepSill } from './sill';
import { stepAbrasives } from './stone-steps';
import { stepSand } from './sand';
import { countCalm, createAwake, wakeTiles, type Awake } from './sleep';
import type { GameState } from './state';
import { aimSwell, createSwell, type Swell } from './swell';
import { createTuning, type Tuning } from './tuning';
import { buy, levelOf } from './upgrades';
import { FALLS, STANDS } from './wall';
import { createBasin, createWaterScratch, stepWater, type Basin, type WaterScratch } from './water';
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

/** The same with the iron ball, once it is bought. See ball.ts. */
export interface BallCommand {
  readonly type: 'liftBall' | 'placeBall';
  readonly x: number;
  readonly z: number;
}

/** Plants a patch of kelp from the hand, or takes the one there into the hand. See kelp.ts. */
export interface KelpCommand {
  readonly type: 'plantKelp' | 'liftKelp';
  readonly x: number;
  readonly z: number;
}

/** Gives the second moon a circle around column `x`, row `z`, or as near to that as there can be. See second.ts. */
export interface OrbitCommand {
  readonly type: 'orbit';
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export type Command =
  | BuyCommand | LiftCommand | PlaceCommand | PlantCommand | UprootCommand | BallCommand | KelpCommand | OrbitCommand;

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

/** The same as with a boulder has happened to the iron ball. */
export interface BallEvent {
  readonly type: 'ballLifted' | 'ballPlaced' | 'ballRefused' | 'ballReturned';
}

/**
 * The same as with a boulder has happened to a patch of kelp. One also returns to the hand when rock comes to lie on it.
 * Or water has torn some of it loose (`kelpTorn`).
 */
export interface KelpEvent {
  readonly type: 'kelpLifted' | 'kelpPlanted' | 'kelpRefused' | 'kelpReturned' | 'kelpTorn';
}

/** A crest has released the charge of the kelp at column `x`, row `z`, and `steps` is how long the streak is now. */
export interface GlowEvent {
  readonly type: 'glow';
  readonly steps: number;
  readonly x: number;
  readonly z: number;
}

/** The player has given the second moon another circle. */
export interface OrbitEvent {
  readonly type: 'orbited';
}

/**
 * The strong crest that has just reached the coast was thrown by both moons. It comes before or without a `RhythmEvent`
 * of the same crest. What such water strikes can ask `isSpringTide` in second.ts in every step.
 */
export interface SpringEvent {
  readonly type: 'spring';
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

/**
 * Hamlet number `hamlet` has left keepsake number `keepsake` behind, which had not been found. It is `NO_HAMLET` when
 * the keepsake came out with the wall.
 */
export interface KeepsakeEvent {
  readonly type: 'keepsake';
  readonly keepsake: number;
  readonly hamlet: number;
}

/**
 * What happens at the wall: it can be hurt from now on (`cracks`), strong crest number `crests` in a row has hurt it
 * (`struck`), the row has ended (`heals`), it falls (`falls`), or the link has hit the sea bed (`link`).
 */
export interface WallEvent {
  readonly type: 'cracks' | 'struck' | 'heals' | 'falls' | 'link';
  readonly crests: number;
}

/** The coast of sea number `sea` begins to come in (`opens`), or is there (`arrives`). */
export interface SeaEvent {
  readonly type: 'opens' | 'arrives';
  readonly sea: number;
}

/** Something that happened, for the UI, audio and hints. */
export type SimEvent =
  | BuyEvent | SlabEvent | LayerEvent | RhythmEvent | BoulderEvent | SeedEvent | PearlEvent | HamletEvent
  | KeepsakeEvent | WallEvent | SeaEvent | BallEvent | KelpEvent | GlowEvent | OrbitEvent | SpringEvent;

const LIFTED: BoulderEvent = { type: 'lifted' };
const PLACED: BoulderEvent = { type: 'placed' };
const REFUSED: BoulderEvent = { type: 'refused' };
const RETURNED: BoulderEvent = { type: 'returned' };
const PLANTED: SeedEvent = { type: 'planted' };
const UPROOTED: SeedEvent = { type: 'uprooted' };
const CROWDED: SeedEvent = { type: 'crowded' };
const WASHED: SeedEvent = { type: 'washed' };

const BALL_LIFTED: BallEvent = { type: 'ballLifted' };
const BALL_PLACED: BallEvent = { type: 'ballPlaced' };
const BALL_REFUSED: BallEvent = { type: 'ballRefused' };
const BALL_RETURNED: BallEvent = { type: 'ballReturned' };

const KELP_LIFTED: KelpEvent = { type: 'kelpLifted' };
const KELP_PLANTED: KelpEvent = { type: 'kelpPlanted' };
const KELP_REFUSED: KelpEvent = { type: 'kelpRefused' };
const KELP_RETURNED: KelpEvent = { type: 'kelpReturned' };
const KELP_TORN: KelpEvent = { type: 'kelpTorn' };

const ORBITED: OrbitEvent = { type: 'orbited' };
const SPRING: SpringEvent = { type: 'spring' };

type Writable<T> = { -readonly [K in keyof T]: T[K] };

export class Sim {
  readonly state: GameState;
  /** The sea it began in and those behind it, each with what the upgrades make of its numbers. */
  private readonly seas: readonly { readonly content: Content; readonly tuning: Tuning }[];
  private content: Content;
  private tuning: Tuning;
  private readonly waterScratch: WaterScratch = createWaterScratch();
  private readonly cloudScratch: CloudScratch = createCloudScratch();
  private readonly slabScratch: SlabScratch = createSlabScratch();
  private readonly awake: Awake = createAwake();
  private readonly beams: Beams = createBeams();
  private readonly swell: Swell = createSwell();
  private readonly pulls: Pulls = createPulls();
  /** What the second moon raises is not the player's doing. */
  private readonly hers = (x: number, from: number, to: number, out: Float64Array): void => {
    out[0] = liftOf(this.pulls, x, (from + to) / 2);
  };
  private readonly basin: Basin = createBasin();
  private readonly events: SimEvent[] = [];
  // At most one of each happens in a step, so one object of each is enough.
  private readonly slabEvent: Writable<SlabEvent> = { type: 'slab', columns: 0, x: 0, z: 0 };
  private readonly layerEvent: Writable<LayerEvent> = { type: 'layer', layer: 0 };
  private readonly rhythmEvent: Writable<RhythmEvent> = { type: 'hit', steps: 0 };
  private readonly pearlEvent: Writable<PearlEvent> = { type: 'pearl', pearls: 0, chips: 0, x: 0, z: 0 };
  private readonly glowEvent: Writable<GlowEvent> = { type: 'glow', steps: 0, x: 0, z: 0 };
  private readonly bellEvent: Writable<HamletEvent> = { type: 'bell', hamlet: 0 };
  private readonly leftEvent: Writable<HamletEvent> = { type: 'left', hamlet: 0 };
  private readonly fallenEvent: Writable<HamletEvent> = { type: 'fallen', hamlet: 0 };
  private readonly crossingNews: CrossingNews;
  private readonly wallEvent: Writable<WallEvent> = { type: 'cracks', crests: 0 };
  private readonly linkEvent: Writable<WallEvent> = { type: 'link', crests: 0 };
  private readonly seaEvent: Writable<SeaEvent> = { type: 'opens', sea: 0 };
  private readonly hamletNews: HamletNews;
  /** As many as a step can find. */
  private readonly keepsakeEvents: readonly Writable<KeepsakeEvent>[];
  private readonly reefNews: ReefNews = createReefNews();
  private readonly kelpNews: KelpNews = createKelpNews();
  // One for each upgrade, as several can be bought in a step.
  private readonly buyEvents: readonly Writable<BuyEvent>[];

  constructor(content: Content, state: GameState) {
    const seas: { content: Content; tuning: Tuning }[] = [];
    // All of them now, so that a crossing need not wait for anything to be made.
    for (let sea: Content | null = content; sea; sea = sea.next) seas.push({ content: sea, tuning: createTuning(sea) });
    this.seas = seas;
    this.crossingNews = createCrossingNews(content);
    this.hamletNews = createHamletNews(content);
    this.keepsakeEvents = Array.from(
      { length: content.keepsakes.total }, () => ({ type: 'keepsake', keepsake: 0, hamlet: 0 }),
    );
    this.state = state;
    ({ content: this.content, tuning: this.tuning } = this.here());
    this.tuning.follow(state);
    this.buyEvents = content.upgrades.list.map(({ id }) => ({ type: 'bought', id, level: 0 }));
  }

  /** What there is of the sea that the state is in. */
  private here(): { readonly content: Content; readonly tuning: Tuning } {
    const { seas, state } = this;
    return seas[state.sea - seas[0]!.content.sea]!;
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
    const { state, awake, basin, events, slabEvent, layerEvent, rhythmEvent } = this;
    // A crossing goes on to the next sea, and a save that is loaded can be in any.
    if (state.sea !== this.content.sea) ({ content: this.content, tuning: this.tuning } = this.here());
    const { tuning } = this;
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
    const standing = state.kelp.count;
    const { abrasives } = state;
    const ballOut = abrasives.ball.out === 1;
    // Nothing sleeps while the wall falls and the next coast comes in.
    const stands = state.crossing.stage === STANDS;
    if (!stands) state.calm.fill(0);
    wakeTiles(state, content.sleep, awake);
    setBasin(state, content, basin);
    const { memory } = content;
    stepFlick(state.flick, state.moon, content.moon, state.sea, input);
    const repeats = repeatSwing(state, memory, input);
    stepMoon(state.moon, content.moon, input, state.tick, repeats);
    if (memory.unlocked) recordSwing(state, memory);
    const { pull } = content.moon;
    const strength = strengthOf(pull, state.multiplier);
    const { second } = content;
    stepSecond(state, second);
    const { pulls } = this;
    aimPulls(state, second, pull, strength, pulls);
    aimBeams(state, content.boulders, this.beams);
    slowWater(state, content.hamlets);
    slowInKelp(state, content.kelp);
    aimSwell(state, content, this.swell);
    stepWater(
      state.world, state.moon, content.water, pull, strength, this.waterScratch, awake, this.beams, basin, this.swell,
      pulls,
    );
    rollPlaced(state, content.boulders);
    stepCloud(state.world, content.cloud, content.water, this.cloudScratch, basin.rows);
    clearInKelp(state, content.kelp, content.cloud.least);
    // Of the moon, resonance is told only the column to measure the slosh time at, and whether the streak is held.
    const column = Math.max(0, Math.min(NX - 1, Math.round(state.moon.x)));
    holdStreak(state, memory, content.resonance.streak.stepsPerLevel);
    // Until there is a coast again no crest can reach one, and the streak waits.
    const echoes = state.second.echo > 0;
    const beat = stands
      ? stepResonance(resonance, state.world, column, state.tick, content.resonance, repeats, echoes, pulls.any ? this.hers : null)
      : null;
    if (resonance.lastCrest === state.tick && noteCrest(state, second)) events.push(SPRING);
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
    const { kelpNews, glowEvent } = this;
    stepKelp(state, content, repeats, kelpNews);
    if (kelpNews.torn > 0) events.push(KELP_TORN);
    if (kelpNews.steps > 0) {
      state.multiplier = multiplierOf(resonance, content.resonance);
      glowEvent.steps = resonance.steps;
      glowEvent.x = kelpNews.x;
      glowEvent.z = kelpNews.z;
      events.push(glowEvent);
    }
    // What falls with the wall is not worn any more.
    if (state.crossing.stage !== FALLS) stepErosion(state, content, awake);
    stepAbrasives(state, content);
    stepSand(state, content.sand, awake);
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
    this.tellFinds(hamletNews.finds);
    breakPosts(state, content);
    stepBuildings(state, content);
    stepWood(state, content);
    stepRegrowth(state, content);
    stepSill(state, content);
    stepBed(state.world, content.bed, abrasives.raised);
    if (stands && stepCoast(state, content)) {
      layerEvent.layer = state.layer;
      events.push(layerEvent);
    }
    this.cross(content, beat);
    if (state.placed.hand > hand) events.push(RETURNED);
    if (plantedSeeds(state) < planted) events.push(WASHED);
    if (state.kelp.count < standing) events.push(KELP_RETURNED);
    if (ballOut && abrasives.ball.out === 0) events.push(BALL_RETURNED);
    countCalm(state, content, this.waterScratch, awake, basin);
    return events;
  }

  private tellFinds({ count, keepsake, hamlet }: Finds): void {
    for (let n = 0; n < count; n++) {
      const event = this.keepsakeEvents[n]!;
      event.keepsake = keepsake[n]!;
      event.hamlet = hamlet[n]!;
      this.events.push(event);
    }
  }

  /** The wall, and the way to the next sea. */
  private cross(content: Content, beat: Beat | null): void {
    const { state, events, crossingNews: news, wallEvent, linkEvent, seaEvent } = this;
    stepCrossing(state, content, beat, news);
    if (news.ready || news.struck > 0 || news.healed) {
      wallEvent.type = news.falls ? 'falls' : news.ready ? 'cracks' : news.healed ? 'heals' : 'struck';
      wallEvent.crests = news.struck;
      events.push(wallEvent);
    }
    // No hamlet falls in the same step, because none is left by then.
    if (news.finds.count > 0) this.tellFinds(news.finds);
    if (news.landed) events.push(linkEvent);
    if (!news.opens && !news.arrives) return;
    seaEvent.type = news.opens ? 'opens' : 'arrives';
    seaEvent.sea = state.sea;
    events.push(seaEvent);
  }

  private carry(command: Command, { boulders, reef, abrasives, kelp, second }: Content): void {
    const { state, events } = this;
    if (command.type === 'lift') {
      if (pickUp(state, boulders, command.x, command.z)) events.push(LIFTED);
    } else if (command.type === 'place') {
      events.push(putDown(state, boulders, command.x, command.z) ? PLACED : REFUSED);
    } else if (command.type === 'plant') {
      events.push(plant(state, reef, command.x, command.z) ? PLANTED : CROWDED);
    } else if (command.type === 'uproot') {
      if (uproot(state, reef, command.x, command.z)) events.push(UPROOTED);
    } else if (command.type === 'liftBall') {
      if (liftBall(state, abrasives.ball, command.x, command.z)) events.push(BALL_LIFTED);
    } else if (command.type === 'placeBall') {
      events.push(layBall(state, abrasives.ball, command.x, command.z) ? BALL_PLACED : BALL_REFUSED);
    } else if (command.type === 'liftKelp') {
      if (liftKelp(state, command.x, command.z)) events.push(KELP_LIFTED);
    } else if (command.type === 'plantKelp') {
      events.push(plantKelp(state, kelp, command.x, command.z) ? KELP_PLANTED : KELP_REFUSED);
    } else if (command.type === 'orbit') {
      if (setOrbit(state, second, command.x, command.z, command.radius)) events.push(ORBITED);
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
