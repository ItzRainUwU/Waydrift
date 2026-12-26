import type { DayPlan, StopCategory, StopExternalLinks, TravelMode } from '@/types/waydrift';

const CATEGORY_ASSETS: Record<StopCategory, string> = {
  coffee: '/assets/images/categories/coffee.jpg',
  thrift: '/assets/images/categories/thrift.jpg',
  park: '/assets/images/categories/garden.svg',
  museum: '/assets/images/categories/museum-indoor.jpg',
  food: '/assets/images/categories/food-local.jpg',
  bookshop: '/assets/images/categories/bookshop.jpg',
  viewpoint: '/assets/images/categories/viewpoint.jpg',
  other: '/assets/images/categories/coffee.jpg',
};

export function getCategoryFallbackAsset(category: StopCategory): string {
  return CATEGORY_ASSETS[category] ?? CATEGORY_ASSETS.coffee;
}

export function toGoogleTravelMode(mode: TravelMode): 'walking' | 'bicycling' | 'driving' {
  if (mode === 'cycling') return 'bicycling';
  if (mode === 'driving') return 'driving';
  return 'walking';
}

export function buildStopExternalLinks(
  name: string,
  lat: number,
  lng: number,
  mode: TravelMode,
  website?: string
): StopExternalLinks {
  const query = encodeURIComponent(`${name} ${lat.toFixed(5)},${lng.toFixed(5)}`);
  const coord = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  return {
    googleMaps: `https://www.google.com/maps/search/?api=1&query=${query}`,
    googleMapsDirections: `https://www.google.com/maps/dir/?api=1&destination=${coord}&travelmode=${toGoogleTravelMode(mode)}`,
    openStreetMap: `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lng.toFixed(6)}#map=17/${lat.toFixed(6)}/${lng.toFixed(6)}`,
    website,
  };
}

export function buildLegGoogleMapsUrl(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
  mode: TravelMode
): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${fromLat.toFixed(6)},${fromLng.toFixed(6)}&destination=${toLat.toFixed(6)},${toLng.toFixed(6)}&travelmode=${toGoogleTravelMode(mode)}`;
}

export function buildFullGoogleMapsRouteUrl(
  stops: Array<{ lat: number; lng: number }>,
  mode: TravelMode
): string {
  if (stops.length === 0) return 'https://www.google.com/maps';
  if (stops.length === 1) {
    return `https://www.google.com/maps/search/?api=1&query=${stops[0].lat.toFixed(6)},${stops[0].lng.toFixed(6)}`;
  }
  const origin = `${stops[0].lat.toFixed(6)},${stops[0].lng.toFixed(6)}`;
  const dest = `${stops[stops.length - 1].lat.toFixed(6)},${stops[stops.length - 1].lng.toFixed(6)}`;
  const middle = stops
    .slice(1, -1)
    .map((s) => `${s.lat.toFixed(6)},${s.lng.toFixed(6)}`)
    .join('|');
  const wp = middle ? `&waypoints=${encodeURIComponent(middle)}` : '';
  return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${dest}${wp}&travelmode=${toGoogleTravelMode(mode)}`;
}

function escapeIcs(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function toIcsLocalStamp(dateYYYYMMDD: string, hhmm: string): string {
  const datePart = dateYYYYMMDD.replace(/-/g, '');
  const [h, m] = hhmm.split(':');
  return `${datePart}T${(h || '12').padStart(2, '0')}${(m || '00').padStart(2, '0')}00`;
}

/**
 * Generates an RFC 5545 .ics calendar file for any DayPlan worldwide,
 * using destination local TZID so travelers get accurate local event times.
 */
export function buildPlanIcs(plan: DayPlan): string {
  const tz = plan.weather.available ? plan.area.timezone : '';
  const zone = tz ? ';TZID='+tz : '';
  const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Waydrift//Day Plan Agent//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcs(plan.title)}`,
    ...(tz ? [`X-WR-TIMEZONE:${tz}`] : []),
  ];

  for (const stop of plan.stops) {
    const start = toIcsLocalStamp(plan.request.date, stop.arrivalLocal);
    const end = toIcsLocalStamp(plan.request.date, stop.departureLocal);
    const descParts = [
      stop.reason,
      `Estimated cost: ${stop.estimatedCost === 0 ? 'Free' : `${plan.area.currencySymbol}${stop.estimatedCost}`}`,
      `Indoor/Outdoor: ${stop.indoorOutdoor}`,
      `Google Maps: ${stop.externalLinks.googleMaps}`,
    ];

    lines.push(
      'BEGIN:VEVENT',
      `UID:${plan.id}-${stop.id}@waydrift.app`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART${zone}:${start}`,
      `DTEND${zone}:${end}`,
      `SUMMARY:${escapeIcs(`${stop.order}. ${stop.name}`)}`,
      `LOCATION:${escapeIcs(stop.address || `${plan.area.name}, ${plan.area.country}`)}`,
      `DESCRIPTION:${escapeIcs(descParts.join('\n'))}`,
      `GEO:${stop.lat.toFixed(6)};${stop.lng.toFixed(6)}`,
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
