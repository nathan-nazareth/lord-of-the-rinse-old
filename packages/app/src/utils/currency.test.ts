import { describe, expect, it } from 'vitest';
import { formatMoney, resolveCurrencySymbol } from './currency';

describe('resolveCurrencySymbol', () => {
  it('maps the currencies the shop uses to their symbol', () => {
    expect(resolveCurrencySymbol('INR')).toBe('₹');
    expect(resolveCurrencySymbol('USD')).toBe('$');
    expect(resolveCurrencySymbol('eur')).toBe('€');
  });

  it('falls back to the code when the currency is unknown', () => {
    expect(resolveCurrencySymbol('SEK')).toBe('SEK ');
  });

  it('falls back to the rupee when no currency is configured', () => {
    expect(resolveCurrencySymbol(undefined)).toBe('₹');
    expect(resolveCurrencySymbol(null)).toBe('₹');
  });
});

describe('formatMoney', () => {
  it('always shows two decimals', () => {
    expect(formatMoney(225, 'USD')).toBe('$225.00');
    expect(formatMoney(22.5, 'USD')).toBe('$22.50');
    expect(formatMoney(202, 'INR')).toBe('₹202.00');
  });

  it('keeps an unknown currency readable', () => {
    expect(formatMoney(120, 'SEK')).toBe('SEK 120.00');
  });

  it('never renders NaN or Infinity', () => {
    expect(formatMoney(Number.NaN, 'USD')).toBe('$0.00');
    expect(formatMoney(Number.POSITIVE_INFINITY, 'USD')).toBe('$0.00');
  });
});
