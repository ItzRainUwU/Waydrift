import type {
  AgentTraceStep,
  DayPlan,
  GeoArea,
  ParsedIntent,
  PlannedStop,
  PlanRequestInput,
  PlanStreamEvent,
  RawPlace,
  RouteLeg,
  SpiritMessage,
  StopCategory,
  WeatherSummary,
} from '@/types/waydrift';
import {
  candidateToGeoArea,
  isAreaQueryAmbiguous,
  searchAreasWorldwide,
} from '@/lib/apis/geocode';
import { fetchHourlyWeather, getWeatherForMinute } from '@/lib/apis/weather';
import { findRealPlaces } from '@/lib/apis/places';
import { buildOrderedRouteLegs, fetchDistanceMatrix } from '@/lib/apis/routing';
import { enrichPlace } from '@/lib/apis/enrichment';
import {
  estimateStopCost,
  formatMoney,
  getCurrencyByCode,
  getCurrencyForCountry,
} from '@/lib/geo/currency';
import { evaluateOpeningHours } from '@/lib/geo/openingHours';
import {
  formatTime12h,
  hhmmToMinutes,
  minutesToHHMM,
  optimizeStopOrder,
} from '@/lib/geo/routingMath';
import {
  buildFullGoogleMapsRouteUrl,
  buildStopExternalLinks,
} from '@/lib/geo/externalLinks';
import { localOnly, type Generate } from './generation';
import { splitBudget } from '@/lib/trip';
import { parseUserIntent } from '@/lib/agent/intentParser';

type EmitFn = (event: PlanStreamEvent) => void;

function defaultStayMinutes(category: StopCategory, durationHours: number): number {
  const scale = durationHours <= 4 ? 0.8 : durationHours >= 8 ? 1.15 : 1;
  const base: Record<StopCategory, number> = {
    coffee: 65,
    thrift: 75,
    museum: 85,
    bookshop: 60,
    food: 70,
    park: 60,
    viewpoint: 55,
    other: 60,
  };
  return Math.round(((base[category] ?? 60) * scale) / 5) * 5;
}

