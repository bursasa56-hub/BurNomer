/** Anti-autoclicker captcha: strictly every 100 spins (in one sitting, without
 *  leaving the game) the next spin requires typing the text from a plate.
 *  Issued and verified server-side only — a bot cannot skip the gate by
 *  calling the spin API directly */

/** After this many spins (any mode) the next spin needs the captcha again */
export const CAPTCHA_EVERY_SPINS = 100;

/** A player sitting on the captcha window this long is reported to the admin */
export const CAPTCHA_STUCK_MS = 5 * 60_000;

/** Length of the challenge text */
export const CAPTCHA_LENGTH = 5;

/** No visually confusing pairs (0/O, 1/I) */
export const CAPTCHA_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateCaptchaText(rng: () => number = Math.random): string {
  let out = '';
  for (let i = 0; i < CAPTCHA_LENGTH; i++) {
    out += CAPTCHA_ALPHABET[Math.floor(rng() * CAPTCHA_ALPHABET.length) % CAPTCHA_ALPHABET.length];
  }
  return out;
}

export function normalizeCaptchaAnswer(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export interface CaptchaState {
  /** The next spin needs the captcha first */
  required: boolean;
}

/** An open challenge: type `text` and send it back with `token` */
export interface CaptchaChallenge {
  token: string;
  text: string;
}

export type CaptchaIssueResult = { required: false } | ({ required: true } & CaptchaChallenge);

export interface CaptchaSolveResult {
  ok: boolean;
  /** On failure a NEW challenge (different text) is returned for the same window */
  token?: string;
  text?: string;
}
