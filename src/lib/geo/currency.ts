export interface CurrencyInfo {
  code: string;
  symbol: string;
  /** Approximate local-unit equivalent of 1 USD for realistic worldwide heuristic cost estimates */
  perUsd: number;
}

/**
 * Worldwide country (ISO 3166-1 alpha-2) -> currency & rough PPP/price scale.
 * Covers major global destinations instantly with zero network latency;
 * unknown countries fall back gracefully to REST Countries or USD.
 */
const COUNTRY_CURRENCIES: Record<string, CurrencyInfo> = {
  PH: { code: 'PHP', symbol: '₱', perUsd: 56 },
  US: { code: 'USD', symbol: '$', perUsd: 1 },
  CA: { code: 'CAD', symbol: 'CA$', perUsd: 1.38 },
  GB: { code: 'GBP', symbol: '£', perUsd: 0.79 },
  JP: { code: 'JPY', symbol: '¥', perUsd: 152 },
  KR: { code: 'KRW', symbol: '₩', perUsd: 1380 },
  SG: { code: 'SGD', symbol: 'S$', perUsd: 1.34 },
  TH: { code: 'THB', symbol: '฿', perUsd: 35 },
  ID: { code: 'IDR', symbol: 'Rp', perUsd: 15800 },
  MY: { code: 'MYR', symbol: 'RM', perUsd: 4.5 },
  VN: { code: 'VND', symbol: '₫', perUsd: 25000 },
  TW: { code: 'TWD', symbol: 'NT$', perUsd: 32 },
  HK: { code: 'HKD', symbol: 'HK$', perUsd: 7.8 },
  CN: { code: 'CNY', symbol: '¥', perUsd: 7.2 },
  IN: { code: 'INR', symbol: '₹', perUsd: 84 },
  AU: { code: 'AUD', symbol: 'A$', perUsd: 1.54 },
  NZ: { code: 'NZD', symbol: 'NZ$', perUsd: 1.68 },
  MX: { code: 'MXN', symbol: 'MX$', perUsd: 19 },
  BR: { code: 'BRL', symbol: 'R$', perUsd: 5.7 },
  AR: { code: 'ARS', symbol: 'ARS$', perUsd: 1000 },
  CH: { code: 'CHF', symbol: 'CHF ', perUsd: 0.88 },
  SE: { code: 'SEK', symbol: 'kr', perUsd: 10.6 },
  NO: { code: 'NOK', symbol: 'kr', perUsd: 11 },
  DK: { code: 'DKK', symbol: 'kr', perUsd: 7 },
  PL: { code: 'PLN', symbol: 'zł', perUsd: 4 },
  CZ: { code: 'CZK', symbol: 'Kč', perUsd: 23.5 },
  TR: { code: 'TRY', symbol: '₺', perUsd: 34 },
  AE: { code: 'AED', symbol: 'AED ', perUsd: 3.67 },
  SA: { code: 'SAR', symbol: 'SAR ', perUsd: 3.75 },
  ZA: { code: 'ZAR', symbol: 'R', perUsd: 18 },
  // Eurozone countries
  FR: { code: 'EUR', symbol: '€', perUsd: 0.92 },
  DE: { code: 'EUR', symbol: '€', perUsd: 0.92 },
  IT: { code: 'EUR', symbol: '€', perUsd: 0.92 },
  ES: { code: 'EUR', symbol: '€', perUsd: 0.92 },
  PT: { code: 'EUR', symbol: '€', perUsd: 0.92 },
  NL: { code: 'EUR', symbol: '€', perUsd: 0.92 },
  BE: { code: 'EUR', symbol: '€', perUsd: 0.92 },
  AT: { code: 'EUR', symbol: '€', perUsd: 0.92 },
  IE: { code: 'EUR', symbol: '€', perUsd: 0.92 },
  FI: { code: 'EUR', symbol: '€', perUsd: 0.92 },
  GR: { code: 'EUR', symbol: '€', perUsd: 0.92 },
};

