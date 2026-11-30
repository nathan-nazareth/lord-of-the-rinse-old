import type { DiscountTier } from '../types/catalog';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Accepts E.164-ish formats: optional +, country code, area code, subscriber
// number with at most one space / dash / dot per boundary, and 7-15 digits
// total (ITU-T E.164). The previous regex let `"1234567"` through alongside
// `"1-2-3-4-5-6-7"` which is inconsistent UX.
const PHONE_REGEX = /^\+?[1-9]\d{0,2}[-.\s]?\(?\d{1,4}\)?[-.\s]?\d{1,4}[-.\s]?\d{1,9}$/;

export function validateEmail(email: string): boolean {
  return EMAIL_REGEX.test(email);
}

export function validatePhone(phone: string): boolean {
  const digitCount = phone.replace(/\D/g, '').length;
  return digitCount >= 7 && digitCount <= 15 && PHONE_REGEX.test(phone);
}

export function validateName(name: string): boolean {
  return name.trim().length >= 2;
}

export interface DiscountTierRow {
  minItems: string;
  percent: string;
}

/**
 * Parse the admin's bulk-discount rows into the shape the server stores.
 * The app has no zod, so this mirrors the server's discountTiersSchema: a
 * whole number of items (1 or more) and a percentage from 0 to 100. Blank
 * rows are ignored; duplicate thresholds are rejected because two tiers
 * starting at the same item count would make the applied discount depend
 * on the order of the array.
 */
export function parseDiscountTiers(
  rows: DiscountTierRow[],
): { tiers: DiscountTier[] } | { error: string } {
  const tiers: DiscountTier[] = [];
  const seen = new Set<number>();
  for (const row of rows) {
    if (row.minItems.trim() === '' && row.percent.trim() === '') continue;
    const minItems = Number(row.minItems);
    if (!Number.isInteger(minItems) || minItems < 1) {
      return { error: 'Every tier needs a whole number of items (1 or more).' };
    }
    const percent = Number(row.percent);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      return { error: 'Every tier needs a discount between 0 and 100 percent.' };
    }
    if (seen.has(minItems)) {
      return { error: `Two tiers both start at ${minItems} items. Thresholds must be unique.` };
    }
    seen.add(minItems);
    tiers.push({ minItems, percent });
  }
  return { tiers };
}
