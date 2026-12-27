import type { AreaCandidate, GeoArea } from '@/types/waydrift';
import { getCurrencyForCountry } from '@/lib/geo/currency';

const USER_AGENT = `Waydrift/1.0 (${process.env.OSM_CONTACT_EMAIL || 'waydrift-hackathon@example.com'})`;

const geocodeCache = new Map<string, { ts: number; data: AreaCandidate[] }>();
const CACHE_TTL_MS = 10 * 60 * 1000;
let lastNominatimCall = 0;

function makeCandidateId(lat: number, lng: number, name: string): string {
  return `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}_${lat.toFixed(3)}_${lng.toFixed(3)}`;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = 7000,
  headers: Record<string, string> = {}
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', ...headers },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    city?: string;
    district?: string;
    locality?: string;
    state?: string;
    county?: string;
    country?: string;
    countrycode?: string;
    extent?: [number, number, number, number]; // [west, north, east, south]
    osm_key?: string;
    osm_value?: string;
    type?: string;
  };
}

const AREA_TYPES = new Set([
  'city',
  'district',
  'locality',
  'suburb',
  'neighbourhood',
  'borough',
  'town',
  'village',
  'county',
  'state',
  'municipality',
  'quarter',
]);

const POI_KEYS = new Set(['amenity', 'shop', 'building', 'office', 'healthcare', 'tourism', 'leisure']);