const SYMBOL_TO_CODE: Record<string, CurrencyInfo> = {
  '₱': COUNTRY_CURRENCIES.PH,
  '$': COUNTRY_CURRENCIES.US,
  '€': COUNTRY_CURRENCIES.FR,
  '£': COUNTRY_CURRENCIES.GB,
  '¥': COUNTRY_CURRENCIES.JP,
  '₩': COUNTRY_CURRENCIES.KR,
  '฿': COUNTRY_CURRENCIES.TH,
  '₹': COUNTRY_CURRENCIES.IN,
  '₫': COUNTRY_CURRENCIES.VN,
  '₺': COUNTRY_CURRENCIES.TR,
  'S$': COUNTRY_CURRENCIES.SG,
  'A$': COUNTRY_CURRENCIES.AU,
  'CA$': COUNTRY_CURRENCIES.CA,
  'HK$': COUNTRY_CURRENCIES.HK,
  'NT$': COUNTRY_CURRENCIES.TW,
  RM: COUNTRY_CURRENCIES.MY,
  Rp: COUNTRY_CURRENCIES.ID,
};

const CODE_TO_INFO: Record<string, CurrencyInfo> = Object.values(COUNTRY_CURRENCIES).reduce(
  (acc, info) => {
    if (!acc[info.code]) acc[info.code] = info;
    return acc;
  },
  {} as Record<string, CurrencyInfo>
);

/** Rough cost-of-living multiplier relative to US baseline so estimates feel realistic per country */
const COST_INDEX: Record<string, number> = {
  PH: 0.42,
  TH: 0.42,
  VN: 0.35,
  ID: 0.38,
  IN: 0.32,
  MY: 0.48,
  MX: 0.55,
  BR: 0.55,
  TR: 0.5,
  JP: 0.78,
  KR: 0.78,
  TW: 0.6,
  ES: 0.82,
  PT: 0.78,
  IT: 0.88,
  GR: 0.76,
  DE: 0.9,
  FR: 0.96,
  NL: 0.98,
  GB: 1.05,
  SG: 0.92,
  AU: 0.98,
  CA: 0.92,
  US: 1.0,
  CH: 1.35,
};

export function getCurrencyForCountry(countryCode?: string): CurrencyInfo {
  if (!countryCode) return COUNTRY_CURRENCIES.US;
  return COUNTRY_CURRENCIES[countryCode.toUpperCase()] ?? COUNTRY_CURRENCIES.US;
}

export function getCurrencyByCode(code?: string): CurrencyInfo | null {
  if (!code) return null;
  return CODE_TO_INFO[code.toUpperCase()] ?? null;
}

