import { enrichPlace } from './enrichment';
import type { RawPlace } from '@/types/waydrift';

export type Venue = Pick<RawPlace, 'id' | 'name' | 'lat' | 'lng' | 'category' | 'tags'> & {
  imageUrl?: string;
};
export type Photo = { url: string; file: string; credit?: string; licenseUrl?: string };

type Page = {
  title: string;
  pageimage?: string;
  thumbnail?: { source: string };
  coordinates?: { lat: number; lon: number }[];
  imageinfo?: {
    thumburl?: string;
    url?: string;
    extmetadata?: Record<string, { value: string }>;
  }[];
};

type GeoSearchHit = { title: string; dist: number };
type TitleSearchHit = { title: string };

const normalize = (name: string) =>
  name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\p{L}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const valid = (file: string) =>
  /\.(jpe?g|png|webp)$/i.test(file) &&
  !/(?:logo|coat of arms|locator map|seal of|flag of|wordmark|icon of|diagram|floor ?plan|menu|receipt|qr ?code|banner|poster|signage|plaque)/i.test(
    file
  );

const STOP_WORDS = new Set([
  'the',
  'and',
  'of',
  'in',
  'at',
  'on',
  'by',
  'for',
  'cafe',
  'coffee',
  'shop',
  'store',
  'park',
  'garden',
  'gardens',
  'museum',
  'gallery',
  'market',
  'house',
  'bar',
  'restaurant',
  'bakery',
  'branch',
  'city',
  'center',
  'centre',
  'plaza',
  'street',
  'road',
]);

function significantTokens(text: string): string[] {
  return normalize(text)
    .split(' ')
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function filenameMatchesVenue(fileTitle: string, venueName: string): boolean {
  const cleanFile = fileTitle.replace(/^File:/i, '').replace(/\.[^.]+$/, '');
  const fNorm = normalize(cleanFile);
  const vNorm = normalize(venueName);
  if (!fNorm || !vNorm) return false;
  if (fNorm.includes(vNorm)) return true;

  const vTokens = significantTokens(venueName);
  if (vTokens.length === 0) return false;
  const matched = vTokens.filter((tok) => fNorm.includes(tok));
  if (vTokens.length === 1) return matched.length === 1 && vTokens[0].length >= 5;
  return matched.length >= Math.min(2, vTokens.length);
}

function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  return (
    Math.hypot(lat1 - lat2, (lng1 - lng2) * Math.cos((lat1 * Math.PI) / 180)) * 111_320
  );
}

/**
 * Reviewed Wikimedia Commons overrides for known mismatched/broken Wikipedia thumbnails,
 * strictly gated by exact normalized name AND 350 m coordinate proximity.
 * Image URL, creator, and license are still fetched live from commons.wikimedia.org.
 */
const REVIEWED_COMMONS_FILES: Array<{
  name: string;
  lat: number;
  lng: number;
  file: string;
}> = [
  {
    name: 'ayala museum',
    lat: 14.5535,
    lng: 121.0235,
    file: 'Ayala Museum, Makati, Feb 2025 (1).jpg',
  },
  {
    name: 'ayala triangle gardens',
    lat: 14.5571,
    lng: 121.0232,
    file: 'Ayala Triangle Gardens Plaza.jpg',
  },
];

function reviewedCommonsFile(venue: Venue): string | null {
  const norm = normalize(venue.name);
  const hit = REVIEWED_COMMONS_FILES.find(
    (entry) =>
      entry.name === norm && distanceMeters(venue.lat, venue.lng, entry.lat, entry.lng) <= 350
  );
  return hit ? hit.file : null;
}

export function verifiedPhoto(venue: Venue, page: Page): boolean {
  const loc = page.coordinates?.[0];
  if (!loc || normalize(page.title) !== normalize(venue.name)) return false;
  // Require a precise location as well as an exact name. A chain's headquarters is not a branch.
  return distanceMeters(venue.lat, venue.lng, loc.lat, loc.lon) <= 300;
}

export function fileName(url?: string) {
  if (!url || !/^https:\/\/(upload|thumb)\.wikimedia\.org\/wikipedia\/commons\//.test(url)) {
    return '';
  }
  try {
    const parts = new URL(url).pathname.split('/');
    const file = decodeURIComponent(parts.at(parts.includes('thumb') ? -2 : -1) || '').replace(
      /_/g,
      ' '
    );
    return valid(file) ? file : '';
  } catch {
    return '';
  }
}

