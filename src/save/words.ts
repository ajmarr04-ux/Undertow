import { crc32, packChars, unpackChars } from './bytes';

// Long runs of 32-bit words in a save. Equal words that follow each other are written once, which shrinks a coast a lot.

/** Such a run as it is written in a save. */
export interface Packed {
  readonly check: number;
  readonly data: string;
}

/** Kept between saves, so that a save every few seconds makes no rubbish to collect. */
let small = new Uint32Array(0);

// A word of control is twice a count, plus 1 when one word follows that is meant so many times, and
// plus 0 when so many words follow.

/** Returns the words used of `small`, which it fills. */
function shrink(words: Uint32Array): Uint32Array {
  const n = words.length;
  if (small.length < n + 2) small = new Uint32Array(n + 2);
  let out = 0;
  let from = 0;
  let i = 0;
  const literal = (to: number): void => {
    if (to === from) return;
    small[out++] = (to - from) * 2;
    for (let k = from; k < to; k++) small[out++] = words[k]!;
  };
  while (i < n) {
    const word = words[i]!;
    let end = i + 1;
    while (end < n && words[end] === word) end++;
    if (end - i >= 3) {
      literal(i);
      small[out++] = (end - i) * 2 + 1;
      small[out++] = word;
      from = end;
    }
    i = end;
  }
  literal(n);
  return small.subarray(0, out);
}

/** The words `shrink` was given, or null when `packed` does not make exactly `length` of them. */
function grow(packed: Uint32Array, length: number): Uint32Array | null {
  const words = new Uint32Array(length);
  let at = 0;
  let i = 0;
  while (i < packed.length) {
    const control = packed[i++]!;
    const count = Math.floor(control / 2);
    if (at + count > length) return null;
    if (control % 2 === 1) {
      if (i >= packed.length) return null;
      words.fill(packed[i++]!, at, at + count);
    } else {
      if (i + count > packed.length) return null;
      words.set(packed.subarray(i, i + count), at);
      i += count;
    }
    at += count;
  }
  return at === length ? words : null;
}

export function pack(words: Uint32Array): Packed {
  const packed = shrink(words);
  const bytes = new Uint8Array(packed.buffer, packed.byteOffset, packed.byteLength);
  const halves = new Uint16Array(packed.buffer, packed.byteOffset, packed.length * 2);
  return { check: crc32(bytes), data: packChars(halves) };
}

/** The words that `pack` was given, or null when they are damaged, or as many as none of `lengths`. */
export function unpack({ check, data }: Packed, lengths: readonly number[]): Uint32Array | null {
  const halves = unpackChars(data);
  if (!halves || halves.length % 2 !== 0) return null;
  if (crc32(new Uint8Array(halves.buffer)) !== check) return null;
  const packed = new Uint32Array(halves.buffer);
  let words: Uint32Array | null = null;
  for (let n = 0; n < lengths.length && !words; n++) words = grow(packed, lengths[n]!);
  return words;
}
