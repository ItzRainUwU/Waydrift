import { NextRequest, NextResponse } from 'next/server';
import { findRealPlaces } from '@/lib/apis/places';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const lat = Number(req.nextUrl.searchParams.get('lat'));
  const lng = Number(req.nextUrl.searchParams.get('lng'));
  const area = (req.nextUrl.searchParams.get('area') || 'this area').trim().slice(0, 80);
  const radiusRaw = Number(req.nextUrl.searchParams.get('radius') || '2200');
  const radius = Number.isFinite(radiusRaw)
    ? Math.max(800, Math.min(5000, Math.round(radiusRaw)))
    : 2200;

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ error: 'Valid lat and lng are required', places: [] }, { status: 400 });
  }

  try {
    const result = await findRealPlaces(lat, lng, area, [], radius);
    return NextResponse.json(result, {
      status: 200,
      headers: {
        'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=1200',
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : 'Nearby places lookup failed',
        places: [],
      },
      { status: 502 }
    );
  }
}
