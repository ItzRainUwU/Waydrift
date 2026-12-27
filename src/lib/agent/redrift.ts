import type {
  DayPlan,
  PlannedStop,
  RawPlace,
  RedriftProposal,
  RedriftRequestInput,
  ReplacedStopDiff,
  WeatherSummary,
} from '@/types/waydrift';
import { fetchHourlyWeather, getWeatherForMinute } from '@/lib/apis/weather';
import { findRealPlaces } from '@/lib/apis/places';
import { buildOrderedRouteLegs } from '@/lib/apis/routing';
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
  haversineMeters,
  hhmmToMinutes,
  minutesToHHMM,
} from '@/lib/geo/routingMath';
import {
  buildFullGoogleMapsRouteUrl,
  buildStopExternalLinks,
} from '@/lib/geo/externalLinks';

function buildPlannedStopFromRaw(
  place: RawPlace,
  templateStop: PlannedStop,
  plan: DayPlan,
  weather: WeatherSummary,
  enrichment: { summary?: string; imageUrl: string; categoryAsset: string; imageSource: 'wikipedia' | 'category-fallback' },
  reason: string
): PlannedStop {
  const currency =
    getCurrencyByCode(plan.area.currencyCode) ?? getCurrencyForCountry(plan.area.countryCode);
  const cost = estimateStopCost(place.category, plan.area.countryCode, currency, place.tags);
  const arrivalMin = hhmmToMinutes(templateStop.arrivalLocal);
  const hrs = evaluateOpeningHours(
    place.openingHoursRaw,
    plan.request.date,
    arrivalMin,
    place.category
  );

  return {
    id: place.id,
    osmId: place.osmId,
    order: templateStop.order,
    name: place.name,
    category: place.category,
    subcategory: place.subcategory,
    lat: place.lat,
    lng: place.lng,
    address: place.address,
    indoorOutdoor: place.indoorOutdoor,
    arrivalLocal: templateStop.arrivalLocal,
    departureLocal: templateStop.departureLocal,
    arrivalLabel: templateStop.arrivalLabel,
    departureLabel: templateStop.departureLabel,
    stayMinutes: templateStop.stayMinutes,
    estimatedCost: cost.amount,
    priceConfidence: cost.confidence,
    openingHoursRaw: place.openingHoursRaw,
    openingHoursStatus: hrs.status,
    openingHoursNote: hrs.note,
    reason,
    summary: enrichment.summary,
    imageUrl: enrichment.imageUrl,
    categoryAsset: enrichment.categoryAsset,
    imageSource: enrichment.imageSource,
    weatherAtStop: getWeatherForMinute(weather, arrivalMin),
    isSunsetGoal: templateStop.isSunsetGoal,
    locked: false,
    externalLinks: buildStopExternalLinks(
      place.name,
      place.lat,
      place.lng,
      plan.request.mode,
      place.website
    ),
    tags: place.tags,
  };
}

function pickBestBackupReplacement(
  pool: RawPlace[],
  targetStop: PlannedStop,
  usedIds: Set<string>,
  options: {
    requireIndoor?: boolean;
    maxCost?: number;
    countryCode: string;
    currencyCode: string;
    date: string;
    preferCategories?: string[];
  }
): RawPlace | null {
  const currency =
    getCurrencyByCode(options.currencyCode) ?? getCurrencyForCountry(options.countryCode);
  const arrivalMin = hhmmToMinutes(targetStop.arrivalLocal);

  const candidates = pool
    .filter((p) => {
      if (usedIds.has(p.id)) return false;
      if (options.requireIndoor && p.indoorOutdoor !== 'indoor') return false;
      const hrs = evaluateOpeningHours(p.openingHoursRaw, options.date, arrivalMin, p.category);
      if (hrs.status === 'closed') return false;
      if (options.maxCost !== undefined) {
        const est = estimateStopCost(p.category, options.countryCode, currency, p.tags).amount;
        if (est > options.maxCost) return false;
      }
      return true;
    })
    .map((p) => {
      const dist = haversineMeters(targetStop.lat, targetStop.lng, p.lat, p.lng);
      let rank = p.score - dist / 140;
      if (options.preferCategories?.includes(p.category)) rank += 22;
      if (p.category === targetStop.category) rank += 12;
      if (options.requireIndoor && p.indoorOutdoor === 'indoor') rank += 18;
      return { place: p, rank };
    })
    .sort((a, b) => b.rank - a.rank);

  return candidates[0]?.place ?? null;
}

