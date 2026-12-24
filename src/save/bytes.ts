// Small tools for turning numbers into text that localStorage keeps, and checking them.

const TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

/** CRC-32. It catches every single wrong character, and two that have changed places. */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export const crcOfText = (text: string): number => crc32(new TextEncoder().encode(text));

/**
 * The first character used. 15 bits go in each, from here on, so none is a quote, a backslash, a
 * control character or half of a pair.
 */
const BASE = 0x100;
const CHUNK = 0x2000;

/** Writes 16-bit numbers as characters of 15 bits, so that a save takes little room. */
export function packChars(numbers: Uint16Array): string {
  const codes = new Uint16Array(Math.ceil((numbers.length * 16) / 15));
  let waiting = 0;
  let bits = 0;
  let at = 0;
  for (let i = 0; i < numbers.length; i++) {
    waiting |= numbers[i]! << bits;
    bits += 16;
    while (bits >= 15) {
      codes[at++] = BASE + (waiting & 0x7fff);
      waiting >>>= 15;
      bits -= 15;
    }
  }
  if (bits > 0) codes[at] = BASE + waiting;
  let text = '';
  for (let i = 0; i < codes.length; i += CHUNK) {
    text += String.fromCharCode.apply(null, codes.subarray(i, i + CHUNK) as unknown as number[]);
  }
  return text;
}

/** The numbers `packChars` was given, or null if `text` is not from it. */
export function unpackChars(text: string): Uint16Array | null {
  const numbers = new Uint16Array(Math.floor((text.length * 15) / 16));
  let waiting = 0;
  let bits = 0;
  let at = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i) - BASE;
    if (code < 0 || code > 0x7fff) return null;
    waiting |= code << bits;
    bits += 15;
    if (bits >= 16 && at < numbers.length) {
      numbers[at++] = waiting & 0xffff;
      waiting >>>= 16;
      bits -= 16;
    }
  }
  return at === numbers.length ? numbers : null;
}
