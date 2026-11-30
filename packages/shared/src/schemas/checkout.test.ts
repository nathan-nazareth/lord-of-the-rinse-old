import { describe, expect, it } from 'vitest';
import {
  checkoutItemSchema,
  checkoutRequestSchema,
  checkoutResponseSchema,
} from './checkout';

describe('checkoutItemSchema', () => {
  it('accepts valid item', () => {
    const result = checkoutItemSchema.safeParse({
      variantId: '550e8400-e29b-41d4-a716-446655440000',
      quantity: 2,
      displayName: 'Lavender Dreams',
      unitPrice: '12.99',
    });
    expect(result.success).toBe(true);
  });

  it('rejects negative quantity', () => {
    const result = checkoutItemSchema.safeParse({
      variantId: '550e8400-e29b-41d4-a716-446655440000',
      quantity: -1,
      displayName: 'Lavender Dreams',
      unitPrice: '12.99',
    });
    expect(result.success).toBe(false);
  });

  it('rejects empty displayName', () => {
    const result = checkoutItemSchema.safeParse({
      variantId: '550e8400-e29b-41d4-a716-446655440000',
      quantity: 1,
      displayName: '',
      unitPrice: '12.99',
    });
    expect(result.success).toBe(false);
  });
});

describe('checkoutRequestSchema', () => {
  it('accepts valid request', () => {
    const result = checkoutRequestSchema.safeParse({
      items: [{
        variantId: '550e8400-e29b-41d4-a716-446655440000',
        quantity: 2,
        displayName: 'Lavender Dreams',
        unitPrice: '12.99',
      }],
      customerName: 'John Doe',
      customerEmail: 'john@example.com',
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty items array', () => {
    const result = checkoutRequestSchema.safeParse({
      items: [],
      customerName: 'John Doe',
      customerEmail: 'john@example.com',
    });
    expect(result.success).toBe(false);
  });

  it('rejects invalid email', () => {
    const result = checkoutRequestSchema.safeParse({
      items: [{
        variantId: '550e8400-e29b-41d4-a716-446655440000',
        quantity: 1,
        displayName: 'Lavender Dreams',
        unitPrice: '12.99',
      }],
      customerName: 'John Doe',
      customerEmail: 'not-an-email',
    });
    expect(result.success).toBe(false);
  });

  it('rejects more than 100 line items', () => {
    const item = {
      variantId: '550e8400-e29b-41d4-a716-446655440000',
      quantity: 1,
      displayName: 'Lavender Dreams',
      unitPrice: '12.99',
    };
    const result = checkoutRequestSchema.safeParse({
      items: Array.from({ length: 101 }, () => item),
      customerName: 'John Doe',
      customerEmail: 'john@example.com',
    });
    expect(result.success).toBe(false);
  });

  it('rejects an oversized customer name', () => {
    const result = checkoutRequestSchema.safeParse({
      items: [{
        variantId: '550e8400-e29b-41d4-a716-446655440000',
        quantity: 1,
        displayName: 'Lavender Dreams',
        unitPrice: '12.99',
      }],
      customerName: 'a'.repeat(201),
      customerEmail: 'john@example.com',
    });
    expect(result.success).toBe(false);
  });

  it('rejects an oversized customer phone', () => {
    const result = checkoutRequestSchema.safeParse({
      items: [{
        variantId: '550e8400-e29b-41d4-a716-446655440000',
        quantity: 1,
        displayName: 'Lavender Dreams',
        unitPrice: '12.99',
      }],
      customerName: 'John Doe',
      customerEmail: 'john@example.com',
      customerPhone: '1'.repeat(51),
    });
    expect(result.success).toBe(false);
  });
});

describe('checkoutResponseSchema', () => {
  it('accepts valid response', () => {
    const result = checkoutResponseSchema.safeParse({
      reference: 'LOR-20260522-0001',
      status: 'new',
    });
    expect(result.success).toBe(true);
  });
});
