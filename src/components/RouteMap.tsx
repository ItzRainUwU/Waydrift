'use client';

import { useEffect, useRef, useState } from 'react';
import type { GeoJSONSource, Map as MapInstance } from 'maplibre-gl';
import type { DayPlan, RouteLeg } from '@/types/waydrift';
import { WAYDRIFT_MAP_CONFIG as config } from '@/lib/mapConfig';
import { applyWaydriftMapTheme } from '@/lib/mapTheme';

type Props = {
  plan: DayPlan;
  selected: number;
  hovered?: number | null;
  onHover?: (i: number | null) => void;
  onPick: (i: number) => void;
};

function buildRouteFeatures(legs: RouteLeg[]) {
  return {
    type: 'FeatureCollection' as const,
    features: legs.filter(leg => leg.geometry.coordinates.length >= 2).map(leg => ({
      type: 'Feature' as const,
      geometry: leg.geometry,
      properties: { verified: leg.verified },
    })),
  };
}

function buildPartialRouteFeatures(legs: RouteLeg[], progress: number) {
  if (progress >= 1) return buildRouteFeatures(legs);
  const validLegs = legs.filter((leg) => leg.geometry.coordinates.length >= 2);
  let totalLen = 0;
  const legMetrics = validLegs.map((leg) => {
    const coords = leg.geometry.coordinates;
    const segs: number[] = [];
    let len = 0;
    for (let i = 1; i < coords.length; i++) {
      const d = Math.hypot(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1]);
      segs.push(d);
      len += d;
    }
    totalLen += len;
    return { leg, coords, segs, len };
  });
  if (totalLen <= 0 || progress <= 0) {
    return { type: 'FeatureCollection' as const, features: [] };
  }
  let remaining = totalLen * progress;
  const features: Array<{
    type: 'Feature';
    geometry: { type: 'LineString'; coordinates: [number, number][] };
    properties: { verified: boolean };
  }> = [];

  for (const { leg, coords, segs, len } of legMetrics) {
    if (remaining <= 0) break;
    if (remaining >= len) {
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: coords },
        properties: { verified: leg.verified },
      });
      remaining -= len;
    } else {
      const partial: [number, number][] = [coords[0]];
      for (let i = 0; i < segs.length; i++) {
        const segLen = segs[i];
        if (remaining >= segLen) {
          partial.push(coords[i + 1]);
          remaining -= segLen;
        } else {
          if (segLen > 0) {
            const frac = remaining / segLen;
            partial.push([
              coords[i][0] + (coords[i + 1][0] - coords[i][0]) * frac,
              coords[i][1] + (coords[i + 1][1] - coords[i][1]) * frac,
            ]);
          }
          remaining = 0;
          break;
        }
      }
      if (partial.length >= 2) {
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: partial },
          properties: { verified: leg.verified },
        });
      }
      break;
    }
  }
  return { type: 'FeatureCollection' as const, features };
}

/**
 * Connects OSRM street snap points to off-road pins (e.g., parks/courtyards)
 * with a clean dotted walk-in stub so routes never look disconnected.
 */
function buildWalkInConnectors(plan: DayPlan) {
  const features: Array<{
    type: 'Feature';
    geometry: { type: 'LineString'; coordinates: [number, number][] };
    properties: Record<string, never>;
  }> = [];

  const farEnough = (a: [number, number], b: [number, number]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.00018; // ~20 m

  plan.legs.forEach((leg, i) => {
    const coords = leg.geometry.coordinates;
    if (coords.length < 2) return;
    const fromStop = plan.stops[i];
    const toStop = plan.stops[i + 1];
    if (fromStop) {
      const p: [number, number] = [fromStop.lng, fromStop.lat];
      if (farEnough(p, coords[0])) {
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [p, coords[0]] },
          properties: {},
        });
      }
    }
    if (toStop) {
      const p: [number, number] = [toStop.lng, toStop.lat];
      const end = coords[coords.length - 1];
      if (farEnough(end, p)) {
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [end, p] },
          properties: {},
        });
      }
    }
  });

  return { type: 'FeatureCollection' as const, features };
}

