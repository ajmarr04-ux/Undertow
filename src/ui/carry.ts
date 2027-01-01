import type { Held } from '../render/boulder-cubes';
import { ballRestFor, isBallInHand } from '../sim/ball';
import { NX } from '../sim/constants';
import type { Content } from '../sim/content';
import { kelpInHand, kelpRestFor } from '../sim/kelp';
import { gripAt, restFor } from '../sim/placed';
import { isRooted, seedRestFor, seedsInHand } from '../sim/reefs';
import type { Command } from '../sim/sim';
import type { GameState } from '../sim/state';
import type { Boulders } from './controls';
import type { ScreenContent } from './content';

/** What is carried. */
export type Kind = 'boulder' | 'seed' | 'ball' | 'kelp';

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
  /** There was a reef that has taken root. */
  rooted(): void;
  /** It could not land where it was let go. */
  noRoom(kind: Kind): void;
  /** The browser took the press away, so it was not let go anywhere. */
  kept(kind: Kind): void;
}

/**
 * The boulder, the ball, the reef seed or the kelp that a press carries over the bed. The press itself is in controls.ts.
 * Nothing here changes the state: what it wants goes to the simulation as commands. While something is
 * carried the simulation counts it as in the hand, so it is never lost, however the press ends.
 */
export class Carry implements Boulders {
  private readonly state: GameState;
  private readonly sight: BedSight;
  private readonly size: () => { readonly clientWidth: number; readonly clientHeight: number };
  private readonly content: ScreenContent['controls']['boulder'];
  private readonly actions: CarryActions;
  private carrying = false;
  private kind: Kind = 'boulder';
  /** Kelp loses what it has stored when it is taken, so a press that does not move leaves it where it is. */
  private waits = false;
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

  /** What is carried, or null. */
  get what(): Kind | null {
    return this.carrying ? this.kind : null;
  }

  lift(x: number, y: number, touch: boolean): boolean {
    const { state, sight, content } = this;
    const { world, reefs } = state;
    let nearest = touch ? content.touchReach : content.reach;
    let at: { x: number; z: number } | null = null;
    let reef = -1;
    let patch = -1;
    for (const list of [state.placed, state.boulders, reefs]) {
      for (let k = 0; k < list.count; k++) {
        const [column, row] = [list.x[k]!, list.z[k]!];
        const i = row * NX + column;
        const high = world.boulder[i]! + world.coral[i]!;
        const seen = sight.project(column + 0.5, world.rock[i]! - high / 2, row + 0.5);
        const far = Math.hypot(seen.x - x, seen.y - y);
        if (far >= nearest) continue;
        nearest = far;
        at = { x: column, z: row };
        reef = list === reefs ? k : -1;
      }
    }
    const { ball } = state.abrasives;
    if (ball.out === 1) {
      const { wide } = this.actions.numbers().abrasives.ball;
      const seen = sight.project(ball.x, ball.y + wide / 2, ball.z);
      if (Math.hypot(seen.x - x, seen.y - y) < nearest) {
        const home = { x: Math.floor(ball.x), z: Math.floor(ball.z) };
        this.actions.ask({ type: 'liftBall', ...home });
        const from = sight.project(ball.x, ball.y, ball.z);
        this.begin('ball', x, y, touch, home);
        this.asideX = from.x - x;
        this.asideY = from.y - y;
        return true;
      }
    }
    const { kelp } = state;
    for (let k = 0; k < kelp.count; k++) {
      const [column, row] = [kelp.x[k]!, kelp.z[k]!];
      const ground = world.rock[row * NX + column]!;
      const { high } = this.actions.numbers().kelp;
      const middle = sight.project(column + 0.5, ground + (high * kelp.grown[k]!) / 2, row + 0.5);
      const far = Math.hypot(middle.x - x, middle.y - y);
      if (far >= nearest) continue;
      nearest = far;
      at = { x: column, z: row };
      reef = -1;
      patch = k;
    }
    if (patch >= 0) {
      const from = sight.project(at!.x + 0.5, world.rock[at!.z * NX + at!.x]!, at!.z + 0.5);
      this.begin('kelp', x, y, touch, at);
      this.waits = true;
      this.asideX = from.x - x;
      this.asideY = from.y - y;
      return true;
    }
    if (!at) return false;
    const { boulders, reef: numbers } = this.actions.numbers();
    if (reef >= 0) {
      if (isRooted(state, numbers, reef)) {
        this.actions.rooted();
        return false;
      }
      this.actions.ask({ type: 'uproot', ...at });
    } else {
      if (gripAt(state, boulders, at.x, at.z) !== 'free') {
        this.actions.full(boulders.hand.placed);
        return false;
      }
      this.actions.ask({ type: 'lift', ...at });
    }
    const i = at.z * NX + at.x;
    const ground = world.rock[i]! - world.boulder[i]! - world.coral[i]! + world.sand[i]!;
    const from = sight.project(at.x + 0.5, ground, at.z + 0.5);
    this.begin(reef >= 0 ? 'seed' : 'boulder', x, y, touch, at);
    this.asideX = from.x - x;
    this.asideY = from.y - y;
    return true;
  }

