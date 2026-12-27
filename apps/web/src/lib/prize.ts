/** Reads amounts out of prize text such as "$10,000 in prizes" or "150,000 INR + 8,000 USD in prizes". */

/** Currencies the filter always offers, in this order. Others join when a listing uses them. */
export const MAIN_CURRENCIES = ['USD', 'EUR', 'GBP', 'ZAR', 'NGN', 'INR'];

const SYMBOL: Record<string, string> = {
  USD: '$', EUR: '€', GBP: '£', ZAR: 'R', NGN: '₦', INR: '₹', CAD: 'C$', AUD: 'A$', NZD: 'NZ$', SGD: 'S$', HKD: 'HK$',
  BRL: 'R$', JPY: '¥', KRW: '₩', TRY: '₺', PHP: '₱', VND: '₫', THB: '฿', GHS: 'GH₵', KES: 'KSh', IDR: 'Rp', MYR: 'RM',
};

/** What stands before a number. A bare "$" is US dollars. */
const FROM_SYMBOL: Record<string, string> = {
  ...Object.fromEntries(Object.entries(SYMBOL).map(([code, symbol]) => [symbol.toUpperCase(), code])),
  US$: 'USD', CA$: 'CAD', AU$: 'AUD', 'RS.': 'INR', RS: 'INR', '₵': 'GHS',
};

/** Stablecoins worth one dollar count as dollars. */
const DOLLAR_COINS = new Set(['USDC', 'USDT', 'USDG', 'USDS', 'PYUSD', 'DAI', 'XDAI']);
const FIAT = new Set([...Object.keys(SYMBOL), 'CHF', 'DKK', 'SEK', 'NOK', 'PLN', 'CZK', 'HUF', 'CNY', 'AED', 'SAR', 'EGP', 'MAD', 'UGX', 'TZS', 'RWF', 'ZMW', 'XOF', 'XAF', 'PKR', 'BDT', 'LKR', 'NPR', 'MXN', 'ARS', 'CLP', 'COP', 'TWD', 'ILS', 'RON', 'BGN', 'UAH', 'KZT', 'GEL']);
const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, lakh: 1e5, lakhs: 1e5, crore: 1e7, crores: 1e7 };

const escape = (s: string) => s.replace(/[.$]/g, '\\$&');
const SYMBOLS = Object.keys(FROM_SYMBOL).sort((a, b) => b.length - a.length).map(escape).join('|');
const AMOUNT = new RegExp(
  // "$", "$CAD", "USD" or "R" before the number
  `(?:(?<![\\p{L}])(${SYMBOLS})\\s?([A-Z]{3})?\\s?|\\b([A-Z]{3,5})\\s)?` +
    '(\\d[\\d,]*(?:\\.\\d+)?)' +
    '(?:\\s?(k|m|thousand|million|lakhs?|crores?)(?![\\p{L}]))?' +
    // "USD" or a token such as "SOL" after it. Upper case only, so words do not count.
    '(?:\\s?([A-Z][A-Z0-9]{2,6})(?![\\p{L}\\p{N}]))?',
  'gu',
);

const known = (code: string | undefined) => (code && DOLLAR_COINS.has(code) ? 'USD' : code && FIAT.has(code) ? code : null);

/** The largest amount per currency code. Empty when the text names no amount above zero. */
export function parsePrize(text: string | null): Map<string, number> {
  const out = new Map<string, number>();
  // Upper-case symbols and lower-case multipliers let one case-sensitive pattern do.
  const source = (text ?? '').replace(/(\d)\s?([KM])(?![\p{L}])/gu, (_, d: string, s: string) => d + s.toLowerCase()).replace(/\bRs\b/g, 'RS').replace(/\bRp\b/g, 'RP').replace(/\bKSh\b/g, 'KSH');
  for (const [, symbol, inner, before, digits, scale, after] of source.matchAll(AMOUNT)) {
    const code = known(inner) ?? known(after) ?? known(before) ?? (symbol ? FROM_SYMBOL[symbol] : after);
    const amount = Number(digits.replace(/,/g, '')) * (scale ? SCALE[scale] : 1);
    if (code && amount > 0) out.set(code, Math.max(out.get(code) ?? 0, amount));
  }
  return out;
}

export const currencySymbol = (code: string) => SYMBOL[code] ?? code;
/** "$ USD", "R ZAR", or just "SOL". */
export const currencyLabel = (code: string) => (SYMBOL[code] ? `${SYMBOL[code]} ${code}` : code);
