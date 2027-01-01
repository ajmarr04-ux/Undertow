import type { SimEvent } from '../sim/sim';
import type { GameState } from '../sim/state';
import { STANDS } from '../sim/wall';
import type { EffectsContent, SeaLook } from './content';
import { LAYERS } from './shaders';

/** Glow, flash, shake and the light of the sky. They follow what happens in the game and are not part of its state. */
export class Effects {
  /** How much the sea glows, from 0 to 1. */
  glow = 0;
  /** 1 when a crest has just counted, then fading. */
  flash = 0;
  /** How far the moon has turned to the colour of the glow, because it repeats the player's swing. */
  repeat = 0;
  /** How brightly it shines through the cracks of the wall, from 0 to 1. */
  wall = 0;
  /** For each layer of the sea how brightly its seams glow, from 0 to 1. Below 0 in rock that has none. */
  readonly seams = new Float32Array(LAYERS).fill(-1);
  /** How much of the light that the links gave back the moon has: 1 for each. */
  moon: number;
  /** Pixels. */
  shake = 0;
  /** The light of the sky: red, green and blue. */
  readonly light = new Float32Array(3);
  /** The same without the lift that a new layer gives it. */
  private readonly sky = new Float32Array(3);
  /** 1 just after the coast has entered a new layer, then fading. */
  private lift = 0;
  private readonly content: EffectsContent;
  private look: SeaLook;

  /** `look` is that of the sea the coast is in, `layer` the one it is in now, and `links` how many have fallen. */
  constructor(content: EffectsContent, look: SeaLook, layer: number, links = 0) {
    this.moon = links;
    this.content = content;
    this.look = look;
    this.sky.set(look.layers[layer]!.light);
    this.light.set(this.sky);
    this.markSeams();
  }

  /** The coast is in another sea now. The light goes over to that. */
  enter(look: SeaLook): void {
    this.look = look;
    this.markSeams();
  }

  private markSeams(): void {
    for (let k = 0; k < LAYERS; k++) this.seams[k] = this.look.layers[k]?.hurtFrom === undefined ? -1 : 0;
  }

  /** Follows one step of the game. Only slabs between columns `from` and `to` shake the picture. */
  step(state: GameState, events: readonly SimEvent[], from: number, to: number): void {
    const { glow, flash, repeat, shake, newLayer, wall, moon, seams } = this.content;
    this.flash *= flash.keep;
    for (const event of events) {
      if (event.type === 'layer') this.lift = 1;
      if (event.type === 'hit' || event.type === 'miss') this.flash = 1;
      if (event.type === 'struck' || event.type === 'falls') this.wall = 1;
      if (event.type === 'struck') this.shake = Math.max(this.shake, wall.shake);
      if (event.type === 'falls' || event.type === 'link') this.shake = Math.max(this.shake, wall.fallShake);
      if (event.type !== 'slab' || event.columns <= shake.minColumns) continue;
      if (event.x < from || event.x >= to) continue;
      const size = Math.min(1, event.columns / shake.fullAt);
      this.shake = Math.max(this.shake, shake.base + shake.size * size);
    }
    this.shake *= shake.keep;
    const target = Math.min(1, state.resonance.steps / glow.fullAt);
    this.glow += (target - this.glow) * glow.ease;
    this.repeat += ((state.memory.playing ? repeat.tint : 0) - this.repeat) * repeat.ease;
    // It shines a little from the first, more once it can be hurt, and more with each crest that hurts it. Such a crest
    // makes it flare up. When it falls the light goes out.
    const { ready, crests, stage } = state.crossing;
    const strong = ready === 1 ? wall.ready + (1 - wall.ready) * (crests / wall.crests) : wall.closed;
    const open = stage === STANDS ? strong : 0;
    this.wall += (open - this.wall) * (open > this.wall ? wall.opens : wall.closes);
    for (let k = 0; k < LAYERS; k++) {
      const from = this.look.layers[k]?.hurtFrom;
      if (from === undefined) continue;
      const near = state.multiplier >= from ? 1 : (seams.below * (state.multiplier - 1)) / (from - 1);
      this.seams[k]! += (near - this.seams[k]!) * seams.ease;
    }
    this.moon += (state.sea - this.moon) * moon.ease;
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
