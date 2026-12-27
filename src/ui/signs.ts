import type { Camera } from '../render/camera';
import { SIGN } from '../render/hamlet-boxes';
import { CLIFF_TOP, NX, NZ } from '../sim/constants';
import type { Content } from '../sim/content';
import { BELL } from '../sim/hamlet-plan';
import { FALLEN, hasCome, layoutOf, nameOf, NEVER } from '../sim/hamlets';
import type { GameState } from '../sim/state';

/** Pixels between a sign and the edge of the screen. */
const EDGE = 4;

/** The name of each hamlet, on a small board over its bell. It is there for as long as the ground under it is. */
export class Signs {
  private readonly signs: readonly HTMLElement[];
  /** Half as wide as each is, measured when its text is written. */
  private readonly halves: number[];

  constructor(parent: HTMLElement, count: number) {
    this.halves = Array<number>(count).fill(0);
    this.signs = Array.from({ length: count }, () => {
      const sign = document.createElement('p');
      sign.className = 'sign';
      sign.hidden = true;
      parent.append(sign);
      return sign;
    });
  }

  draw(state: GameState, content: Content, camera: Camera): void {
    this.signs.forEach((sign, k) => {
      const at = placeOf(state, content, k);
      const seen = at && camera.project(at.x, at.y, at.z);
      const wide = window.innerWidth;
      const here = seen !== null && seen.x >= 0 && seen.x <= wide;
      if (sign.hidden === here) sign.hidden = !here;
      if (!here) return;
      const name = nameOf(state.hamlets, content.hamlets, k);
      if (sign.textContent !== name) {
        sign.textContent = name;
        this.halves[k] = sign.offsetWidth / 2;
      }
      // At the edge of a small screen it moves aside, so that all of the name can be read.
      const room = this.halves[k]! + EDGE;
      const x = Math.max(room, Math.min(wide - room, seen.x));
      sign.style.transform = `translate(${Math.round(x)}px, ${Math.round(seen.y)}px) translate(-50%, -100%)`;
    });
  }
}

/** Where the sign of hamlet `k` hangs, or null when it is not there. */
function placeOf(state: GameState, content: Content, k: number): { x: number; y: number; z: number } | null {
  const { hamlets, world, offset } = state;
  if (k >= content.hamlets.rows.length || hamlets.stage[k] === NEVER || hamlets.stage[k] === FALLEN || !hasCome(state, k)) return null;
  const { count, kind, x, z, wide, deep } = layoutOf(state, content, k);
  for (let n = 0; n < count; n++) {
    if (kind[n] !== BELL) continue;
    const row = hamlets.row[k]! + z[n]! - offset;
    if (row + deep[n]! > NZ) return null;
    let top = 0;
    for (let r = row; r < row + deep[n]!; r++) {
      for (let i = r * NX + x[n]!; i < r * NX + x[n]! + wide[n]!; i++) {
        const ground = world.capTop[i] === 0 ? world.rock[i]! : world.capTop[i]!;
        if (ground <= CLIFF_TOP) return null;
        top = Math.max(top, ground);
      }
    }
    return { x: x[n]! + wide[n]! / 2, y: top + SIGN, z: row + deep[n]! / 2 };
  }
  return null;
}
