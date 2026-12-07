/**
 * Convert a payment amount to US cents (Tolt programs are priced in one currency; ours is USD).
 *
 * amountMinor is the provider's smallest unit: cents for USD, kobo for NGN.
 * NGN needs a rate (naira per 1 US dollar) from the environment, because a silent guess would
 * mis-pay partners. Any other currency returns null, and the caller skips and logs it.
 */
export function toUsdCents(amountMinor: number, currency: string, ngnPerUsd?: number): number | null {
  const cur = String(currency || '').toUpperCase();
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) return null;
  if (cur === 'USD') return Math.round(amountMinor);
  if (cur === 'NGN') {
    if (!ngnPerUsd || !Number.isFinite(ngnPerUsd) || ngnPerUsd <= 0) return null;
    // kobo -> naira (/100) -> dollars (/rate) -> cents (*100)  ==  kobo / rate
    return Math.round(amountMinor / ngnPerUsd);
  }
  return null;
}

/** Tolt customer ids are short opaque strings. Reject anything else before saving it. */
export function isValidToltCustomerId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{6,80}$/.test(id);
}