  /** How many of that kind the player has in the hand, with the one that is carried. */
  inHand(kind: Kind): number {
    if (kind === 'ball') return isBallInHand(this.state, this.actions.numbers().abrasives.ball) ? 1 : 0;
    if (kind === 'kelp') return kelpInHand(this.state, this.actions.numbers().kelp);
    return kind === 'seed' ? seedsInHand(this.state, this.actions.numbers().reef) : this.state.placed.hand;
  }

  fromHand(kind: Kind, x: number, y: number, touch: boolean): boolean {
    if (this.inHand(kind) === 0) return false;
    this.begin(kind, x, y, touch, null);
    return true;
  }

  private begin(
    kind: Kind, x: number, y: number, touch: boolean, home: { x: number; z: number } | null,
  ): void {
    this.carrying = true;
    this.waits = false;
    this.kind = kind;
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
    if (Math.hypot(x - this.startX, y - this.startY) <= this.content.still) return;
    if (this.waits) {
      this.waits = false;
      this.actions.ask({ type: 'liftKelp', ...this.home! });
    }
    this.home = null;
  }

  wander(columns: number): void {
    this.sight.wander(columns);
  }

  put(): void {
    if (this.waits) {
      this.carrying = false;
      return;
    }
    const { rest } = this.held()!;
    this.carrying = false;
    if (rest) this.ask(this.kind, rest.x, rest.z);
    else this.actions.noRoom(this.kind);
  }

  drop(): void {
    if (!this.carrying) return;
    this.carrying = false;
    if (!this.waits) this.actions.kept(this.kind);
  }

  /** Puts one from the hand down under the moon, for a tap on the hand and for the keyboard. */
  putUnderMoon(kind: Kind = this.kind): void {
    this.carrying = false;
    if (this.inHand(kind) === 0) return;
    const { moon } = this.state;
    this.ask(kind, Math.floor(moon.x), Math.floor(moon.z));
  }

  private ask(kind: Kind, x: number, z: number): void {
    this.actions.ask({ type: ({ boulder: 'place', seed: 'plant', ball: 'placeBall', kelp: 'plantKelp' } as const)[kind], x, z });
  }

  /** What to draw, or null when nothing is carried. */
  held(): Held | null {
    if (!this.carrying || this.waits) return null;
    const { state, found, home, kind } = this;
    const { boulders, reef, kelp, abrasives } = this.actions.numbers();
    const over = home !== null || this.look();
    if (!home && over) {
      this.overX = Math.floor(found[0]!);
      this.overZ = Math.floor(found[1]!);
    }
    const [x, z] = [this.overX, this.overZ];
    const lies = (): number =>
      kind === 'ball' ? ballRestFor(state, abrasives.ball, x, z)
        : kind === 'kelp' ? kelpRestFor(state, kelp, x, z)
        : kind === 'seed' ? seedRestFor(state, reef, x, z) : restFor(state, boulders, x, z);
    const i = over ? lies() : -1;
    const what = kind === 'boulder' ? {} : { [kind]: true as const };
    if (i < 0) return { x, z, rest: null, ...what };
    const rest = { x: i % NX, z: Math.floor(i / NX) };
    return { ...rest, rest, ...what };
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
