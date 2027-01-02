import { DT } from '../sim/constants';
import type { MoonInput } from '../sim/moon';
import type { Kind } from './carry';
import type { ScreenContent } from './content';

/** What the player sees, as far as a finger needs to know. The camera is one. */
export interface Sight {
  /** How far the moon must move, in columns and rows, for a finger that moves in the window. */
  drag(fromX: number, fromY: number, toX: number, toY: number, out: Float64Array): void;
  /** Which way the coast runs on screen at a place in the window, toward the right end. */
  coast(x: number, y: number, out: Float64Array): void;
  /** Which way it is to the cliff on screen, from a place in the window. */
  cliff(x: number, y: number, out: Float64Array): void;
  /** How many pixels of the coast slide past a moon that is carried to that side, for each column. */
  slide(side: -1 | 1): number;
}

/** What a press can carry in place of the moon. See carry.ts. */
export interface Boulders {
  /** Picks up the boulder or the seed at a place in the window. Returns whether there is one that can be. */
  lift(x: number, y: number, touch: boolean): boolean;
  /** Takes one of that kind out of the hand, for a press there. Returns whether there is one. */
  fromHand(kind: Kind, x: number, y: number, touch: boolean): boolean;
  move(x: number, y: number): void;
  /** Slides the view so many columns along the coast, for a press that is held at the edge. */
  wander(columns: number): void;
  /** Lets it go where it is. */
  put(): void;
  /** Lets it go nowhere, so that it stays in the hand. */
  drop(): void;
  /** Lets it go under the moon, for a tap on the hand. */
  putUnderMoon(): void;
}

/** The circle of the second moon, for a press or a key that is on it. See orbit.ts. */
export interface Ring {
  /** The player edits it now. The arrow keys then move it and not the moon, and plus and minus size it. */
  readonly editing: boolean;
  toggle(on?: boolean): void;
  /** Takes hold of it at a place in the window. Returns whether it is there. */
  press(x: number, y: number): boolean;
  move(x: number, y: number): void;
  /** One more step with a press on it. */
  follow(): void;
  /** Lets it go where it is, or puts it back. */
  put(): void;
  drop(): void;
  /** One step of the keys, each -1, 0 or 1. */
  nudge(along: number, across: number, wider: number): void;
}

/** What the keys that size the circle are called by the browser. */
const SIZERS: Readonly<Record<string, 'wider' | 'closer'>> = { '+': 'wider', '=': 'wider', '-': 'closer', _: 'closer' };

/**
 * Turns fingers, mouse and arrow keys into `MoonInput`. As in the prototype, the moon does not jump
 * to the finger: it moves as the finger moves, so a drag can start anywhere.
 *
 * The coast is longer than the window. A finger that has dragged along the coast to the edge of the
 * window, and is held there, carries the moon on along the coast.
 *
 * A press that rests on a boulder for a moment picks it up. From then until it ends the press carries the
 * boulder, and the moon knows nothing of it. A press that has moved before that is the moon's until it ends.
 *
 * While the player edits the circle of the second moon, a press on that is the circle's until it ends.
 */
export class Controls {
  private readonly content: ScreenContent['controls'];
  private readonly input = { held: false, moveX: 0, moveZ: 0 };
  private readonly keys = { ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false, wider: false, closer: false };
  /** The finger that holds the moon. Others are ignored. */
  private pointer: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private moveX = 0;
  private moveZ = 0;
  private readonly moved = new Float64Array(2);
  /** A place that the finger tows behind it. From there to the finger is the way it goes. */
  private towedX = 0;
  private towedY = 0;
  /** Columns per second that a finger at the edge carries the moon. Only the finger sets it. */
  private carry = 0;
  private readonly boulders: Boulders | null;
  private readonly ring: Ring | null;
  /** The press has the circle of the second moon. */
  private onRing = false;
  /** The press carries a boulder and not the moon. */
  private lifted = false;
  /** Steps for which the press has rested where it began, or null once it has moved. */
  private rested: number | null = null;
  /** Where the press began, and whether with a finger. */
  private downX = 0;
  private downY = 0;
  private touch = false;
  /** The press is on the hand, and has not moved yet. */
  private tapping = false;
  private readonly canvas: HTMLCanvasElement;
  private readonly sight: Sight;

