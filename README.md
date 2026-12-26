<div align="center">

<img src="public/assets/brand/waydrift-logo.svg" alt="Waydrift Logo" width="88" />

# Waydrift

**A live weather- and route-aware day-plan agent built for AI Agent Hackathon 2026.**  
Give it a neighborhood, a few free hours, a rough budget, and a mood — anywhere in the world — and it builds a real, non-backtracking day plan backed by live places, hourly rain &amp; sunset data, and actual street routing.

<p>
  <a href="https://waydrift.vercel.app/"><img src="https://img.shields.io/badge/Live_Demo-waydrift.vercel.app-E47451?style=for-the-badge&labelColor=352F3C" alt="Live Demo" /></a>
  <img src="https://img.shields.io/badge/Next.js-15-F6B273?style=for-the-badge&labelColor=352F3C" alt="Next.js 15" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-B07265?style=for-the-badge&labelColor=352F3C" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Live_Data-100%25_Free_Global_APIs-3B6771?style=for-the-badge&labelColor=352F3C" alt="100% Free Global APIs" />
  <img src="https://img.shields.io/badge/Companion-Rigged_3D_Three.js-5EA8A7?style=for-the-badge&labelColor=352F3C" alt="Rigged 3D Three.js Companion" />
</p>

<p>
  <a href="#why-we-built-this">Why Waydrift</a> ·
  <a href="#preview">Preview</a> ·
  <a href="#how-the-agent-works">How the Agent Works</a> ·
  <a href="#re-drift-when-plans-change">Re-Drift</a> ·
  <a href="#the-3d-sunset-spirit">3D Spirit</a> ·
  <a href="#free-global-apis--llm-failover">APIs &amp; Failover</a> ·
  <a href="#run-locally">Run Locally</a>
</p>

<br />

<img src="docs/screenshots/explore-hero.png" alt="Waydrift Explore View — Indiranagar, Bengaluru with Live 3D Sunset Spirit and Warm Parchment Map" width="96%" />

<sub><b>Explore View</b> — Pick any city or neighborhood worldwide, check live hourly weather &amp; sunset time, pin up to four must-visit spots on the interactive parchment map, or click <b>Ask Waydrift</b> to describe your day in one sentence.</sub>

</div>

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## Why We Built This

Ask a normal chatbot for *"6 hours in Indiranagar, ₹1,000, coffee + art + sunset"* and you get a nice-sounding list that quietly falls apart the moment you step outside:

- It **guesses travel times** and sends you zig-zagging back and forth across town.
- It **ignores live weather** — putting an open park right in the middle of a 3 pm downpour.
- It **doesn't check real sunset times** or opening hours, and it sometimes recommends places that don't exist or blow past your budget.
- Worst of all, if your afternoon actually changes (*"I'm 40 minutes late"* or *"it just started raining"*), you have to start over from scratch and lose the stops you actually wanted to keep.

Waydrift treats a day out like a **real multi-step agent problem** instead of a static text reply. It locks onto real coordinates, pulls actual venues from OpenStreetMap, checks hour-by-hour rain, UV, and golden hour from Open-Meteo, computes true walking/cycling/driving routes with OSRM, reorders stops to cut backtracking, and lets you revise the day live without losing your pinned stops.

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## Preview

Waydrift works in **any country** — automatic local currency (`₹`, `₱`, `¥`, `€`, `£`, `$`, `₩`, etc.), destination-local timezone, and real street routing.

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/itinerary-map.png" alt="Waydrift Itinerary and Warm Parchment 3D Route Map" width="100%" /><br />
      <sub><b>Itinerary &amp; 3D Golden-Hour Map</b> — Numbered timeline synced to a warm parchment MapLibre 3D map, glowing coral street route, hourly forecast ribbon, <code>2D / 3D</code> tilt, and a <b>Compare naive order</b> toggle showing distance saved.</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/makati-rain.png" alt="Live Rain Detection in Makati, Philippines" width="100%" /><br />
      <sub><b>Worldwide &amp; Weather-Aware</b> — Switch to Makati, Tokyo, Lisbon, London, or anywhere else. When Open-Meteo spots rain (<code>47% rain at Noon</code>), the Spirit flags it upfront and steers outdoor stops indoors.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/explore-features.png" alt="Nearby Real Venue Photography and Live Stack Overview" width="100%" /><br />
      <sub><b>Real Credited Venue Photos</b> — Pulls real Wikimedia Commons &amp; Wikidata photography (with creator and license links in details) and falls back cleanly to labeled editorial artwork when a small local shop has no verified photo.</sub>
    </td>
    <td width="50%" align="center">
      <img src="public/assets/images/og-cover.jpg" alt="Waydrift Golden-Hour Editorial Illustration" width="100%" /><br />
      <sub><b>Editorial Visual System</b> — Custom sunset-to-plum brand identity, 19 duotone vector icons, bespoke runtime-restyled map tiles, and zero noisy hospital/clinic map clutter.</sub>
    </td>
  </tr>
