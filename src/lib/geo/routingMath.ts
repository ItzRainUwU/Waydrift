import type { TravelMode } from '@/types/waydrift';

const EARTH_RADIUS_M = 6_371_000;

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/**
 * Fallback urban distance/time estimate when OSRM is unreachable.
 * Uses realistic urban street winding factor (1.28x straight-line) and mode-specific speeds.
 * Never substitutes driving times for walking.
 */
export function estimateFallbackTravel(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  mode: TravelMode
): { distanceMeters: number; durationMinutes: number } {
  const straight = haversineMeters(lat1, lng1, lat2, lng2);
  const distanceMeters = Math.max(60, Math.round(straight * 1.28));
  const metersPerMinute: Record<TravelMode, number> = {
    walking: 78, // ~4.7 km/h urban walk with crosswalks
    cycling: 240, // ~14.4 km/h city cycling
    driving: 420, // ~25 km/h urban traffic
  };
  const durationMinutes = Math.max(2, Math.round(distanceMeters / metersPerMinute[mode]));
  return { distanceMeters, durationMinutes };
}

/**
 * Optimizes stop order using Nearest-Neighbor + 2-opt local search.
 * Optionally anchors the last stop (e.g., Sunset Viewpoint pinned to Golden Hour)
 * and/or fixes the first stop (e.g., locked morning coffee).
 */
export function optimizeStopOrder(
  distanceMatrix: number[][],
  options: { fixFirst?: boolean; fixLast?: boolean } = {}
): {
  order: number[];
  naiveDistance: number;
  optimizedDistance: number;
} {
  const n = distanceMatrix.length;
  const identity = Array.from({ length: n }, (_, i) => i);
  const pathCost = (ord: number[]) => {
    let total = 0;
    for (let i = 0; i < ord.length - 1; i++) {
      total += distanceMatrix[ord[i]][ord[i + 1]] ?? 0;
    }
    return total;
  };

  const naiveDistance = pathCost(identity);
  if (n <= 2) {
    return { order: identity, naiveDistance, optimizedDistance: naiveDistance };
  }

  // Exact brute-force search is instantaneous for <= 7 stops (<= 5040 permutations)
  // and guarantees the provably shortest route!
  if (n <= 7) {
    const startIdx = options.fixFirst ? 0 : null;
    const endIdx = options.fixLast ? n - 1 : null;
    const movable = identity.filter((i) => i !== startIdx && i !== endIdx);

    let bestOrder = identity;
    let bestCost = naiveDistance;

    const permute = (arr: number[], l: number) => {
      if (l === arr.length) {
        const candidate = [
          ...(startIdx !== null ? [startIdx] : []),
          ...arr,
          ...(endIdx !== null ? [endIdx] : []),
        ];
        const cost = pathCost(candidate);
        if (cost < bestCost) {
          bestCost = cost;
          bestOrder = candidate;
        }
        return;
      }
      for (let i = l; i < arr.length; i++) {
        [arr[l], arr[i]] = [arr[i], arr[l]];
        permute(arr, l + 1);
        [arr[l], arr[i]] = [arr[i], arr[l]];
      }
    };

    permute([...movable], 0);
    return { order: bestOrder, naiveDistance, optimizedDistance: bestCost };
  }

  // Nearest-neighbor + 2-opt for larger itineraries
  const visited = new Set<number>();
  const order: number[] = [];
  const lastFixed = options.fixLast ? n - 1 : null;
  let current = 0;
  order.push(current);
  visited.add(current);
  if (lastFixed !== null) visited.add(lastFixed);

  while (visited.size < n) {
    let bestNext = -1;
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      if (visited.has(i)) continue;
      const d = distanceMatrix[current][i] ?? Infinity;
      if (d < bestDist) {
        bestDist = d;
        bestNext = i;
      }
    }
    if (bestNext === -1) break;
    order.push(bestNext);
    visited.add(bestNext);
    current = bestNext;
  }
  if (lastFixed !== null) order.push(lastFixed);

  // 2-opt refinement
  const minSwap = options.fixFirst ? 1 : 0;
  const maxSwap = options.fixLast ? n - 2 : n - 1;
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = minSwap; i < maxSwap; i++) {
      for (let j = i + 1; j <= maxSwap; j++) {
        const candidate = [
          ...order.slice(0, i),
          ...order.slice(i, j + 1).reverse(),
          ...order.slice(j + 1),
        ];
        if (pathCost(candidate) < pathCost(order)) {
          order.splice(0, order.length, ...candidate);
          improved = true;
        }
      }
    }
  }

  return { order, naiveDistance, optimizedDistance: pathCost(order) };
}

export function minutesToHHMM(totalMinutes: number): string {
  const clamped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (Number.isFinite(h) ? h : 12) * 60 + (Number.isFinite(m) ? m : 0);
}

export function formatTime12h(hhmm: string): string {
  const [hRaw, mRaw] = hhmm.split(':').map(Number);
  const h = Number.isFinite(hRaw) ? hRaw : 12;
  const m = Number.isFinite(mRaw) ? mRaw : 0;
  const suffix = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  if (m === 0) {
    if (h === 12) return 'Noon';
    return `${h12} ${suffix}`;
  }
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}