function selectInitialPlaces(
  pool: RawPlace[],
  intent: ParsedIntent,
  weather: WeatherSummary,
  area: GeoArea,
  lockedStops: Pick<PlannedStop,'id'|'osmId'>[]
): RawPlace[] {
  const targetCount = Math.min(6,Math.max(intent.stopCountTarget,lockedStops.length));
  const startMin = hhmmToMinutes(intent.startTime);
  const endMin = startMin + intent.durationHours * 60;

  // Check if most of the window has rain risk
  const windowHours = weather.hourly.filter(
    (h) => h.hour >= Math.floor(startMin / 60) && h.hour <= Math.ceil(endMin / 60)
  );
  const rainHeavyWindow =
    windowHours.length > 0 &&
    windowHours.filter((h) => h.isRainRisk).length >= Math.ceil(windowHours.length * 0.5);

  const selected: RawPlace[] = [];
  const usedIds = new Set<string>();

  // Preserve explicitly locked stops first
  for (const locked of lockedStops) {
    const match = pool.find((p) => p.id === locked.id || p.osmId === locked.osmId);
    if (match) {
      selected.push(match);
      usedIds.add(match.id);
    }
  }

  const currency = getCurrencyByCode(area.currencyCode) ?? getCurrencyForCountry(area.countryCode);
  const costOf = (p:RawPlace) => estimateStopCost(p.category, area.countryCode, currency, p.tags).amount;
  let runningSpend = selected.reduce((sum,p)=>sum+costOf(p),0);

  // Reserve a sunset-capable stop if user requested sunset/golden hour
  let sunsetPick: RawPlace | null = null;
  if (intent.anchorSunset && selected.length < targetCount) {
    const sunsetCandidates = pool.filter(
      (p) =>
        !usedIds.has(p.id) &&
        (intent.budget === null || runningSpend + costOf(p) <= intent.budget) &&
        (p.category === 'viewpoint' || p.category === 'park') &&
        evaluateOpeningHours(p.openingHoursRaw, intent.date, endMin - 45, p.category).status !==
          'closed'
    );
    sunsetPick = sunsetCandidates.find(p=>p.subcategory==='Viewpoint') ?? sunsetCandidates.find(p=>p.category==='park') ?? null;
    if (sunsetPick) usedIds.add(sunsetPick.id);
  }

  // Pick one top place per requested vibe first (for rich variety!)
  const desiredVibes = intent.vibes.filter((v) =>
    !selected.some(p=>p.category===v) &&
    !(sunsetPick && (v === 'viewpoint' || v === 'park') && intent.anchorSunset)
  );

  if (sunsetPick) runningSpend += costOf(sunsetPick);
  const pickBestFromCategory = (cat: StopCategory, allowOutdoor: boolean): RawPlace | null => {
    const candidates = pool.filter((p) => {
      if (usedIds.has(p.id)) return false;
      if (p.category !== cat) return false;
      if (!allowOutdoor && p.indoorOutdoor === 'outdoor') return false;
      const hrs = evaluateOpeningHours(
        p.openingHoursRaw,
        intent.date,
        startMin + 60,
        p.category
      );
      if (hrs.status === 'closed') return false;
      return true;
    });

    if (candidates.length === 0) return null;

    // Respect budget when selecting if budget is specified
    if (intent.budget !== null) {
      const affordable = candidates.find((c) => {
        const est = estimateStopCost(c.category, area.countryCode, currency, c.tags).amount;
        return runningSpend + est <= intent.budget!;
      });
      return affordable ?? null;
    }

    return candidates[0];
  };

  for (const vibe of desiredVibes) {
    if (selected.length >= targetCount - (sunsetPick ? 1 : 0)) break;
    const allowOutdoor = !intent.preferIndoor && !rainHeavyWindow;
    let pick = pickBestFromCategory(vibe, allowOutdoor);
    if (!pick && !allowOutdoor) {
      // If outdoor vibe asked during heavy rain, pivot to indoor refuge (museum/bookshop/coffee)
      pick =
        pickBestFromCategory('museum', false) ||
        pickBestFromCategory('bookshop', false) ||
        pickBestFromCategory('coffee', false);
    }
    if (pick) {
      selected.push(pick);
      usedIds.add(pick.id);
      runningSpend += estimateStopCost(pick.category, area.countryCode, currency, pick.tags).amount;
    }
  }

  // Top up to targetCount with diverse high-scoring nearby spots
  const fillOrder: StopCategory[] =
    rainHeavyWindow || intent.preferIndoor
      ? ['coffee', 'museum', 'bookshop', 'thrift', 'food', 'park']
      : ['coffee', 'thrift', 'museum', 'food', 'bookshop', 'park', 'viewpoint'];

  for (const cat of fillOrder) {
    if (selected.some(p=>p.category===cat)) continue;
    if (selected.length >= targetCount - (sunsetPick ? 1 : 0)) break;
    const pick = pickBestFromCategory(cat, !rainHeavyWindow && !intent.preferIndoor);
    if (pick) {
      selected.push(pick);
      usedIds.add(pick.id);
      runningSpend += estimateStopCost(pick.category, area.countryCode, currency, pick.tags).amount;
    }
  }

  // Final diversity-first fallback: avoid stacking 3+ venues of the same category when alternatives exist
  const catCounts = new Map<StopCategory, number>();
  for (const s of selected) catCounts.set(s.category, (catCounts.get(s.category) ?? 0) + 1);
  if (sunsetPick) catCounts.set(sunsetPick.category, (catCounts.get(sunsetPick.category) ?? 0) + 1);

  for (const maxPerCat of [1, 2, 6]) {
    for (const p of pool) {
      if (selected.length >= targetCount - (sunsetPick ? 1 : 0)) break;
      if (usedIds.has(p.id)) continue;
      if ((catCounts.get(p.category) ?? 0) >= maxPerCat) continue;
      if (intent.budget !== null && runningSpend + costOf(p) > intent.budget) continue;
      if (evaluateOpeningHours(p.openingHoursRaw, intent.date, startMin + 60, p.category).status === 'closed') continue;
      runningSpend += costOf(p);
      selected.push(p);
      usedIds.add(p.id);
      catCounts.set(p.category, (catCounts.get(p.category) ?? 0) + 1);
    }
  }

  if (sunsetPick) {
    selected.push(sunsetPick);
  }

  return selected;
}

/**
 * Weather-aware ordering pass: if an outdoor stop lands in a rain-risk hour,
 * tries swapping it with an indoor stop in a drier slot (while keeping sunset anchored last).
 */
function alignOutdoorStopsWithDryWindows(
  ordered: RawPlace[],
  startMin: number,
  weather: WeatherSummary,
  fixLast: boolean
): { places: RawPlace[]; shiftedNote?: string } {
  if (!weather.available || ordered.length < 3) return { places: ordered };

  const copy = [...ordered];
  const limit = fixLast ? copy.length - 1 : copy.length;
  const approxSlotMinutes = 90;

  for (let i = 0; i < limit; i++) {
    const place = copy[i];
    if (place.indoorOutdoor !== 'outdoor') continue;
    const slotWeather = getWeatherForMinute(weather, startMin + i * approxSlotMinutes);
    if (!slotWeather?.isRainRisk) continue;

    // Look for an indoor stop in a dry slot to swap with
    for (let j = 0; j < limit; j++) {
      if (i === j) continue;
      const other = copy[j];
      if (other.indoorOutdoor === 'outdoor') continue;
      const otherWeather = getWeatherForMinute(weather, startMin + j * approxSlotMinutes);
      if (otherWeather && !otherWeather.isRainRisk) {
        copy[i] = other;
        copy[j] = place;
        return {
          places: copy,
          shiftedNote: `Moved ${place.name} out of the ${slotWeather.label} rain window (${slotWeather.precipitationProbability}%) and placed ${other.name} indoors there instead.`,
        };
      }
    }
  }

  return { places: copy };
}

