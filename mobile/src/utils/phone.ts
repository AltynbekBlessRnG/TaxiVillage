/**
 * Phone helpers for Kazakh numbers.
 *
 * People here type their number in every possible shape: `87051234567`,
 * `7051234567`, `+7 705 123 45 67`. The API expects a single E.164 string, so
 * the UI keeps a formatted value for the user and sends a normalized one.
 */

const NATIONAL_LENGTH = 10;

/** Digits after the `+7` country code, at most 10 of them. */
export function extractNationalDigits(input: string): string {
  let digits = input.replace(/\D/g, '');

  // A leading `+` means the country code is written out, so its 7 is never part
  // of the national number. This case matters most while typing: the field
  // shows `+7 …` from the first keystroke on, and counting that 7 as the user's
  // own turned `705…` into `+7 770 5…` — right by the tenth digit, wrong in
  // front of the person entering it.
  if (input.trim().startsWith('+')) {
    if (digits.startsWith('7')) {
      digits = digits.slice(1);
    }
    // Someone who types the whole `77051234567` key by key gets their first 7
    // shown as `+7 7…`, so the eleventh digit arrives with one 7 too many.
    // Every national number here starts with 7: a leading `77`/`87` past ten
    // digits is the country code typed out, not a digit to lose at the end.
    if (digits.length > NATIONAL_LENGTH && /^[78]7/.test(digits)) {
      digits = digits.slice(1);
    }
  } else if (digits.startsWith('8')) {
    // `8` and `7` are both used as the trunk/country prefix in everyday writing.
    digits = digits.slice(1);
  } else if (digits.startsWith('7') && digits.length > NATIONAL_LENGTH) {
    digits = digits.slice(1);
  }

  return digits.slice(0, NATIONAL_LENGTH);
}

/** Display value for the input field: `+7 705 123 45 67`. */
export function formatPhoneInput(input: string): string {
  const digits = extractNationalDigits(input);
  if (!digits) {
    return '';
  }

  const parts = [
    digits.slice(0, 3),
    digits.slice(3, 6),
    digits.slice(6, 8),
    digits.slice(8, 10),
  ].filter(Boolean);

  return `+7 ${parts.join(' ')}`;
}

/** E.164 value for the API: `+77051234567`. Empty when incomplete. */
export function toE164(input: string): string {
  const digits = extractNationalDigits(input);
  return digits.length === NATIONAL_LENGTH ? `+7${digits}` : '';
}

export function isCompletePhone(input: string): boolean {
  return extractNationalDigits(input).length === NATIONAL_LENGTH;
}
