import { NextRequest, NextResponse } from 'next/server';
import { searchAreasWorldwide } from '@/lib/apis/geocode';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') || '').trim();
  const limitRaw = Number(req.nextUrl.searchParams.get('limit') || '5');
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(10, limitRaw)) : 5;

  if (q.length < 2) {
    return NextResponse.json({ query: q, candidates: [] });
  }

  try {
    const candidates = await searchAreasWorldwide(q, limit);
    return NextResponse.json({ query: q, candidates });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Geocode lookup failed', candidates: [] },
      { status: 500 }
    );
  }
}
