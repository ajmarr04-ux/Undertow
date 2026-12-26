import type { Held } from '../render/boulder-cubes';
import { NX } from '../sim/constants';
import type { Content } from '../sim/content';
import { gripAt, restFor } from '../sim/placed';
import type { Command } from '../sim/sim';
import type { GameState } from '../sim/state';
import type { Boulders } from './controls';
import type { ScreenContent } from './content';

/** What a boulder in the hand needs to know of the picture. The camera is one. */
export interface BedSight {
  ground(px: number, py: number, heightAt: (i: number) => number, out: Float64Array): boolean;
  project(x: number, y: number, row: number): { x: number; y: number };
  wander(columns: number): void;
}

export interface CarryActions {
  /** Asks the simulation for something, in its next step. */
  ask(command: Command): void;
  /** The numbers as the upgrades have made them. */
  numbers(): Content;
  /** There was a boulder, but the player has as many as there can be: `most`. */
  full(most: number): void;
  /** It could not land where it was let go. */
  noRoom(): void;
  /** The browser took the press away, so it was not let go anywhere. */
  kept(): void;
}

/**
 * The boulder that a press carries over the bed. The press itself is in controls.ts. Nothing here changes
 * the state: what it wants goes to the simulation as commands. While a boulder is carried the simulation
 * counts it as in the hand, so it is never lost, however the press ends.
 */
export class Carry implements Boulders {
  private readonly state: GameState;
  private readonly sight: BedSight;
  private readonly size: () => { readonly clientWidth: number; readonly clientHeight: number };
  private readonly content: ScreenContent['controls']['boulder'];
  private readonly actions: CarryActions;
  private carrying = false;
  /** Where the press is, and where it was when it took the boulder. */
  private x = 0;
  private y = 0;
  private startX = 0;
  private startY = 0;
  /** From the press to the boulder on screen. */
  private asideX = 0;
  private asideY = 0;
  private touch = false;
  /** Where the boulder lay. It goes back to just there if the press has not moved. */
  private home: { x: number; z: number } | null = null;
  /** The last place over the bay. */
  private overX = 0;
  private overZ = 0;
  private readonly found = new Float64Array(2);

  constructor(
    state: GameState,
    sight: BedSight,
    size: Carry['size'],
    content: ScreenContent['controls']['boulder'],
    actions: CarryActions,
  ) {
    this.state = state;
    this.sight = sight;
    this.size = size;
    this.content = content;
    this.actions = actions;
  }

  get active(): boolean {
    return this.carrying;
  }

  lift(x: number, y: number, touch: boolean): boolean {
    const { state, sight, content } = this;
    const { world } = state;
    let nearest = touch ? content.touchReach : content.reach;
    let at: { x: number; z: number } | null = null;
    for (const list of [state.placed, state.boulders]) {
      for (let k = 0; k < list.count; k++) {
        const [column, row] = [list.x[k]!, list.z[k]!];
        const i = row * NX + column;
        const seen = sight.project(column + 0.5, world.rock[i]! - world.boulder[i]! / 2, row + 0.5);
        const far = Math.hypot(seen.x - x, seen.y - y);
        if (far >= nearest) continue;
        nearest = far;
        at = { x: column, z: row };
      }
    }
    if (!at) return false;
    const { boulders } = this.actions.numbers();
    if (gripAt(state, boulders, at.x, at.z) !== 'free') {
      this.actions.full(boulders.hand.placed);
      return false;
    }
    this.actions.ask({ type: 'lift', ...at });
    const i = at.z * NX + at.x;
    const ground = world.rock[i]! - world.boulder[i]! + world.sand[i]!;
    const from = sight.project(at.x + 0.5, ground, at.z + 0.5);
    this.begin(x, y, touch, at);
    this.asideX = from.x - x;
    this.asideY = from.y - y;
    return true;
  }

  fromHand(x: number, y: number, touch: boolean): boolean {
    if (this.state.placed.hand === 0) return false;
    this.begin(x, y, touch, null);
    return true;
  }

  private begin(x: number, y: number, touch: boolean, home: { x: number; z: number } | null): void {
    this.carrying = true;
    this.x = this.startX = x;
    this.y = this.startY = y;
    this.asideX = this.asideY = 0;
    this.touch = touch;
    this.home = home;
    this.overX = home?.x ?? Math.floor(this.state.moon.x);
    this.overZ = home?.z ?? Math.floor(this.state.moon.z);
  }

  move(x: number, y: number): void {
    this.x = x;
    this.y = y;
    if (Math.hypot(x - this.startX, y - this.startY) > this.content.still) this.home = null;
  }

  wander(columns: number): void {
    this.sight.wander(columns);
  }

  put(): void {
    const { rest } = this.held()!;
    this.carrying = false;
    if (rest) this.actions.ask({ type: 'place', ...rest });
    else this.actions.noRoom();
  }

  drop(): void {
    if (!this.carrying) return;
    this.carrying = false;
    this.actions.kept();
  }

  /** Puts one from the hand down under the moon, for a tap on the hand and for the keyboard. */
  putUnderMoon(): void {
    this.carrying = false;
    const { moon, placed } = this.state;
    if (placed.hand === 0) return;
    this.actions.ask({ type: 'place', x: Math.floor(moon.x), z: Math.floor(moon.z) });
  }

  /** What to draw, or null when nothing is carried. */
  held(): Held | null {
    if (!this.carrying) return null;
    const { state, found, home } = this;
    const over = home !== null || this.look();
    if (!home && over) {
      this.overX = Math.floor(found[0]!);
      this.overZ = Math.floor(found[1]!);
    }
    const [x, z] = [this.overX, this.overZ];
    const i = over ? restFor(state, this.actions.numbers().boulders, x, z) : -1;
    if (i < 0) return { x, z, rest: null };
    const rest = { x: i % NX, z: Math.floor(i / NX) };
    return { ...rest, rest };
  }

  /** Finds the ground that the boulder is held over. Returns whether there is any. */
  private look(): boolean {
    const { x, y, startX, startY, state: { world } } = this;
    const { clientWidth, clientHeight } = this.size();
    // Out of the window, or over the shop.
    if (x < 0 || y < 0 || x > clientWidth || y > clientHeight) return false;
    // A finger hides what is under it, so the boulder goes ahead of one that has carried it a little.
    const moved = Math.hypot(x - startX, y - startY);
    const ahead = this.touch ? Math.min(this.content.lift, moved / 2) : 0;
    const heightAt = (i: number): number => world.rock[i]! + world.sand[i]!;
    return this.sight.ground(x + this.asideX, y + this.asideY - ahead, heightAt, this.found);
  }
}
