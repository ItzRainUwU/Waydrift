import type { ParsedIntent, PlanRequestInput, StopCategory, TravelMode } from '@/types/waydrift';
import { detectCurrencyFromText, getCurrencyByCode } from '@/lib/geo/currency';
import {localOnly, type Generate} from './generation';

const VIBE_KEYWORDS: Array<{ category: StopCategory; patterns: RegExp[] }> = [
  {
    category: 'coffee',
    patterns: [/\bcoffee\b/i, /\bcaf[eé]s?\b/i, /\bespresso\b/i, /\bmatcha\b/i, /\btea\b/i, /\blatte\b/i, /\bbrunch\b/i],
  },
  {
    category: 'thrift',
    patterns: [/\bthrift\b/i, /\bvintage\b/i, /\bukay\b/i, /\bsecond[\s-]?hand\b/i, /\bmarket\b/i, /\bflea\b/i, /\bshop(?:ping)?\b/i, /\bboutique\b/i],
  },
  {
    category: 'museum',
    patterns: [/\bmuseum\b/i, /\bgallery\b/i, /\bart\b/i, /\bexhibit\b/i, /\bculture\b/i, /\bhistory\b/i, /\bcinema\b/i],
  },
  {
    category: 'bookshop',
    patterns: [/\bbook(?:s|shop|store)?\b/i, /\blibrary\b/i, /\bstationery\b/i, /\bvinyl\b/i, /\brecord\b/i, /\bquiet\b/i],
  },
  {
    category: 'food',
    patterns: [/\bfood\b/i, /\beat\b/i, /\bdinner\b/i, /\blunch\b/i, /\bsnack\b/i, /\bramen\b/i, /\bbakery\b/i, /\bpastry\b/i, /\bpastries\b/i, /\bstreet\s?food\b/i, /\bbar\b/i, /\bdessert\b/i],
  },
  {
    category: 'park',
    patterns: [/\bpark\b/i, /\bgarden\b/i, /\bnature\b/i, /\bstroll\b/i, /\bgreen\b/i, /\bpicnic\b/i],
  },
  {
    category: 'viewpoint',
    patterns: [/\bsunset\b/i, /\bgolden\s?hour\b/i, /\bview(?:point)?\b/i, /\brooftop\b/i, /\bterrace\b/i, /\bskyline\b/i, /\blookout\b/i, /\boverlook\b/i],
  },
];

function extractAreaHeuristically(prompt: string): string {
  // Look for "in <Area>" or "in <Neighborhood, City>" stopping before budget/vibe/time tokens
  const prepMatch = prompt.split(/\s+(?:with|for|under|budget|starting|from|today|tomorrow)\b/i)[0].match(
    /\b(?:in|around|near|exploring|visiting)\s+([A-Za-zÀ-ÿ0-9' .-]{2,36}(?:,\s*[A-Za-zÀ-ÿ' .-]{2,28})?)(?=\s*(?:,|with|for|\d|\$|₱|€|£|¥|₩|฿|\+|under|budget|starting|from|today|tomorrow|$))/i
  );
  if (prepMatch && prepMatch[1]) {
    // Strip trailing comma-part if it accidentally grabbed a vibe word like ", coffee"
    const raw = prepMatch[1].trim();
    const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length === 2) {
      const secondIsVibe = VIBE_KEYWORDS.some((g) => g.patterns.some((p) => p.test(parts[1])));
      if (secondIsVibe) return parts[0];
    }
    return raw;
  }

  // Try first comma-separated segment if it looks like a place name
  const firstSegment = prompt.split(',')[0]?.trim() ?? '';
  const cleaned = firstSegment
    .replace(/^\d+(?:\.\d+)?\s*(?:hours?|hrs?|h)\s*(?:in|around)?\s*/i, '')
    .replace(/\b(?:today|tomorrow|afternoon|morning|evening)\b/gi, '')
    .trim();

  if (cleaned.length >= 2 && cleaned.length <= 45) {
    return cleaned;
  }

  return prompt.trim().slice(0, 45);
}