const rawCache = new Map<string, Promise<Record<string, unknown> | null>>();
function queryRaw(domain: string, params: Record<string, string>) {
  const url =
    'https://' +
    domain +
    '/w/api.php?' +
    new URLSearchParams({
      format: 'json',
      formatversion: '2',
      origin: '*',
      ...params,
    });
  const existing = rawCache.get(url);
  if (existing) return existing;
  const job = fetch(url, { signal: AbortSignal.timeout(6000), credentials: 'omit' })
    .then(async (res) => {
      if (!res.ok) throw Error();
      const data = (await res.json()) as Record<string, unknown>;
      if (data.error) throw Error();
      return data;
    })
    .catch(() => {
      rawCache.delete(url);
      return null;
    });
  if (rawCache.size >= 120) rawCache.delete(rawCache.keys().next().value!);
  rawCache.set(url, job);
  return job;
}

async function queryPages(domain: string, params: Record<string, string>): Promise<Page[]> {
  const data = await queryRaw(domain, { action: 'query', ...params });
  const q = data?.query as { pages?: Page[] } | undefined;
  return q?.pages || [];
}

/**
 * Resolves Wikimedia Commons P18 photographs for any OSM venues carrying a `wikidata` tag (1 batched request).
 */
async function fetchWikidataP18Files(
  venues: Venue[]
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const tagged = venues.filter((v) => /^Q\d+$/i.test(v.tags.wikidata || '')).slice(0, 30);
  if (!tagged.length) return result;

  const ids = Array.from(new Set(tagged.map((v) => v.tags.wikidata!.toUpperCase())));
  const data = await queryRaw('www.wikidata.org', {
    action: 'wbgetentities',
    ids: ids.join('|'),
    props: 'claims',
  });
  const entities = data?.entities as
    | Record<
        string,
        { claims?: { P18?: Array<{ mainsnak?: { datavalue?: { value?: string } } }> } }
      >
    | undefined;
  if (!entities) return result;

  for (const v of tagged) {
    const qid = v.tags.wikidata!.toUpperCase();
    const img = entities[qid]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
    if (img && valid(img)) {
      result.set(v.id, img.replace(/_/g, ' '));
    }
  }
  return result;
}

/**
 * Searches Wikimedia Commons geotagged photographs within 120 m of a venue's exact coordinates.
 * Requires filename token match for commercial venues, or tight <= 75 m match for parks/plazas/viewpoints.
 */
async function findCommonsGeoPhoto(venue: Venue): Promise<string | null> {
  const data = await queryRaw('commons.wikimedia.org', {
    action: 'query',
    list: 'geosearch',
    gsnamespace: '6',
    gscoord: `${venue.lat.toFixed(5)}|${venue.lng.toFixed(5)}`,
    gsradius: '120',
    gslimit: '8',
  });
  const hits = ((data?.query as { geosearch?: GeoSearchHit[] } | undefined)?.geosearch || []).filter(
    (h) => valid(h.title.replace(/^File:/i, ''))
  );
  if (!hits.length) return null;

  // 1. Prefer a geotagged Commons photo whose filename directly mentions the venue
  const nameHit = hits.find((h) => filenameMatchesVenue(h.title, venue.name));
  if (nameHit) return nameHit.title.replace(/^File:/i, '').replace(/_/g, ' ');

  // 2. For public outdoor parks, gardens, viewpoints & plazas, a verified photo within 65m is usually the exact spot
  if (venue.category === 'park' || venue.category === 'viewpoint') {
    const closeHit = hits.find((h) => h.dist <= 65);
    if (closeHit) return closeHit.title.replace(/^File:/i, '').replace(/_/g, ' ');
  }

  return null;
}

/**
 * Searches Wikimedia Commons File namespace by exact venue name when geotags are missing.
 * Requires strict filename token match so unrelated venues never slip through.
 */
async function findCommonsTitlePhoto(venue: Venue): Promise<string | null> {
  const tokens = significantTokens(venue.name);
  if (tokens.length === 0 || venue.name.length < 5) return null;

  const data = await queryRaw('commons.wikimedia.org', {
    action: 'query',
    list: 'search',
    srnamespace: '6',
    srsearch: `"${venue.name.replace(/"/g, '')}"`,
    srlimit: '5',
  });
  const hits = ((data?.query as { search?: TitleSearchHit[] } | undefined)?.search || []).filter(
    (h) => valid(h.title.replace(/^File:/i, ''))
  );
  const match = hits.find((h) => filenameMatchesVenue(h.title, venue.name));
  return match ? match.title.replace(/^File:/i, '').replace(/_/g, ' ') : null;
}

function plain(value?: string) {
  return value
    ?.replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
}

