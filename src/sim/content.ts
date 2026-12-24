/** Smooth noise stretched over the world: one noise cell covers `sizeX` by `sizeZ` columns. */
export interface NoiseField {
  readonly sizeX: number;
  readonly sizeZ: number;
  readonly shiftX: number;
  readonly shiftZ: number;
}

/** A noise field that adds between 0 and `amount`. */
export interface NoiseLayer extends NoiseField {
  readonly amount: number;
}

export interface LandContent {
  /** Floor height of the rows that collect sand. */
  readonly deepFloor: number;
  /** Sea bed: `base` at the deep, `rise` higher at the resting cliff line, plus bumps. */
  readonly floor: { readonly base: number; readonly rise: number; readonly bumps: NoiseLayer };
  /** How far the starting cliff line wanders in rows, half of it to each side of `Z0`. */
  readonly cliffLine: NoiseLayer;
  /** Height of the rock top. */
  readonly rock: { readonly base: number; readonly hills: NoiseLayer; readonly crags: NoiseLayer };
  /** Ore density is the part of the vein noise above `threshold`, times `richness`. */
  readonly ore: {
    readonly vein: NoiseField;
    readonly threshold: number;
    readonly richness: number;
  };
}

/** All the numbers the simulation plays with. The files are in src/content. */
export interface Content {
  readonly land: LandContent;
}
