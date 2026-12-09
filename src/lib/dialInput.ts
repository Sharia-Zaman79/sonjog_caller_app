/**
 * What the dial pad accepts as typed input.
 *
 * This is a character filter only, NOT number normalisation. It does not decide
 * whether a number is valid, strip a country code, or add one. That belongs in a
 * single `normalizeNumber()` function, written once Sonjog confirms the number
 * format its PBX uses (CLAUDE.md, "Number format"). Do not grow this file into it.
 */

/** Longest string the dial pad will hold. Further input is ignored. */
export const MAX_DIAL_LENGTH = 32;

const NOT_DIALLABLE = /[^0-9+*#]/g;

/** Keeps only 0-9, +, * and #, and caps the length. Used for key presses and pasted text alike. */
export function filterDialInput(raw: string): string {
  return raw.replace(NOT_DIALLABLE, '').slice(0, MAX_DIAL_LENGTH);
}
