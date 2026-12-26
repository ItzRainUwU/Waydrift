import type { RawPlace } from '@/types/waydrift';
import { getCategoryFallbackAsset } from '@/lib/geo/externalLinks';

interface WikiSummaryResponse {
  title?: string;
  extract?: string;
  thumbnail?: { source?: string };
}

export interface PlaceEnrichment {
  summary?: string;
  imageUrl: string;
  categoryAsset: string;
  imageSource: 'wikipedia' | 'category-fallback';
}

const wikiCache = new Map<string, { summary?: string; imageUrl?: string }>();

async function fetchWikiSummary(lang: string, title: string): Promise<{ summary?: string; imageUrl?: string }> {
  const key = `${lang}:${title}`;
  if (wikiCache.has(key)) return wikiCache.get(key)!;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    if (!/^[a-z-]{2,15}$/.test(lang)) return {};
    const cleanTitle = encodeURIComponent(title.replace(/ /g, '_'));
    const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${cleanTitle}`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': `Waydrift/1.0 (${process.env.OSM_CONTACT_EMAIL || 'waydrift-hackathon@example.com'})`,
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      wikiCache.set(key, {});
      return {};
    }
    const data = (await res.json()) as WikiSummaryResponse;
    const summary = data.extract
      ? data.extract.split('. ').slice(0, 2).join('. ').trim()
      : undefined;
    const imageUrl = data.thumbnail?.source;
    const result = { summary, imageUrl };
    wikiCache.set(key, result);
    return result;
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Enriches stops with Wikipedia summaries & real photos (when OSM carries a `wikipedia` tag),
 * and seamlessly falls back to Waydrift's curated category artwork (`/assets/images/categories/*.jpg`).
 */
export async function enrichPlace(place: Pick<RawPlace,'category'|'wikipediaTag'>): Promise<PlaceEnrichment> {
  const categoryAsset = getCategoryFallbackAsset(place.category);

  if (place.wikipediaTag && /^([a-zA-Z-]{2,15}:)?[^:]+$/.test(place.wikipediaTag)) {
    const parts = place.wikipediaTag.split(':');
    const lang = parts.length > 1 ? parts[0].toLowerCase() : 'en';
    const title = parts.length > 1 ? parts.slice(1).join(':') : parts[0];
    const wiki = await fetchWikiSummary(lang, title);
    if (wiki.imageUrl || wiki.summary) {
      return {
        summary: wiki.summary,
        imageUrl: wiki.imageUrl || categoryAsset,
        categoryAsset,
        imageSource: wiki.imageUrl ? 'wikipedia' : 'category-fallback',
      };
    }
  }

  return {
    summary: undefined,
    imageUrl: categoryAsset,
    categoryAsset,
    imageSource: 'category-fallback',
  };
}
