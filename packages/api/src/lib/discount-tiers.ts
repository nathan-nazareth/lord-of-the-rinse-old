import { discountTiersSchema } from '@lotr/shared';

/** A bulk discount tier: `percent` off once the cart holds `minItems` items. */
export interface DiscountTier {
  minItems: number;
  percent: number;
}

/**
 * Platform default tiers.
 *
 * The storefront advertises bulk discounts, so a store that has never
 * configured `discount_tiers` still honours them. The server owns this
 * policy: the client quotes from the catalog, the checkout charges from
 * the same resolved list, so the two can never disagree.
 */
export const DEFAULT_DISCOUNT_TIERS: DiscountTier[] = [
  { minItems: 4, percent: 15 },
  { minItems: 2, percent: 10 },
];

/** Cap the raw setting size so a misconfigured admin can't dump megabytes of
 * JSON into every public catalog request. */
export const MAX_TIERS_VALUE_BYTES = 4096;

/**
 * Resolve the effective discount tiers from the raw `commerce_settings` value.
 *
 * One rule for every unusable configuration: fall back to the platform
 * default and warn loudly. An explicit empty array is a valid configuration
 * (the merchant turned bulk discounts off) and passes through untouched.
 */
export function resolveDiscountTiers(raw: string | null | undefined): DiscountTier[] {
  if (raw === null || raw === undefined) return DEFAULT_DISCOUNT_TIERS;
  if (raw.length > MAX_TIERS_VALUE_BYTES) {
    console.warn(
      '[discount-tiers] discount_tiers setting is oversize; using defaults',
      `(${raw.length} bytes > ${MAX_TIERS_VALUE_BYTES})`,
    );
    return DEFAULT_DISCOUNT_TIERS;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    console.warn('[discount-tiers] discount_tiers setting is malformed JSON; using defaults');
    return DEFAULT_DISCOUNT_TIERS;
  }

  // Tolerate a doubly encoded value (JSON string wrapping JSON).
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      console.warn('[discount-tiers] discount_tiers setting is malformed JSON; using defaults');
      return DEFAULT_DISCOUNT_TIERS;
    }
  }

  const validated = discountTiersSchema.safeParse(parsed);
  if (!validated.success) {
    console.warn(
      '[discount-tiers] discount_tiers setting failed validation; using defaults',
      validated.error.flatten(),
    );
    return DEFAULT_DISCOUNT_TIERS;
  }

  return validated.data;
}
