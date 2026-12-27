import type { SimEvent } from '../sim/sim';
import type { GameState } from '../sim/state';
import type { EffectsContent, SeaLook } from './content';

/** Glow, flash, shake and the light of the sky. They follow what happens in the game and are not part of its state. */
export class Effects {
  /** How much the sea glows, from 0 to 1. */
  glow = 0;
  /** 1 when a crest has just counted, then fading. */
  flash = 0;
  /** How far the moon has turned to the colour of the glow, because it repeats the player's swing. */
  repeat = 0;
  /** Pixels. */
  shake = 0;
  /** The light of the sky: red, green and blue. */
  readonly light = new Float32Array(3);
  /** The same without the lift that a new layer gives it. */
  private readonly sky = new Float32Array(3);
  /** 1 just after the coast has entered a new layer, then fading. */
  private lift = 0;
  private readonly content: EffectsContent;
  private readonly look: SeaLook;

  /** `layer` is the one the coast is in now. */
  constructor(content: EffectsContent, look: SeaLook, layer: number) {
    this.content = content;
    this.look = look;
    this.sky.set(look.layers[layer]!.light);
    this.light.set(this.sky);
  }

  /** Follows one step of the game. Only slabs between columns `from` and `to` shake the picture. */
  step(state: GameState, events: readonly SimEvent[], from: number, to: number): void {
    const { glow, flash, repeat, shake, newLayer } = this.content;
    this.flash *= flash.keep;
    for (const event of events) {
      if (event.type === 'layer') this.lift = 1;
      if (event.type === 'hit' || event.type === 'miss') this.flash = 1;
      if (event.type !== 'slab' || event.columns <= shake.minColumns) continue;
      if (event.x < from || event.x >= to) continue;
      const size = Math.min(1, event.columns / shake.fullAt);
      this.shake = Math.max(this.shake, shake.base + shake.size * size);
    }
    this.shake *= shake.keep;
    const target = Math.min(1, state.resonance.steps / glow.fullAt);
    this.glow += (target - this.glow) * glow.ease;
    this.repeat += ((state.memory.playing ? repeat.tint : 0) - this.repeat) * repeat.ease;
    // The lift comes and goes softly: it is 0 both at the start and at the end.
    this.lift *= newLayer.keep;
    const lift = 1 + newLayer.lift * 4 * this.lift * (1 - this.lift);
    const { light } = this.look.layers[state.layer]!;
    for (let k = 0; k < 3; k++) {
      this.sky[k]! += (light[k]! - this.sky[k]!) * newLayer.ease;
      this.light[k] = this.sky[k]! * lift;
    }
  }
}
