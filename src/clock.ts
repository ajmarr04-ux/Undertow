import { DT } from './sim/constants';
import type { ScreenContent } from './ui/content';

/** Turns the time between frames into whole steps of the game. */
export class Clock {
  private readonly content: ScreenContent['loop'];
  private last: number | null = null;
  private waiting = 0;

  constructor(content: ScreenContent['loop']) {
    this.content = content;
  }

  /** Forgets the time. The next frame starts afresh, so time away is never played. */
  reset(): void {
    this.last = null;
    this.waiting = 0;
  }

  /** How many steps to take at the frame drawn at `now`, in milliseconds. */
  steps(now: number): number {
    const { maxCatchUp, slack } = this.content;
    const passed = this.last === null ? 0 : Math.max(0, now - this.last) / 1000;
    this.last = now;
    this.waiting = Math.min(maxCatchUp, this.waiting + passed);
    const steps = Math.floor((this.waiting + slack) / DT);
    this.waiting -= steps * DT;
    return steps;
  }
}
