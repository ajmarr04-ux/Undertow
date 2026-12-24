import { screen } from './content';

/** What the address of the page asks for. For testers, not for players. See docs/decisions.md. */
export interface StartOptions {
  readonly seed: number;
  readonly resonance: number;
  /** Puts the game at `window.undertow`. */
  readonly debug: boolean;
  /** The clock does not run until the game is told to. */
  readonly paused: boolean;
}

function wholeNumber(text: string | null, otherwise: number): number {
  return text !== null && /^\d{1,9}$/.test(text) ? Number(text) : otherwise;
}

/** Reads `?seed=`, `?resonance=`, `?debug` and `?debug=paused`. What makes no sense is left out. */
export function readStartOptions(search: string): StartOptions {
  const params = new URLSearchParams(search);
  const { seed, maxResonance } = screen.start;
  return {
    seed: wholeNumber(params.get('seed'), seed),
    resonance: Math.min(maxResonance, wholeNumber(params.get('resonance'), 0)),
    debug: params.has('debug'),
    paused: params.get('debug') === 'paused',
  };
}
