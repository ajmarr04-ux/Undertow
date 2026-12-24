import type { GameState } from './state';

const float = new Float64Array(1);
const floatWords = new Uint32Array(float.buffer);

/** One round of MurmurHash3. */
function mix(h: number, word: number): number {
  let k = Math.imul(word, 0xcc9e2d51);
  k = Math.imul((k << 15) | (k >>> 17), 0x1b873593);
  h ^= k;
  h = (h << 13) | (h >>> 19);
  return (Math.imul(h, 5) + 0xe6546b64) | 0;
}

function mixText(h: number, text: string): number {
  h = mix(h, text.length);
  for (let i = 0; i < text.length; i++) h = mix(h, text.charCodeAt(i));
  return h;
}

function mixWords(h: number, words: ArrayLike<number>): number {
  h = mix(h, words.length);
  for (let i = 0; i < words.length; i++) h = mix(h, words[i]!);
  return h;
}

function mixValue(h: number, value: unknown, path: string): number {
  if (typeof value === 'number') {
    float[0] = value;
    return mix(mix(h, floatWords[0]!), floatWords[1]!);
  }
  if (typeof value === 'boolean') return mix(h, value ? 1 : 2);
  if (typeof value === 'string') return mixText(h, value);
  if (value === null) return mix(h, 3);
  if (value instanceof Float32Array) {
    return mixWords(h, new Uint32Array(value.buffer, value.byteOffset, value.length));
  }
  if (value instanceof Int32Array || value instanceof Uint8Array) return mixWords(h, value);
  if (Array.isArray(value)) {
    h = mix(h, value.length);
    value.forEach((item, i) => (h = mixValue(h, item, `${path}[${i}]`)));
    return h;
  }
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    // Sorted, so that the order in which fields were added does not matter.
    const keys = Object.keys(value).sort();
    h = mix(h, keys.length);
    for (const key of keys) {
      h = mixValue(mixText(h, key), (value as Record<string, unknown>)[key], `${path}.${key}`);
    }
    return h;
  }
  throw new Error(`hashState cannot hash ${path}`);
}

/**
 * A 32-bit fingerprint of the exact bits of the whole state. It walks every field, so new state is
 * covered without a change here, and throws on a type it does not know rather than skip it.
 * For tests and checks: it allocates, so do not call it inside a step.
 */
export function hashState(state: GameState): number {
  let h = mixValue(0, state, 'state');
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
