export type TravelMode = 'walking' | 'cycling' | 'driving';

export type StopCategory =
  | 'coffee'
  | 'thrift'
  | 'park'
  | 'museum'
  | 'food'
  | 'bookshop'
  | 'viewpoint'
  | 'other';

export type IndoorOutdoor = 'indoor' | 'outdoor' | 'mixed';

export type PriceConfidence = 'free' | 'estimated' | 'verified' | 'unknown';

export type OpeningHoursStatus = 'open' | 'likely_open' | 'uncertain' | 'closed';

export type SpiritMood = 'idle' | 'thinking' | 'happy' | 'rain' | 'sunset';

export interface GeoArea {
  name: string;
  displayName: string;
  city: string;
  region?: string;
  country: string;
  countryCode: string; // ISO 3166-1 alpha-2, e.g. "PH", "JP", "FR", "US"
  lat: number;
  lng: number;
  bbox?: [number, number, number, number]; // [south, west, north, east]
  timezone: string; // IANA timezone, e.g. "Asia/Manila", "Asia/Tokyo", "Europe/Paris"
  utcOffsetSeconds: number;
  currencyCode: string; // e.g. "PHP", "JPY", "EUR", "USD"
  currencySymbol: string; // e.g. "₱", "¥", "€", "$"
  source: 'photon' | 'nominatim';
}

export interface AreaCandidate {
  id: string;
  name: string;
  displayName: string;
  city: string;
  region?: string;
  country: string;
  countryCode: string;
  lat: number;
  lng: number;
  bbox?: [number, number, number, number];
  currencyCode: string;
  currencySymbol: string;
  source: 'photon' | 'nominatim';
}

export interface ParsedIntent {
  rawPrompt: string;
  areaQuery: string;
  date: string; // YYYY-MM-DD (destination local)
  startTime: string; // HH:mm (24h destination local)
  durationHours: number;
  budget: number | null;
  budgetCurrencyCode?: string;
  budgetCurrencySymbol?: string;
  vibes: StopCategory[];
  vibeKeywords: string[];
  mode: TravelMode;
  anchorSunset: boolean;
  preferIndoor: boolean;
  stopCountTarget: number;
  conflicts?: string[];
}

export interface PlanRequestInput {
  /** When set, the input budget is the total for the party. */
  partySize?: number;
  prompt: string;
  date?: string; // YYYY-MM-DD override
  startTime?: string; // HH:mm override
  durationHours?: number;
  budget?: number | null;
  currencyCode?: string;
  mode?: TravelMode;
  selectedArea?: AreaCandidate;
  lockedStops?: Pick<PlannedStop,'id'|'osmId'>[];
  interests?: StopCategory[];
}

export interface HourlyWeatherPoint {
  isoTime: string; // YYYY-MM-DDTHH:00 in destination local time
  hour: number; // 0-23
  label: string; // e.g. "12 pm", "3 pm"
  temperatureC: number;
  apparentTemperatureC: number;
  precipitationProbability: number; // 0-100
  precipitationMm: number;
  weatherCode: number;
  condition: string;
  icon: 'sun-clear' | 'cloud-partly' | 'rain-alert' | 'sunset-golden';
  uvIndex: number;
  cloudCover: number;
  windSpeedKmh: number;
  isRainRisk: boolean;
  isHighUv: boolean;
  isGoldenHour: boolean;
}

export interface WeatherAlert {
  type: 'rain' | 'uv' | 'heat' | 'wind' | 'golden_hour';
  hourStart: string; // HH:mm
  hourEnd: string; // HH:mm
  severity: 'info' | 'advisory' | 'warning';
  message: string;
}

export interface WeatherSummary {
  available: boolean;
  checkedAt: string; // ISO timestamp
  source: 'open-meteo' | 'unavailable';
  timezone: string;
  date: string;
  sunriseLocal?: string; // HH:mm
  sunsetLocal?: string; // HH:mm
  goldenHourStart?: string; // HH:mm
  goldenHourEnd?: string; // HH:mm
  hourly: HourlyWeatherPoint[];
  alerts: WeatherAlert[];
  errorMessage?: string;
}

export interface RawPlace {
  id: string;
  osmId: string;
  osmType: 'node' | 'way' | 'relation';
  name: string;
  category: StopCategory;
  subcategory: string;
  lat: number;
  lng: number;
  address: string;
  indoorOutdoor: IndoorOutdoor;
  openingHoursRaw?: string;
  feeTag?: string;
  cuisine?: string;
  website?: string;
  wikipediaTag?: string;
  wikidataId?: string;
  wheelchair?: string;
  tags: Record<string, string>;
  distanceFromCenterMeters: number;
  score: number;
}

export interface StopExternalLinks {
  googleMaps: string;
  googleMapsDirections: string;
  openStreetMap: string;
  website?: string;
}

export interface PlannedStop {
  id: string; // stable across revisions
  osmId: string;
  order: number; // 1-indexed display order
  name: string;
  category: StopCategory;
  subcategory: string;
  lat: number;
  lng: number;
  address: string;
  indoorOutdoor: IndoorOutdoor;
  arrivalLocal: string; // HH:mm
  departureLocal: string; // HH:mm
  arrivalLabel: string; // e.g. "12:00 pm"
  departureLabel: string; // e.g. "1:45 pm"
  stayMinutes: number;
  estimatedCost: number;
  priceConfidence: PriceConfidence;
  openingHoursRaw?: string;
  openingHoursStatus: OpeningHoursStatus;
  openingHoursNote: string;
  reason: string;
  summary?: string;
  imageUrl: string;
  categoryAsset: string;
  imageSource: 'wikipedia' | 'category-fallback';
  weatherAtStop?: HourlyWeatherPoint;
  isSunsetGoal?: boolean;
  locked: boolean;
  externalLinks: StopExternalLinks;
  tags: Record<string, string>;
}

