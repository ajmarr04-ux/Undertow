import { CLIFF_TOP, DEEP, DT, LOOSE_END, N, NX, NZ, SEA, WATER_END } from '../sim/constants';
import type { Draw } from '../sim/content';
import { createRandom, nextRandom, seedRandom } from '../sim/random';
import type { GameState, World } from '../sim/state';
import type { AbrasiveNews } from '../sim/stones';
import type { SprayContent } from './content';

/** What a cube is made of. */
export const WATER = 0;
export const SAND = 1;
export const GOLD = 2;
export const ROCK = 3;

/** Numbers of one cube in `Spray.cubes`: x, y, row, their speeds and the size. */
export const CUBE = 7;


const FALLING_END = LOOSE_END * NX;

/**
 * Spray, bits of rock and grains, which only look nice. It reads the world after each step and works
 * out what has just happened there. It has random numbers of its own, so the game plays the same
 * with or without it.
 */
export class Spray {
  count = 0;
  readonly cubes: Float32Array;
  readonly kinds: Uint8Array;
  private readonly content: SprayContent;
  private readonly rng = createRandom();
  /** Whether the cap of each column was falling after the last step. */
  private readonly falling = new Uint8Array(N);
  /** Sand in the last row before the deep after the last step, and how much of it has left since. */
  private readonly edge = new Float32Array(NX);
  private readonly left = new Float32Array(NX);
  private offset: number;
  private sand: number;
  /** What one unit of sand earns. */
  private readonly value: number;

  constructor(content: SprayContent, value: number, state: GameState) {
    this.content = content;
    this.value = value;
    this.cubes = new Float32Array(content.max * CUBE);
    this.kinds = new Uint8Array(content.max);
    this.offset = state.offset;
    this.sand = state.sand;
    seedRandom(this.rng, 1);
  }

  /** Follows one step of the game. */
  step(state: GameState): void {
    const slid = state.offset - this.offset;
    this.offset = state.offset;
    if (slid > 0) {
      this.falling.copyWithin(0, slid * NX);
      for (let k = 0; k < this.count; k++) this.cubes[k * CUBE + 2]! -= slid;
    }
    this.breakers(state.world);
    this.landings(state.world);
    if (state.abrasives) this.blows(state.abrasives.news);
    this.grains(state);
    this.move(state.world);
  }

  private random(): number {
    return nextRandom(this.rng);
  }

  private draw({ min, span }: Draw): number {
    return min + this.random() * span;
  }

  private add(
    kind: number,
    x: number,
    y: number,
    row: number,
    speedX: number,
    speedY: number,
    speedRow: number,
  ): void {
    if (this.count >= this.content.max) return;
    const { cubes } = this;
    const at = this.count * CUBE;
    cubes[at] = x;
    cubes[at + 1] = y;
    cubes[at + 2] = row;
    cubes[at + 3] = speedX;
    cubes[at + 4] = speedY;
    cubes[at + 5] = speedRow;
    cubes[at + 6] = this.draw(this.content.size);
    this.kinds[this.count++] = kind;
  }

  /** High, fast water throws spray up from every whole cliff column beside it. */
  private breakers({ rock, capTop, bed, water, energy }: World): void {
    const { minDepth, minEnergy, minRise, chance, drops, sideways, up, out } =
      this.content.breaker;
    const isCliff = (i: number): boolean => rock[i]! > CLIFF_TOP && capTop[i] === 0;
    for (let z = DEEP; z < WATER_END; z++) {
      for (let x = 0; x < NX; x++) {
        const i = z * NX + x;
        if (energy[i]! <= minEnergy || water[i]! < minDepth) continue;
        const surface = bed[i]! + water[i]!;
        const rise = surface - SEA;
        if (rise <= minRise) continue;
        for (let side = 0; side < 4; side++) {
          if ((side === 1 && x === 0) || (side === 2 && x === NX - 1)) continue;
          const j = side === 0 ? i - NX : side === 1 ? i - 1 : side === 2 ? i + 1 : i + NX;
          if (!isCliff(j) || this.random() >= chance) continue;
          const highest = up.span + Math.min(up.maxRise, rise) * up.perRise;
          for (let n = 0; n < drops; n++) {
            this.add(
              WATER,
              x + this.random(),
              surface,
              z + 0.5,
              (this.random() - 0.5) * sideways,
              up.min + this.random() * highest,
              -this.draw(out),
            );
          }
        }
      }
    }
  }

