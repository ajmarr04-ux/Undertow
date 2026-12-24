import { stepBed } from './bed';
import { createSlabScratch, stepErosion, stepSlabs, type SlabScratch } from './cliff';
import { stepCoast } from './coast';
import { NX } from './constants';
import type { Content } from './content';
import { stepMoon, type MoonInput } from './moon';
import { stepSand } from './sand';
import type { GameState } from './state';
import { createWaterScratch, stepWater, type WaterScratch } from './water';

/** Something the player buys or places. There is nothing yet. */
export type Command = never;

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

/** Something that happened, for the UI, audio and hints. */
export type SimEvent = SlabEvent | LayerEvent;

type Writable<T> = { -readonly [K in keyof T]: T[K] };

export class Sim {
  readonly state: GameState;
  private readonly content: Content;
  private readonly waterScratch: WaterScratch = createWaterScratch();
  private readonly slabScratch: SlabScratch = createSlabScratch();
  private readonly events: SimEvent[] = [];
  // At most one of each happens in a step, so one object of each is enough.
  private readonly slabEvent: Writable<SlabEvent> = { type: 'slab', columns: 0, x: 0, z: 0 };
  private readonly layerEvent: Writable<LayerEvent> = { type: 'layer', layer: 0 };

  constructor(content: Content, state: GameState) {
    this.content = content;
    this.state = state;
  }

  /**
   * Always exactly 1/60 s. The list it returns and the events in it are reused, so read them before
   * the next step.
   */
  step(input: MoonInput, commands: readonly Command[]): readonly SimEvent[] {
    void commands;
    const { content, state, events, slabEvent, layerEvent } = this;
    events.length = 0;
    state.tick++;
    stepMoon(state.moon, content.moon, input, state.tick);
    const { pull } = content.moon;
    const strength = 1 + (state.multiplier - 1) * pull.perMultiplier;
    stepWater(state.world, state.moon, content.water, pull, strength, this.waterScratch);
    stepErosion(state, content);
    stepSand(state, content.sand);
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
    return events;
  }
}