export interface RouteLeg {
  index: number;
  fromStopId: string;
  toStopId: string;
  fromName: string;
  toName: string;
  mode: TravelMode;
  distanceMeters: number;
  durationMinutes: number;
  verified: boolean; // true = OSRM street route, false = Haversine fallback
  provider: 'osrm' | 'fallback-estimate';
  geometry: {
    type: 'LineString';
    coordinates: [number, number][]; // [lng, lat][]
  };
  googleMapsDirUrl: string;
}

export interface RouteComparison {
  naiveDistanceMeters: number;
  optimizedDistanceMeters: number;
  savedMeters: number;
  savedMinutes: number;
  naiveOrderStopIds: string[];
  optimizedOrderStopIds: string[];
  method: string;
}

export interface PlanTotals {
  totalDurationMinutes: number;
  totalTravelMinutes: number;
  totalDistanceMeters: number;
  estimatedSpend: number;
  budget: number | null;
  remainingBudget: number | null;
  currencyCode: string;
  currencySymbol: string;
  overBudget: boolean;
  unverifiedLegCount: number;
}

export interface AgentTraceStep {
  id: string;
  tool:
    | 'parse_intent'
    | 'geocode_area'
    | 'check_hourly_weather'
    | 'find_real_places'
    | 'filter_and_rank'
    | 'calculate_real_routes'
    | 'enrich_stops'
    | 'compose_itinerary'
    | 'redrift_evaluate';
  label: string;
  status: 'running' | 'done' | 'warning' | 'error';
  source: string;
  startedAt: string;
  durationMs?: number;
  detail: string;
  metrics?: Record<string, string | number | boolean>;
}

export interface SpiritMessage {
  mood: SpiritMood;
  headlineNote: string;
  spokenSummary: string;
}

export interface PlanExports {
  googleMapsFullRouteUrl: string;
  openStreetMapUrl: string;
  mapAttribution: string;
}

export interface DayPlan {
  partySize?: number;
  browserLookup?: boolean;
  id: string;
  title: string;
  createdAt: string;
  weatherCheckedAt: string;
  source: 'live';
  llmProviderUsed: string;
  area: GeoArea;
  request: ParsedIntent;
  stops: PlannedStop[];
  legs: RouteLeg[];
  routeComparison: RouteComparison;
  weather: WeatherSummary;
  totals: PlanTotals;
  spirit: SpiritMessage;
  trace: AgentTraceStep[];
  exports: PlanExports;
  /** Pool of real OSM backup places discovered in this area for instant Re-Drift & Swaps */
  backupPlaces: RawPlace[];
}

export type RedriftTrigger =
  | 'reorder'
  | 'rain'
  | 'late'
  | 'budget'
  | 'replace_stop'
  | 'refresh_weather'
  | 'custom';

export interface RedriftRequestInput {
  plan: DayPlan;
  trigger: RedriftTrigger;
  stopOrder?: string[];
  /** Natural-language change instruction for trigger='custom', e.g. "I'm 40 mins late" or "started raining" */
  instruction?: string;
  lockedStopIds?: string[];
  completedStopIds?: string[];
  /** For 'late': delay in minutes (default 30) */
  delayMinutes?: number;
  /** For 'budget': new target budget amount */
  newBudget?: number;
  /** For 'replace_stop': specific stop ID to swap */
  targetStopId?: string;
  /** Optional specific replacement place chosen by user */
  replacementPlaceId?: string;
}

export interface ReplacedStopDiff {
  stopIndex: number;
  oldStop: PlannedStop;
  newStop: PlannedStop;
  reason: string;
}

export interface RedriftProposal {
  id: string;
  trigger: RedriftTrigger;
  actionLabel: string; // e.g. "Move the park indoors"
  headline: string;
  reason: string;
  spirit: SpiritMessage;
  candidatePlan: DayPlan;
  diff: {
    changedStopIds: string[];
    replacedStops: ReplacedStopDiff[];
    changedLegIndices: number[];
    travelMinutesDelta: number;
    distanceMetersDelta: number;
    spendDelta: number;
    sunsetArrivalShiftMinutes: number | null;
    constraintWarnings: string[];
  };
}

export type PlanStreamEvent =
  | { type: 'status'; message: string; tool: AgentTraceStep['tool']; mood: SpiritMood }
  | { type: 'trace_step'; step: AgentTraceStep }
  | { type: 'clarify'; query: string; candidates: AreaCandidate[]; parsedIntent: ParsedIntent }
  | { type: 'plan'; plan: DayPlan }
  | {
      type: 'error';
      code:
        | 'AREA_NOT_FOUND'
        | 'NO_PLACES_FOUND'
        | 'INVALID_INPUT'
        | 'INTERNAL_ERROR';
      message: string;
      suggestions: string[];
    };

export interface SavedPlanEntry {
  savedAt: string;
  plan: DayPlan;
}
