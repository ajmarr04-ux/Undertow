import { DT } from '../sim/constants';
import type { EffectsContent } from './content';

/**
 * Points a system out in the bay, when the player touches its icon. It is only drawn: it knows
 * nothing of the state.
 */
export class Pulse {
  /** The system that is pointed out, or null. */
  system: string | null = null;
  private done = 0;
  private readonly content: EffectsContent['pulse'];

  constructor(content: EffectsContent['pulse']) {
    this.content = content;
  }

  start(system: string): void {
    this.system = system;
    this.done = 0;
  }

  /** Goes on by one step of the game. */
  step(): void {
    if (this.system === null) return;
    this.done += DT / this.content.seconds;
    if (this.done >= 1) this.system = null;
  }

  /** How strongly a system is lit now, from 0 to 1. With `still` it does not throb. */
  of(system: string, still: boolean): number {
    if (this.system !== system) return 0;
    if (still) return 1;
    return Math.sin(Math.PI * this.content.beats * this.done) ** 2;
  }
}
