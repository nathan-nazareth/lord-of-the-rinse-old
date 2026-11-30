import { describe, expect, it } from 'vitest';
import { parseDiscountTiers, validateEmail, validateName, validatePhone } from './validators';

describe('validateEmail', () => {
  it('returns true for a valid email', () => {
    expect(validateEmail('user@example.com')).toBe(true);
  });

  it('returns false for missing @ sign', () => {
    expect(validateEmail('userexample.com')).toBe(false);
  });

  it('returns false for missing domain', () => {
    expect(validateEmail('user@')).toBe(false);
  });

  it('returns false for empty string', () => {
    expect(validateEmail('')).toBe(false);
  });

  it('returns false for whitespace-only input', () => {
    expect(validateEmail('   ')).toBe(false);
  });

  it('returns true for email with subdomain', () => {
    expect(validateEmail('user@mail.example.com')).toBe(true);
  });
});

describe('validatePhone', () => {
  it('returns true for a valid 10-digit phone number', () => {
    expect(validatePhone('1234567890')).toBe(true);
  });

  it('returns true for phone with dashes', () => {
    expect(validatePhone('123-456-7890')).toBe(true);
  });

  it('returns true for phone with country code', () => {
    expect(validatePhone('+1 (234) 567-8901')).toBe(true);
  });

  it('returns false for fewer than 7 digits', () => {
    expect(validatePhone('123456')).toBe(false);
  });

  it('returns false for empty string', () => {
    expect(validatePhone('')).toBe(false);
  });

  it('returns true for exactly 7 digits', () => {
    expect(validatePhone('1234567')).toBe(true);
  });
});

describe('validateName', () => {
  it('returns true for a name with 2+ characters', () => {
    expect(validateName('Jo')).toBe(true);
  });

  it('returns true for a full name', () => {
    expect(validateName('John Doe')).toBe(true);
  });

  it('returns false for a single character', () => {
    expect(validateName('J')).toBe(false);
  });

  it('returns false for empty string', () => {
    expect(validateName('')).toBe(false);
  });

  it('returns false for whitespace-only string', () => {
    expect(validateName('   ')).toBe(false);
  });

  it('returns true after trimming leading/trailing whitespace', () => {
    expect(validateName('  Jo  ')).toBe(true);
  });
});

describe('parseDiscountTiers', () => {
  it('parses valid tiers', () => {
    const result = parseDiscountTiers([
      { minItems: '4', percent: '15' },
      { minItems: '2', percent: '10' },
    ]);
    expect(result).toEqual({
      tiers: [
        { minItems: 4, percent: 15 },
        { minItems: 2, percent: 10 },
      ],
    });
  });

  it('ignores blank rows', () => {
    const result = parseDiscountTiers([
      { minItems: '2', percent: '10' },
      { minItems: '', percent: '' },
    ]);
    expect(result).toEqual({ tiers: [{ minItems: 2, percent: 10 }] });
  });

  it('accepts an empty list, which turns bulk discounts off', () => {
    expect(parseDiscountTiers([])).toEqual({ tiers: [] });
  });

  it('rejects a threshold below one item', () => {
    const result = parseDiscountTiers([{ minItems: '0', percent: '10' }]);
    expect(result).toHaveProperty('error');
  });

  it('rejects a fractional threshold', () => {
    const result = parseDiscountTiers([{ minItems: '2.5', percent: '10' }]);
    expect(result).toHaveProperty('error');
  });

  it('rejects a non-numeric threshold', () => {
    const result = parseDiscountTiers([{ minItems: 'two', percent: '10' }]);
    expect(result).toHaveProperty('error');
  });

  it('rejects a percentage above 100', () => {
    const result = parseDiscountTiers([{ minItems: '2', percent: '120' }]);
    expect(result).toHaveProperty('error');
  });

  it('rejects a negative percentage', () => {
    const result = parseDiscountTiers([{ minItems: '2', percent: '-5' }]);
    expect(result).toHaveProperty('error');
  });

  it('rejects two tiers starting at the same item count', () => {
    const result = parseDiscountTiers([
      { minItems: '2', percent: '10' },
      { minItems: '2', percent: '20' },
    ]);
    expect(result).toHaveProperty('error');
  });
});