  /** Where a stone or the ball strikes rock, chips and water fly. */
  private blows({ blows, blowX, blowY, blowZ, force }: AbrasiveNews): void {
    const { perForce, least, most, sideways, up, out } = this.content.blow;
    for (let k = 0; k < blows; k++) {
      const drops = Math.min(most, least + force[k]! * perForce);
      for (let n = 0; n < drops; n++) {
        this.add(
          n % 3 === 2 ? WATER : ROCK, blowX[k]! + this.random() - 0.5, blowY[k]!, blowZ[k]! - 0.5,
          (this.random() - 0.5) * sideways, this.draw(up), -this.draw(out),
        );
      }
    }
  }

  /** A cap that fell and is gone has landed. */
  private landings({ capSpeed }: World): void {
    const { falling } = this;
    const { drops, above, spread, sideways, up, out } = this.content.slab;
    for (let i = 0; i < FALLING_END; i++) {
      const falls = capSpeed[i] !== 0;
      const landed = falling[i] !== 0 && !falls;
      falling[i] = falls ? 1 : 0;
      const x = i % NX;
      if (!landed) continue;
      for (let n = 0; n < drops; n++) {
        this.add(
          n === 0 ? ROCK : WATER,
          x + this.random(),
          SEA + above,
          Math.floor(i / NX) - this.random() * spread,
          (this.random() - 0.5) * sideways,
          this.draw(up),
          -this.draw(out),
        );
      }
    }
  }

  /** Sand that was banked in this step falls out where the last row before the deep lost sand. */
  private grains(state: GameState): void {
    const { perSand, y, z, up, out, goldFrom, goldChance } = this.content.grain;
    const { edge, left } = this;
    const { sand, gold } = state.world;
    let lost = 0;
    for (let x = 0; x < NX; x++) {
      const now = sand[DEEP * NX + x]!;
      left[x] = Math.max(0, edge[x]! - now);
      edge[x] = now;
      lost += left[x]!;
    }
    const banked = (state.sand - this.sand) / (state.multiplier * this.value);
    this.sand = state.sand;
    if (lost <= 0) return;
    for (let grains = banked * perSand - this.random(); grains > 0; grains--) {
      let x = 0;
      for (let pick = this.random() * lost - left[0]!; pick > 0 && x < NX - 1; ) pick -= left[++x]!;
      const kind = gold[DEEP * NX + x]! > goldFrom && this.random() < goldChance ? GOLD : SAND;
      this.add(kind, x + this.random(), this.draw(y), z, 0, up, -out);
    }
  }

  /** Lets everything fly and fall. What drops into the sea or onto the ground is gone. */
  private move({ bed, water }: World): void {
    const { cubes, kinds } = this;
    const { gravity, lowest } = this.content;
    let kept = 0;
    for (let k = 0; k < this.count; k++) {
      const at = k * CUBE;
      const kind = kinds[k]!;
      cubes[at]! += cubes[at + 3]! * DT;
      cubes[at + 1]! += cubes[at + 4]! * DT;
      cubes[at + 2]! += cubes[at + 5]! * DT;
      cubes[at + 4]! -= (kind === SAND || kind === GOLD ? gravity.sand : gravity.water) * DT;
      const y = cubes[at + 1]!;
      if (y < lowest) continue;
      const x = Math.floor(cubes[at]!);
      const row = Math.floor(cubes[at + 2]!);
      if (x >= 0 && x < NX && row >= 0 && row < NZ && cubes[at + 4]! < 0) {
        const i = row * NX + x;
        if (y < bed[i]! + water[i]!) continue;
      }
      if (kept !== k) {
        cubes.copyWithin(kept * CUBE, at, at + CUBE);
        kinds[kept] = kind;
      }
      kept++;
    }
    this.count = kept;
  }
}
