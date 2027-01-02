import { DT, MOON_Y } from '../sim/constants';
import type { SecondContent } from '../sim/content';
import { orbitWithin } from '../sim/second';
import type { Command } from '../sim/sim';
import type { GameState } from '../sim/state';
import type { ScreenContent } from './content';
import type { Ring } from './controls';

/** What a hand on the circle needs to know of the picture. The camera is one. */
export interface SkySight {
  /** The middle column of the view. */
  readonly middle: number;
  /** The column and row that a place in the window shows at a height. */
  pick(px: number, py: number, out: Float64Array, height: number): void;
}

export interface OrbitActions {
  /** Asks the simulation for something, in its next step. */
  ask(command: Command): void;
  /** The player has begun or ended to edit the circle. */
  editing(on: boolean): void;
}

/**
 * The circle of the second moon under the player's hand. A press inside it moves it and one on its edge sizes it, and a
 * press anywhere else is for the first moon, as ever. Nothing here changes the state: what the player wants goes to the
 * simulation as one command when they let go, and until then it is only drawn.
 */
export class Orbit implements Ring {
  /** Whether the circle is being edited. */
  editing = false;
  /** The circle as the player has it in the hand now: column, row and how wide. */
  readonly shown = new Float64Array(3);
  /** What a press holds, or null. */
  private grip: 'middle' | 'edge' | null = null;
  /** The circle when it was pressed, and where that was. */
  private readonly from = new Float64Array(3);
  private grabX = 0;
  private grabZ = 0;
  private grabFar = 0;
  /** Where the press is in the window. */
  private px = 0;
  private py = 0;
  /** The keyboard has moved it, and it has not been asked for yet. */
  private nudged = false;
  private readonly found = new Float64Array(2);
  private readonly height: number;

  private readonly state: GameState;
  private readonly sight: SkySight;
  private readonly limits: SecondContent['orbit'];
  private readonly content: ScreenContent['controls']['orbit'];
  private readonly actions: OrbitActions;

  /** `above` is how far the circle is drawn over the height of the first moon. */
  constructor(
    state: GameState, sight: SkySight, limits: SecondContent['orbit'], above: number,
    content: ScreenContent['controls']['orbit'], actions: OrbitActions,
  ) {
    this.state = state;
    this.sight = sight;
    this.limits = limits;
    this.height = MOON_Y + above;
    this.content = content;
    this.actions = actions;
  }

  /** Begins or ends to edit. A circle out of view is offered where the player is, and stays there only if they take it. */
  toggle(on = !this.editing): void {
    if (on === this.editing || (on && this.state.second.out === 0)) return;
    if (!on) this.put();
    this.grip = null;
    this.nudged = false;
    this.editing = on;
    if (on) {
      const { wantX, wantZ, wantRadius } = this.state.second;
      const { middle } = this.sight;
      const inView = Math.abs(wantX - middle) <= this.content.inView;
      this.fit(inView ? wantX : middle, wantZ, wantRadius);
    }
    this.actions.editing(on);
  }

  press(px: number, py: number): boolean {
    if (!this.editing) return false;
    this.px = px;
    this.py = py;
    this.sight.pick(px, py, this.found, this.height);
    const [x, z, radius] = this.shown as unknown as [number, number, number];
    const acrossX = this.found[0]! - x;
    const acrossZ = this.found[1]! - z;
    const far = Math.hypot(acrossX, acrossZ);
    const { inside, reach } = this.content;
    if (far > radius + reach) return false;
    this.grip = far <= radius * inside ? 'middle' : 'edge';
    this.from.set(this.shown);
    this.grabX = acrossX;
    this.grabZ = acrossZ;
    this.grabFar = far - radius;
    return true;
  }

  move(px: number, py: number): void {
    this.px = px;
    this.py = py;
    this.follow();
  }

  /** The view can slide under a hand that is still, so the circle goes to it again. */
  follow(): void {
    if (this.grip === null) return;
    this.sight.pick(this.px, this.py, this.found, this.height);
    const [x, z] = this.found as unknown as [number, number];
    const [fromX, fromZ, radius] = this.from as unknown as [number, number, number];
    if (this.grip === 'middle') this.fit(x - this.grabX, z - this.grabZ, radius);
    else this.fit(fromX, fromZ, Math.hypot(x - fromX, z - fromZ) - this.grabFar);
  }

  /** Lets it go where it is. */
  put(): void {
    if (this.grip === null && !this.nudged) return;
    this.grip = null;
    this.nudged = false;
    const { wantX, wantZ, wantRadius } = this.state.second;
    const [x, z, radius] = this.shown as unknown as [number, number, number];
    if (x === wantX && z === wantZ && radius === wantRadius) return;
    this.actions.ask({ type: 'orbit', x, z, radius });
  }

  /** The browser took the press away, so the circle is where it was. */
  drop(): void {
    if (this.grip === null) return;
    this.grip = null;
    this.shown.set(this.from);
  }

  /** One step of the keyboard: -1, 0 or 1 along the coast, toward the cliff, and wider. It is asked for once no key is down. */
  nudge(along: number, across: number, wider: number): void {
    if (this.grip !== null) return;
    if (along === 0 && across === 0 && wider === 0) return this.put();
    const step = this.content.keySpeed * DT;
    const [x, z, radius] = this.shown as unknown as [number, number, number];
    this.fit(x + along * step, z + across * step, radius + wider * step);
    this.nudged = true;
  }

  private fit(x: number, z: number, radius: number): void {
    orbitWithin(this.limits, x, z, radius, this.shown);
  }
}
