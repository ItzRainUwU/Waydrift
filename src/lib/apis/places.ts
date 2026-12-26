import type { IndoorOutdoor, RawPlace, StopCategory } from '@/types/waydrift';
import { haversineMeters } from '@/lib/geo/routingMath';

const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://z.overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OverpassElement[];
}

const placesCache = new Map<string, { ts: number; data: RawPlace[]; mirror: string }>();
const PLACES_CACHE_TTL_MS = 10 * 60 * 1000;

function classifyPlace(tags: Record<string, string>): {
  category: StopCategory;
  subcategory: string;
  indoorOutdoor: IndoorOutdoor;
} | null {
  const amenity = (tags.amenity || '').toLowerCase();
  const shop = (tags.shop || '').toLowerCase();
  const tourism = (tags.tourism || '').toLowerCase();
  const leisure = (tags.leisure || '').toLowerCase();
  const historic = (tags.historic || '').toLowerCase();
  const cuisine = (tags.cuisine || '').toLowerCase();

  if (amenity === 'cafe' || shop === 'coffee' || cuisine.includes('coffee')) {
    const outdoor = tags.outdoor_seating === 'yes' ? 'mixed' : 'indoor';
    return { category: 'coffee', subcategory: 'Café', indoorOutdoor: outdoor };
  }

  if (
    shop === 'second_hand' ||
    shop === 'charity' ||
    shop === 'antiques' ||
    shop === 'vintage' ||
    tags.second_hand === 'yes' ||
    tags.second_hand === 'only' ||
    amenity === 'marketplace'
  ) {
    const isMarket = amenity === 'marketplace';
    const sub =
      shop === 'second_hand' || shop === 'charity' || shop === 'vintage'
        ? 'Thrift & vintage'
        : shop === 'antiques'
          ? 'Antiques & vintage'
          : isMarket
            ? 'Local market'
            : 'Boutique shop';
    return {
      category: 'thrift',
      subcategory: sub,
      indoorOutdoor: isMarket ? 'mixed' : 'indoor',
    };
  }

  if (shop === 'books' || shop === 'stationery' || shop === 'music' || amenity === 'library') {
    const sub =
      amenity === 'library'
        ? 'Public library'
        : shop === 'stationery'
          ? 'Stationery & crafts'
          : shop === 'music'
            ? 'Record shop'
            : 'Bookshop';
    return { category: 'bookshop', subcategory: sub, indoorOutdoor: 'indoor' };
  }

  if (
    tourism === 'museum' ||
    tourism === 'gallery' ||
    amenity === 'arts_centre' ||
    amenity === 'cinema' ||
    amenity === 'theatre'
  ) {
    const sub =
      tourism === 'gallery'
        ? 'Art gallery'
        : amenity === 'arts_centre'
          ? 'Arts center'
          : amenity === 'cinema'
            ? 'Cinema'
            : 'Museum';
    return { category: 'museum', subcategory: sub, indoorOutdoor: 'indoor' };
  }

  if (tourism === 'viewpoint' || tags.rooftop === 'yes' || historic === 'monument' || tourism === 'attraction') {
    const isView = tourism === 'viewpoint' || tags.rooftop === 'yes';
    return {
      category: 'viewpoint',
      subcategory: isView ? 'Viewpoint' : 'Landmark',
      indoorOutdoor: tags.indoor === 'yes' ? 'indoor' : 'outdoor',
    };
  }

  if (leisure === 'park' || leisure === 'garden' || leisure === 'nature_reserve' || tourism === 'picnic_site') {
    return {
      category: 'park',
      subcategory: leisure === 'garden' ? 'Botanical garden' : 'Park',
      indoorOutdoor: 'outdoor',
    };
  }

  if (
    amenity === 'restaurant' ||
    amenity === 'fast_food' ||
    amenity === 'food_court' ||
    amenity === 'ice_cream' ||
    amenity === 'bar' ||
    shop === 'bakery' ||
    shop === 'pastry'
  ) {
    const sub =
      shop === 'bakery' || shop === 'pastry'
        ? 'Bakery'
        : amenity === 'food_court'
          ? 'Food hall'
          : amenity === 'bar'
            ? 'Lounge & bar'
            : cuisine
              ? `${cuisine.split(';')[0].replace(/_/g, ' ')} spot`
              : 'Local eatery';
    return {
      category: 'food',
      subcategory: sub.charAt(0).toUpperCase() + sub.slice(1),
      indoorOutdoor: tags.outdoor_seating === 'yes' && amenity === 'bar' ? 'mixed' : 'indoor',
    };
  }

  return null;
}

