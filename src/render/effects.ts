import type { SimEvent } from '../sim/sim';
import type { GameState } from '../sim/state';
import type { EffectsContent } from './content';

/** Glow, flash and shake. They follow what happens in the game and are not part of its state. */
export class Effects {
  /** How much the sea glows, from 0 to 1. */
  glow = 0;
  /** 1 when a crest has just counted, then fading. */
  flash = 0;
  /** Pixels. */
  shake = 0;
  private readonly content: EffectsContent;

  constructor(content: EffectsContent) {
    this.content = content;
  }

  /** Follows one step of the game. Only slabs between columns `from` and `to` shake the picture. */
  step(state: GameState, events: readonly SimEvent[], from: number, to: number): void {
    const { glow, flash, shake } = this.content;
    this.flash *= flash.keep;
    for (const event of events) {
      if (event.type === 'hit' || event.type === 'miss') this.flash = 1;
      if (event.type !== 'slab' || event.columns <= shake.minColumns) continue;
      if (event.x < from || event.x >= to) continue;
      const size = Math.min(1, event.columns / shake.fullAt);
      this.shake = Math.max(this.shake, shake.base + shake.size * size);
    }
    this.shake *= shake.keep;
    const target = Math.min(1, state.resonance.steps / glow.fullAt);
    this.glow += (target - this.glow) * glow.ease;
  }
}
