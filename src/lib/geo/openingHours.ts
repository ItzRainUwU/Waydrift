import type { OpeningHoursStatus, StopCategory } from '@/types/waydrift';

const DAY_INDEX: Record<string, number> = {
  su: 0,
  mo: 1,
  tu: 2,
  we: 3,
  th: 4,
  fr: 5,
  sa: 6,
};

function parseHHMM(token: string): number | null {
  const m = token.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 24 || min > 59) return null;
  return h * 60 + min;
}

function dayMatchesSpec(dayNum: number, spec: string): boolean {
  const parts = spec.toLowerCase().split(',');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.includes('-')) {
      const [startStr, endStr] = trimmed.split('-').map((s) => s.trim().slice(0, 2));
      const s = DAY_INDEX[startStr];
      const e = DAY_INDEX[endStr];
      if (s === undefined || e === undefined) continue;
      if (s <= e) {
        if (dayNum >= s && dayNum <= e) return true;
      } else {
        // Wrap around Sunday, e.g. Fr-Mo
        if (dayNum >= s || dayNum <= e) return true;
      }
    } else {
      const d = DAY_INDEX[trimmed.slice(0, 2)];
      if (d === dayNum) return true;
    }
  }
  return false;
}

/**
 * Lightweight, zero-dependency OSM `opening_hours` evaluator.
 * Handles common worldwide OSM syntax (`24/7`, `Mo-Su 08:00-22:00`, `Tu-Sa 10:00-18:00; Mo off`,
 * overnight bars `18:00-02:00`, etc.) and honestly marks missing/complex strings as `likely_open` or `uncertain`.
 */
export function evaluateOpeningHours(
  raw: string | undefined,
  dateYYYYMMDD: string,
  visitMinutes: number,
  category: StopCategory
): { status: OpeningHoursStatus; note: string } {
  if (!raw || !raw.trim()) {
    if (category === 'park' || category === 'viewpoint') {
      return { status: 'likely_open', note: 'Open public area (hours not listed on OSM)' };
    }
    return { status: 'uncertain', note: 'Opening hours not listed on OpenStreetMap' };
  }

  const normalized = raw.trim();
  if (/^24\/7$/i.test(normalized)) {
    return { status: 'open', note: 'Open 24/7' };
  }

  const [y, m, d] = dateYYYYMMDD.split('-').map(Number);
  const dayOfWeek = Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)
    ? new Date(Date.UTC(y, m - 1, d)).getUTCDay()
    : new Date().getDay();

  const rules = normalized.split(';').map((r) => r.trim()).filter(Boolean);
  let matchedAnyRule = false;
  let isOpen = false;
  let explicitlyClosed = false;

  for (const rule of rules) {
    // Check if rule has a day prefix like "Mo-Fr ..."
    const dayPrefixMatch = rule.match(
      /^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:(?:-|,)\s*(?:Mo|Tu|We|Th|Fr|Sa|Su))*)\s+(.+)$/i
    );

    let timePart = rule;
    if (dayPrefixMatch) {
      if (!dayMatchesSpec(dayOfWeek, dayPrefixMatch[1])) continue;
      timePart = dayPrefixMatch[2].trim();
    }

    if (/^(off|closed)$/i.test(timePart)) {
      matchedAnyRule = true;
      explicitlyClosed = true;
      isOpen = false;
      continue;
    }

    const ranges = timePart.split(',');
    for (const range of ranges) {
      const rm = range.trim().match(/^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
      if (!rm) continue;
      const start = parseHHMM(rm[1]);
      const end = parseHHMM(rm[2]);
      if (start === null || end === null) continue;
      matchedAnyRule = true;
      if (end > start) {
        if (visitMinutes >= start && visitMinutes <= end - 20) {
          isOpen = true;
          explicitlyClosed = false;
        }
      } else {
        // Overnight span (e.g. 17:00-02:00)
        if (visitMinutes >= start || visitMinutes <= end) {
          isOpen = true;
          explicitlyClosed = false;
        }
      }
    }
  }

  if (isOpen) {
    return { status: 'open', note: `Open (${normalized})` };
  }
  if (explicitlyClosed || matchedAnyRule) {
    return { status: 'closed', note: `May be closed at this hour (${normalized})` };
  }

  return { status: 'uncertain', note: `Check hours (${normalized})` };
}
