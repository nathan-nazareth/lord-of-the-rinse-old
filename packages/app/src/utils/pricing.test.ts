import { describe, expect, it } from 'vitest';
import type { DiscountTier } from '../types/catalog';
import { calculateDiscount, getDiscountPercentage, getNextDiscountTier } from './pricing';

const TIERS: DiscountTier[] = [
  { minItems: 4, percent: 15 },
  { minItems: 2, percent: 10 },
];

describe('getDiscountPercentage', () => {
  it('returns 0 for 0 items', () => {
    expect(getDiscountPercentage(0, TIERS)).toBe(0);
  });

  it('returns 0 for 1 item', () => {
    expect(getDiscountPercentage(1, TIERS)).toBe(0);
  });

  it('returns 10 for 2 items', () => {
    expect(getDiscountPercentage(2, TIERS)).toBe(10);
  });

  it('returns 10 for 3 items', () => {
    expect(getDiscountPercentage(3, TIERS)).toBe(10);
  });

  it('returns 15 for 4 items', () => {
    expect(getDiscountPercentage(4, TIERS)).toBe(15);
  });

  it('returns 15 for 10 items', () => {
    expect(getDiscountPercentage(10, TIERS)).toBe(15);
  });

  it('returns 0 when the server published no tiers', () => {
    // No local fallback: the storefront must not quote a discount the server
    // will not apply.
    expect(getDiscountPercentage(10)).toBe(0);
    expect(getDiscountPercentage(10, [])).toBe(0);
  });
});

describe('getNextDiscountTier', () => {
  it('is the tier the customer is one short of', () => {
    expect(getNextDiscountTier(1, TIERS)).toEqual({ minItems: 2, percent: 10 });
    expect(getNextDiscountTier(3, TIERS)).toEqual({ minItems: 4, percent: 15 });
  });

  it('is null once the top tier is reached', () => {
    expect(getNextDiscountTier(4, TIERS)).toBeNull();
  });

  it('is null when the server published no tiers', () => {
    expect(getNextDiscountTier(1)).toBeNull();
    expect(getNextDiscountTier(1, [])).toBeNull();
  });
});

describe('calculateDiscount', () => {
  it('returns 0 discount for a single item', () => {
    const result = calculateDiscount(200, 1, TIERS);
    expect(result).toEqual({
      discountPercentage: 0,
      discountAmount: 0,
      total: 200,
    });
  });

  it('applies 10% discount for 2 items', () => {
    const result = calculateDiscount(400, 2, TIERS);
    expect(result).toEqual({
      discountPercentage: 10,
      discountAmount: 40,
      total: 360,
    });
  });

  it('applies 15% discount for 4 items', () => {
    const result = calculateDiscount(800, 4, TIERS);
    expect(result).toEqual({
      discountPercentage: 15,
      discountAmount: 120,
      total: 680,
    });
  });

  it('keeps the discount on the cent, like the checkout handler does', () => {
    // 10% of 333.00 = 33.30. Rounding the discount to whole currency units
    // gave 33 and a total of 300 — half a unit more than the server charges.
    const result = calculateDiscount(333, 2, TIERS);
    expect(result.discountAmount).toBe(33.3);
    expect(result.total).toBe(299.7);
  });

  it('matches the server total when the discount lands on a half unit', () => {
    // 10% of 225.00 = 22.50; the server charges 202.50, so the client has to
    // show 202.50 as well.
    const result = calculateDiscount(225, 3, TIERS);
    expect(result.discountAmount).toBe(22.5);
    expect(result.total).toBe(202.5);
  });

  it('handles 0 subtotal gracefully', () => {
    const result = calculateDiscount(0, 5, TIERS);
    expect(result).toEqual({
      discountPercentage: 15,
      discountAmount: 0,
      total: 0,
    });
  });

  it('quotes the full price when the server published no tiers', () => {
    const result = calculateDiscount(400, 2);
    expect(result).toEqual({
      discountPercentage: 0,
      discountAmount: 0,
      total: 400,
    });
  });
});