  constructor(
    canvas: HTMLCanvasElement,
    sight: Sight,
    content: ScreenContent['controls'],
    boulders: Boulders | null = null,
    ring: Ring | null = null,
  ) {
    this.content = content;
    this.boulders = boulders;
    this.ring = ring;
    this.canvas = canvas;
    this.sight = sight;
    canvas.addEventListener('pointerdown', (event) => {
      if (this.pointer !== null || event.button !== 0) return;
      this.press(event);
      this.onRing = ring?.press(event.clientX, event.clientY) ?? false;
      this.rested = this.onRing ? null : 0;
    });
    canvas.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.pointer) return;
      const { clientX, clientY } = event;
      if (Math.hypot(clientX - this.downX, clientY - this.downY) > content.boulder.still) {
        this.rested = null;
        this.tapping = false;
      }
      if (this.lifted) this.boulders!.move(clientX, clientY);
      else if (this.onRing) ring!.move(clientX, clientY);
      else {
        sight.drag(this.lastX, this.lastY, clientX, clientY, this.moved);
        this.moveX += this.moved[0]! * content.dragGain;
        this.moveZ += this.moved[1]! * content.dragGain;
      }
      this.lastX = clientX;
      this.lastY = clientY;
      if (this.onRing) return;
      this.tow();
      this.carry = this.findCarry();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      canvas.addEventListener(type, (event) => {
        if (event.pointerId !== this.pointer) return;
        if (this.lifted) {
          // Only a press that ends by itself lets the boulder go. The others are taken by the browser.
          if (type !== 'pointerup') this.boulders!.drop();
          else if (this.tapping) this.boulders!.putUnderMoon();
          else this.boulders!.put();
        }
        if (this.onRing) {
          if (type === 'pointerup') ring!.put();
          else ring!.drop();
        }
        this.end();
      });
    }
    // A long press or a right click would open a menu over the game.
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    // Wherever the keyboard is, so the moon goes on while it is in the shop. Not where text is
    // typed, and with another key the arrows belong to the browser.
    window.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLTextAreaElement) return;
      if (event.key === 'Escape') this.ring?.toggle(false);
      if (!this.setKey(event.key, true)) return;
      event.preventDefault();
    });
    window.addEventListener('keyup', (event) => this.setKey(event.key, false));
    window.addEventListener('blur', () => this.releaseKeys());
  }

  /** A press on the hand. It takes a boulder or a seed out of it, and carries that over the bay. */
  takeFromHand(event: PointerEvent, kind: Kind = 'boulder'): void {
    if (this.pointer !== null || event.button !== 0) return;
    const touch = event.pointerType === 'touch';
    if (!this.boulders?.fromHand(kind, event.clientX, event.clientY, touch)) return;
    this.press(event);
    this.lifted = this.tapping = true;
  }

  private press(event: PointerEvent): void {
    this.pointer = event.pointerId;
    this.lastX = this.downX = event.clientX;
    this.lastY = this.downY = event.clientY;
    this.touch = event.pointerType === 'touch';
    this.stopCarrying();
    this.canvas.setPointerCapture(event.pointerId);
  }

  private end(): void {
    this.pointer = null;
    this.lifted = this.tapping = this.onRing = false;
    this.rested = null;
    this.stopCarrying();
  }

  /** Lets go of everything, for example when the page is hidden. */
  release(): void {
    if (this.lifted) this.boulders!.drop();
    if (this.onRing) this.ring!.drop();
    this.end();
    this.moveX = 0;
    this.moveZ = 0;
    this.releaseKeys();
  }

  /**
   * A finger at the edge no longer carries the moon, until it has moved some way along the coast
   * again. For when the view turns, because the coast then runs another way.
   */
  stopCarrying(): void {
    this.carry = 0;
    this.towedX = this.lastX;
    this.towedY = this.lastY;
  }

  /** What to do in the next step. Each movement is given out once. The object is reused. */
  take(): MoonInput {
    const { input, keys, content } = this;
    const step = content.keySpeed * DT;
    this.rest();
    if (this.lifted) this.boulders!.wander(this.carry * DT);
    const along = Number(keys.ArrowRight) - Number(keys.ArrowLeft);
    const across = Number(keys.ArrowUp) - Number(keys.ArrowDown);
    const editing = this.ring?.editing ?? false;
    if (this.onRing) this.ring!.follow();
    else if (editing) this.ring!.nudge(along, across, Number(keys.wider) - Number(keys.closer));
    input.held = this.pointer !== null && !this.lifted && !this.onRing;
    input.moveX =
      this.moveX + (this.lifted ? 0 : this.carry * DT) + (editing ? 0 : along * step);
    input.moveZ = this.moveZ + (editing ? 0 : across * step);
    this.moveX = 0;
    this.moveZ = 0;
    return input;
  }

  /** One more step for a press that has not moved. After enough of them it picks up what is there. */
  private rest(): void {
    if (this.rested === null || !this.boulders) return;
    if (++this.rested < Math.round(this.content.boulder.holdSeconds / DT)) return;
    this.rested = null;
    if (!this.boulders.lift(this.lastX, this.lastY, this.touch)) return;
    this.lifted = true;
    // What the moon has not been told yet, it never hears.
    this.moveX = this.moveZ = 0;
    this.stopCarrying();
  }

  private tow(): void {
    const { lead } = this.content.edge;
    const x = this.lastX - this.towedX;
    const y = this.lastY - this.towedY;
    const length = Math.hypot(x, y);
    if (length <= lead) return;
    this.towedX = this.lastX - (x * lead) / length;
    this.towedY = this.lastY - (y * lead) / length;
  }

  /**
   * How fast the moon goes on along the coast for a finger that is held where it is now, in columns
   * per second. All of it is judged on screen, so that it feels the same in every view.
   */
  private findCarry(): number {
    const { moved, lastX, lastY, towedX, towedY } = this;
    const { width, full, slide, fastest, lead } = this.content.edge;
    const x = lastX - towedX;
    const y = lastY - towedY;
    if (Math.hypot(x, y) < lead / 2) return 0;
    // A swing between the deep and the cliff can reach the edge too. It does not carry the moon.
    this.sight.cliff(lastX, lastY, moved);
    const swing = x * moved[0]! + y * moved[1]!;
    this.sight.coast(lastX, lastY, moved);
    const along = x * moved[0]! + y * moved[1]!;
    if (Math.abs(along) <= Math.abs(swing)) return 0;
    const side = along < 0 ? -1 : 1;
    // How far the finger could still go along the coast before it left the window.
    const { clientWidth, clientHeight } = this.canvas;
    const wayX = moved[0]! * side;
    const wayY = moved[1]! * side;
    const left = Math.max(0, Math.min(
      wayX === 0 ? Infinity : (wayX < 0 ? lastX : clientWidth - lastX) / Math.abs(wayX),
      wayY === 0 ? Infinity : (wayY < 0 ? lastY : clientHeight - lastY) / Math.abs(wayY),
    ));
    const shorter = Math.min(clientWidth, clientHeight);
    const share = Math.min(1, (1 - left / (width * shorter)) / (1 - full));
    if (share <= 0) return 0;
    return side * share * Math.min(fastest, (slide * shorter) / this.sight.slide(side));
  }

  private setKey(pressed: string, down: boolean): boolean {
    const key = SIZERS[pressed] ?? pressed;
    // Only the circle has a use for these. One that is down when that ends must still come up.
    if ((key === 'wider' || key === 'closer') && down && !this.ring?.editing) return false;
    if (!Object.hasOwn(this.keys, key)) return false;
    this.keys[key as keyof typeof this.keys] = down;
    return true;
  }

  private releaseKeys(): void {
    for (const key of Object.keys(this.keys)) this.keys[key as keyof typeof this.keys] = false;
  }
}
