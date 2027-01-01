import type { Currency, Upgrade, UpgradesContent } from './content';
import type { GameState } from './state';
import { costOf, levelOf } from './upgrades';

// What the shop offers. A row is open once its rule in src/content/upgrades.json is met, and it
// stays open: the rules ask only for what is never lost. Nothing of this is part of a step.

/** What the levels the player has of the rows of one currency have cost. */
export function spentOn(state: GameState, { list }: UpgradesContent, currency: Currency): number {
  let spent = 0;
  for (const { id, cost, max, currency: paid } of list) {
    if (paid !== currency) continue;
    const levels = Math.min(max, levelOf(state, id));
    for (let level = 0; level < levels; level++) spent += costOf(cost, level);
  }
  return spent;
}

/** All that was ever earned of a currency: what is left, and what has been spent. */
export const earnedOf = (state: GameState, content: UpgradesContent, currency: Currency): number =>
  state[currency] + spentOn(state, content, currency);

/** Room for the rounding of adding what was spent to what is left. */
const ROUNDING = 1e-6;

export function isOpen(state: GameState, content: UpgradesContent, { id, shop }: Upgrade): boolean {
  if (!shop) return false;
  // The tools of a sea are there from that sea on.
  if (state.sea < (shop.opens.sea ?? 0)) return false;
  // What has been bought once is always there.
  if (levelOf(state, id) > 0) return true;
  const { earned = {}, levels = {}, boulder = false } = shop.opens;
  return (
    (!boulder || state.placed.seen) &&
    Object.entries(levels).every(([other, least]) => levelOf(state, other) >= least) &&
    (Object.entries(earned) as [Currency, number][]).every(
      ([currency, least]) => earnedOf(state, content, currency) >= least - ROUNDING,
    )
  );
}

/** One open row as it stands now. */
export interface Offer {
  readonly id: string;
  readonly system: string;
  readonly level: number;
  readonly max: number;
  readonly currency: Currency;
  /** Of the next level, and null when there is none. */
  readonly price: number | null;
  /** Whether `buy` would take the next level. */
  readonly affordable: boolean;
  /** The number the row shows, now and with one more level. */
  readonly now: number;
  readonly next: number | null;
}

/** The open rows, in the order of the file. */
export function offersOf(state: GameState, content: UpgradesContent): Offer[] {
  return content.list.flatMap((upgrade) => {
    const { id, max, cost, currency, effects, shop } = upgrade;
    if (!shop || !isOpen(state, content, upgrade)) return [];
    const level = Math.min(max, levelOf(state, id));
    const effect = effects[0]!;
    const { scale = 1 } = shop;
    const valueAt = (levels: number): number =>
      scale *
      ('add' in effect
        ? (shop.base ?? 0) + effect.add * levels
        : (shop.base ?? 1) * effect.multiply ** levels);
    const full = level >= max;
    const price = full ? null : costOf(cost, level);
    return [
      {
        id,
        system: shop.system,
        level,
        max,
        currency,
        price,
        affordable: price !== null && state[currency] >= price,
        now: valueAt(level),
        next: full ? null : valueAt(level + 1),
      },
    ];
  });
}
