import type { RouteLeg, TravelMode } from '@/types/waydrift';
import { estimateFallbackTravel } from '@/lib/geo/routingMath';
import { buildLegGoogleMapsUrl } from '@/lib/geo/externalLinks';

interface OsrmPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

interface OsrmTableResponse {
  code?: string;
  distances?: (number | null)[][];
  durations?: (number | null)[][];
}

interface OsrmRouteResponse {
  code?: string;
  routes?: Array<{
    distance: number;
    duration: number;
    geometry: {
      type: 'LineString';
      coordinates: [number, number][];
    };
    legs?: Array<{
      distance: number;
      duration: number;
    }>;
  }>;
}

/**
 * Mode-accurate free OSRM public endpoints (worldwide coverage, no API key).
 * Critically uses dedicated foot/bike routers on routing.openstreetmap.de so
 * walking times are NEVER substituted with driving times!
 */
function getOsrmEndpoints(mode: TravelMode): Array<{ baseUrl: string; profile: string }> {
  if (mode === 'walking') {
    return [
      { baseUrl: 'https://routing.openstreetmap.de/routed-foot', profile: 'foot' },
    ];
  }
  if (mode === 'cycling') {
    return [
      { baseUrl: 'https://routing.openstreetmap.de/routed-bike', profile: 'bike' },
    ];
  }
  return [
    { baseUrl: 'https://routing.openstreetmap.de/routed-car', profile: 'driving' },
    { baseUrl: 'https://router.project-osrm.org', profile: 'driving' },
  ];
}

async function fetchOsrmJson<T>(url: string, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': `Waydrift/1.0 (${process.env.OSM_CONTACT_EMAIL || 'waydrift-hackathon@example.com'})`,
      },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Computes pairwise real street distance & duration matrix across stops worldwide.
 * Falls back cleanly to mode-specific urban Haversine estimation if OSRM is unreachable.
 */
export async function fetchDistanceMatrix(
  points: OsrmPoint[],
  mode: TravelMode
): Promise<{
  distances: number[][];
  durationsMinutes: number[][];
  verified: boolean;
}> {
  const n = points.length;
  if (n <= 1) {
    return {
      distances: [[0]],
      durationsMinutes: [[0]],
      verified: true,
    };
  }

  const coordStr = points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');

  for (const ep of getOsrmEndpoints(mode)) {
    try {
      const url = `${ep.baseUrl}/table/v1/${ep.profile}/${coordStr}?annotations=distance,duration`;
      const data = await fetchOsrmJson<OsrmTableResponse>(url, 7500);
      if (data.code === 'Ok' && data.distances && data.durations) {
        const distances = data.distances.map((row, i) =>
          row.map((val, j) => {
            if (i === j) return 0;
            if (typeof val === 'number' && Number.isFinite(val)) return Math.round(val);
            return estimateFallbackTravel(
              points[i].lat,
              points[i].lng,
              points[j].lat,
              points[j].lng,
              mode
            ).distanceMeters;
          })
        );
        const durationsMinutes = data.durations.map((row, i) =>
          row.map((val, j) => {
            if (i === j) return 0;
            if (typeof val === 'number' && Number.isFinite(val)) {
              return Math.max(1, Math.round(val / 60));
            }
            return estimateFallbackTravel(
              points[i].lat,
              points[i].lng,
              points[j].lat,
              points[j].lng,
              mode
            ).durationMinutes;
          })
        );
        return { distances, durationsMinutes, verified: true };
      }
    } catch {
      // Try next endpoint or fall back below
    }
  }

  // Mode-accurate fallback (never substitutes car times for walking)
  const distances: number[][] = [];
  const durationsMinutes: number[][] = [];
  for (let i = 0; i < n; i++) {
    distances[i] = [];
    durationsMinutes[i] = [];
    for (let j = 0; j < n; j++) {
      if (i === j) {
        distances[i][j] = 0;
        durationsMinutes[i][j] = 0;
      } else {
        const est = estimateFallbackTravel(
          points[i].lat,
          points[i].lng,
          points[j].lat,
          points[j].lng,
          mode
        );
        distances[i][j] = est.distanceMeters;
        durationsMinutes[i][j] = est.durationMinutes;
      }
    }
  }
  return { distances, durationsMinutes, verified: false };
}

/**
 * Fetches exact street-level GeoJSON geometry and duration for each leg between ordered stops.
 * Fetches legs in parallel so each leg has its own cleanly sliceable polyline for animations & Re-Drift!
 */
export async function buildOrderedRouteLegs(
  orderedPoints: OsrmPoint[],
  mode: TravelMode
): Promise<RouteLeg[]> {
  if (orderedPoints.length < 2) return [];

  const endpoints = getOsrmEndpoints(mode);

  const legPromises = orderedPoints.slice(0, -1).map(async (from, index): Promise<RouteLeg> => {
    const to = orderedPoints[index + 1];
    const googleMapsDirUrl = buildLegGoogleMapsUrl(from.lat, from.lng, to.lat, to.lng, mode);
    const coordStr = `${from.lng.toFixed(6)},${from.lat.toFixed(6)};${to.lng.toFixed(6)},${to.lat.toFixed(6)}`;

    for (const ep of endpoints) {
      try {
        const url = `${ep.baseUrl}/route/v1/${ep.profile}/${coordStr}?overview=full&geometries=geojson`;
        const data = await fetchOsrmJson<OsrmRouteResponse>(url, 7000);
        const route = data.routes?.[0];
        if (data.code === 'Ok' && route && route.geometry?.coordinates?.length >= 2) {
          return {
            index,
            fromStopId: from.id,
            toStopId: to.id,
            fromName: from.name,
            toName: to.name,
            mode,
            distanceMeters: Math.round(route.distance),
            durationMinutes: Math.max(1, Math.round(route.duration / 60)),
            verified: true,
            provider: 'osrm',
            geometry: route.geometry,
            googleMapsDirUrl,
          };
        }
      } catch {
        // Fall through to fallback
      }
    }

    const est = estimateFallbackTravel(from.lat, from.lng, to.lat, to.lng, mode);
    return {
      index,
      fromStopId: from.id,
      toStopId: to.id,
      fromName: from.name,
      toName: to.name,
      mode,
      distanceMeters: est.distanceMeters,
      durationMinutes: est.durationMinutes,
      verified: false,
      provider: 'fallback-estimate',
      geometry: {
        type: 'LineString',
        coordinates: [
          [from.lng, from.lat],
          [to.lng, to.lat],
        ],
      },
      googleMapsDirUrl,
    };
  });

  return Promise.all(legPromises);
}
