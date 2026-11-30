import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DISCOUNT_TIERS,
  MAX_TIERS_VALUE_BYTES,
  resolveDiscountTiers,
} from './discount-tiers';

describe('resolveDiscountTiers', () => {
  it('falls back to the default tiers when the setting is missing', () => {
    expect(resolveDiscountTiers(undefined)).toEqual(DEFAULT_DISCOUNT_TIERS);
    expect(resolveDiscountTiers(null)).toEqual(DEFAULT_DISCOUNT_TIERS);
    expect(resolveDiscountTiers('')).toEqual(DEFAULT_DISCOUNT_TIERS);
  });

  it('returns the default tiers when the setting is not valid JSON', () => {
    expect(resolveDiscountTiers('{not json')).toEqual(DEFAULT_DISCOUNT_TIERS);
  });

  it('returns the default tiers when the value does not match the schema', () => {
    expect(resolveDiscountTiers('[{"minItems":0,"percent":10}]')).toEqual(DEFAULT_DISCOUNT_TIERS);
    expect(resolveDiscountTiers('[{"minItems":2,"percent":150}]')).toEqual(DEFAULT_DISCOUNT_TIERS);
    expect(resolveDiscountTiers('[{"minItems":2}]')).toEqual(DEFAULT_DISCOUNT_TIERS);
    expect(resolveDiscountTiers('{"minItems":2,"percent":10}')).toEqual(DEFAULT_DISCOUNT_TIERS);
  });

  it('returns the default tiers when the value is too large', () => {
    const oversized = `[${new Array(1000).fill('{"minItems":2,"percent":10}').join(',')}]`;
    expect(oversized.length).toBeGreaterThan(MAX_TIERS_VALUE_BYTES);
    expect(resolveDiscountTiers(oversized)).toEqual(DEFAULT_DISCOUNT_TIERS);
  });

  it('parses a valid JSON array of tiers', () => {
    expect(resolveDiscountTiers('[{"minItems":2,"percent":10}]')).toEqual([
      { minItems: 2, percent: 10 },
    ]);
  });

  it('keeps an explicitly empty tier list — that is the merchant disabling discounts', () => {
    expect(resolveDiscountTiers('[]')).toEqual([]);
  });

  it('tolerates a double-encoded value', () => {
    const encoded = JSON.stringify(JSON.stringify([{ minItems: 2, percent: 10 }]));
    expect(resolveDiscountTiers(encoded)).toEqual([{ minItems: 2, percent: 10 }]);
  });

  it('keeps the tier list in the order the merchant wrote it', () => {
    expect(
      resolveDiscountTiers('[{"minItems":4,"percent":15},{"minItems":2,"percent":10}]'),
    ).toEqual([
      { minItems: 4, percent: 15 },
      { minItems: 2, percent: 10 },
    ]);
  });
});
