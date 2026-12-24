export interface ScreenContent {
  readonly loop: {
    /** Most seconds of play made up for in one frame. */
    readonly maxCatchUp: number;
    /** A step may start this many seconds early, because frames never come exactly on time. */
    readonly slack: number;
  };
  readonly start: {
    /** The coast of a new game, until there are saves. */
    readonly seed: number;
    /** Most levels that `?resonance=` gives. */
    readonly maxResonance: number;
  };
  readonly controls: {
    /** Columns the moon moves for each column the finger does. */
    readonly dragGain: number;
    /** Columns per second with the arrow keys. */
    readonly keySpeed: number;
    /** A finger that has dragged along the coast to the edge of the window, and stays there. */
    readonly edge: {
      /** How far in the edge reaches, as a share of the shorter side of the window. */
      readonly width: number;
      /** Columns per second at the very edge. It falls to 0 where the edge ends. */
      readonly speed: number;
      /** The way the finger goes is measured over this many CSS pixels. */
      readonly lead: number;
      /** The coast must run at least this steeply out of that side, 1 being straight out. */
      readonly outward: number;
    };
  };
  readonly hud: {
    readonly everyTicks: number;
    /** The second hint shows from the first slab of more than `minColumns`, until there is sand. */
    readonly backHint: { readonly minColumns: number; readonly untilSand: number };
  };
  readonly text: {
    readonly bay: string;
    readonly sand: string;
    readonly gold: string;
    readonly carved: string;
    readonly multiplier: string;
    /** Never more than 12 words. */
    readonly hints: { readonly drag: string; readonly back: string };
    /** Names of the two arrows, for screen readers. */
    readonly views: { readonly left: string; readonly right: string };
    readonly noWebGL: string;
  };
}