</table>

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## How the Agent Works

When you hit **Plan my day**, Waydrift runs a real, streamed tool pipeline (`POST /api/plan` over Server-Sent Events) with zero fake progress bars. Every completed tool call, duration, and source is inspectable inside **How I planned this**.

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

1. **Disambiguation instead of guessing:** Search for an ambiguous town like *"Springfield"* and the agent pauses to show matching regions/countries rather than picking the wrong hemisphere. Area-first ranking ensures cities and neighborhoods always beat random buildings or hospitals.
2. **Real opening hours & budget accounting:** Locked stops and sunset stops are charged against your budget first, estimates scale to the destination country's currency and cost level, and stops explicitly closed during your window are filtered out.
3. **Weather-aware scheduling & Golden Hour pinning:** Rain hours (`>= 45%` probability, `>= 0.8 mm`, or rain weather codes) shift outdoor stops into dry slots or indoor refuges. When you ask for sunset, the last stop targets the actual local sunset window from Open-Meteo. If Open-Meteo is unreachable, the UI explicitly shows *"Forecast unavailable"* — it never invents clear skies.
4. **Provable route optimization:** Waydrift fetches an OSRM pairwise distance matrix for your exact travel mode (dedicated `routed-foot`, `routed-bike`, `routed-car` — never substituting car times for walking), solves the shortest flow with Exact TSP / 2-opt, fetches full street GeoJSON polylines per leg, and lets you toggle **Compare naive order** directly on the map to see the exact km and minutes saved.

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## Re-Drift: When Plans Change

The part we care about most is what happens **after** the first itinerary exists.

- **Protect favorites:** Pin up to 4 stops before planning, or tap **Keep stop** on any stop in your itinerary to lock it.
- **Ask the agent in plain English (or use 1-tap triggers):** Open **Re-drift** and type what changed — *"I'm running 45 mins late"*, *"It started raining"*, *"Keep this under ₹500"*, *"Swap stop 2"* — or tap one of the quick presets (**Check latest forecast**, **Move an outdoor stop inside**, **Shift start**, **Trim cost**).
- **Preview before committing:** Waydrift builds a separate candidate revision with real recalculated OSRM legs and shows you the exact diff — old vs. new stop, protected locked stops, walking-time delta, spend delta, finish-time shift, and sunset impact — before you touch your current plan.
- **Instant Undo & Exports:** Hit **Apply changes** (with 1-click **Undo** right on the action bar), save snapshots locally in your browser (**Saved plans**), **Copy trip summary** for WhatsApp/Discord, open the full multi-stop route in **Google Maps**, or download a timezone-accurate **`.ics` calendar file**.

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## The 3D Sunset Spirit

Instead of a static avatar, Waydrift has a lightweight procedural **Three.js** companion (`assets/companion/model.mjs` + `rig.mjs`) modeled directly on our sunset map-pin logo:

- **Full-body cursor tracking:** Moves its eyes, tilts its head, leans its teardrop body, and banks its golden halo ring smoothly toward your pointer relative to its own screen position.
- **Expressive moods & 8 mouth morph targets:** Switches between `Idle`, `Thinking`, `Speaking`, `Success`, `Rain`, and `Sunset` poses with blinking eyes, eyebrows, popping coral chime rays, and articulated mouth shapes (`Smile`, `Ah`, `Ee`, `Oh`, `Oo`, `Closed`, `Concern`, `Grin`).
- **Cozy Web Audio chirps & bouncy typewriter dialogue:** Zero-latency, zero-cost sine-droplet chirps tuned to a pentatonic scale per mood, synced live to the Spirit's mouth as its dialogue bubble bounces in — with a mute toggle in the top bar and full readability with sound off.

<br />

<img src="docs/art/divider.svg" alt="" width="100%" />

<br />

## Free Global APIs & LLM Failover

Every geographic, weather, place, photo, and routing service runs on **100% free, no-API-key worldwide endpoints**:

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

