import { WAYDRIFT_MAP_CONFIG } from '@/lib/mapConfig';
import { NextResponse } from 'next/server';
import { getRouterHealthSummary } from '@/lib/llm/router';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    service: 'Waydrift Agent Backend',
    status: 'ok',
    timestamp: new Date().toISOString(),
    globalCoverage: true,
    llm: getRouterHealthSummary(),
    freeApis: {
      geocoding: ['Photon (Komoot)', 'Nominatim (OpenStreetMap)'],
      weather: ['Open-Meteo (hourly rain, UV, sunrise/sunset, auto timezone)'],
      places: ['OpenStreetMap Overpass API (3-mirror failover)'],
      routing: ['OSRM (dedicated foot/bike/car profiles + GeoJSON geometry)'],
      enrichment: ['Wikipedia + Wikimedia Commons + local illustrations'],
      maps: {
        interactiveStyleUrl: WAYDRIFT_MAP_CONFIG.primaryStyleUrl,
        fallbackStyleUrl: WAYDRIFT_MAP_CONFIG.fallbackStyleUrl,
        externalNavigation: ['Google Maps deep-links (full multi-stop + per-leg)', 'OpenStreetMap', 'RFC 5545 .ics calendar'],
      },
    },
  });
}
