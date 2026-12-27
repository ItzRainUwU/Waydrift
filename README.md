<div align="center">

<img src="public/assets/brand/waydrift-logo.svg" alt="Waydrift Logo" width="88" />

# Waydrift

**Plan a day around real places, local weather, and the time you have.**

Pick a neighborhood, pin the places you care about, and tell Waydrift how long you have. It builds a timed walking, cycling, or driving route that you can rearrange, save, and share with friends.

Built for AI Agent Hackathon 2026.

<p>
  <a href="https://waydrift.vercel.app/"><img src="https://img.shields.io/badge/Live_Demo-waydrift.vercel.app-E47451?style=for-the-badge&labelColor=352F3C" alt="Live Demo" /></a>
  <img src="https://img.shields.io/badge/Next.js-15-F6B273?style=for-the-badge&labelColor=352F3C" alt="Next.js 15" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-B07265?style=for-the-badge&labelColor=352F3C" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Live_Data-OpenStreetMap-3B6771?style=for-the-badge&labelColor=352F3C" alt="OpenStreetMap" />
  <img src="https://img.shields.io/badge/Companion-Rigged_3D_Three.js-5EA8A7?style=for-the-badge&labelColor=352F3C" alt="Rigged 3D Three.js Companion" />
</p>

<p>
  <a href="#plan-a-day">Plan a day</a> ·
  <a href="#save-and-share">Save and share</a> ·
  <a href="#preview">Preview</a> ·
  <a href="#how-the-agent-works">How the Agent Works</a> ·
  <a href="#re-drift-when-plans-change">Re-Drift</a> ·
  <a href="#the-3d-sunset-spirit">3D Spirit</a> ·
  <a href="#free-global-apis--llm-failover">APIs &amp; Failover</a> ·
  <a href="#run-locally">Run Locally</a>
</p>

<br />

<img src="docs/screenshots/explore-hero.png" alt="Waydrift Explore View — Indiranagar, Bengaluru with Live 3D Sunset Spirit and Warm Parchment Map" width="96%" />

<sub><b>Explore</b> lets you build a route visually. Prefer to type? Try <b>Ask Waydrift</b> with “Six hours in Indiranagar, ₹1,000, coffee, art and sunset.”</sub>

</div>

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## Plan a day

1. **Choose an area.** Search for a neighborhood or city, or select **Use my current location**. With your permission, Waydrift rounds coordinates to two decimal places before asking OpenStreetMap’s Nominatim for a nearby area. You can always search manually. The banner lighting shifts automatically between **morning, afternoon, evening, and night** based on the destination’s local clock, backed by a quiet looping park scene you can pause anytime.
2. **Set your time and budget.** Choose a local date, start time, and a 2–12 hour window ending before midnight. Set a spending limit or leave it flexible. For a group, enter the total and the number of travelers to see the per-person split right away (a ₹1,000 budget for three becomes ₹333.33 each, rounded down). Transport is separate.
3. **Pick interests & browse nearby.** Tap the illustrated cards, try **Surprise me**, or open **More interests** for markets and collections such as *Slow Sunday*, *Golden hour*, *Local flavors*, and *Rainy day*. Hovering a nearby place card highlights its pin on the map (and vice versa). Inline map gestures stay out of normal page scrolling, while **Expand** opens fullscreen zoom. Pin up to four must-visits before planning.
4. **Select Plan my day.** The primary button sits within reach on desktop and docks cleanly to the bottom on phones (tested across 320px–1440px layouts with no horizontal overflow). Review the numbered timeline, travel times, estimated spend, and hourly forecast side by side on desktop or toggle between **Itinerary** and **Map** on mobile.

Waydrift remembers your last area, start time, duration, interests, travel mode, budget, group size, companion color, and banner playback choice in this browser. Check the date before planning a new trip. A compact footer keeps the page uncluttered with quick links to **How Waydrift plans your day** and **Customize companion**.

## Save and share

| Action | What you get |
| --- | --- |
| **Save** or **Update save** | A snapshot in **Saved plans** on this device. The browser keeps up to 25 plans. |
| **Share → Copy itinerary link** | A read-only copy of the route that opens without an account. Create a fresh link after editing. |
| **Copy trip summary** | A short text version for a group chat. |
| **Open route in Google Maps** | Directions for the whole route. Each stop also has its own directions link. |
| **Download calendar (.ics)** | A calendar file with scheduled visits in destination-local time. |