function buildNaiveOrderLine(plan: DayPlan) {
  const byId = new Map(plan.stops.map((s) => [s.id, s]));
  const ordered = plan.routeComparison.naiveOrderStopIds
    .map((id) => byId.get(id))
    .filter((s): s is DayPlan['stops'][number] => Boolean(s));

  if (ordered.length < 2) {
    return { type: 'FeatureCollection' as const, features: [] };
  }
  return {
    type: 'FeatureCollection' as const,
    features: [
      {
        type: 'Feature' as const,
        geometry: {
          type: 'LineString' as const,
          coordinates: ordered.map((s) => [s.lng, s.lat] as [number, number]),
        },
        properties: {},
      },
    ],
  };
}

export default function RouteMap({ plan, selected, hovered = null, onHover, onPick }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapInstance | null>(null);
  const pick = useRef(onPick);
  const hover = useRef(onHover);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [is3D, setIs3D] = useState(true);
  const [showNaive, setShowNaive] = useState(false);
  const [retry, setRetry] = useState(0);
  const { stops, legs } = plan;

  const canCompareNaive =
    stops.length >= 3 &&
    (plan.routeComparison.savedMeters >= 50 ||
      plan.routeComparison.naiveOrderStopIds.join(',') !==
        plan.routeComparison.optimizedOrderStopIds.join(','));

  useEffect(() => {
    setShowNaive(false);
  }, [plan]);

  useEffect(() => {
    pick.current = onPick;
  }, [onPick]);

  useEffect(() => {
    hover.current = onHover;
  }, [onHover]);

  useEffect(() => {
    let disposed = false;
    let instance: MapInstance | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let animFrame = 0;

    setReady(false);
    setFailed(false);

    async function mount() {
      const lib = await import('maplibre-gl');
      if (disposed || !container.current) return;

      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const m = (instance = new lib.Map({
        container: container.current,
        style: config.primaryStyleUrl,
        center: [stops[0].lng, stops[0].lat],
        zoom: 14,
        pitch: reduceMotion ? 0 : 32,
        bearing: reduceMotion ? 0 : -8,
        attributionControl: { compact: true },
      }));
      map.current = m;
      setIs3D(!reduceMotion);

      let fallback = false;
      let loaded = false;

      function fit(animate = false) {
        const bounds = new lib.LngLatBounds();
        stops.forEach((s) => bounds.extend([s.lng, s.lat]));
        legs.forEach((l) => l.geometry.coordinates.forEach((c) => bounds.extend(c)));
        const height = m.getContainer().offsetHeight;
        if (height > 0) {
          // Leave room for the forecast, comparison, controls and full marker radius.
          const mobile = window.matchMedia('(max-width:850px)').matches;
          m.fitBounds(bounds, {
            duration: animate && !reduceMotion ? 600 : 0,
            maxZoom: 16.2,
            padding: {
              top: Math.min(mobile ? 195 : 220, height * 0.39),
              bottom: Math.min(mobile ? 234 : 196, height * 0.42),
              left: 56,
              right: 56,
            },
          });
        }
      }

      const resize = new ResizeObserver(() => {
        m.resize();
        fit(false);
      });
      resize.observe(container.current);
      m.on('remove', () => resize.disconnect());
      m.addControl(new lib.NavigationControl({ showCompass: false }), 'bottom-right');

      const markers = stops.map((s, i) => {
        const el = document.createElement('button');
        el.className = 'geoPin' + (s.isSunsetGoal ? ' sunsetPin' : '');
        el.dataset.stop = String(i);
        el.textContent = String(i + 1);
        el.title = s.name;
        el.setAttribute('aria-label', `${i + 1}. ${s.name}`);
        el.onpointerenter = () => hover.current?.(i);
        el.onpointerleave = () => hover.current?.(null);
        el.onfocus = () => hover.current?.(i);
        el.onblur = () => hover.current?.(null);
        el.onclick = () => pick.current(i);
        return new lib.Marker({ element: el }).setLngLat([s.lng, s.lat]).addTo(m);
      });

      function separate() {
        const taken: { x: number; y: number }[] = [];
        for (const pin of markers) {
          const point = m.project(pin.getLngLat());
          const offsets: [number, number][] = [
            [0, 0],
            [48, 0],
            [-48, 0],
            [0, -48],
            [0, 48],
            [48, -48],
            [-48, 48],
            [48, 48],
            [-48, -48],
          ];
          const [dx, dy] =
            offsets.find(
              ([x, y]) =>
                point.x + x > 23 &&
                point.x + x < m.getContainer().clientWidth - 23 &&
                taken.every((p) => Math.hypot(point.x + x - p.x, point.y + y - p.y) >= 47)
            ) || [0, 0];
          pin.setOffset([dx, dy]);
          taken.push({ x: point.x + dx, y: point.y + dy });
        }
      }
      m.on('moveend', separate);

      function fail() {
        if (disposed || loaded) return;
        clearTimeout(timer);
        if (!fallback) {
          fallback = true;
          timer = setTimeout(fail, 8500);
          m.setStyle(config.fallbackStyleUrl);
        } else {
          setFailed(true);
        }
      }
      timer = setTimeout(fail, 9000);
      m.on('error', (event) => {
        if (!loaded && !('tile' in event)) fail();
      });

      m.on('style.load', () => {
        if (disposed || m.getSource('walks')) return;
        clearTimeout(timer);
        loaded = true;

        applyWaydriftMapTheme(m, { enable3D: true });

        // Optional naive zig-zag order comparison layer (toggled by user)
        m.addSource('naive-order', {
          type: 'geojson',
          data: buildNaiveOrderLine(plan),
        });
        m.addLayer({
          type: 'line',
          id: 'route-naive',
          source: 'naive-order',
          layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
          paint: {
            'line-color': '#51485A',
            'line-width': 3.5,
            'line-opacity': 0.72,
            'line-dasharray': [2, 2.4],
          },
        });

        // Soft dotted walk-in stubs connecting streets to off-road pins
        m.addSource('walk-stubs', {
          type: 'geojson',
          data: buildWalkInConnectors(plan),
        });
        m.addLayer({
          type: 'line',
          id: 'route-stubs',
          source: 'walk-stubs',
          layout: { 'line-cap': 'round' },
          paint: {
            'line-color': config.colors.routeLine,
            'line-width': 3,
            'line-opacity': 0.72,
            'line-dasharray': [1.2, 2],
          },
        });

        m.addSource('walks', {
          type: 'geojson',
          data: reduceMotion ? buildRouteFeatures(legs) : buildPartialRouteFeatures(legs, 0),
        });

        // Subtle warm sunset glow beneath the route
        m.addLayer({
          type: 'line',
          id: 'route-glow',
          source: 'walks',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#E47451',
            'line-width': 16,
            'line-blur': 8,
            'line-opacity': reduceMotion ? 0.28 : 0,
            'line-opacity-transition': {duration: 420, delay: 0},
          },
        });

        for (const verified of [true, false]) {
          for (const casing of [true, false]) {
            m.addLayer({
              type: 'line',
              id: `route-${verified}-${casing}`,
              source: 'walks',
              filter: ['==', ['get', 'verified'], verified],
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: {
                'line-color': casing ? config.colors.routeCasing : config.colors.routeLine,
                'line-width': casing ? 9.5 : 5,
                'line-opacity': reduceMotion ? 1 : 0,
                'line-opacity-transition': {duration: 320, delay: 0},
                ...(!verified ? { 'line-dasharray': [1.2, 2] } : {}),
              },
            });
          }
        }

        fit(false);
        setReady(true);
        setFailed(false);

        // Smoothly draw the route from Stop 1 to the final stop when motion is enabled.
        if (!reduceMotion) {
          const drawDuration = 680;
          let startTime = 0;
          let lastDraw = 0;
          let faded = false;

          const step = (now: number) => {
            if (disposed || !m.getLayer('route-glow')) return;
            if (!startTime) startTime = now;
            if (!faded) {
              faded = true;
              m.setPaintProperty('route-glow', 'line-opacity', 0.28);
              for (const verified of [true, false]) {
                for (const casing of [true, false]) {
                  m.setPaintProperty(`route-${verified}-${casing}`, 'line-opacity', 1);
                }
              }
            }
            const t = Math.min(1, (now - startTime) / drawDuration);
            if (t >= 1 || now - lastDraw >= 28) {
              lastDraw = now;
              const eased = 1 - Math.pow(1 - t, 3);
              const src = m.getSource('walks') as GeoJSONSource | undefined;
              src?.setData(t >= 1 ? buildRouteFeatures(legs) : buildPartialRouteFeatures(legs, eased));
            }
            if (t < 1) {
              animFrame = requestAnimationFrame(step);
            }
          };

          animFrame = requestAnimationFrame(step);
        }
      });
    }

    mount().catch(() => {
      if (!disposed) setFailed(true);
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(animFrame);
      clearTimeout(timer);
      instance?.remove();
      map.current = null;
    };
  }, [plan, stops, legs, retry]);

  useEffect(() => {
    if (!ready || !map.current) return;
    container.current
      ?.querySelectorAll('.geoPin')
      .forEach((pin, i) => pin.classList.toggle('current', i === selected));
    const s = stops[selected];
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (s && !map.current.getBounds().contains([s.lng, s.lat])) {
      map.current.easeTo({
        center: [s.lng, s.lat],
        duration: reduceMotion ? 0 : 480,
      });
    }
  }, [selected, ready, stops]);

  useEffect(() => {
    if (!ready) return;
    container.current
      ?.querySelectorAll('.geoPin')
      .forEach((pin, i) => pin.classList.toggle('hovered', hovered === i));
  }, [hovered, ready]);

  useEffect(() => {
    if (!ready || !map.current) return;
    try {
      if (map.current.getLayer('route-naive')) {
        map.current.setLayoutProperty(
          'route-naive',
          'visibility',
          showNaive ? 'visible' : 'none'
        );
      }
    } catch {
      // Ignore during style teardown
    }
  }, [showNaive, ready]);

  function toggle3D() {
    const next = !is3D;
    setIs3D(next);
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.current?.easeTo({
      pitch: next ? 36 : 0,
      bearing: next ? -10 : 0,
      duration: reduceMotion ? 0 : 420,
    });
  }

  const lng = stops.map((s) => s.lng);
  const lat = stops.map((s) => s.lat);
  const pos = (a: number[], val: number) =>
    (val - Math.min(...a)) / (Math.max(...a) - Math.min(...a) || 1);

  const savedKm = (plan.routeComparison.savedMeters / 1000).toFixed(1);

  return (
    <>
      <div ref={container} className="tiles" />
      {ready && !failed && (
        <div className="mapToolStack">
          {canCompareNaive && (
            <button
              type="button"
              className="compareToggle"
              onClick={() => setShowNaive((v) => !v)}
              aria-pressed={showNaive}
              title="Overlay unoptimized stop order vs. Waydrift's OSRM route"
            >
              {showNaive ? 'Hide original order' : 'Compare original order'}
            </button>
          )}
          <button
            type="button"
            className="view3dToggle"
            onClick={toggle3D}
            aria-pressed={is3D}
            title={is3D ? 'Switch to flat 2D map' : 'Tilt to 3D golden-hour view'}
          >
            {is3D ? '3D' : '2D'}
          </button>
        </div>
      )}
      {ready && !failed && showNaive && (
        <div className="naiveBadge" role="status">
          <span className="naiveSwatch" aria-hidden="true" />
          Original order in dashes
          <b>
            {plan.routeComparison.savedMeters >= 100
              ? `Waydrift saves ${savedKm} km${plan.routeComparison.savedMinutes > 0 ? ` (~${plan.routeComparison.savedMinutes} min)` : ''}`
              : 'Route comparison'}
          </b>
        </div>
      )}
      {failed && (
        <div className="bareMap">
          <div>
            Street map unavailable ·{' '}
            <button onClick={() => setRetry((r) => r + 1)}>Retry</button>
          </div>
          <div className="outlineMap">
            {stops.map((s, i) => (
              <button
                title={s.name}
                key={s.id}
                onPointerEnter={() => onHover?.(i)}
                onPointerLeave={() => onHover?.(null)}
                onClick={() => onPick(i)}
                style={{
                  left: pos(lng, s.lng) * 100 + '%',
                  bottom: pos(lat, s.lat) * 100 + '%',
                }}
                className={'geoPin' + (selected === i ? ' current' : '') + (hovered === i ? ' hovered' : '')}
              >
                {i + 1}
              </button>
            ))}
          </div>
          <a href={plan.exports.googleMapsFullRouteUrl} target="_blank" rel="noreferrer">
            Open directions in Google Maps ↗
          </a>
        </div>
      )}
      {!failed && !ready && <span className="loadingMap">Loading map…</span>}
    </>
  );
}
