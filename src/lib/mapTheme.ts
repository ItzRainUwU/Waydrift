import type { Map as MapInstance } from 'maplibre-gl';

function safeSetPaint(map: MapInstance, layerId: string, prop: string, value: unknown) {
  try {
    if (map.getLayer(layerId)) {
      map.setPaintProperty(layerId, prop, value);
    }
  } catch {
    // Ignore if fallback style doesn't carry this layer/property
  }
}

/**
 * Restyles OpenFreeMap Positron vector layers at runtime into Waydrift's bespoke
 * warm golden-hour editorial parchment palette (zero API key, worldwide).
 * Optionally adds subtle warm 3D building extrusions on the itinerary map.
 */
export function applyWaydriftMapTheme(
  map: MapInstance,
  options: { enable3D?: boolean } = {}
) {
  // Warm parchment & natural muted land/water palette
  safeSetPaint(map, 'background', 'background-color', '#F5EFE4');
  safeSetPaint(map, 'landuse_residential', 'fill-color', '#EFE7D8');
  safeSetPaint(map, 'park', 'fill-color', '#DDE6D3');
  safeSetPaint(map, 'landcover_wood', 'fill-color', '#D5E0CA');
  safeSetPaint(map, 'water', 'fill-color', '#C9DADC');
  safeSetPaint(map, 'waterway', 'line-color', '#C4D6D9');
  safeSetPaint(map, 'building', 'fill-color', '#E8DED0');
  safeSetPaint(map, 'building', 'fill-opacity', 0.65);

  // Crisp ivory streets with soft sandstone casings
  for (const id of [
    'highway_minor',
    'highway_major_inner',
    'highway_motorway_inner',
    'highway_motorway_bridge_inner',
    'tunnel_motorway_inner',
  ]) {
    safeSetPaint(map, id, 'line-color', '#FFFDF8');
  }
  for (const id of [
    'highway_major_casing',
    'highway_motorway_casing',
    'highway_motorway_bridge_casing',
    'tunnel_motorway_casing',
  ]) {
    safeSetPaint(map, id, 'line-color', '#DED0BE');
  }
  safeSetPaint(map, 'highway_major_subtle', 'line-color', '#EFE5D6');
  safeSetPaint(map, 'highway_motorway_subtle', 'line-color', '#E9DCC9');
  safeSetPaint(map, 'highway_path', 'line-color', '#DFD0BC');

  // Calm plum-taupe labels with warm ivory halo
  for (const id of [
    'highway-name-path',
    'highway-name-minor',
    'highway-name-major',
    'label_other',
    'label_village',
    'label_town',
    'label_city',
    'label_city_capital',
  ]) {
    safeSetPaint(map, id, 'text-color', '#66585D');
    safeSetPaint(map, id, 'text-halo-color', '#FCF9F2');
    safeSetPaint(map, id, 'text-halo-width', 1.4);
  }

  // Subtle golden-hour 3D building extrusions on RouteMap
  if (options.enable3D && !map.getLayer('waydrift-3d-buildings')) {
    try {
      const style = map.getStyle();
      const buildingLayer = style?.layers?.find(
        (l) => l.id === 'building' && 'source' in l && l.source
      ) as { source?: string; 'source-layer'?: string } | undefined;

      if (buildingLayer?.source && buildingLayer['source-layer']) {
        const firstSymbol = style.layers.find((l) => l.type === 'symbol')?.id;
        map.addLayer(
          {
            id: 'waydrift-3d-buildings',
            source: buildingLayer.source,
            'source-layer': buildingLayer['source-layer'],
            type: 'fill-extrusion',
            minzoom: 14,
            paint: {
              'fill-extrusion-color': [
                'interpolate',
                ['linear'],
                ['coalesce', ['get', 'render_height'], 8],
                0,
                '#EDE3D5',
                25,
                '#E5D5C3',
                60,
                '#DEC7B2',
              ],
              'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
              'fill-extrusion-opacity': 0.58,
            },
          },
          firstSymbol
        );
      }
    } catch {
      // Skip 3D extrusions cleanly if source lacks building height data
    }
  }
}