function buildAddress(tags: Record<string, string>, fallbackArea: string): string {
  const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ');
  const area =
    tags['addr:suburb'] ||
    tags['addr:neighbourhood'] ||
    tags['addr:district'] ||
    tags['addr:city'] ||
    fallbackArea;
  if (street && area) return `${street}, ${area}`;
  if (street) return street;
  if (tags['addr:full']) return tags['addr:full'];
  return area;
}

function scorePlace(
  tags: Record<string, string>,
  category: StopCategory,
  distanceMeters: number,
  wantedVibes: StopCategory[]
): number {
  let score = 50;
  // Prefer places with richer OSM metadata (more likely to be real, notable, well-mapped venues)
  if (tags.opening_hours) score += 12;
  if (tags.website || tags['contact:website']) score += 8;
  if (tags.wikipedia || tags.wikidata) score += 16;
  if (tags['addr:street']) score += 6;
  if (tags.cuisine) score += 4;
  if (tags.shop === 'second_hand' || tags.shop === 'vintage' || tags.shop === 'charity') {
    score += 14; // Strong match for thrift vibe over generic clothing chains
  }
  if (tags.tourism === 'viewpoint') score += 14;
  if (wantedVibes.includes(category)) score += 18;

  // Mild penalty for generic global fast-food chains when nicer local spots exist
  const nameLower = (tags.name || '').toLowerCase();
  const genericChains = ['mcdonald', 'burger king', 'kfc', 'subway', '7-eleven', 'lawson', 'familymart', 'jollibee'];
  if (genericChains.some((c) => nameLower.includes(c))) {
    score -= 22;
  }

  // Prefer walkable proximity to area center
  score -= Math.min(25, distanceMeters / 160);
  return Math.round(score);
}

function radiusToBbox(lat: number, lng: number, radiusMeters: number): string {
  const latDelta = radiusMeters / 111_320;
  const lngDelta = radiusMeters / (111_320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const s = (lat - latDelta).toFixed(5);
  const w = (lng - lngDelta).toFixed(5);
  const n = (lat + latDelta).toFixed(5);
  const e = (lng + lngDelta).toFixed(5);
  return `${s},${w},${n},${e}`;
}

function buildOverpassQuery(lat: number, lng: number, radiusMeters: number): string {
  const bbox = radiusToBbox(lat, lng, radiusMeters);
  return `
[out:json][timeout:14];
(
  nw["amenity"~"^(cafe|restaurant|food_court|library|arts_centre|marketplace|bar|ice_cream)$"]["name"](${bbox});
  nw["shop"~"^(coffee|bakery|books|second_hand|charity|vintage|antiques|stationery|music)$"]["name"](${bbox});
  nw["tourism"~"^(museum|gallery|viewpoint|attraction)$"]["name"](${bbox});
  nw["leisure"~"^(park|garden)$"]["name"](${bbox});
);
out center 1200;
`.trim();
}

async function querySingleMirror(
  mirror: string,
  ql: string
): Promise<{ elements: OverpassElement[]; mirror: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    Accept: 'application/json',
  };
  // Only set User-Agent on Node server (browsers block forbidden header & can fail CORS preflight)
  if (typeof window === 'undefined') {
    headers['User-Agent'] = `Waydrift/1.0 (${process.env.OSM_CONTACT_EMAIL || 'waydrift-hackathon@example.com'})`;
  }
  try {
    const res = await fetch(mirror, {
      method: 'POST',
      headers,
      body: `data=${encodeURIComponent(ql)}`,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`${new URL(mirror).hostname}: HTTP ${res.status}`);
    }
    const json = (await res.json()) as OverpassResponse;
    return { elements: json.elements ?? [], mirror: new URL(mirror).hostname };
  } finally {
    clearTimeout(timer);
  }
}