interface LlmEditorialNotes {
  title?: string;
  headlineNote?: string;
  spokenSummary?: string;
  stopReasons?: Record<string, string>;
}

async function generateEditorialNotes(
  area: GeoArea,
  intent: ParsedIntent,
  stops: PlannedStop[],
  legs: RouteLeg[],
  weather: WeatherSummary,
  savedMeters: number,
  weatherShiftNote: string | undefined,
  generateStructuredJson: Generate
): Promise<{ title: string; spirit: SpiritMessage; stopReasons: Record<string, string>; provider: string }> {
  const totalTravelMin = legs.reduce((s, l) => s + l.durationMinutes, 0);
  const totalSpend = stops.reduce((s, st) => s + st.estimatedCost, 0);
  const hasRainAlert = weather.alerts.some((a) => a.type === 'rain');
  const hasSunsetGoal = stops.some((s) => s.isSunsetGoal && weather.sunsetLocal && s.arrivalLocal <= weather.sunsetLocal && s.departureLocal >= weather.sunsetLocal);

  const defaultTitle = `${area.name} ${
    hhmmToMinutes(intent.startTime) < 11 * 60
      ? 'this morning'
      : hhmmToMinutes(intent.startTime) < 16 * 60
        ? 'this afternoon'
        : 'this evening'
  }`;

  const defaultHeadline = weatherShiftNote
    ? weatherShiftNote
    : hasSunsetGoal && weather.sunsetLocal
      ? `Scheduled ${stops[stops.length - 1].name} ahead of the ${formatTime12h(weather.sunsetLocal)} sunset, with ${totalTravelMin} min total ${intent.mode} across ${stops.length} real stops.`
      : savedMeters >= 150
        ? `Reordered ${stops.length} real stops in ${area.name} to cut ${(savedMeters / 1000).toFixed(1)} km of backtracking (${totalTravelMin} min total ${intent.mode}).`
        : `Mapped ${stops.length} real stops in ${area.name} (${totalTravelMin} min total ${intent.mode}, est. ${formatMoney(totalSpend, area.currencySymbol, area.currencyCode)}).`;

  const defaultMood: SpiritMessage['mood'] = hasRainAlert
    ? 'rain'
    : hasSunsetGoal
      ? 'sunset'
      : 'happy';

  const systemPrompt = `You are Waydrift, a calm, observant local day-plan companion.
Write concise, grounded notes using ONLY the provided real places, weather, and route facts. Never invent venue names or prices.
Return strictly JSON:
{
  "title": "short 2-4 word editorial itinerary heading like 'Makati this afternoon' or 'Shibuya golden hour'",
  "headlineNote": "one crisp sentence explaining the smartest weather, sunset, or route decision",
  "spokenSummary": "two friendly spoken sentences summarizing the day plan for voice playback",
  "stopReasons": { "<stopId>": "one concise grounded sentence explaining why this stop fits the route/time/weather" }
}`;

  const compactContext = {
    area: `${area.name}, ${area.country}`,
    mode: intent.mode,
    budget: intent.budget !== null ? `${area.currencySymbol}${intent.budget}` : 'flexible',
    estimatedSpend: `${area.currencySymbol}${totalSpend}`,
    sunsetLocal: weather.sunsetLocal,
    rainAlerts: weather.alerts.filter((a) => a.type === 'rain').map((a) => a.message),
    savedMeters,
    weatherShiftNote,
    stops: stops.map((s) => ({
      id: s.id,
      order: s.order,
      name: s.name,
      category: s.subcategory,
      indoorOutdoor: s.indoorOutdoor,
      arrival: s.arrivalLabel,
      cost: s.estimatedCost === 0 ? 'Free' : `${area.currencySymbol}${s.estimatedCost}`,
      weather: s.weatherAtStop
        ? `${s.weatherAtStop.temperatureC}°C, ${s.weatherAtStop.condition} (${s.weatherAtStop.precipitationProbability}% rain)`
        : 'unavailable',
    })),
  };

  const llm = await generateStructuredJson<LlmEditorialNotes>(
    systemPrompt,
    JSON.stringify(compactContext),
    { tier: 'quality', timeoutMs: 8500, maxAttempts: 4 }
  );

  if (!llm.data) {
    return {
      title: defaultTitle,
      spirit: {
        mood: defaultMood,
        headlineNote: defaultHeadline,
        spokenSummary: `${defaultHeadline} You'll start at ${stops[0]?.name ?? area.name} at ${stops[0]?.arrivalLabel ?? formatTime12h(intent.startTime)} and wrap up around ${stops[stops.length - 1]?.departureLabel ?? ''}.`,
      },
      stopReasons: {},
      provider: llm.providerUsed,
    };
  }

  return {
    title: llm.data.title?.trim() || defaultTitle,
    spirit: {
      mood: defaultMood,
      headlineNote: llm.data.headlineNote?.trim() || defaultHeadline,
      spokenSummary:
        llm.data.spokenSummary?.trim() ||
        `${llm.data.headlineNote?.trim() || defaultHeadline} Starting at ${stops[0]?.name ?? area.name}.`,
    },
    stopReasons: llm.data.stopReasons ?? {},
    provider: llm.providerUsed,
  };
}