To make sure live judging never hits a rate limit, Waydrift routes structured JSON calls across multiple configured keys and models with automatic per-slot cooldowns:

- **Primary (Gemini):** Supports comma-separated `GEMINI_API_KEYS` rotated round-robin across `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` → `gemini-3.8-flash` → `gemini-3.6-flash` → `gemini-4-hydrogen` → `gemini-helium`. A `429` puts only that `(key, model)` slot on cooldown and immediately rotates to the next key; a `503` or timeout skips straight to the next model.
- **Optional Alternate Providers:** Drop in `GROQ_API_KEYS` or `OPENROUTER_API_KEYS` to extend the failover chain automatically.
- **Zero-Crash Deterministic Fallback:** Even with **zero LLM keys configured**, the app still runs every live geo, weather, OSM, OSRM, and Re-Drift tool end to end.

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
npm install
cp .env.example .env.local
npm run dev
```

Open **`http://localhost:3000`** (or run `npm run dev -- -H 127.0.0.1 -p 3100`).

> [!TIP]
> The app runs immediately even if `.env.local` has no API keys — all map, place, weather, photo, and routing tools are 100% free and keyless. Add `GEMINI_API_KEYS=key1,key2,...` in `.env.local` to enable Gemini intent parsing, grounded itinerary notes, and natural-language Re-Drift.

### Scripts & Verification

```bash
npm run typecheck   # Strict TypeScript check
npm test            # Isolated integration suite (planning, timing, weather, routing, locks, Re-Drift, .ics)
npm run test:apis   # Live multi-country API test (Makati, Tokyo, Lisbon, ambiguity, Re-Drift)
npm run build       # Production Next.js build
npm run start       # Run production server
```

### Deploying to Vercel

1. Push this repository to GitHub (`.env.local` is ignored by `.gitignore` — never commit real keys).
2. Import the repo in **Vercel** (framework preset: **Next.js**).
3. Add `GEMINI_API_KEYS` (and optional `GEMINI_FAST_MODELS` / `GEMINI_QUALITY_MODELS`) in **Vercel → Project Settings → Environment Variables**.
4. Deploy — all 7 API routes (`/api/plan`, `/api/redrift`, `/api/geocode`, `/api/places/alternatives`, `/api/export/ics`, `/api/voice`, `/api/health`) run as Node.js serverless routes out of the box.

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
    │   ├── audio/sfx.ts         # Web Audio cozy kalimba/sprite chirps & interaction chimes
    │   ├── geo/                 # currency.ts, openingHours.ts, routingMath.ts, externalLinks.ts
    │   ├── llm/router.ts        # Multi-key / multi-model Gemini (+ Groq/OpenRouter) failover router
    │   ├── mapConfig.ts         # OpenFreeMap styles, Waydrift colors & global starter prompts
    │   ├── mapTheme.ts          # Runtime warm golden-hour parchment & 3D building map restyler
    │   └── storage/             # Device-local Saved Plans snapshot storage
    ├── components/
    │   ├── Explore.tsx          # Editorial Explore builder, pins, weather & below-the-fold stack
    │   ├── ExplorerMap.tsx      # Warm parchment nearby map with fullscreen & scroll-zoom
    │   ├── DayView.tsx          # Timeline, natural-language Re-Drift, Agent Trace & exports
    │   ├── RouteMap.tsx         # Animated 3D route map, walk-in stubs & Compare Naive Order overlay
    │   ├── Spirit.tsx           # 60fps Three.js Sunset Spirit with whole-body cursor tracking
    │   ├── VenueImage.tsx       # Credited Wikimedia photo loader + labeled artwork fallback
    │   └── Controls.tsx         # Agent Trace inspector, hourly forecast ribbon & modal sheets
    └── app/
        ├── page.tsx             # Explore / Ask Waydrift / Itinerary shell & Saved Plans
        ├── globals.css          # Warm ivory/plum/coral design tokens & motion system
        ├── explore.css          # Scrollable editorial Explore workspace styles
        └── api/                 # plan (SSE), redrift, geocode, places/alternatives, export/ics, voice, health
```

<br />

<div align="center">
  <sub>Built for <b>AI Agent Hackathon 2026</b> (Cosmicraft Labs) · Map data © OpenStreetMap contributors · Tiles by OpenFreeMap · Weather by Open-Meteo · Routing by OSRM · Venue photos via Wikimedia Commons.</sub>
</div>