async function queryOverpassWithFailover(
  ql: string
): Promise<{ elements: OverpassElement[]; mirror: string }> {
  try {
    return await Promise.any(OVERPASS_MIRRORS.map((m) => querySingleMirror(m, ql)));
  } catch (aggErr) {
    const reasons =
      aggErr instanceof AggregateError
        ? aggErr.errors.map((e) => (e instanceof Error ? e.message : String(e))).join('; ')
        : String(aggErr);
    throw new Error(`All Overpass mirrors failed (${reasons})`);
  }
}

interface PhotonPoiFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    osm_type?: string;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    city?: string;
  };
}

/**
 * Ultra-fast Photon OSM POI fallback if all Overpass mirrors are congested/down.
 * Still returns 100% real OpenStreetMap coordinates and venue names worldwide!
 */
async function fallbackPhotonPois(
  lat: number,
  lng: number,
  areaName: string,
  wantedVibes: StopCategory[],
  maxRadiusMeters: number
): Promise<RawPlace[]> {
  const vibeQueries: Array<{ q: string; cat: StopCategory; sub: string; io: IndoorOutdoor }> = [
    { q: 'coffee', cat: 'coffee', sub: 'Café', io: 'indoor' },
    { q: 'cafe', cat: 'coffee', sub: 'Café', io: 'indoor' },
    { q: 'museum', cat: 'museum', sub: 'Museum', io: 'indoor' },
    { q: 'gallery', cat: 'museum', sub: 'Art gallery', io: 'indoor' },
    { q: 'books', cat: 'bookshop', sub: 'Bookshop', io: 'indoor' },
    { q: 'park', cat: 'park', sub: 'Park', io: 'outdoor' },
    { q: 'garden', cat: 'park', sub: 'Garden', io: 'outdoor' },
    { q: 'restaurant', cat: 'food', sub: 'Local eatery', io: 'indoor' },
    { q: 'bakery', cat: 'food', sub: 'Bakery', io: 'indoor' },
    { q: 'market', cat: 'thrift', sub: 'Local market', io: 'mixed' },
    { q: 'viewpoint', cat: 'viewpoint', sub: 'Viewpoint', io: 'outdoor' },
  ];

  const latDelta = (maxRadiusMeters * 1.4) / 111_320;
  const lngDelta = (maxRadiusMeters * 1.4) / (111_320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const bbox = `${(lng - lngDelta).toFixed(4)},${(lat - latDelta).toFixed(4)},${(lng + lngDelta).toFixed(4)},${(lat + latDelta).toFixed(4)}`;

  const results = await Promise.all(
    vibeQueries.map(async (vq) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);
      try {
        const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(vq.q)}&lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}&bbox=${bbox}&limit=10&lang=en`;
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (typeof window === 'undefined') headers['User-Agent'] = 'Waydrift/1.0';
        const res = await fetch(url, {
          headers,
          signal: controller.signal,
        });
        if (!res.ok) return [];
        const json = (await res.json()) as { features?: PhotonPoiFeature[] };
        return (json.features ?? []).map((f) => ({ f, vq }));
      } catch {
        return [];
      } finally {
        clearTimeout(timer);
      }
    })
  );

  const seen = new Set<string>();
  const places: RawPlace[] = [];

  const blockedOsmKeys = new Set(['highway', 'boundary', 'place', 'railway', 'waterway', 'landuse']);

  for (const group of results) {
    for (const { f, vq } of group) {
      const coords = f.geometry?.coordinates;
      const p = f.properties;
      if (!coords || !p?.name) continue;
      if (p.osm_key && blockedOsmKeys.has(p.osm_key)) continue;
      const [pLng, pLat] = coords;
      const dist = haversineMeters(lat, lng, pLat, pLng);
      if (dist > maxRadiusMeters * 1.4) continue;
      const name = p.name.trim();
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      const osmType =
        p.osm_type === 'W' ? 'way' : p.osm_type === 'R' ? 'relation' : 'node';
      const osmNum = p.osm_id ?? Math.round(Math.abs(pLat * 1e5 + pLng * 1e5));
      const address = [p.housenumber, p.street, p.district || p.city || areaName]
        .filter(Boolean)
        .join(', ');

      places.push({
        id: `osm_${osmType}_${osmNum}`,
        osmId: `${osmType}/${osmNum}`,
        osmType,
        name,
        category: vq.cat,
        subcategory: vq.sub,
        lat: pLat,
        lng: pLng,
        address: address || areaName,
        indoorOutdoor: vq.io,
        tags: {
          name,
          ...(p.osm_key && p.osm_value ? { [p.osm_key]: p.osm_value } : {}),
        },
        distanceFromCenterMeters: dist,
        score: scorePlace({ name }, vq.cat, dist, wantedVibes),
      });
    }
  }

  return places.sort((a, b) => b.score - a.score);
}

/**
 * Discovers real OpenStreetMap places worldwide around any (lat, lng).
 * Automatically expands radius (2.2 km -> 4.8 km) if an area is sparse.
 */
export async function findRealPlaces(
  lat: number,
  lng: number,
  areaName: string,
  wantedVibes: StopCategory[],
  initialRadiusMeters = 2200
): Promise<{ places: RawPlace[]; radiusUsedMeters: number; mirror: string }> {
  const cacheKey = `${lat.toFixed(3)}_${lng.toFixed(3)}_${initialRadiusMeters}`;
  const cached = placesCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < PLACES_CACHE_TTL_MS) {
    // Re-score for current vibes
    const rescored = cached.data
      .map((p) => ({
        ...p,
        score: scorePlace(p.tags, p.category, p.distanceFromCenterMeters, wantedVibes),
      }))
      .sort((a, b) => b.score - a.score);
    return { places: rescored, radiusUsedMeters: initialRadiusMeters, mirror: `${cached.mirror} (cached)` };
  }

  let radiusUsed = initialRadiusMeters;
  let result: { elements: OverpassElement[]; mirror: string } | null = null;

  try {
    result = await queryOverpassWithFailover(buildOverpassQuery(lat, lng, radiusUsed));
  } catch {
    result = null;
  }

  if (result && result.elements.length < 10 && radiusUsed < 4500) {
    radiusUsed = 4800;
    try {
      const expanded = await queryOverpassWithFailover(buildOverpassQuery(lat, lng, radiusUsed));
      if (expanded.elements.length > result.elements.length) {
        result = expanded;
      }
    } catch {
      // Keep original results if expanded query times out
    }
  }

  if (!result || result.elements.length < 4) {
    const photonPlaces = await fallbackPhotonPois(lat, lng, areaName, wantedVibes, radiusUsed);
    if (photonPlaces.length > 0) {
      placesCache.set(cacheKey, { ts: Date.now(), data: photonPlaces, mirror: 'photon-osm' });
      return { places: photonPlaces, radiusUsedMeters: radiusUsed, mirror: 'photon-osm' };
    }
    if (!result) {
      throw new Error('Both Overpass mirrors and Photon POI fallback returned no places.');
    }
  }

  const seenNames = new Set<string>();
  const places: RawPlace[] = [];

  for (const el of result.elements) {
    const tags = el.tags;
    if (!tags || !tags.name || tags.access==='private' || tags.access==='no') continue;
    const pLat = el.lat ?? el.center?.lat;
    const pLng = el.lon ?? el.center?.lon;
    if (pLat === undefined || pLng === undefined) continue;

    const cleanName = tags.name.trim();
    const dedupeKey = cleanName.toLowerCase();
    if (seenNames.has(dedupeKey)) continue;

    const classified = classifyPlace(tags);
    if (!classified) continue;

    seenNames.add(dedupeKey);
    const dist = haversineMeters(lat, lng, pLat, pLng);

    places.push({
      id: `osm_${el.type}_${el.id}`,
      osmId: `${el.type}/${el.id}`,
      osmType: el.type,
      name: cleanName,
      category: classified.category,
      subcategory: classified.subcategory,
      lat: pLat,
      lng: pLng,
      address: buildAddress(tags, areaName),
      indoorOutdoor: classified.indoorOutdoor,
      openingHoursRaw: tags.opening_hours,
      feeTag: tags.fee,
      cuisine: tags.cuisine,
      website: tags.website || tags['contact:website'],
      wikipediaTag: tags.wikipedia,
      wikidataId: tags.wikidata,
      wheelchair: tags.wheelchair,
      tags,
      distanceFromCenterMeters: dist,
      score: scorePlace(tags, classified.category, dist, wantedVibes),
    });
  }

  places.sort((a, b) => b.score - a.score);
  placesCache.set(cacheKey, { ts: Date.now(), data: places, mirror: result.mirror });
  return { places, radiusUsedMeters: radiusUsed, mirror: result.mirror };
}