> [!NOTE]
> Anyone with the link can read the destination, date, travel mode, stops, coordinates, times, group size, and estimated costs. The snapshot is encoded in the URL fragment and excludes your original prompt. Use the [live site](https://waydrift.vercel.app/) to create links for other devices. A localhost link points back to the device opening it.

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## Preview

The screenshots show example routes. Place coverage, photos, opening hours, and forecast availability vary by destination.

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/itinerary-map.png" alt="Waydrift Itinerary and Warm Parchment 3D Route Map" width="100%" /><br />
      <sub><b>Itinerary &amp; 3D Golden-Hour Map</b> — Numbered timeline synced to a warm parchment MapLibre 3D map with progressive route draw-in, bidirectional stop-card ↔ pin hover highlighting, hourly forecast ribbon, <code>2D / 3D</code> tilt, and a <b>Compare original order</b> toggle showing distance saved.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/makati-rain.png" alt="Live Rain Detection in Makati, Philippines" width="100%" /><br />
      <sub><b>Worldwide &amp; Weather-Aware</b> — Switch to Makati, Tokyo, Lisbon, London, or anywhere else. When Open-Meteo spots rain (<code>47% rain at Noon</code>), the Spirit flags it upfront and steers outdoor stops indoors.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/explore-features.png" alt="Nearby Real Venue Photography and Live Stack Overview" width="100%" /><br />
      <sub><b>Real Credited Venue Photos</b> — Pulls real Wikimedia Commons &amp; Wikidata photography (with creator and license links in details), allows two-line venue names, and falls back cleanly to labeled editorial artwork when a small local shop has no verified photo.</sub>
    </td>
    <td width="50%" align="center">
      <img src="public/assets/images/og-cover.jpg" alt="Waydrift Golden-Hour Editorial Illustration" width="100%" /><br />
      <sub><b>Time-of-day banner &amp; animated park</b> — Morning, afternoon, evening, and night lighting follows the destination’s local clock over a <a href="public/assets/images/park-breeze.mp4">silent park loop</a>. Pause it from the banner; Waydrift remembers your choice and pauses automatically offscreen or on Save-Data.</sub>
    </td>
  </tr>
</table>

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## How the Agent Works

**Plan my day** streams progress from `POST /api/plan` over Server-Sent Events. Open **How I planned this** to see the tools used, their sources, and timing.

```mermaid
flowchart LR
    A["User Request<br/>Explore or One-Line Ask"] --> B["1. parse_intent<br/>Gemini Router / Local NLP"]
    B --> C["2. geocode_area<br/>Photon -> Nominatim<br/>(Area-first ranking + Clarify)"]
    C --> D["3. check_hourly_weather<br/>Open-Meteo<br/>(Rain %, UV, Sunset, TZ)"]
    D --> E["4. find_real_places<br/>Overpass 3-Mirror Race<br/>+ Photon POI Fallback"]
    E --> F["5. filter_and_rank<br/>Hours, Budget, Diversity,<br/>Locks & Sunset Anchor"]
    F --> G["6. calculate_real_routes<br/>OSRM Foot/Bike/Car Matrix<br/>+ Exact TSP / 2-opt"]
    G --> H["7. enrich_stops<br/>Wikipedia + Wikidata P18<br/>+ Commons 120m Geo"]
    H --> I["8. compose_itinerary<br/>Grounded Notes +<br/>3D Spirit Commentary"]
```

### What Happens Under the Hood

1. Waydrift asks you to choose among matches when a place name is ambiguous.
2. It ranks venues using available opening hours, pinned stops, interests, and cost estimates in the destination currency.
3. It checks hourly rain risk and local sunset when forecasts are available. If sunset falls outside your visit, the itinerary flags the mismatch.
4. It compares route orders using travel times for your chosen mode. **Compare original order** overlays the earlier sequence. Dashed estimated legs indicate unavailable routing data. Check directions before leaving.

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## Re-Drift When Plans Change

- **Keep a favorite.** Open a stop and select **Keep stop** to protect it during revisions. Unlock it to allow replacement.
- **Rearrange the day.** Open **Reorder** and drag a handle or use the keyboard-accessible up and down buttons (rows glide smoothly into their new positions). Select **Preview route** to recalculate travel times, arrival windows, and opening-hour warnings before applying.
- **Adjust to a change.** Open **Re-drift** and type “I’m running 45 minutes late” or “It started raining.” You can also refresh the forecast, move a stop indoors, trim spending, or replace a specific venue.
- **Review the difference.** Compare the proposed stops, timing, and spend before selecting **Apply changes**. Use **Undo** to restore the previous itinerary.

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## The 3D Sunset Spirit

The Sunset Spirit is a procedural Three.js companion modeled on the Waydrift map pin. It follows the pointer, blinks, and reacts to your choices across six poses.

- **Tap the Spirit** to replay its chirps and animated dialogue. Tap again to skip. Keyboard users can focus the same button and press Enter or Space.
- **Customize companion** offers apricot, rose, mint, and lavender. The browser remembers your choice.
- **Tactile Web Audio cues &amp; mute toggle.** Subtle locally synthesized kalimba sounds respond to picking interests, switching travel modes, reordering stops, tapping **Surprise me**, pinning places, and rain alerts. Mouth movements follow the companion’s Web Audio chirps without any external speech service. **Mute UI chimes** in the header silences all companion and interface sounds while keeping text readable.
- **Motion controls** keep blinking and pointer tracking available with reduced motion while dialing back floating, route draw-in, and list transition effects. The park video has its own play and pause button.

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## Free Global APIs & LLM Failover

The default map, place, weather, photo, and routing integrations use public endpoints without API keys. They need network access and may rate-limit requests.

| Layer | Provider(s) | What It Handles |
| :--- | :--- | :--- |
| **Geocoding** | Photon (Komoot) → Nominatim (OSM) | Worldwide city/neighborhood lookup, bounding boxes, country codes, ambiguity detection |
| **Weather & Light** | Open-Meteo | Hourly temperature, rain %, mm, UV, wind, sunrise, exact local sunset, and IANA timezone |
| **Places** | Overpass API (3-mirror parallel race) → Photon POI fallback | Real cafes, museums, parks, bookshops, markets, viewpoints, `opening_hours`, `fee`, `wikipedia`/`wikidata` |
| **Street Routing** | OSRM (`routing.openstreetmap.de`) + mode-accurate fallback | Dedicated foot, bike, and car matrices & street GeoJSON geometry |
| **Interactive Map** | MapLibre GL JS + OpenFreeMap Positron | Runtime-restyled warm golden-hour parchment map, 3D building extrusions, fullscreen + scroll-zoom |
| **Venue Photos** | Wikipedia + Wikidata `P18` + Wikimedia Commons 120 m Geo & Search | Real credited venue photos with creator, license, and Commons source links |
| **Exports** | Google Maps URLs + RFC 5545 `.ics` | Full multi-stop directions, per-leg walking links, and destination-timezone calendar import |

### Multi-Key & Multi-Model LLM Router (`src/lib/llm/router.ts`)

The planner works without model credentials using local parsing and planning rules. To enable model-assisted interpretation and itinerary notes, set `GEMINI_API_KEYS` on the server. Comma-separated keys support rotation. Override the model lists with `GEMINI_FAST_MODELS` and `GEMINI_QUALITY_MODELS`, or add `GROQ_API_KEYS` and `OPENROUTER_API_KEYS` for optional providers.

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## Run Locally

### Requirements

- **Node.js** `20+` (tested on `v24.11.1`) and **npm**

### Quick Start

```bash
git clone https://github.com/ItzRainUwU/Waydrift.git
cd Waydrift
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000/), or run `npm run dev -- -H 127.0.0.1 -p 3100` and open [127.0.0.1:3100](http://127.0.0.1:3100/).

For optional model configuration, copy `.env.example` to `.env.local` and fill in the relevant server-side values. Keep credentials out of version control.

### Scripts & Verification

```bash
npm run typecheck   # Strict TypeScript check
npm test            # Planning, routes, budgets, sharing, weather, locks, revisions and calendar
node scripts/companion.test.mjs  # Cursor tracking and blinking across all six poses
npm run test:apis   # Live multi-country API test (Makati, Tokyo, Lisbon, ambiguity, Re-Drift)
npm run build       # Production Next.js build
npm run start       # Run production server
```

### Deploying to Vercel

1. Connect the GitHub repository in Vercel, select the Next.js preset, and check that the production branch is `main`.
2. Configure any optional provider keys in the project’s environment variables. The default setup needs no LLM key.
3. Push to `main` and check **Deployments** for the matching commit. Once it is ready, open the [live demo](https://waydrift.vercel.app/) and [health endpoint](https://waydrift.vercel.app/api/health).
4. Generate a plan, change the order of two stops, and open a copied itinerary link in another browser to verify the release.

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## Project Structure

```text
Waydrift/
├── assets/
│   ├── brand/                   # 1:1 sunset-pin logo, lockup & horizontal wordmark
│   ├── companion/               # Procedural 3D Sunset Spirit (model.mjs, rig.mjs, voice.mjs)
│   ├── icons/                   # 19 minimalist 1.5px duotone SVG icons
│   └── images/                  # Editorial cover, backdrop & 7 category fallback illustrations
├── docs/
│   ├── art/divider.svg          # Custom sunset README section divider
│   └── screenshots/             # Live app screenshots (Explore, 3D Map, Rain mode, Real photos)
├── public/assets/               # Served static assets mirrored for Next.js
├── scripts/
│   ├── companion.test.mjs       # Facial animation and gaze regression tests
│   ├── test-planning.ts         # Deterministic integration test suite (`npm test`)
│   └── test-global-apis.ts      # Live multi-country provider check (`npm run test:apis`)
└── src/
    ├── types/waydrift.ts        # Shared TypeScript contract (DayPlan, PlannedStop, RedriftProposal)
    ├── hooks/
    │   ├── useWaydrift.ts       # SSE planner stream, Re-Drift state, locks, undo & local saves
    │   └── useNarration.ts      # Bouncy typewriter dialogue + 3D Spirit mouth sync
    ├── lib/
    │   ├── agent/               # intentParser.ts, planner.ts, redrift.ts, generation.ts
    │   ├── apis/                # geocode.ts, weather.ts, places.ts, routing.ts, photos.ts, enrichment.ts
    │   ├── audio/sfx.ts         # Web Audio kalimba chirps, tactile taps, surprise & rain shimmer cues
    │   ├── geo/                 # currency.ts, openingHours.ts, routingMath.ts, externalLinks.ts
    │   ├── llm/router.ts        # Multi-key / multi-model Gemini (+ Groq/OpenRouter) failover router
    │   ├── mapConfig.ts         # OpenFreeMap styles, Waydrift colors & global starter prompts
    │   ├── mapTheme.ts          # Runtime warm golden-hour parchment & 3D building map restyler
    │   ├── trip.ts              # Budget splitting and read-only itinerary links
    │   └── storage/             # Browser-local preferences and saved plans
    ├── components/
    │   ├── Explore.tsx          # Editorial Explore builder, time-of-day banner, pins, hover sync & compact footer
    │   ├── ParkScene.tsx        # Looping park video, play/pause persistence & time-of-day overlays
    │   ├── Budget.tsx           # Spending limit, traveler count & live per-person split
    │   ├── ReorderStops.tsx     # Drag handles, keyboard move buttons & FLIP row transitions
    │   ├── SharedTrip.tsx       # Read-only URL fragment itinerary links & shared view
    │   ├── ExplorerMap.tsx      # Warm parchment nearby map with fullscreen, cooperative scroll & pin hover sync
    │   ├── DayView.tsx          # Timeline, hover sync, natural-language Re-Drift, Agent Trace & exports
    │   ├── RouteMap.tsx         # Progressive 3D route draw-in, pin hover sync, walk-in stubs & original-order overlay
    │   ├── Spirit.tsx           # Three.js Sunset Spirit with whole-body cursor tracking
    │   ├── VenueImage.tsx       # Credited Wikimedia photo loader + labeled artwork fallback
    │   └── Controls.tsx         # Agent Trace inspector, hourly forecast ribbon & modal sheets
    └── app/
        ├── page.tsx             # Explore / Ask Waydrift / Itinerary shell & Saved Plans
        ├── globals.css          # Warm ivory/plum/coral design tokens & motion system
        ├── explore.css          # Scrollable editorial Explore workspace styles
        └── api/                 # plan (SSE), redrift, geocode, places, places/alternatives, export/ics, voice, health
```

<br />

<div align="center">
  <sub>Built for <b>AI Agent Hackathon 2026</b> (Cosmicraft Labs) · Map data © OpenStreetMap contributors · Tiles by OpenFreeMap · Weather by Open-Meteo · Routing by OSRM · Venue photos via Wikimedia Commons.</sub>
</div>