function scoreAreaFeature(
  query: string,
  name: string,
  osmKey?: string,
  osmValue?: string,
  type?: string
): number {
  let score = 0;
  const qNorm = query.split(',')[0].trim().toLowerCase();
  const nNorm = name.trim().toLowerCase();
  const key = (osmKey || '').toLowerCase();
  const val = (osmValue || '').toLowerCase();
  const t = (type || '').toLowerCase();

  if (key === 'place' || key === 'boundary' || AREA_TYPES.has(t) || AREA_TYPES.has(val)) {
    score += 55;
  }
  if (t === 'city' || val === 'city' || val === 'suburb' || val === 'neighbourhood' || t === 'district') {
    score += 20;
  }
  if (nNorm === qNorm) {
    score += 30;
  } else if (nNorm.startsWith(qNorm)) {
    score += 12;
  }
  const userAskedForPoi = /\b(hospital|medical|center|centre|mall|airport|station|university|hotel)\b/i.test(query);
  if (!userAskedForPoi && (POI_KEYS.has(key) || t === 'house' || val === 'hospital' || val === 'clinic')) {
    score -= 60;
  }
  return score;
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

interface NominatimItem {
  lat: string;
  lon: string;
  display_name: string;
  name?: string;
  boundingbox?: [string, string, string, string]; // [south, north, west, east]
  address?: {
    suburb?: string;
    neighbourhood?: string;
    quarter?: string;
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    state?: string;
    region?: string;
    country?: string;
    country_code?: string;
  };
}

function dedupeCandidates(list: AreaCandidate[]): AreaCandidate[] {
  const result: AreaCandidate[] = [];
  for (const item of list) {
    const duplicate = result.some(
      (existing) =>
        Math.abs(existing.lat - item.lat) < 0.08 && Math.abs(existing.lng - item.lng) < 0.08
    );
    if (!duplicate) result.push(item);
  }
  return result;
}

async function queryPhoton(query: string, limit = 6): Promise<AreaCandidate[]> {
  const fetchLimit = Math.max(limit * 2, 10);
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=${fetchLimit}&lang=en`;
  const data = await fetchJsonWithTimeout<PhotonResponse>(url, 6500, {
    'User-Agent': USER_AGENT,
  });

  const features = data.features ?? [];
  const scored: Array<{ candidate: AreaCandidate; rank: number }> = [];

  for (const f of features) {
    const coords = f.geometry?.coordinates;
    const p = f.properties;
    if (!coords || !p) continue;
    const [lng, lat] = coords;
    const countryCode = (p.countrycode || 'US').toUpperCase();
    const currency = getCurrencyForCountry(countryCode);
    const name = p.name || p.district || p.city || query;
    const city = p.city || p.locality || p.district || p.name || query;
    const region = p.state || p.county;
    const country = p.country || countryCode;
    const displayParts = [name];
    if (city && city.toLowerCase() !== name.toLowerCase()) displayParts.push(city);
    if (region && region.toLowerCase() !== city.toLowerCase()) displayParts.push(region);
    if (country) displayParts.push(country);

    let bbox: [number, number, number, number] | undefined;
    if (p.extent && p.extent.length === 4) {
      const [west, north, east, south] = p.extent;
      bbox = [south, west, north, east];
    }

    scored.push({
      rank: scoreAreaFeature(query, name, p.osm_key, p.osm_value, p.type),
      candidate: {
        id: makeCandidateId(lat, lng, name),
        name,
        displayName: displayParts.join(', '),
        city,
        region,
        country,
        countryCode,
        lat,
        lng,
        bbox,
        currencyCode: currency.code,
        currencySymbol: currency.symbol,
        source: 'photon',
      },
    });
  }

  scored.sort((a, b) => b.rank - a.rank);
  return dedupeCandidates(scored.map((s) => s.candidate)).slice(0, limit);
}

async function queryNominatim(query: string, limit = 5): Promise<AreaCandidate[]> {
  // Respect Nominatim 1 req/sec usage policy
  const elapsed = Date.now() - lastNominatimCall;
  if (elapsed < 1050) {
    await new Promise((r) => setTimeout(r, 1050 - elapsed));
  }
  lastNominatimCall = Date.now();

  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=jsonv2&addressdetails=1&limit=${limit}&accept-language=en`;
  const data = await fetchJsonWithTimeout<NominatimItem[]>(url, 8000, {
    'User-Agent': USER_AGENT,
  });

  const candidates: AreaCandidate[] = [];
  for (const item of data) {
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const addr = item.address ?? {};
    const countryCode = (addr.country_code || 'US').toUpperCase();
    const currency = getCurrencyForCountry(countryCode);
    const name =
      item.name ||
      addr.suburb ||
      addr.neighbourhood ||
      addr.city ||
      addr.town ||
      item.display_name.split(',')[0].trim();
    const city =
      addr.city || addr.town || addr.municipality || addr.village || addr.suburb || name;
    const region = addr.state || addr.region;
    const country = addr.country || countryCode;

    let bbox: [number, number, number, number] | undefined;
    if (item.boundingbox && item.boundingbox.length === 4) {
      const [south, north, west, east] = item.boundingbox.map(Number);
      if ([south, north, west, east].every(Number.isFinite)) {
        bbox = [south, west, north, east];
      }
    }

    candidates.push({
      id: makeCandidateId(lat, lng, name),
      name,
      displayName: [name, city !== name ? city : '', region, country]
        .filter(Boolean)
        .join(', '),
      city,
      region,
      country,
      countryCode,
      lat,
      lng,
      bbox,
      currencyCode: currency.code,
      currencySymbol: currency.symbol,
      source: 'nominatim',
    });
  }

  return dedupeCandidates(candidates);
}

/**
 * Worldwide area search using Photon (Komoot) with automatic Nominatim fallback.
 */
export async function searchAreasWorldwide(
  query: string,
  limit = 5
): Promise<AreaCandidate[]> {
  const clean = query.trim();
  if (!clean) return [];

  const cacheKey = `${clean.toLowerCase()}::${limit}`;
  const cached = geocodeCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  let results: AreaCandidate[] = [];
  let offline = false;
  try {
    results = await queryPhoton(clean, limit);
  } catch {
    offline = true;
  }

  if (results.length === 0) {
    try {
      results = await queryNominatim(clean, limit);
    } catch {
      if (offline) throw new Error("Location services are unreachable. Check the server connection and try again.");
      results = [];
    }
  }

  if (results.length > 0) {
    geocodeCache.set(cacheKey, { ts: Date.now(), data: results });
  }
  return results;
}

/**
 * Detects if a bare area query is genuinely ambiguous across multiple countries/regions
 * (e.g. "Springfield", "San Jose", "Victoria", "Cambridge") when user didn't specify a country/state.
 */
export function isAreaQueryAmbiguous(query: string, candidates: AreaCandidate[]): boolean {
  if (candidates.length < 2) return false;
  // If user already included a comma ("Makati, Philippines" or "Paris, TX"), trust top match
  if (query.includes(',')) return false;

  const qLower = query.trim().toLowerCase();
  const exactNameMatches = candidates.filter(
    (c) =>
      c.name.toLowerCase() === qLower || c.city.toLowerCase() === qLower
  );

  if (exactNameMatches.length < 2) return false;

  const distinctCountries = new Set(exactNameMatches.map((c) => c.countryCode));
  const distinctRegions = new Set(exactNameMatches.map((c) => `${c.countryCode}:${c.region || ''}`));

  // Well-known globally unambiguous mega-destinations should not pause for clarification
  const megaKnown = new Set([
    'tokyo',
    'paris',
    'london',
    'makati',
    'shibuya',
    'shinjuku',
    'kyoto',
    'osaka',
    'seoul',
    'singapore',
    'bangkok',
    'hong kong',
    'taipei',
    'manila',
    'cebu',
    'new york',
    'nyc',
    'manhattan',
    'brooklyn',
    'barcelona',
    'madrid',
    'lisbon',
    'rome',
    'milan',
    'amsterdam',
    'berlin',
    'prague',
    'vienna',
    'sydney',
    'melbourne',
    'dubai',
    'istanbul',
    'toronto',
    'vancouver',
    'san francisco',
    'los angeles',
    'chicago',
    'mexico city',
    'buenos aires',
    'rio de janeiro',
  ]);
  if (megaKnown.has(qLower)) return false;

  return distinctCountries.size >= 2 || distinctRegions.size >= 3;
}

export function candidateToGeoArea(
  candidate: AreaCandidate,
  timezone = 'UTC',
  utcOffsetSeconds = 0
): GeoArea {
  return {
    name: candidate.name,
    displayName: candidate.displayName,
    city: candidate.city,
    region: candidate.region,
    country: candidate.country,
    countryCode: candidate.countryCode,
    lat: candidate.lat,
    lng: candidate.lng,
    bbox: candidate.bbox,
    timezone,
    utcOffsetSeconds,
    currencyCode: candidate.currencyCode,
    currencySymbol: candidate.currencySymbol,
    source: candidate.source,
  };
}

// Resolve a neighborhood only after the traveler explicitly requests it.
// Round before lookup, storage and planning to avoid keeping precise GPS coordinates.
export async function nearbyArea(latitude:number,longitude:number):Promise<AreaCandidate>{
  const lat=+latitude.toFixed(2), lng=+longitude.toFixed(2)
  const response=await fetchJsonWithTimeout<NominatimItem>(
    'https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&accept-language=en&lat='+lat+'&lon='+lng
  )
  const a=response.address
  if(!a?.country_code)throw new Error('No neighborhood found. Search by city instead.')
  const city=a.city||a.town||a.municipality||a.village||''
  const name=a.neighbourhood||a.suburb||a.quarter||city||a.state
  if(!name)throw new Error('No neighborhood found. Search by city instead.')
  const countryCode=a.country_code.toUpperCase()
  const currency=getCurrencyForCountry(countryCode)
  return {id:makeCandidateId(lat,lng,name),name,city:city||name,lat,lng,region:a.state||a.region,
    country:a.country||countryCode,countryCode,currencyCode:currency.code,currencySymbol:currency.symbol,
    displayName:[...new Set([name,city,a.country].filter(Boolean))].join(', '),source:'nominatim'}
}
