import { crc32 } from './bytes';
import { isReadable, type SaveContext } from './format';
import { readProgress, type Progress } from './progress';

// A save code holds progress, sea, upgrades, keepsakes and seed, and not the coast, which is built
// again from them. It is the mark below, the progress as base64url, a point and a CRC-32 of the
// progress in 8 hex digits.

const MARK = 'UT';
const CODE_VERSION = 1;

export function writeCode(progress: Progress): string {
  const { seed, sea, distance, layer, sand, gold, pearls, phases, played } = progress;
  const { suggested, upgrades, keepsakes } = progress;
  const list = [
    seed, sea, distance, layer, sand, gold, pearls, phases, played, Number(suggested), upgrades,
    keepsakes,
  ];
  // Only letters, digits and points are in the IDs, so every character is one byte.
  const json = JSON.stringify(list);
  const body = btoa(json).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  const check = crc32(new TextEncoder().encode(json)).toString(16).padStart(8, '0');
  return `${MARK}${CODE_VERSION}-${body}.${check}`;
}

/**
 * The code to hand to a player, or null when there is none that would work: the progress could not be
 * read again, or the code would not be shorter than the limit.
 */
export function makeCode(progress: Progress, context: SaveContext): string | null {
  try {
    if (!isReadable(progress, context)) return null;
    const code = writeCode(progress);
    const works = code.length < context.limits.longestCode && readCode(code, context).kind === 'ok';
    return works ? code : null;
  } catch {
    return null;
  }
}

export type CodeRead =
  | { readonly kind: 'ok'; readonly progress: Progress }
  | { readonly kind: 'newer' }
  | { readonly kind: 'wrong' };

const WRONG: CodeRead = { kind: 'wrong' };

/** Reads what a player has pasted. Spaces and line ends do not matter. It never throws. */
export function readCode(text: string, { seas, limits }: SaveContext): CodeRead {
  // Longer than any code, even with line ends in it.
  if (text.length > limits.longestCode * 2) return WRONG;
  const found = /^UT([1-9]\d*)-([\w-]+)\.([0-9a-f]{8})$/.exec(text.replace(/\s/g, ''));
  if (!found) return WRONG;
  const [, version, body, check] = found;
  if (Number(version) > CODE_VERSION) return { kind: 'newer' };
  try {
    const json = atob(body!.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(json, (c) => c.charCodeAt(0));
    if (crc32(bytes) !== parseInt(check!, 16)) return WRONG;
    const list: unknown = JSON.parse(json);
    if (!Array.isArray(list) || list.length !== 12) return WRONG;
    const [seed, sea, distance, layer, sand, gold, pearls, phases, played, suggested] = list;
    const [upgrades, keepsakes] = list.slice(10);
    const progress = readProgress(
      {
        seed, sea, distance, layer, sand, gold, pearls, phases, played, upgrades, keepsakes,
        suggested: suggested === 1,
      },
      seas,
      limits,
    );
    return progress ? { kind: 'ok', progress } : WRONG;
  } catch {
    return WRONG;
  }
}
