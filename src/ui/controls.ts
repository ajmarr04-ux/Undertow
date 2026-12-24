import { DT } from '../sim/constants';
import type { MoonInput } from '../sim/moon';
import type { ScreenContent } from './content';

/** What the player sees, as far as a finger needs to know. The camera is one. */
export interface Sight {
  /** How far the moon must move, in columns and rows, for a finger that moves in the window. */
  drag(fromX: number, fromY: number, toX: number, toY: number, out: Float64Array): void;
  /** Which way the coast runs on screen at a place in the window, toward the right end. */
  coast(x: number, y: number, out: Float64Array): void;
}

/**
 * Turns fingers, mouse and arrow keys into `MoonInput`. As in the prototype, the moon does not jump
 * to the finger: it moves as the finger moves, so a drag can start anywhere.
 *
 * The coast is longer than the window. A finger that has dragged along the coast to the edge of the
 * window, and is held there, carries the moon on along the coast.
 */
export class Controls {
  private readonly content: ScreenContent['controls'];
  private readonly input = { held: false, moveX: 0, moveZ: 0 };
  private readonly keys = { ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false };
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
  private readonly canvas: HTMLCanvasElement;
  private readonly sight: Sight;

  constructor(canvas: HTMLCanvasElement, sight: Sight, content: ScreenContent['controls']) {
    this.content = content;
    this.canvas = canvas;
    this.sight = sight;
    canvas.addEventListener('pointerdown', (event) => {
      if (this.pointer !== null || event.button !== 0) return;
      this.pointer = event.pointerId;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      this.stopCarrying();
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.pointer) return;
      sight.drag(this.lastX, this.lastY, event.clientX, event.clientY, this.moved);
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      this.moveX += this.moved[0]! * content.dragGain;
      this.moveZ += this.moved[1]! * content.dragGain;
      this.tow();
      this.carry = this.findCarry();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      canvas.addEventListener(type, (event) => {
        if (event.pointerId !== this.pointer) return;
        this.pointer = null;
        this.stopCarrying();
      });
    }
    // A long press or a right click would open a menu over the game.
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('keydown', (event) => {
      if (!this.setKey(event.key, true)) return;
      event.preventDefault();
    });
    window.addEventListener('keyup', (event) => this.setKey(event.key, false));
    window.addEventListener('blur', () => this.releaseKeys());
  }

  /** Lets go of everything, for example when the page is hidden. */
  release(): void {
    this.pointer = null;
    this.moveX = 0;
    this.moveZ = 0;
    this.stopCarrying();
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
    input.held = this.pointer !== null;
    input.moveX =
      this.moveX + this.carry * DT + (Number(keys.ArrowRight) - Number(keys.ArrowLeft)) * step;
    input.moveZ = this.moveZ + (Number(keys.ArrowUp) - Number(keys.ArrowDown)) * step;
    this.moveX = 0;
    this.moveZ = 0;
    return input;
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

  /** How fast the moon goes on along the coast for a finger that is held where it is now. */
  private findCarry(): number {
    const { moved, lastX, lastY, towedX, towedY } = this;
    const { width, speed, lead, outward } = this.content.edge;
    if (Math.hypot(lastX - towedX, lastY - towedY) < lead / 2) return 0;
    // A swing between the deep and the cliff can reach the edge too. It does not carry the moon.
    this.sight.drag(towedX, towedY, lastX, lastY, moved);
    if (Math.abs(moved[0]!) <= Math.abs(moved[1]!)) return 0;
    const side = Math.sign(moved[0]!);
    this.sight.coast(lastX, lastY, moved);
    const wayX = moved[0]! * side;
    const wayY = moved[1]! * side;
    const { clientWidth, clientHeight } = this.canvas;
    const reach = width * Math.min(clientWidth, clientHeight);
    // Only the sides of the window where the coast runs out of it count.
    let nearest = reach;
    if (wayX < -outward) nearest = Math.min(nearest, lastX);
    if (wayX > outward) nearest = Math.min(nearest, clientWidth - lastX);
    if (wayY < -outward) nearest = Math.min(nearest, lastY);
    if (wayY > outward) nearest = Math.min(nearest, clientHeight - lastY);
    return side * speed * (1 - Math.max(0, nearest) / reach);
  }

  private setKey(key: string, down: boolean): boolean {
    if (!Object.hasOwn(this.keys, key)) return false;
    this.keys[key as keyof typeof this.keys] = down;
    return true;
  }

  private releaseKeys(): void {
    for (const key of Object.keys(this.keys)) this.setKey(key, false);
  }
}
