import type { DiscountTier } from '../types/catalog';

// The server owns the discount policy: the catalog publishes the tiers that
// checkout will apply, so the storefront quotes exactly what it charges. The
// client keeps no default of its own — that duplication is how the storefront
// quoted a discount the server never charged. With no published tiers the
// quote is the full price, which is never more than the server charges.
export function getDiscountPercentage(totalQuantity: number, tiers?: DiscountTier[]): number {
  const sorted = [...(tiers ?? [])].sort((a, b) => b.minItems - a.minItems);
  const applicable = sorted.find((t) => totalQuantity >= t.minItems);
  return applicable?.percent ?? 0;
}

// The tier the customer is one short of, used for the "add N more" nudge.
export function getNextDiscountTier(
  totalQuantity: number,
  tiers?: DiscountTier[],
): DiscountTier | null {
  const sorted = [...(tiers ?? [])].sort((a, b) => a.minItems - b.minItems);
  return sorted.find((t) => totalQuantity < t.minItems) ?? null;
}

export function calculateDiscount(subtotal: number, totalQuantity: number, tiers?: DiscountTier[]) {
  const discountPercentage = getDiscountPercentage(totalQuantity, tiers);
  // Work in cents, exactly like the checkout handler does, so the total the
  // customer sees is the total the server charges. Rounding the discount to
  // whole currency units charged up to half a unit too much (10% of 225.00
  // became 23.00 instead of 22.50).
  const subtotalCents = Math.round(subtotal * 100);
  const discountCents = Math.round(subtotalCents * (discountPercentage / 100));
  const discountAmount = discountCents / 100;
  const total = (subtotalCents - discountCents) / 100;
  return { discountPercentage, discountAmount, total };
}
