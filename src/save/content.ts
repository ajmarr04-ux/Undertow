export interface SaveContent {
  /** Seconds of real time between saves while the game runs. */
  readonly everySeconds: number;
  /** After this much play, the game suggests once how to keep the coast, for `suggestSeconds`. */
  readonly suggestAfterMinutes: number;
  readonly suggestSeconds: number;
  /** A save code is shorter than this many characters. */
  readonly longestCode: number;
  /** What a save may hold at most. */
  readonly mostUpgrades: number;
  readonly longestUpgradeId: number;
  /** Keepsakes are numbered from 0 up to one less than this. */
  readonly mostKeepsakes: number;
  /** A game from before hints were kept, with this much sand, has learned to swing back. */
  readonly knownSand: number;
}
