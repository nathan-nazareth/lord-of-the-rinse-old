// One place that decides how money is shown. The builder, the cart, the
// checkout page and the order notification all read the currency from the
// catalog settings, so they have to agree on the symbol and on the number
// of decimals.

const CURRENCY_SYMBOLS: Record<string, string> = {
  EUR: '€',
  GBP: '£',
  INR: '₹',
  USD: '$',
};

export function resolveCurrencySymbol(isoCode: string | null | undefined): string {
  if (!isoCode) return '₹';
  const code = isoCode.toUpperCase();
  // Unknown codes keep a trailing space so `formatMoney` reads "SEK 120.00".
  return CURRENCY_SYMBOLS[code] ?? `${code} `;
}

export function formatMoney(amount: number, isoCode: string | null | undefined): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${resolveCurrencySymbol(isoCode)}${safe.toFixed(2)}`;
}
