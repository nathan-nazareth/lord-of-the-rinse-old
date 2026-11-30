import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CatalogAttribute, CatalogVariant } from '../types/catalog';
import { useVariantPrice } from './useSoapPricing';

const ATTRIBUTES: Record<string, CatalogAttribute[]> = {
  shape: [
    { id: 'shape-1', name: 'Square', slug: 'square', type: 'shape', displayOrder: 1 },
    { id: 'shape-2', name: 'Circle', slug: 'circle', type: 'shape', displayOrder: 2 },
  ],
  size: [
    { id: 'size-1', name: '50g', slug: '50g', type: 'size', displayOrder: 1 },
    { id: 'size-2', name: '75g', slug: '75g', type: 'size', displayOrder: 2 },
  ],
};

const VARIANTS: CatalogVariant[] = [
  {
    id: 'variant-1',
    name: 'Square 50g',
    slug: 'square-50g',
    unitPrice: '12.50',
    enabled: true,
    attributes: [
      { attributeId: 'shape-1', value: 'Square' },
      { attributeId: 'size-1', value: '50g' },
    ],
  },
  {
    id: 'variant-2',
    name: 'Circle 75g',
    slug: 'circle-75g',
    unitPrice: '15.00',
    enabled: true,
    attributes: [
      { attributeId: 'shape-2', value: 'Circle' },
      { attributeId: 'size-2', value: '75g' },
    ],
  },
];

function priceFor(
  selected: Record<string, string>,
  variants: CatalogVariant[] = VARIANTS,
  attributes: Record<string, CatalogAttribute[]> = ATTRIBUTES,
) {
  return renderHook(() => useVariantPrice(selected, variants, attributes)).result.current;
}

describe('useVariantPrice', () => {
  it('matches the variant that carries every selected attribute', () => {
    const result = priceFor({ shape: 'Square', size: '50g' });
    expect(result.matchedVariant?.id).toBe('variant-1');
    expect(result.unitPrice).toBe(12.5);
  });

  it('matches nothing when no dimension narrows the catalogue', () => {
    // Neither "Rectangle" nor "100g" is sold, so the selection cannot be
    // mapped to a product. The matcher used to hand back an arbitrary
    // variant, which priced and shipped a different soap.
    const result = priceFor({ shape: 'Rectangle', size: '100g' });
    expect(result.matchedVariant).toBeNull();
    expect(result.unitPrice).toBe(0);
  });

  it('falls back to the dimensions the catalogue does sell', () => {
    // "100g" is not a sold size, so the size cannot narrow the search; the
    // shape still can.
    const result = priceFor({ shape: 'Square', size: '100g' });
    expect(result.matchedVariant?.id).toBe('variant-1');
  });

  it('ignores a dimension that no SKU is sold with', () => {
    const attributes: Record<string, CatalogAttribute[]> = {
      ...ATTRIBUTES,
      colour: [{ id: 'colour-1', name: 'Pink', slug: '#ffc5ce', type: 'colour', displayOrder: 1 }],
    };
    const result = priceFor({ shape: 'Square', size: '50g', colour: 'Pink' }, VARIANTS, attributes);
    expect(result.matchedVariant?.id).toBe('variant-1');
  });
});