export function detectCurrencyFromText(text: string): {
  amount: number | null;
  currency: CurrencyInfo | null;
} {
  // Match explicit currency symbols or ISO codes next to numbers
  const symbolPattern =
    /(CA\$|NT\$|HK\$|NZ\$|MX\$|S\$|A\$|R\$|RM|Rp|[₱$€£¥₩฿₹₫₺])\s*([0-9][0-9,]*(?:\.[0-9]+)?)/i;
  const symbolMatch = text.match(symbolPattern);
  if (symbolMatch) {
    const rawSym = symbolMatch[1];
    const normalizedKey =
      Object.keys(SYMBOL_TO_CODE).find((k) => k.toLowerCase() === rawSym.toLowerCase()) ?? rawSym;
    const amount = Number(symbolMatch[2].replace(/,/g, ''));
    return {
      amount: Number.isFinite(amount) ? amount : null,
      currency: SYMBOL_TO_CODE[normalizedKey] ?? null,
    };
  }

  const codePattern =
    /\b(PHP|USD|EUR|GBP|JPY|KRW|SGD|THB|IDR|MYR|VND|TWD|HKD|CNY|INR|AUD|CAD|NZD|CHF|MXN|BRL)\s*([0-9][0-9,]*(?:\.[0-9]+)?)|([0-9][0-9,]*(?:\.[0-9]+)?)\s*(PHP|USD|EUR|GBP|JPY|KRW|SGD|THB|IDR|MYR|VND|TWD|HKD|CNY|INR|AUD|CAD|NZD|CHF|MXN|BRL|pesos?|dollars?|euros?|pounds?|yen|won|baht)\b/i;
  const codeMatch = text.match(codePattern);
  if (codeMatch) {
    const rawCode = (codeMatch[1] || codeMatch[4] || '').toLowerCase();
    const rawNum = codeMatch[2] || codeMatch[3] || '';
    const amount = Number(rawNum.replace(/,/g, ''));
    const aliasMap: Record<string, string> = {
      peso: 'PHP',
      pesos: 'PHP',
      dollar: 'USD',
      dollars: 'USD',
      euro: 'EUR',
      euros: 'EUR',
      pound: 'GBP',
      pounds: 'GBP',
      yen: 'JPY',
      won: 'KRW',
      baht: 'THB',
    };
    const iso = aliasMap[rawCode] ?? rawCode.toUpperCase();
    return {
      amount: Number.isFinite(amount) ? amount : null,
      currency: CODE_TO_INFO[iso] ?? null,
    };
  }

  // Fallback: "budget 500" or "under 40"
  const bareBudget = text.match(/\b(?:budget|under|max|around|for)\s+([0-9][0-9,]*)\b/i);
  if (bareBudget) {
    const amount = Number(bareBudget[1].replace(/,/g, ''));
    return { amount: Number.isFinite(amount) ? amount : null, currency: null };
  }

  return { amount: null, currency: null };
}

/**
 * Estimates typical per-person spend for a stop category in local currency,
 * respecting OSM `fee=no` tags and country cost-of-living index.
 */
export function estimateStopCost(
  category: string,
  countryCode: string,
  currency: CurrencyInfo,
  tags: Record<string, string> = {}
): { amount: number; confidence: 'free' | 'estimated' | 'verified' } {
  const fee = (tags.fee || '').toLowerCase();
  if (fee === 'no' || fee === '0' || fee === 'free') {
    return { amount: 0, confidence: 'verified' };
  }

  if (category === 'park') {
    return { amount: 0, confidence: 'free' };
  }

  if (category === 'viewpoint' && fee !== 'yes') {
    return { amount: 0, confidence: 'free' };
  }

  // Baseline US-dollar per-person spend for a casual day-out stop
  const usdBaseByCategory: Record<string, number> = {
    coffee: 6.5,
    food: 11,
    thrift: 9,
    bookshop: 8,
    museum: 10,
    viewpoint: 5,
    other: 6,
  };

  const baseUsd = usdBaseByCategory[category] ?? 6;
  const col = COST_INDEX[countryCode.toUpperCase()] ?? 0.75;
  const rawLocal = baseUsd * col * currency.perUsd;

  return {
    amount: roundCurrencyAmount(rawLocal, currency.code),
    confidence: 'estimated',
  };
}

export function roundCurrencyAmount(amount: number, currencyCode: string): number {
  if (amount <= 0) return 0;
  const code = currencyCode.toUpperCase();
  if (code === 'IDR' || code === 'VND') return Math.round(amount / 5000) * 5000;
  if (code === 'KRW') return Math.round(amount / 500) * 500;
  if (code === 'JPY') return Math.round(amount / 100) * 100;
  if (code === 'PHP' || code === 'THB' || code === 'INR' || code === 'TWD') {
    return Math.round(amount / 10) * 10;
  }
  if (amount >= 50) return Math.round(amount / 5) * 5;
  return Math.round(amount);
}

export function formatMoney(amount: number, currencySymbol: string, currencyCode?: string): string {
  if (amount === 0) return 'Free';
  const rounded = currencyCode ? roundCurrencyAmount(amount, currencyCode) : Math.round(amount);
  return `${currencySymbol}${rounded.toLocaleString('en-US')}`;
}
