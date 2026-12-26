/** Shared basemaps and route colors for both views. */
export const WAYDRIFT_MAP_CONFIG = {
  /** Clean minimalist OpenFreeMap Positron style (restyled to Waydrift warm golden-hour parchment + 3D buildings, no API key) */
  primaryStyleUrl: 'https://tiles.openfreemap.org/styles/positron',
  fallbackStyleUrl: 'https://tiles.openfreemap.org/styles/bright',
  attribution: '© OpenStreetMap contributors · OpenFreeMap · Open-Meteo · OSRM',
  colors: {
    routeLine: '#CD5436',
    routeCasing: '#FFFEFA',
    routeProposed: '#E47451',
    pinDefault: '#51485A',
    pinActive: '#A84023',
    pinSunset: '#E47451',
    rainAccent: '#3B6771',
  },
  /** Global starter prompt examples across India and worldwide */
  globalExamples: [
    {
      label: 'Indiranagar, Bengaluru',
      prompt: '6 hours in Indiranagar, Bengaluru, ₹1000, coffee + bookshop + sunset',
    },
    {
      label: 'Bandra, Mumbai',
      prompt: '5 hours in Bandra, Mumbai, ₹1200, coffee + art gallery + sunset',
    },
    {
      label: 'Hauz Khas, New Delhi',
      prompt: '5 hours in Hauz Khas, New Delhi, ₹900, cafe + park + sunset',
    },
    {
      label: 'Shibuya, Japan',
      prompt: '5 hours in Shibuya, Tokyo, ¥4000, specialty coffee + bookshop + sunset viewpoint',
    },
    {
      label: 'Chiado, Portugal',
      prompt: '5 hours in Chiado, Lisbon, €35, pastries + art gallery + sunset lookout',
    },
    {
      label: 'Makati, Philippines',
      prompt: '6 hours in Makati, ₱600, coffee + thrift + sunset',
    },
  ],
} as const;
