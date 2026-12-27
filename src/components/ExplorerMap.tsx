'use client';

import { useEffect, useRef, useState } from 'react';
import type { Map as GLMap, Marker } from 'maplibre-gl';
import type { AreaCandidate, RawPlace } from '@/types/waydrift';
import { WAYDRIFT_MAP_CONFIG as config } from '@/lib/mapConfig';
import { applyWaydriftMapTheme } from '@/lib/mapTheme';

const icons: Record<string, string> = {
  coffee: 'coffee',
  food: 'food-local',
  park: 'park-outdoor',
  bookshop: 'museum-indoor',
  museum: 'museum-indoor',
  viewpoint: 'viewpoint',
  thrift: 'thrift',
};

export default function ExplorerMap({
  area,
  places,
  selected,
  hovered,
  onHover,
  pinned,
  pick,
}: {
  area: AreaCandidate;
  places: RawPlace[];
  selected?: RawPlace;
  hovered?: RawPlace;
  onHover?: (p?: RawPlace) => void;
  pinned: RawPlace[];
  pick: (p: RawPlace) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<GLMap>();
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [reload, setReload] = useState(0);
  const markers = useRef<Marker[]>([]);
  const select = useRef(pick);
  const hover = useRef(onHover);

  useEffect(() => {
    select.current = pick;
  }, [pick]);

  useEffect(() => {
    hover.current = onHover;
  }, [onHover]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [expanded]);

  useEffect(() => {
    if (!map) return;
    // Keep normal page scrolling over the inline map, then allow direct gestures in fullscreen.
    if (expanded) map.cooperativeGestures.disable();
    else map.cooperativeGestures.enable();
    const raf = requestAnimationFrame(() => map.resize());
    const timer = setTimeout(() => map.resize(), 180);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [map, expanded]);

  useEffect(() => {
    let closed = false;
    let m: GLMap | undefined;
    let resize: ResizeObserver | undefined;
    setFailed(false);

    import('maplibre-gl')
      .then((lib) => {
        if (closed || !container.current) return;
        m = new lib.Map({
          container: container.current,
          style: config.primaryStyleUrl,
          center: [area.lng, area.lat],
          zoom: 14,
          attributionControl: { compact: true },
          scrollZoom: true,
        });
        let loaded = false;
        let errors = 0;
        m.on('style.load', () => {
          if (m) applyWaydriftMapTheme(m, { enable3D: false });
        });
        m.on('load', () => {
          loaded = true;
          setFailed(false);
        });
        m.on('error', (e) => {
          if (!loaded && (!('tile' in e) || ++errors >= 4)) setFailed(true);
        });
        m.addControl(new lib.NavigationControl({ showCompass: false }), 'top-right');
        resize = new ResizeObserver(() => m?.resize());
        resize.observe(container.current);
        setMap(m);
      })
      .catch(() => {
        if (!closed) setFailed(true);
      });

    return () => {
      closed = true;
      resize?.disconnect();
      m?.remove();
      setMap(undefined);
    };
  }, [area, reload]);

  useEffect(() => {
    if (!map) return;
    let closed = false;
    import('maplibre-gl').then((lib) => {
      if (closed) return;
      const bounds = new lib.LngLatBounds();
      const group: Marker[] = [];
      for (const place of places) {
        const btn = document.createElement('button');
        btn.className = 'poi';
        btn.title = place.name;
        btn.dataset.place = place.id;
        btn.setAttribute('aria-label', place.name);
        const image = document.createElement('i');
        image.style.maskImage =
          'url(/assets/icons/' + (icons[place.category] || 'pin-stop') + '.svg)';
        image.className = 'mask';
        btn.appendChild(image);
        btn.onpointerenter = () => hover.current?.(place);
        btn.onpointerleave = () => hover.current?.(undefined);
        btn.onfocus = () => hover.current?.(place);
        btn.onblur = () => hover.current?.(undefined);
        btn.onclick = () => {
          setExpanded(false);
          select.current(place);
        };
        bounds.extend([place.lng, place.lat]);
        group.push(new lib.Marker({ element: btn }).setLngLat([place.lng, place.lat]).addTo(map));
      }
      markers.current = group;
      if (group.length && map.getContainer().clientHeight > 160) {
        map.fitBounds(bounds, {
          padding: { top: 36, left: 42, right: 64, bottom: 40 },
          maxZoom: 15.4,
          duration: 0,
        });
      }
    });
    return () => {
      closed = true;
      markers.current.forEach((m) => m.remove());
      markers.current = [];
    };
  }, [map, places]);

  useEffect(() => {
    if (!map) return;
    function arrange() {
      if (!map) return;
      const taken: { x: number; y: number }[] = [];
      const rank = (m: Marker) =>
        m.getElement().dataset.place === hovered?.id
          ? 3
          : m.getElement().dataset.place === selected?.id
            ? 2
            : pinned.some((p) => p.id === m.getElement().dataset.place)
              ? 1
              : 0;
      for (const marker of [...markers.current].sort((a, b) => rank(b) - rank(a))) {
        const p = map.project(marker.getLngLat());
        const minGap = expanded ? 34 : 42;
        const covered = taken.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < minGap);
        const hidden = !rank(marker) && (covered || (!expanded && p.y < 72 && p.x < 175));
        marker.getElement().hidden = hidden;
        if (!hidden) taken.push(p);
      }
    }
    map.on('moveend', arrange);
    const frame = requestAnimationFrame(() => {
      arrange();
      for (const marker of markers.current) {
        const el = marker.getElement();
        el.classList.toggle('picked', el.dataset.place === selected?.id);
        el.classList.toggle('hovered', el.dataset.place === hovered?.id);
        el.classList.toggle('pinned', pinned.some((p) => p.id === el.dataset.place));
      }
      if (selected && !map.getBounds().contains([selected.lng, selected.lat])) {
        map.panTo([selected.lng, selected.lat], { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 320 });
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      map.off('moveend', arrange);
    };
  }, [map, places, pinned, selected, hovered, expanded]);

  return (
    <>
      {expanded && (
        <div
          className="mapBackdrop"
          aria-hidden="true"
          onClick={() => setExpanded(false)}
        />
      )}
      <div className={'exploreMap' + (expanded ? ' expanded' : '')}>
        <div ref={container} className="tiles" />
        {expanded && (
          <div className="mapExpandedBar">
            <span>
              <b>{area.name}</b> · {places.length} pins
            </span>
          </div>
        )}
        {(!failed || expanded) && (
          <button
            type="button"
            className="mapExpandBtn"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-label={expanded ? 'Exit fullscreen map' : 'Expand map fullscreen'}
            title={expanded ? 'Close fullscreen (Esc)' : 'Fullscreen map & scroll zoom'}
          >
            {expanded ? (
              <>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
                Close
              </>
            ) : (
              <>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                </svg>
                Expand
              </>
            )}
          </button>
        )}
        {failed && (
          <div className="mapFailure">
            Map unavailable <button onClick={() => setReload((n) => n + 1)}>Retry</button>
          </div>
        )}
      </div>
    </>
  );
}