function resolveCustomTrigger(
  instruction: string,
  plan: DayPlan
): Partial<RedriftRequestInput> & { trigger: Exclude<RedriftRequestInput['trigger'], 'custom'> } {
  const text = instruction.trim();

  // Check for delay / running late (e.g. "45 mins late", "an hour later", "delay 20m")
  const lateMinMatch = text.match(/(\d{1,3})\s*(?:min(?:ute)?s?|m)\b/i);
  const lateHrMatch = text.match(/(\d(?:\.\d+)?)\s*(?:hour|hr)s?\b/i);
  if (/\b(?:late|delay|push|shift|later|overslept|stuck|traffic)\b/i.test(text)) {
    const mins = lateMinMatch
      ? Number(lateMinMatch[1])
      : lateHrMatch
        ? Math.round(Number(lateHrMatch[1]) * 60)
        : /\ban?\s+hour\b/i.test(text)
          ? 60
          : 30;
    return { trigger: 'late', delayMinutes: Math.max(10, Math.min(120, mins)) };
  }

  // Check for explicit stop swap (e.g. "swap stop 2", "replace Cafe X")
  const stopNumMatch = text.match(/\b(?:stop|number|#)\s*(\d)\b/i);
  if (/\b(?:swap|replace|change|skip|different)\b/i.test(text)) {
    let target: PlannedStop | undefined;
    if (stopNumMatch) {
      target = plan.stops[Number(stopNumMatch[1]) - 1];
    }
    if (!target) {
      const lower = text.toLowerCase();
      target = plan.stops.find((s) => lower.includes(s.name.toLowerCase()));
    }
    if (!target) {
      target = plan.stops.find((s) => !s.locked && !s.isSunsetGoal) ?? plan.stops[0];
    }
    if (target) {
      return { trigger: 'replace_stop', targetStopId: target.id };
    }
  }

  // Check for budget / cheaper request
  const numMatch = text.match(/(?:[₱$€£¥₹₩฿]\s*)?(\d[0-9,]{1,6})/);
  if (/\b(?:budget|cheap|cheaper|less|trim|save|under|max|afford|tight|expensive)\b/i.test(text)) {
    const parsed = numMatch ? Number(numMatch[1].replace(/,/g, '')) : NaN;
    const newBudget =
      Number.isFinite(parsed) && parsed >= 0
        ? parsed
        : Math.max(0, Math.floor(plan.totals.estimatedSpend * 0.75));
    return { trigger: 'budget', newBudget };
  }

  // Check for rain / heat / indoor shelter
  if (/\b(?:rain|raining|pour|pouring|storm|wet|umbrella|indoor|inside|hot|heat|sunburn|uv)\b/i.test(text)) {
    return { trigger: 'rain' };
  }

  // Check for weather refresh
  if (/\b(?:weather|forecast|check)\b/i.test(text)) {
    return { trigger: 'refresh_weather' };
  }

  // Default smart action: swap first unlocked non-sunset stop
  const fallbackStop = plan.stops.find((s) => !s.locked && !s.isSunsetGoal);
  if (fallbackStop) {
    return { trigger: 'replace_stop', targetStopId: fallbackStop.id };
  }
  return { trigger: 'refresh_weather' };
}

/**
 * Computes a live Re-Drift candidate revision WITHOUT mutating the user's current plan.
 * Protects locked stops, completed stops, and sunset arrival goals, recalculating real
 * OSRM legs and exact budget/walk/time deltas so the UI can show a clean Accept / Undo diff.
 */
export async function computeRedriftProposal(
  rawInput: RedriftRequestInput
): Promise<RedriftProposal> {
  const resolved =
    rawInput.trigger === 'custom' && rawInput.instruction
      ? { ...rawInput, ...resolveCustomTrigger(rawInput.instruction, rawInput.plan) }
      : rawInput;
  const input: RedriftRequestInput = resolved;
  const { plan, trigger } = input;
  const lockedSet = new Set([
    ...(input.lockedStopIds ?? []),
    ...(input.completedStopIds ?? []),
    ...plan.stops.filter((s) => s.locked).map((s) => s.id),
  ]);

  let pool = [...(plan.backupPlaces ?? [])];
  if (trigger !== 'late' && trigger !== 'reorder' && (pool.length < 6 || (input.replacementPlaceId && !pool.some(p=>p.id===input.replacementPlaceId)))) {
    try {
      const extra = await findRealPlaces(
        plan.area.lat,
        plan.area.lng,
        plan.area.name,
        plan.request.vibes,
        2800
      );
      const existing = new Set(pool.map((p) => p.id));
      for (const p of extra.places) {
        if (!existing.has(p.id)) pool.push(p);
      }
    } catch {
      // Proceed with existing backup pool
    }
  }

  let nextWeather = plan.weather;
  const nextStops: PlannedStop[] = plan.stops.map((s) => ({ ...s }));
  const replacedStops: ReplacedStopDiff[] = [];
  const constraintWarnings: string[] = [];
  let actionLabel = 'Adjust your route';
  let headline = 'Updated your itinerary';
  let reason = 'Recalculated affected stops and real walking legs.';
  let spiritMood: RedriftProposal['spirit']['mood'] = 'happy';

  const usedIds = new Set(nextStops.map((s) => s.id));

  if (trigger === 'refresh_weather') {
    const refreshed = await fetchHourlyWeather(
      plan.area.lat,
      plan.area.lng,
      plan.request.date
    );
    if (!refreshed.weather.available) throw new Error("No updated forecast available for this date. Your existing plan is unchanged.")
    nextWeather = refreshed.weather;
  }

  if (trigger === 'reorder') {
    const ids = input.stopOrder ?? [];
    if (ids.length !== nextStops.length || new Set(ids).size !== ids.length ||
        ids.some(id => !usedIds.has(id))) {
      throw new Error('Choose each stop exactly once.');
    }
    nextStops.sort((a,b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    actionLabel = 'Preview new order';
    headline = 'Your stops are in the new order.';
    reason = 'Visit lengths stay the same. Travel times and opening hours have been checked again.';
  } else if (trigger === 'rain' || trigger === 'refresh_weather') {
    const targetIdx = nextStops.findIndex(s => {
      if (lockedSet.has(s.id) || s.isSunsetGoal || s.indoorOutdoor === 'indoor') return false
      const arrival = hhmmToMinutes(s.arrivalLocal)
      return trigger === 'rain' || nextWeather.hourly.some(h => h.isRainRisk && h.hour*60 < arrival+s.stayMinutes && (h.hour+1)*60 > arrival)
    })
    if (targetIdx >= 0) {
      const targetStop = nextStops[targetIdx]
      const replacement = pickBestBackupReplacement(pool, targetStop, usedIds, {
        requireIndoor: true,
        countryCode: plan.area.countryCode,
        currencyCode: plan.area.currencyCode,
        date: plan.request.date,
        preferCategories: ['bookshop', 'museum', 'coffee', 'thrift'],
      });

      if (replacement) {
        const enrichment = await enrichPlace(replacement);
        const swapReason = trigger==='rain' ? 'You asked to move this stop indoors.' : 'The latest forecast shows a risk of rain during this stop.';
        const built = buildPlannedStopFromRaw(
          replacement,
          targetStop,
          plan,
          nextWeather,
          enrichment,
          swapReason
        );
        nextStops[targetIdx] = built;
        usedIds.add(built.id);
        replacedStops.push({
          stopIndex: targetIdx,
          oldStop: targetStop,
          newStop: built,
          reason: swapReason,
        });
        actionLabel = `Move ${targetStop.name} indoors`;
        headline = `Switch ${targetStop.name} to ${built.name}`;
        reason = swapReason;
        spiritMood = 'rain';
      } else {
        constraintWarnings.push(
          `No verified open indoor alternative found near ${targetStop.name}. Try widening the search area.`
        );
        actionLabel = 'Rain alert (no swap available)';
        spiritMood = 'rain';
      }
    } else if (trigger === 'rain') {
      throw new Error('No unlocked outdoor stops to replace. Sunset stops are protected.')
    } else if (trigger === 'refresh_weather') {
      actionLabel = 'Forecast refreshed';
      headline = 'Latest forecast checked — your route still looks good';
      reason = 'No further unlocked outdoor stops need a change. Check the forecast for protected stops.';
    }
  } else if (trigger === 'late') {
    const delayMin = Math.max(10, Math.min(120, input.delayMinutes ?? 30));
    actionLabel = `Shift remaining stops +${delayMin} min`;
    headline = `Compressed stops to absorb a ${delayMin}-minute delay`;
    reason = `Shifted the start and shortened earlier visits where possible. Check the new finishing time.`;

    const startMin = hhmmToMinutes(nextStops[0].arrivalLocal) + delayMin;
    let cursor = startMin;
    let remaining = delayMin;
    for (let i = 0; i < nextStops.length; i++) {
      const stop = nextStops[i];
      const earlierVisits = nextStops.length - i - 1;
      const trim = earlierVisits ? Math.min(15, Math.max(0, stop.stayMinutes - 30), Math.ceil(remaining / earlierVisits)) : 0;
      remaining -= trim;
      const newStay = stop.stayMinutes - trim;
      const arrivalLocal = minutesToHHMM(cursor);
      const departureLocal = minutesToHHMM(cursor + newStay);
      nextStops[i] = {
        ...stop,
        stayMinutes: newStay,
        arrivalLocal,
        departureLocal,
        arrivalLabel: formatTime12h(arrivalLocal),
        departureLabel: formatTime12h(departureLocal),
        weatherAtStop: getWeatherForMinute(nextWeather, cursor),
      };
      cursor = cursor + newStay + (plan.legs[i]?.durationMinutes ?? 8);
    }
  } else if (trigger === 'budget') {
    const currentSpend = plan.totals.estimatedSpend;
    const targetBudget =
      input.newBudget ??
      Math.max(0, Math.round((plan.totals.budget ?? currentSpend) * 0.75));

    // Swap the priciest unlocked stop for a free/cheaper nearby venue
    const unlockedIndices = nextStops
      .map((s, idx) => ({ s, idx }))
      .filter(({ s }) => !lockedSet.has(s.id) && !s.isSunsetGoal && s.estimatedCost > 0)
      .sort((a, b) => b.s.estimatedCost - a.s.estimatedCost);

    const target = unlockedIndices[0];
    if (target) {
      const maxAllowed = Math.max(0, target.s.estimatedCost - Math.max(1, currentSpend - targetBudget));
      const replacement = pickBestBackupReplacement(pool, target.s, usedIds, {
        maxCost: maxAllowed,
        countryCode: plan.area.countryCode,
        currencyCode: plan.area.currencyCode,
        date: plan.request.date,
        preferCategories: ['park', 'viewpoint', 'bookshop', 'coffee'],
      });

      if (replacement) {
        const enrichment = await enrichPlace(replacement);
        const swapReason = `Budget-friendly ${replacement.subcategory.toLowerCase()} replacing ${target.s.name} to bring spend closer to ${formatMoney(targetBudget, plan.area.currencySymbol, plan.area.currencyCode)}.`;
        const built = buildPlannedStopFromRaw(
          replacement,
          target.s,
          plan,
          nextWeather,
          enrichment,
          swapReason
        );
        nextStops[target.idx] = built;
        replacedStops.push({
          stopIndex: target.idx,
          oldStop: target.s,
          newStop: built,
          reason: swapReason,
        });
        actionLabel = `Trim budget with ${built.name}`;
        headline = `Swapped ${target.s.name} → ${built.name} to save ${formatMoney(Math.max(0, target.s.estimatedCost - built.estimatedCost), plan.area.currencySymbol, plan.area.currencyCode)}`;
        reason = swapReason;
      } else {
        constraintWarnings.push(
          `Couldn't find a cheaper open replacement nearby under ${formatMoney(targetBudget, plan.area.currencySymbol, plan.area.currencyCode)}.`
        );
      }
    }
  } else if (trigger === 'replace_stop') {
    const idx = nextStops.findIndex((s) => s.id === input.targetStopId);
    if (idx !== -1) {
      const oldStop = nextStops[idx];
      if (lockedSet.has(oldStop.id)) throw new Error('Unlock this stop before changing it.')
      let replacement: RawPlace | null = null;
      if (input.replacementPlaceId) {
        replacement = pool.find((p) => p.id === input.replacementPlaceId && !usedIds.has(p.id)) ?? null;
        if(!replacement) throw new Error('That replacement is no longer available. Choose another stop.')
      }
      if (!replacement) {
        replacement = pickBestBackupReplacement(pool, oldStop, usedIds, {
          countryCode: plan.area.countryCode,
          currencyCode: plan.area.currencyCode,
          date: plan.request.date,
        });
      }

      if (replacement) {
        const enrichment = await enrichPlace(replacement);
        const swapReason = `Replaced ${oldStop.name} with nearby real ${replacement.subcategory.toLowerCase()} ${replacement.name}.`;
        const built = buildPlannedStopFromRaw(
          replacement,
          oldStop,
          plan,
          nextWeather,
          enrichment,
          swapReason
        );
        nextStops[idx] = built;
        replacedStops.push({
          stopIndex: idx,
          oldStop,
          newStop: built,
          reason: swapReason,
        });
        actionLabel = `Replace ${oldStop.name}`;
        headline = `Swap ${oldStop.name} → ${built.name}`;
        reason = swapReason;
      } else {
        constraintWarnings.push(`No other open alternatives found near ${oldStop.name}.`);
      }
    }
  }

  // Recompute real OSRM street legs for the candidate stops
  const nextLegs = trigger === 'reorder' || replacedStops.length ? await buildOrderedRouteLegs(nextStops, plan.request.mode) : plan.legs;

  // Recalculate arrival/departure ripples from real new leg durations (unless 'late' already shifted)
  if (trigger !== 'late' && nextStops.length > 0) {
    let cursor = hhmmToMinutes(plan.stops[0].arrivalLocal);
    for (let i = 0; i < nextStops.length; i++) {
      const stop = nextStops[i];
      const arrivalLocal = minutesToHHMM(cursor);
      const departureLocal = minutesToHHMM(cursor + stop.stayMinutes);
      nextStops[i] = {
        ...stop,
        order: i + 1,
        reason: trigger === 'reorder'
          ? stop.summary || 'Your chosen stop in ' + plan.area.name + '. Visit time updated for the new route.'
          : stop.reason,
        arrivalLocal,
        departureLocal,
        arrivalLabel: formatTime12h(arrivalLocal),
        departureLabel: formatTime12h(departureLocal),
        weatherAtStop: getWeatherForMinute(nextWeather, cursor),
      };
      cursor = cursor + stop.stayMinutes + (nextLegs[i]?.durationMinutes ?? 0);
    }
  }

  for(const stop of nextStops){
    const check=evaluateOpeningHours(stop.openingHoursRaw,plan.request.date,hhmmToMinutes(stop.arrivalLocal),stop.category)
    stop.openingHoursStatus=check.status
    stop.openingHoursNote=check.note
    if(check.status==='closed')constraintWarnings.push(stop.name+' may be closed at this time.')
    if(stop.indoorOutdoor!=='indoor' && nextWeather.hourly.some(h=>h.isRainRisk && h.hour*60<hhmmToMinutes(stop.departureLocal) && (h.hour+1)*60>hhmmToMinutes(stop.arrivalLocal)))constraintWarnings.push('Rain risk at '+stop.name+'.')
  }
  const end=hhmmToMinutes(nextStops.at(-1)!.departureLocal)
  if(end<hhmmToMinutes(nextStops[0].arrivalLocal))throw new Error('This change extends past midnight. Try a shorter day.')
  if(end>hhmmToMinutes(plan.request.startTime)+plan.request.durationHours*60)constraintWarnings.push('This version finishes after your requested time.')
  const nextTravelMin = nextLegs.reduce((s, l) => s + l.durationMinutes, 0);
  const nextDistM = nextLegs.reduce((s, l) => s + l.distanceMeters, 0);
  const nextSpend = nextStops.reduce((s, st) => s + st.estimatedCost, 0);
  const effectiveBudget =
    trigger === 'budget' && input.newBudget !== undefined
      ? input.newBudget
      : plan.totals.budget;

  const changedLegIndices: number[] = [];
  nextLegs.forEach((leg, i) => {
    const oldLeg = plan.legs[i];
    if (
      !oldLeg ||
      oldLeg.fromStopId !== leg.fromStopId ||
      oldLeg.toStopId !== leg.toStopId ||
      oldLeg.durationMinutes !== leg.durationMinutes
    ) {
      changedLegIndices.push(i);
    }
  });

  const oldSunset = plan.stops.find((s) => s.isSunsetGoal);
  const newSunset = nextStops.find((s) => s.isSunsetGoal);
  if (newSunset && nextWeather.sunsetLocal &&
      (nextWeather.sunsetLocal < newSunset.arrivalLocal || nextWeather.sunsetLocal > newSunset.departureLocal)) {
    constraintWarnings.push('Sunset falls outside the visit to ' + newSunset.name + '.');
  }
  const sunsetShift =
    oldSunset && newSunset
      ? hhmmToMinutes(newSunset.arrivalLocal) - hhmmToMinutes(oldSunset.arrivalLocal)
      : null;

  if (effectiveBudget !== null && nextSpend > effectiveBudget) {
    constraintWarnings.push(
      `Estimated spend (${formatMoney(nextSpend, plan.area.currencySymbol, plan.area.currencyCode)}) exceeds budget (${formatMoney(effectiveBudget, plan.area.currencySymbol, plan.area.currencyCode)}) by ${formatMoney(nextSpend - effectiveBudget, plan.area.currencySymbol, plan.area.currencyCode)}.`
    );
  }

  const travelDelta = nextTravelMin - plan.totals.totalTravelMinutes;
  const distDelta = nextDistM - plan.totals.totalDistanceMeters;
  const spendDelta = nextSpend - plan.totals.estimatedSpend;

  const changedStopIds = nextStops
    .filter((s, idx) => plan.stops[idx]?.id !== s.id || plan.stops[idx]?.arrivalLocal !== s.arrivalLocal)
    .map((s) => s.id);

  const candidatePlan: DayPlan = {
    ...plan,
    request: {...plan.request, budget:effectiveBudget},
    routeComparison: trigger === 'reorder' || replacedStops.length ? {
      naiveOrderStopIds: nextStops.map(s => s.id),
      optimizedOrderStopIds: nextStops.map(s => s.id),
      naiveDistanceMeters: nextDistM, optimizedDistanceMeters: nextDistM,
      savedMeters: 0, savedMinutes: 0,
      method: trigger === 'reorder' ? 'Manual order' : 'Re-drift',
    } : plan.routeComparison,
    weatherCheckedAt: nextWeather.checkedAt,
    weather: nextWeather,
    stops: nextStops,
    legs: nextLegs,
    totals: {
      ...plan.totals,
      totalDurationMinutes:
        nextStops.length > 0
          ? hhmmToMinutes(nextStops[nextStops.length - 1].departureLocal) -
            hhmmToMinutes(nextStops[0].arrivalLocal)
          : plan.totals.totalDurationMinutes,
      totalTravelMinutes: nextTravelMin,
      totalDistanceMeters: nextDistM,
      estimatedSpend: nextSpend,
      budget: effectiveBudget,
      remainingBudget: effectiveBudget !== null ? effectiveBudget - nextSpend : null,
      overBudget: effectiveBudget !== null ? nextSpend > effectiveBudget : false,
      unverifiedLegCount: nextLegs.filter((l) => !l.verified).length,
    },
    spirit: {
      mood: spiritMood,
      headlineNote: headline,
      spokenSummary: `${headline}. ${reason}`,
    },
    trace: [
      ...plan.trace,
      {
        id: `step_redrift_${Date.now().toString(36)}`,
        tool: 'redrift_evaluate',
        label: actionLabel,
        status: constraintWarnings.length > 0 ? 'warning' : 'done',
        source: 'Waydrift Re-Drift + OSRM',
        startedAt: new Date().toISOString(),
        detail: `${headline} (${travelDelta >= 0 ? '+' : ''}${travelDelta} min ${plan.request.mode}, ${spendDelta >= 0 ? '+' : ''}${formatMoney(Math.abs(spendDelta), plan.area.currencySymbol, plan.area.currencyCode)})`,
      },
    ],
    exports: {
      ...plan.exports,
      googleMapsFullRouteUrl: buildFullGoogleMapsRouteUrl(nextStops, plan.request.mode),
    },
    backupPlaces: pool.filter((p) => !nextStops.some((s) => s.id === p.id)),
  };

  return {
    id: `redrift_${Date.now().toString(36)}`,
    trigger,
    actionLabel,
    headline,
    reason,
    spirit: candidatePlan.spirit,
    candidatePlan,
    diff: {
      changedStopIds,
      replacedStops,
      changedLegIndices,
      travelMinutesDelta: travelDelta,
      distanceMetersDelta: distDelta,
      spendDelta,
      sunsetArrivalShiftMinutes: sunsetShift,
      constraintWarnings,
    },
  };
}