/**
 * Core autonomous Waydrift Day-Plan Agent.
 * Streams real tool progress events worldwide with zero artificial delays.
 */
export async function runWaydriftAgent(
  input: PlanRequestInput,
  emit: EmitFn = () => {},
  generateStructuredJson: Generate = localOnly
): Promise<DayPlan | null> {
  const trace: AgentTraceStep[] = [];
  const pushTrace = (step: AgentTraceStep) => {
    trace.push(step);
    emit({ type: 'trace_step', step });
  };

  if (!input.prompt || input.prompt.trim().length < 2) {
    emit({
      type: 'error',
      code: 'INVALID_INPUT',
      message: 'Tell me where you want to go, how long you have, and what you feel like doing.',
      suggestions: [
        '6 hours in Makati, ₱600, coffee + thrift + sunset',
        '5 hours in Shibuya, ¥4000, coffee + bookshop + sunset',
        '4 hours in Lisbon, €35, pastries + gallery + viewpoint',
      ],
    });
    return null;
  }

  // Step 1: Parse Intent
  const tParse = Date.now();
  emit({
    type: 'status',
    tool: 'parse_intent',
    mood: 'thinking',
    message: 'Understanding your window, budget, and vibes…',
  });
  const { intent, providerUsed: parseProvider } = await parseUserIntent(input,generateStructuredJson);
  if(input.interests?.length){
    intent.vibes=[...new Set(input.interests)]
    intent.anchorSunset=input.interests.includes('viewpoint')
    intent.stopCountTarget=Math.min(6,Math.max(intent.stopCountTarget,intent.vibes.length))
  }
  pushTrace({
    id: 'step_parse',
    tool: 'parse_intent',
    label: 'Parsed day-plan intent',
    status: 'done',
    source: parseProvider,
    startedAt: new Date(tParse).toISOString(),
    durationMs: Date.now() - tParse,
    detail: `${intent.durationHours}h in "${intent.areaQuery}" starting ${formatTime12h(intent.startTime)} (${intent.mode}) — vibes: ${intent.vibes.join(', ')}`,
    metrics: {
      durationHours: intent.durationHours,
      mode: intent.mode,
      anchorSunset: intent.anchorSunset,
    },
  });

  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(intent.startTime) || hhmmToMinutes(intent.startTime)+intent.durationHours*60>=1440){
    emit({type:'error',code:'INVALID_INPUT',message:'Choose a start time and duration that finish before midnight.',suggestions:[]})
    return null
  }
  // Step 2: Worldwide Geocode
  const tGeo = Date.now();
  emit({
    type: 'status',
    tool: 'geocode_area',
    mood: 'thinking',
    message: `Locating ${intent.areaQuery}…`,
  });

  let chosenCandidate = input.selectedArea;
  if (!chosenCandidate) {
    const candidates = await searchAreasWorldwide(intent.areaQuery, 5);
    if (candidates.length === 0) {
      pushTrace({
        id: 'step_geo',
        tool: 'geocode_area',
        label: 'Area lookup failed',
        status: 'error',
        source: 'Photon / Nominatim',
        startedAt: new Date(tGeo).toISOString(),
        durationMs: Date.now() - tGeo,
        detail: `Could not find coordinates for "${intent.areaQuery}".`,
      });
      emit({
        type: 'error',
        code: 'AREA_NOT_FOUND',
        message: `I couldn't pinpoint "${intent.areaQuery}". Try adding a city or country name.`,
        suggestions: [
          `${intent.areaQuery}, Philippines`,
          'Shibuya, Tokyo',
          'Chiado, Lisbon',
        ],
      });
      return null;
    }

    if (isAreaQueryAmbiguous(intent.areaQuery, candidates)) {
      pushTrace({
        id: 'step_geo',
        tool: 'geocode_area',
        label: 'Multiple matching areas found',
        status: 'warning',
        source: candidates[0].source,
        startedAt: new Date(tGeo).toISOString(),
        durationMs: Date.now() - tGeo,
        detail: `Found ${candidates.length} places matching "${intent.areaQuery}" — awaiting area selection.`,
      });
      emit({
        type: 'clarify',
        query: intent.areaQuery,
        candidates,
        parsedIntent: intent,
      });
      return null;
    }

    chosenCandidate = candidates[0];
  }

  // Step 3: Live Hourly Weather & Golden Hour (Open-Meteo also returns exact local timezone!)
  const tWeather = Date.now();
  emit({
    type: 'status',
    tool: 'check_hourly_weather',
    mood: 'thinking',
    message: `Checking hourly rain, UV & sunset in ${chosenCandidate.name}…`,
  });

  const weatherResult = await fetchHourlyWeather(
    chosenCandidate.lat,
    chosenCandidate.lng,
    input.date || (/\b(?:tomorrow|20\d\d-\d\d-\d\d)\b/i.test(input.prompt) ? intent.date : undefined)
  );
  const weather = weatherResult.weather;
  const area = candidateToGeoArea(
    chosenCandidate,
    weatherResult.timezone,
    weatherResult.utcOffsetSeconds
  );

  // Align budget currency cleanly with destination if user omitted currency symbol
  if (!intent.budgetCurrencyCode) {
    intent.budgetCurrencyCode = area.currencyCode;
    intent.budgetCurrencySymbol = area.currencySymbol;
  } else if (intent.budgetCurrencySymbol) {
    area.currencyCode = intent.budgetCurrencyCode;
    area.currencySymbol = intent.budgetCurrencySymbol;
  }
  // Planner costs and all Re-drift budgets are per traveler.
  if (input.partySize && input.partySize > 1 && intent.budget !== null) {
    intent.budget = Number(splitBudget(String(intent.budget), input.partySize, area.currencyCode));
  }
  if(weather.available)intent.date=weather.date
  else weather.date=intent.date

  pushTrace({
    id: 'step_geo',
    tool: 'geocode_area',
    label: `Locked onto ${area.name}, ${area.country}`,
    status: 'done',
    source: area.source === 'photon' ? 'Photon (OSM)' : 'Nominatim (OSM)',
    startedAt: new Date(tGeo).toISOString(),
    durationMs: Date.now() - tGeo,
    detail: `${area.displayName} (${area.lat.toFixed(4)}, ${area.lng.toFixed(4)}) · ${area.timezone} · ${area.currencyCode}`,
    metrics: {
      countryCode: area.countryCode,
      timezone: area.timezone,
      currency: area.currencyCode,
    },
  });

  const rainAlerts = weather.alerts.filter((a) => a.type === 'rain');
  pushTrace({
    id: 'step_weather',
    tool: 'check_hourly_weather',
    label: weather.available
      ? `Checked hourly forecast (${area.timezone})`
      : 'Weather forecast unavailable',
    status: weather.available ? (rainAlerts.length > 0 ? 'warning' : 'done') : 'warning',
    source: 'Open-Meteo',
    startedAt: new Date(tWeather).toISOString(),
    durationMs: Date.now() - tWeather,
    detail: weather.available
      ? `Sunset ${weather.sunsetLocal ? formatTime12h(weather.sunsetLocal) : 'n/a'}${rainAlerts.length > 0 ? ` · ${rainAlerts[0].message}` : ' · Dry afternoon window'}`
      : `Open-Meteo unavailable (${weather.errorMessage || 'timeout'}). Route remains usable without inferred skies.`,
    metrics: {
      available: weather.available,
      sunsetLocal: weather.sunsetLocal || 'n/a',
      rainWindows: rainAlerts.length,
    },
  });

  // Step 4: Find Real OSM Places (Overpass API with mirror failover)
  const tPlaces = Date.now();
  emit({
    type: 'status',
    tool: 'find_real_places',
    mood: 'thinking',
    message: `Finding real ${intent.vibes.slice(0, 2).join(' & ')} spots near ${area.name}…`,
  });

  let discoveredPlaces: RawPlace[] = [];
  let radiusUsed = 2200;
  let overpassMirror = 'overpass';

  try {
    const res = await findRealPlaces(area.lat, area.lng, area.name, intent.vibes, 2200);
    discoveredPlaces = res.places;
    radiusUsed = res.radiusUsedMeters;
    overpassMirror = res.mirror;
  } catch (err) {
    pushTrace({
      id: 'step_places',
      tool: 'find_real_places',
      label: 'OpenStreetMap query failed',
      status: 'error',
      source: 'Overpass API',
      startedAt: new Date(tPlaces).toISOString(),
      durationMs: Date.now() - tPlaces,
      detail: err instanceof Error ? err.message : 'Overpass mirrors unavailable',
    });
    emit({
      type: 'error',
      code: 'NO_PLACES_FOUND',
      message: `OpenStreetMap Overpass mirrors didn't respond in time for ${area.name}. Please retry in a moment.`,
      suggestions: ['Retry search', `Try a nearby city center near ${area.country}`],
    });
    return null;
  }

  if (discoveredPlaces.length < 2) {
    pushTrace({
      id: 'step_places',
      tool: 'find_real_places',
      label: 'Too few mapped places nearby',
      status: 'error',
      source: overpassMirror,
      startedAt: new Date(tPlaces).toISOString(),
      durationMs: Date.now() - tPlaces,
      detail: `Only ${discoveredPlaces.length} mapped OSM venues within ${(radiusUsed / 1000).toFixed(1)} km.`,
    });
    emit({
      type: 'error',
      code: 'NO_PLACES_FOUND',
      message: `I only found ${discoveredPlaces.length} mapped spot(s) near ${area.name}. Try a wider neighborhood or city center.`,
      suggestions: [`${area.city}, ${area.country}`, 'Try fewer stops'],
    });
    return null;
  }

  pushTrace({
    id: 'step_places',
    tool: 'find_real_places',
    label: `Found ${discoveredPlaces.length} real places on OpenStreetMap`,
    status: 'done',
    source: `Overpass (${overpassMirror})`,
    startedAt: new Date(tPlaces).toISOString(),
    durationMs: Date.now() - tPlaces,
    detail: `Scanned ${(radiusUsed / 1000).toFixed(1)} km around ${area.name} across cafes, shops, parks, museums, and eateries.`,
    metrics: {
      totalFound: discoveredPlaces.length,
      radiusMeters: radiusUsed,
    },
  });

  // Step 5: Filter, rank & weather-protect candidate stops
  const tFilter = Date.now();
  const lockedStops = input.lockedStops ?? [];
  const chosenRaw = selectInitialPlaces(discoveredPlaces, intent, weather, area, lockedStops);
  if(lockedStops.some(lock=>!chosenRaw.some(p=>p.id===lock.id))){
    emit({type:'error',code:'INVALID_INPUT',message:'A pinned place was unavailable. Refresh nearby places and try again.',suggestions:[]})
    return null
  }
  if(chosenRaw.length<2){
    emit({type:'error',code:'INVALID_INPUT',message:'I couldn’t fit two stops into this window and budget. Try more time or a higher budget.',suggestions:[]})
    return null
  }

  pushTrace({
    id: 'step_filter',
    tool: 'filter_and_rank',
    label: `Selected ${chosenRaw.length} stops matching vibes & budget`,
    status: 'done',
    source: 'Waydrift Selector',
    startedAt: new Date(tFilter).toISOString(),
    durationMs: Date.now() - tFilter,
    detail: chosenRaw.map((p) => `${p.name} (${p.subcategory})`).join(' → '),
    metrics: {
      selectedCount: chosenRaw.length,
      backupPoolCount: Math.max(0, discoveredPlaces.length - chosenRaw.length),
    },
  });

  // Step 6: Real Street Routing & TSP Order Optimization (OSRM)
  const tRoute = Date.now();
  emit({
    type: 'status',
    tool: 'calculate_real_routes',
    mood: 'thinking',
    message: `Checking real ${intent.mode} routes and removing backtracking…`,
  });

  const fixLast = Boolean(intent.anchorSunset && chosenRaw.length >= 2 && ['park','viewpoint'].includes(chosenRaw.at(-1)!.category));
  const matrix = await fetchDistanceMatrix(chosenRaw, intent.mode);
  const opt = optimizeStopOrder(matrix.distances, { fixFirst: false, fixLast });

  let orderedRaw = opt.order.map((idx) => chosenRaw[idx]);
  const startMin = hhmmToMinutes(intent.startTime);

  // Weather-aware outdoor shift pass
  const weatherAligned = alignOutdoorStopsWithDryWindows(orderedRaw, startMin, weather, fixLast);
  orderedRaw = weatherAligned.places;

  const legs = await buildOrderedRouteLegs(orderedRaw, intent.mode);
  const totalDistanceMeters = legs.reduce((s, l) => s + l.distanceMeters, 0);
  const totalTravelMinutes = legs.reduce((s, l) => s + l.durationMinutes, 0);
  const savedMeters = Math.max(0, opt.naiveDistance - totalDistanceMeters);
  const metersPerMin = intent.mode === 'walking' ? 78 : intent.mode === 'cycling' ? 240 : 420;
  const savedMinutes = Math.round(savedMeters / metersPerMin);
  const unverifiedLegCount = legs.filter((l) => !l.verified).length;

  pushTrace({
    id: 'step_route',
    tool: 'calculate_real_routes',
    label:
      unverifiedLegCount === 0
        ? `Optimized ${intent.mode} route with OSRM`
        : `Estimated ${intent.mode} route (${unverifiedLegCount} unverified leg${unverifiedLegCount > 1 ? 's' : ''})`,
    status: unverifiedLegCount === 0 ? 'done' : 'warning',
    source: unverifiedLegCount === 0 ? `OSRM (${intent.mode})` : 'OSRM / Fallback Estimate',
    startedAt: new Date(tRoute).toISOString(),
    durationMs: Date.now() - tRoute,
    detail: `Total ${(totalDistanceMeters / 1000).toFixed(2)} km (${totalTravelMinutes} min ${intent.mode})${savedMeters >= 100 ? ` · saved ${(savedMeters / 1000).toFixed(2)} km vs. unoptimized order` : ''}.`,
    metrics: {
      totalDistanceMeters,
      totalTravelMinutes,
      savedMeters,
      verified: unverifiedLegCount === 0,
    },
  });

  // Step 7: Enrich stops (Wikipedia + category fallback) & assign local timetable
  const tEnrich = Date.now();
  emit({
    type: 'status',
    tool: 'enrich_stops',
    mood: weather.alerts.some((a) => a.type === 'rain') ? 'rain' : 'thinking',
    message: `Checking opening hours, photos & stop timing…`,
  });

  const enrichments = await Promise.all(orderedRaw.map((p) => enrichPlace(p)));
  const currency = getCurrencyByCode(area.currencyCode) ?? getCurrencyForCountry(area.countryCode);

  // Compute clean arrival/departure timeline; pin last stop near sunset if requested
  const stayDurations = orderedRaw.map((p) => defaultStayMinutes(p.category, intent.durationHours));

  const targetWindowMin = Math.round(intent.durationHours * 60);
  const availableStayMin = Math.floor(targetWindowMin - totalTravelMinutes)
  if(availableStayMin<orderedRaw.length*10){
    emit({type:'error',code:'INVALID_INPUT',message:'Travel leaves too little time for these stops. Increase the duration or choose a smaller area.',suggestions:[]})
    return null
  }
  // Allocate every minute exactly once. Keep enough time to visit each place.
  const allocate=(weights:number[],total:number)=>{
    const free=total-10*weights.length
    let remaining=total
    const sum=weights.reduce((a,b)=>a+b,0)
    return weights.map((weight,i)=>{
      const stay=i===weights.length-1?remaining:10+Math.floor(weight*free/sum)
      remaining-=stay
      return stay
    })
  }
  let adjustedStays=allocate(stayDurations,availableStayMin)
  const cursorStart=startMin
  let cursorMin=cursorStart
  if(fixLast && weather.sunsetLocal && orderedRaw.length>1){
    const sunset=hhmmToMinutes(weather.sunsetLocal)
    const before=sunset-30-startMin-totalTravelMinutes
    if(sunset<=startMin+targetWindowMin && before>=10*(orderedRaw.length-1)){
      adjustedStays=[...allocate(stayDurations.slice(0,-1),before),availableStayMin-before]
    }
  }

  const lockedIdSet = new Set(lockedStops.map((s) => s.id));
  const stops: PlannedStop[] = orderedRaw.map((place, idx) => {
    const arrivalMin = cursorMin;
    const stayMin = adjustedStays[idx];
    const departureMin = arrivalMin + stayMin;
    const nextLegMin = legs[idx]?.durationMinutes ?? 0;
    cursorMin = departureMin + nextLegMin;

    const arrivalLocal = minutesToHHMM(arrivalMin);
    const departureLocal = minutesToHHMM(departureMin);
    const hrs = evaluateOpeningHours(place.openingHoursRaw, intent.date, arrivalMin, place.category);
    const cost = estimateStopCost(place.category, area.countryCode, currency, place.tags);
    const weatherAtStop = getWeatherForMinute(weather, arrivalMin);
    const enrichment = enrichments[idx];
    const isSunsetGoal = Boolean(fixLast && idx === orderedRaw.length - 1);

    const defaultReason = isSunsetGoal && weather.sunsetLocal && arrivalLocal <= weather.sunsetLocal && departureLocal >= weather.sunsetLocal
      ? `Scheduled ahead of the ${formatTime12h(weather.sunsetLocal)} sunset so you arrive right for golden hour.`
      : weatherAtStop?.isRainRisk && place.indoorOutdoor === 'indoor'
        ? `Indoor ${place.subcategory.toLowerCase()} timed during the ${weatherAtStop.precipitationProbability}% rain risk window.`
        : `Real ${place.subcategory.toLowerCase()} in ${area.name}, placed on a clean ${intent.mode} line with minimal backtracking.`;

    return {
      id: place.id,
      osmId: place.osmId,
      order: idx + 1,
      name: place.name,
      category: place.category,
      subcategory: place.subcategory,
      lat: place.lat,
      lng: place.lng,
      address: place.address,
      indoorOutdoor: place.indoorOutdoor,
      arrivalLocal,
      departureLocal,
      arrivalLabel: formatTime12h(arrivalLocal),
      departureLabel: formatTime12h(departureLocal),
      stayMinutes: stayMin,
      estimatedCost: cost.amount,
      priceConfidence: cost.confidence,
      openingHoursRaw: place.openingHoursRaw,
      openingHoursStatus: hrs.status,
      openingHoursNote: hrs.note,
      reason: defaultReason,
      summary: enrichment.summary,
      imageUrl: enrichment.imageUrl,
      categoryAsset: enrichment.categoryAsset,
      imageSource: enrichment.imageSource,
      weatherAtStop,
      isSunsetGoal,
      locked: lockedIdSet.has(place.id),
      externalLinks: buildStopExternalLinks(
        place.name,
        place.lat,
        place.lng,
        intent.mode,
        place.website
      ),
      tags: place.tags,
    };
  });

  const wikiHits = stops.filter((s) => s.imageSource === 'wikipedia').length;
  pushTrace({
    id: 'step_enrich',
    tool: 'enrich_stops',
    label: 'Verified opening hours & stop cards',
    status: 'done',
    source: wikiHits > 0 ? 'Wikipedia + OSM + Waydrift Art' : 'OSM + Waydrift Art',
    startedAt: new Date(tEnrich).toISOString(),
    durationMs: Date.now() - tEnrich,
    detail: `${wikiHits} stop(s) enriched via Wikipedia; remaining stops use Waydrift editorial category illustrations.`,
  });

  // Step 8: Compose Editorial Notes & Spirit Commentary
  const tCompose = Date.now();
  emit({
    type: 'status',
    tool: 'compose_itinerary',
    mood: fixLast ? 'sunset' : 'thinking',
    message: 'Writing your day-plan summary…',
  });

  const editorial = await generateEditorialNotes(
    area,
    intent,
    stops,
    legs,
    weather,
    savedMeters,
    weatherAligned.shiftedNote,
    generateStructuredJson
  );

  for (const stop of stops) {
    if (editorial.stopReasons[stop.id]) {
      stop.reason = editorial.stopReasons[stop.id];
    }
  }

  pushTrace({
    id: 'step_compose',
    tool: 'compose_itinerary',
    label: 'Composed final itinerary & companion note',
    status: 'done',
    source: editorial.provider,
    startedAt: new Date(tCompose).toISOString(),
    durationMs: Date.now() - tCompose,
    detail: editorial.spirit.headlineNote,
  });

  const estimatedSpend = stops.reduce((s, st) => s + st.estimatedCost, 0);
  const totalDurationMinutes =
    stops.length > 0
      ? Math.max(
          60,
          hhmmToMinutes(stops[stops.length - 1].departureLocal) -
            hhmmToMinutes(stops[0].arrivalLocal)
        )
      : intent.durationHours * 60;

  const usedFinalIds = new Set(stops.map((s) => s.id));
  const backupPlaces = discoveredPlaces
    .filter((p) => !usedFinalIds.has(p.id))
    .slice(0, 32);

  const plan: DayPlan = {
    partySize: input.partySize ?? 1,
    id: `plan_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: editorial.title,
    createdAt: new Date().toISOString(),
    weatherCheckedAt: weather.checkedAt,
    source: 'live',
    llmProviderUsed:
      editorial.provider !== 'deterministic' && editorial.provider !== 'deterministic-fallback'
        ? editorial.provider
        : parseProvider,
    area,
    request: intent,
    stops,
    legs,
    routeComparison: {
      naiveDistanceMeters: opt.naiveDistance,
      optimizedDistanceMeters: totalDistanceMeters,
      savedMeters,
      savedMinutes,
      naiveOrderStopIds: chosenRaw.map((p) => p.id),
      optimizedOrderStopIds: stops.map((s) => s.id),
      method: stops.length <= 7 ? 'Exact TSP (OSRM matrix)' : 'Nearest-Neighbor + 2-opt (OSRM matrix)',
    },
    weather,
    totals: {
      totalDurationMinutes,
      totalTravelMinutes,
      totalDistanceMeters,
      estimatedSpend,
      budget: intent.budget,
      remainingBudget: intent.budget !== null ? intent.budget - estimatedSpend : null,
      currencyCode: area.currencyCode,
      currencySymbol: area.currencySymbol,
      overBudget: intent.budget !== null ? estimatedSpend > intent.budget : false,
      unverifiedLegCount,
    },
    spirit: editorial.spirit,
    trace,
    exports: {
      googleMapsFullRouteUrl: buildFullGoogleMapsRouteUrl(stops, intent.mode),
      openStreetMapUrl: `https://www.openstreetmap.org/#map=14/${area.lat.toFixed(5)}/${area.lng.toFixed(5)}`,
      mapAttribution:
        '© OpenStreetMap contributors · OpenFreeMap · Weather by Open-Meteo · Routing by OSRM',
    },
    backupPlaces,
  };

  emit({ type: 'plan', plan });
  return plan;
}