function extractDurationHours(prompt: string): number {
  const m = prompt.match(/\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/i);
  if (m) {
    const val = Number(m[1]);
    if (Number.isFinite(val)) return Math.max(2, Math.min(12, Math.round(val * 2) / 2));
  }
  if (/\bfull\s?day\b/i.test(prompt)) return 8;
  if (/\bhalf\s?day\b|\bafternoon\b|\bmorning\b/i.test(prompt)) return 5;
  if (/\bevening\b|\bquick\b/i.test(prompt)) return 3;
  return 6;
}

function extractStartTime(prompt: string): string {
  const explicit = prompt.match(/\b(?:at|from|starting|start)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (explicit) {
    let h = Number(explicit[1]);
    const min = Number(explicit[2] || '0');
    const mer = (explicit[3] || '').toLowerCase();
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
    if (!mer && h >= 1 && h <= 7) h += 12; // "starting 2" usually means 2 pm for day outings
    return `${String(Math.min(22, Math.max(6, h))).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }
  if (/\bmorning\b/i.test(prompt)) return '09:30';
  if (/\bevening\b|\bnight\b/i.test(prompt)) return '17:00';
  if (/\bsunset\b|\bgolden\s?hour\b/i.test(prompt)) return '12:00';
  return '12:00';
}

function extractMode(prompt: string): TravelMode {
  if (/\b(?:drive|driving|car|taxi|grab|uber)\b/i.test(prompt)) return 'driving';
  if (/\b(?:bike|biking|cycling|bicycle)\b/i.test(prompt)) return 'cycling';
  return 'walking';
}

function extractDate(prompt: string): string {
  const now = new Date();
  now.setMinutes(now.getMinutes()-now.getTimezoneOffset());
  if (/\btomorrow\b/i.test(prompt)) {
    const d = new Date(now.getTime() + 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  const isoMatch = prompt.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];
  return now.toISOString().slice(0, 10);
}

function heuristicParseIntent(input: PlanRequestInput): ParsedIntent {
  const prompt = input.prompt.trim();
  const vibes: StopCategory[] = [];
  const vibeKeywords: string[] = [];

  for (const group of VIBE_KEYWORDS) {
    for (const pattern of group.patterns) {
      const m = prompt.match(pattern);
      if (m) {
        if (!vibes.includes(group.category)) vibes.push(group.category);
        if (!vibeKeywords.includes(m[0].toLowerCase())) vibeKeywords.push(m[0].toLowerCase());
      }
    }
  }

  if (vibes.length === 0) {
    vibes.push('coffee', 'museum', 'park', 'food');
  }

  const detectedMoney = detectCurrencyFromText(prompt);
  const overrideCurrency = getCurrencyByCode(input.currencyCode);
  const durationHours = input.durationHours ?? extractDurationHours(prompt);
  const anchorSunset = /\bsunset\b|\bgolden\s?hour\b|\bskyline\b|\brooftop\b/i.test(prompt);
  const preferIndoor = /\brainy\b|\bindoor\b|\bcozy\b|\baircon\b|\bac\b/i.test(prompt);

  const stopCountTarget = Math.max(
    3,
    Math.min(6, Math.round(durationHours / 1.45))
  );

  return {
    rawPrompt: prompt,
    areaQuery: input.selectedArea?.name || extractAreaHeuristically(prompt),
    date: input.date || extractDate(prompt),
    startTime: input.startTime || extractStartTime(prompt),
    durationHours,
    budget: input.budget !== undefined ? input.budget : detectedMoney.amount,
    budgetCurrencyCode: overrideCurrency?.code ?? detectedMoney.currency?.code,
    budgetCurrencySymbol: overrideCurrency?.symbol ?? detectedMoney.currency?.symbol,
    vibes,
    vibeKeywords,
    mode: input.mode || extractMode(prompt),
    anchorSunset,
    preferIndoor,
    stopCountTarget,
  };
}

interface LlmParsedIntent {
  areaQuery?: string;
  durationHours?: number;
  startTime?: string;
  budget?: number | null;
  budgetCurrencyCode?: string | null;
  vibes?: string[];
  vibeKeywords?: string[];
  mode?: TravelMode;
  anchorSunset?: boolean;
  preferIndoor?: boolean;
}

const VALID_VIBES = new Set<StopCategory>([
  'coffee',
  'thrift',
  'park',
  'museum',
  'food',
  'bookshop',
  'viewpoint',
  'other',
]);

/**
 * Parses a natural-language day-plan prompt for any city/neighborhood worldwide.
 * Uses the multi-key LLM router when configured, with instant deterministic fallback.
 */
export async function parseUserIntent(
  input: PlanRequestInput, generateStructuredJson: Generate = localOnly
): Promise<{ intent: ParsedIntent; providerUsed: string }> {
  const base = heuristicParseIntent(input);

  const systemPrompt = `You parse a user's single-line day-trip request for ANY city or neighborhood in the world into clean JSON.
Return strictly this JSON object:
{
  "areaQuery": "neighborhood or city (include country/region if user mentioned it)",
  "durationHours": number (2 to 12),
  "startTime": "HH:mm" (24-hour local time, default "12:00"),
  "budget": number or null,
  "budgetCurrencyCode": "ISO 4217 code like PHP, JPY, EUR, USD, GBP or null",
  "vibes": array of values strictly from ["coffee","thrift","park","museum","food","bookshop","viewpoint"],
  "vibeKeywords": array of short lowercase keywords from user prompt,
  "mode": "walking" | "cycling" | "driving",
  "anchorSunset": boolean,
  "preferIndoor": boolean
}`;

  const llm = await generateStructuredJson<LlmParsedIntent>(
    systemPrompt,
    `User request: "${input.prompt}"`,
    { tier: 'fast', timeoutMs: 6500, maxAttempts: 4 }
  );

  if (!llm.data) {
    return { intent: base, providerUsed: llm.providerUsed };
  }

  const d = llm.data;
  const parsedVibes = Array.isArray(d.vibes)
    ? (d.vibes.filter((v): v is StopCategory => VALID_VIBES.has(v as StopCategory)) as StopCategory[])
    : [];

  const llmCurrency = getCurrencyByCode(d.budgetCurrencyCode || undefined);
  const overrideCurrency = getCurrencyByCode(input.currencyCode);
  const durationHours =
    input.durationHours ??
    (typeof d.durationHours === 'number' && d.durationHours >= 2 && d.durationHours <= 12
      ? d.durationHours
      : base.durationHours);

  const intent: ParsedIntent = {
    rawPrompt: base.rawPrompt,
    areaQuery: input.selectedArea?.name || (d.areaQuery?.trim() || base.areaQuery),
    date: input.date || base.date,
    startTime:
      input.startTime ||
      (d.startTime && /^\d{2}:\d{2}$/.test(d.startTime) ? d.startTime : base.startTime),
    durationHours,
    budget:
      input.budget !== undefined
        ? input.budget
        : typeof d.budget === 'number' && Number.isFinite(d.budget)
          ? d.budget
          : base.budget,
    budgetCurrencyCode:
      overrideCurrency?.code ?? llmCurrency?.code ?? base.budgetCurrencyCode,
    budgetCurrencySymbol:
      overrideCurrency?.symbol ?? llmCurrency?.symbol ?? base.budgetCurrencySymbol,
    vibes: parsedVibes.length > 0 ? parsedVibes : base.vibes,
    vibeKeywords:
      Array.isArray(d.vibeKeywords) && d.vibeKeywords.length > 0
        ? d.vibeKeywords.slice(0, 8)
        : base.vibeKeywords,
    mode:
      input.mode ||
      (d.mode === 'walking' || d.mode === 'cycling' || d.mode === 'driving'
        ? d.mode
        : base.mode),
    anchorSunset: typeof d.anchorSunset === 'boolean' ? d.anchorSunset : base.anchorSunset,
    preferIndoor: typeof d.preferIndoor === 'boolean' ? d.preferIndoor : base.preferIndoor,
    stopCountTarget: Math.max(3, Math.min(6, Math.round(durationHours / 1.45))),
  };

  return { intent, providerUsed: llm.providerUsed };
}
