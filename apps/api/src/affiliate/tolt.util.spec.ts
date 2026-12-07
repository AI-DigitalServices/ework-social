import { toUsdCents, isValidToltCustomerId } from './tolt.util';

describe('toUsdCents', () => {
  it('passes USD cents through', () => {
    expect(toUsdCents(2900, 'USD')).toBe(2900);
    expect(toUsdCents(2900, 'usd')).toBe(2900);
  });

  it('converts NGN kobo with a rate', () => {
    // 1,500,000 kobo = 15,000 naira; at 1,500 naira per dollar = $10.00 = 1000 cents
    expect(toUsdCents(1500000, 'NGN', 1500)).toBe(1000);
  });

  it('skips NGN without a usable rate', () => {
    expect(toUsdCents(1500000, 'NGN')).toBeNull();
    expect(toUsdCents(1500000, 'NGN', 0)).toBeNull();
    expect(toUsdCents(1500000, 'NGN', NaN)).toBeNull();
  });

  it('skips other currencies and bad amounts', () => {
    expect(toUsdCents(1000, 'EUR')).toBeNull();
    expect(toUsdCents(0, 'USD')).toBeNull();
    expect(toUsdCents(-5, 'USD')).toBeNull();
    expect(toUsdCents(NaN, 'USD')).toBeNull();
  });
});

describe('isValidToltCustomerId', () => {
  it('accepts opaque ids', () => {
    expect(isValidToltCustomerId('cus_3VbHc5dPj8fKq2LmZx7RtYw')).toBe(true);
  });

  it('rejects unsafe or empty values', () => {
    expect(isValidToltCustomerId('')).toBe(false);
    expect(isValidToltCustomerId('a b')).toBe(false);
    expect(isValidToltCustomerId('x'.repeat(200))).toBe(false);
    expect(isValidToltCustomerId(123 as any)).toBe(false);
    expect(isValidToltCustomerId("abc'; DROP TABLE")).toBe(false);
  });
});
