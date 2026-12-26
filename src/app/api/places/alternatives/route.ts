import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { findRealPlaces } from '@/lib/apis/places';
import { estimateStopCost, getCurrencyByCode, getCurrencyForCountry } from '@/lib/geo/currency';
import { evaluateOpeningHours } from '@/lib/geo/openingHours';
import { haversineMeters, hhmmToMinutes } from '@/lib/geo/routingMath';
import { getCategoryFallbackAsset } from '@/lib/geo/externalLinks';
import type { DayPlan, RawPlace } from '@/types/waydrift';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const AlternativesSchema = z.object({
  plan: z.any(),
  targetStopId: z.string(),
  requireIndoor: z.boolean().optional(),
  limit: z.number().int().min(1).max(12).optional(),
});

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = AlternativesSchema.safeParse(body);
  if (!parsed.success || !parsed.data.plan?.stops) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  const plan = parsed.data.plan as DayPlan;
  const target = plan.stops.find((s) => s.id === parsed.data.targetStopId);
  if (!target) {
    return NextResponse.json({ error: 'Stop not found in plan' }, { status: 404 });
  }

  let pool: RawPlace[] = [...(plan.backupPlaces ?? [])];
  if (pool.length < 8) {
    try {
      const fresh = await findRealPlaces(
        target.lat,
        target.lng,
        plan.area.name,
        plan.request.vibes,
        2400
      );
      const seen = new Set(pool.map((p) => p.id));
      for (const p of fresh.places) {
        if (!seen.has(p.id)) pool.push(p);
      }
    } catch {
      // Keep existing backup pool
    }
  }

  const currentIds = new Set(plan.stops.map((s) => s.id));
  const currency =
    getCurrencyByCode(plan.area.currencyCode) ?? getCurrencyForCountry(plan.area.countryCode);
  const arrivalMin = hhmmToMinutes(target.arrivalLocal);
  const limit = parsed.data.limit ?? 6;

  const alternatives = pool
    .filter((p) => {
      if (currentIds.has(p.id)) return false;
      if (parsed.data.requireIndoor && p.indoorOutdoor === 'outdoor') return false;
      return true;
    })
    .map((p) => {
      const distanceMeters = haversineMeters(target.lat, target.lng, p.lat, p.lng);
      const hrs = evaluateOpeningHours(p.openingHoursRaw, plan.request.date, arrivalMin, p.category);
      const cost = estimateStopCost(p.category, plan.area.countryCode, currency, p.tags);
      let rank = p.score - distanceMeters / 130;
      if (p.category === target.category) rank += 18;
      if (hrs.status === 'closed') rank -= 45;
      return {
        place: p,
        distanceMeters,
        estimatedCost: cost.amount,
        priceConfidence: cost.confidence,
        openingHoursStatus: hrs.status,
        openingHoursNote: hrs.note,
        categoryAsset: getCategoryFallbackAsset(p.category),
        rank,
      };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit);

  return NextResponse.json({ status: 'ok', targetStopId: target.id, alternatives });
}
