import { DT } from '../sim/constants';
import type { MoonInput } from '../sim/moon';
import type { ScreenContent } from './content';

/** How far the moon must move, in columns and rows, for a finger that moves in the window. */
export type DragOnBay = (
  fromX: number, fromY: number, toX: number, toY: number, out: Float64Array,
) => void;

/**
 * Turns fingers, mouse and arrow keys into `MoonInput`. As in the prototype, the moon does not jump
 * to the finger: it moves as the finger moves, so a drag can start anywhere.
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

  constructor(
    canvas: HTMLCanvasElement,
    dragOnBay: DragOnBay,
    content: ScreenContent['controls'],
  ) {
    this.content = content;
    canvas.addEventListener('pointerdown', (event) => {
      if (this.pointer !== null || event.button !== 0) return;
      this.pointer = event.pointerId;
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.pointer) return;
      dragOnBay(this.lastX, this.lastY, event.clientX, event.clientY, this.moved);
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      this.moveX += this.moved[0]! * content.dragGain;
      this.moveZ += this.moved[1]! * content.dragGain;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      canvas.addEventListener(type, (event) => {
        if (event.pointerId === this.pointer) this.pointer = null;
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
    this.releaseKeys();
  }

  /** What to do in the next step. Each movement is given out once. The object is reused. */
  take(): MoonInput {
    const { input, keys, content } = this;
    const step = content.keySpeed * DT;
    input.held = this.pointer !== null;
    input.moveX = this.moveX + (Number(keys.ArrowRight) - Number(keys.ArrowLeft)) * step;
    input.moveZ = this.moveZ + (Number(keys.ArrowUp) - Number(keys.ArrowDown)) * step;
    this.moveX = 0;
    this.moveZ = 0;
    return input;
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