export async function venuePhotos(
  places: Venue[],
  update: (images: Record<string, Photo>) => void
) {
  const images: Record<string, Photo> = {};
  const files = new Map<string, string>();
  const names = new Set<string>();

  for (const p of places) {
    const reviewed = reviewedCommonsFile(p);
    if (reviewed) {
      files.set(p.id, reviewed);
      continue;
    }
    const file = fileName(p.imageUrl);
    if (file) images[p.id] = { url: p.imageUrl!, file };
    const taggedFile = fileName(p.tags.image) || fileName(p.tags.wikimedia_commons);
    if (taggedFile && valid(taggedFile)) files.set(p.id, taggedFile);
    const direct = (p.tags.wikimedia_commons || p.tags.image || '').match(/^File:([^|]+)$/i)?.[1];
    if (direct && valid(direct)) files.set(p.id, direct.replace(/_/g, ' '));
    if (!file && !direct && p.name.length >= 3 && !/[|#\[\]{}:]/.test(p.name)) {
      names.add(p.name);
    }
  }

  // Pipeline 1: Explicit Wikipedia links + Wikidata P18 claims in parallel
  const taggedWiki = places
    .filter((p) => p.tags.wikipedia && !images[p.id] && !files.has(p.id))
    .slice(0, 6);
  const unresolvedForWikidata = places.filter((p) => !images[p.id] && !files.has(p.id));

  const [wikidataMap] = await Promise.all([
    fetchWikidataP18Files(unresolvedForWikidata),
    Promise.all(
      taggedWiki.map(async (p) => {
        const { imageUrl } = await enrichPlace({
          category: p.category,
          wikipediaTag: p.tags.wikipedia,
        });
        const file = fileName(imageUrl);
        if (file) {
          images[p.id] = { url: imageUrl, file };
          update({ ...images });
        }
      })
    ),
    // Pipeline 2: Batched English Wikipedia exact-title + 300 m coordinate check
    names.size
      ? queryPages('en.wikipedia.org', {
          titles: [...names].slice(0, 30).join('|'),
          prop: 'pageimages|coordinates',
          piprop: 'thumbnail|name',
          pilicense: 'free',
          pithumbsize: '640',
          pilimit: 'max',
          colimit: 'max',
        }).then((pages) => {
          for (const p of places) {
            if (images[p.id] || files.has(p.id)) continue;
            const url = pages.find((page) => verifiedPhoto(p, page))?.thumbnail?.source;
            const file = fileName(url);
            if (file && url) images[p.id] = { url, file };
          }
        })
      : Promise.resolve(),
  ]);

  for (const [id, file] of wikidataMap) {
    if (!images[id] && !files.has(id)) files.set(id, file);
  }

  if (Object.keys(images).length) update({ ...images });

  // Pipeline 3 & 4: Free Wikimedia Commons Geosearch (120m) + Commons Title Search
  // Run on up to 8 still-unmatched venues (especially impactful on the 3-6 stop itinerary!)
  const remaining = places
    .filter((p) => !images[p.id] && !files.has(p.id))
    .slice(0, 8);

  if (remaining.length > 0) {
    await Promise.all(
      remaining.map(async (p) => {
        const geoFile = await findCommonsGeoPhoto(p);
        if (geoFile) {
          files.set(p.id, geoFile);
          return;
        }
        const titleFile = await findCommonsTitlePhoto(p);
        if (titleFile) {
          files.set(p.id, titleFile);
        }
      })
    );
  }

  for (const [id, photo] of Object.entries(images)) {
    if (!files.has(id)) files.set(id, photo.file);
  }
  if (!files.size) return;

  // Fetch verified thumbnail URL, Creator, License & License URL for all resolved Commons files in 1 request
  const info = await queryPages('commons.wikimedia.org', {
    titles: [...new Set(files.values())].map((f) => 'File:' + f).join('|'),
    prop: 'imageinfo',
    iiprop: 'url|extmetadata',
    iiurlwidth: '640',
    iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl',
  });

  for (const [id, file] of files) {
    const image = info.find((row) => normalize(row.title) === normalize('File:' + file))
      ?.imageinfo?.[0];
    const url = image?.thumburl || images[id]?.url || image?.url;
    const meta = image?.extmetadata;
    const licenseUrl = meta?.LicenseUrl?.value?.startsWith('http')
      ? meta.LicenseUrl.value
      : undefined;
    if (url && fileName(url)) {
      images[id] = {
        url,
        file,
        credit: [plain(meta?.Artist?.value), plain(meta?.LicenseShortName?.value)]
          .filter(Boolean)
          .join(' · '),
        licenseUrl,
      };
    }
  }
  update({ ...images });
}
