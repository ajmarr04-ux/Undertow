import { stepBed } from './bed';
import type { Content } from './content';
import { stepMoon, type MoonInput } from './moon';
import type { GameState } from './state';
import { createWaterScratch, stepWater, type WaterScratch } from './water';

/** Something the player buys or places. There is nothing yet. */
export type Command = never;

/** Something that happened, for the UI, audio and hints. There is nothing yet. */
export type SimEvent = never;

export class Sim {
  readonly state: GameState;
  private readonly content: Content;
  private readonly waterScratch: WaterScratch = createWaterScratch();
  private readonly events: SimEvent[] = [];

  constructor(content: Content, state: GameState) {
    this.content = content;
    this.state = state;
  }

  /** Always exactly 1/60 s. The list it returns is reused, so read it before the next step. */
  step(input: MoonInput, commands: readonly Command[]): readonly SimEvent[] {
    void commands;
    const { content, state } = this;
    this.events.length = 0;
    state.tick++;
    stepMoon(state.moon, content.moon, input, state.tick);
    stepWater(state.world, state.moon, content.water, content.moon.pull, this.waterScratch);
    stepBed(state.world, content.bed);
    return this.events;
  }
}
