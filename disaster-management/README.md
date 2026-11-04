# Disaster Management System: proof of concept

A 24-hour hackathon POC built around one demonstration:

> **Phone 3 (citizen) moves, and its position updates on Phone 1 (authority) and Phone 2 (rescue team) in real time. When Phone 3 presses SOS, the rescue workflow starts automatically and ends with the person marked rescued on every screen.**

Everything else in the repo exists to support that walkthrough.

```
 ┌───────────────────────┐      ┌──────────────────────────────┐
 │ React dashboard       │      │ React Native app (Expo)      │
 │ (laptop, Vercel)      │      │ one codebase, role at login: │
 │ Phone 1 alternative   │      │ Authority · Rescue · Citizen │
 └──────────┬────────────┘      └──────────────┬───────────────┘
            │ REST + Socket.IO (JWT)           │ REST + Socket.IO (JWT) + FCM
            └───────────────┬──────────────────┘
                 ┌──────────▼──────────┐   Open-Meteo · USGS · NASA EONET · NDMA SACHET
                 │ Express + Socket.IO │── Nominatim geocoding · OSRM routing (OpenStreetMap)
                 │ (Render free tier)  │── Exotel (3 designated numbers)
                 │ simulation engine   │── Firebase Admin (FCM)
                 └──────────┬──────────┘
                 MongoDB Atlas free tier (in-memory fallback)
```

## Free services used

Nothing in the stack needs a paid plan or a billing card except the voice calls.

| Need | Service | Key needed? | Notes |
|---|---|---|---|
| Maps (dashboard + phones) | **Leaflet** + **OpenStreetMap** data via CARTO basemap tiles | No | Leaflet is bundled into the app, so zones, people and routes draw even if tiles can't load |
| Geocoding ("Japan") | **Nominatim** (OpenStreetMap), Open-Meteo fallback | No | Fair use: max 1 request/s; results are cached |
| Routing to the target | **OSRM** public server, straight-line fallback | No | Demo-grade server; turn-by-turn is handed to any installed map app |
| Weather, flood, marine, elevation | **Open-Meteo** | No | |
| Earthquakes | **USGS** GeoJSON feed | No | |
| Satellite / geological events | **NASA EONET** | No | |
| Indian alerts | **NDMA SACHET** CAP feed | No | |
| Push notifications | **Firebase Cloud Messaging** (Spark plan) | Free Firebase project | |
| Voice alerts on devices | Platform text-to-speech | No | |
| Voice calls | **Exotel** | Exotel account | Exotel is paid per call with a free trial; no telephony provider is free. Without credentials, calls are logged instead |
| Database | **MongoDB Atlas** M0 free cluster | Free account | Or no database at all (in-memory) |
| Hosting | **Render** free web service, **Vercel** Hobby | Free accounts | |
| Mobile builds | **Expo Go** / **EAS** free tier | Free Expo account | |

## Project structure

```
disaster-management/
├── shared/                  ONE place for the real-time contract
│   ├── events.json          Socket.IO event names
│   ├── types.ts             payload shape for every event + domain types
│   ├── stateReducer.ts      reducer both clients use to apply events
│   ├── severity.json        magnitude bands, tracking intervals, quake progression
│   ├── markers.json         map colours (red/orange/green/blue/grey)
│   └── README.md            event reference + SOS sequence
├── backend/                 Node.js + Express + Socket.IO
│   ├── src/
│   │   ├── index.js         entry: config, store, seed, stale sweep
│   │   ├── app.js           HTTP + Socket.IO server factory (providers injectable)
│   │   ├── socket.js        socket auth + client->server handlers
│   │   ├── routes/api.js    REST API
│   │   ├── store/           memoryStore.js | mongoStore.js + models.js (Mongoose schemas)
│   │   ├── services/
│   │   │   ├── pipeline.js      shared Live/Simulation pipeline (zones, alerts, tracking)
│   │   │   ├── simulation.js    earthquake progression + simulated people
│   │   │   ├── liveMode.js      feed scan -> live event or simulated fallback; /ingest
│   │   │   ├── people.js        location ingestion, zone checks, warnings, marker colour
│   │   │   ├── rescue.js        SOS -> accept -> en route -> on site -> rescued; reports; verify
│   │   │   ├── severity.js      magnitude -> severity -> tracking interval
│   │   │   ├── markerStatus.js  colour rules
│   │   │   ├── zones.js geo.js alertTemplates.js (EN + Tamil) notifier.js calls.js auth.js
│   │   └── providers/       push (FCM|log) · calls (Exotel|log, Twilio optional) · geo (Nominatim + OSRM) · feeds/
│   └── test/                node:test suites (SOS flow, severity mapping, sockets, sim, feeds)
├── dashboard/               React + TypeScript + Tailwind + Leaflet/OpenStreetMap (Vite)
└── mobile/                  React Native + TypeScript (Expo SDK 58)
    ├── App.tsx              role router
    └── src/screens/         CitizenScreen · RescueScreen · AuthorityScreen · LoginScreen
```

## Data models

Defined as Mongoose schemas in `backend/src/store/models.js`, with defaults in `services/factories.js` so the in-memory store holds identical documents.

| Model | Key fields |
|---|---|
| **User** | name, phone, role (`authority`/`rescue`/`citizen`), passwordHash, pushTokens[], personId |
| **Person** | kind (`citizen`/`rescue_team`), origin (`app`/`family_report`/`community_report`/`simulated`), selfStatus, verified, `lastLocation {lat,lng,accuracyM,source,timestamp}`, `homeAddress` (reference only), markerStatus, locationStale, zoneState |
| **LocationPing** | personId, fix (history) |
| **RescueRequest** | personId, type (`sos`/`need_help`/`missing_person`), priority, status, location snapshot, suggestedTeamId, assignedTeamId, timeline[] |
| **Zone** | disasterId, type (`danger`/`safe`), GeoJSON Polygon, center, radiusKm, severity |
| **Disaster** | type, source (`live`/`simulated`/`simulated_fallback`), mode, epicenter, magnitude, severity, affectedRadiusKm, status, feedSummary[] |
| **Alert** | severity, title, body, voice `{en, ta}` |
| **Report** | kind (`family_missing`/`community_sighting`), personId, reporter, description, lastSeen |

## Run it locally (no API keys needed)

Requires Node 20+. The maps, geocoding, routing and data feeds need no keys at all. Without the optional accounts, everything still runs: in-memory store, and push and calls printed to the console.

**1. Backend**

```bash
cd disaster-management/backend && cp .env.example .env && npm install && npm start
```

Listens on `:4000` and seeds three demo accounts (password = `DEMO_PASSWORD`, default `demo1234`):

| Phone | Role | Login |
|---|---|---|
| 1 | Disaster Monitoring Authority | `+919000000001` |
| 2 | Search and Rescue Team | `+919000000002` |
| 3 | Citizen | `+919000000003` |

**2. Dashboard (laptop)**

```bash
cd disaster-management/dashboard && cp .env.example .env && npm install && npm run dev
```

Open http://localhost:5173 and sign in as `+919000000001`.

**3. Mobile app (phones)**

```bash
cd disaster-management/mobile && cp .env.example .env && npm install && npx expo start
```

Put the laptop's LAN IP in `EXPO_PUBLIC_API_URL` (for example `http://192.168.1.10:4000`). The phones must reach it, so use the same Wi-Fi or the Render URL. You can also change the server URL on the login screen.

- **Expo Go** (scan the QR code) is enough to rehearse: the Leaflet map, Socket.IO alerts, Tamil/English TTS, local notifications, GPS tracking and SOS all work.
- **Development build** is needed for FCM push and background location: `npm run build:dev:android` (EAS), or `npx expo run:android` with Android Studio. Put `google-services.json` in `mobile/` first.

**4. Tests**

```bash
cd disaster-management/backend && npm test
```

27 tests: SOS-to-rescue flow (service level and over real Socket.IO with three clients), severity-to-interval mapping, simulation progression, live fallback, marker colours, feed parsing, and the free providers (Nominatim, OSRM, Exotel request format, greeting URL).

## API keys and environment variables

No secret is committed. Every value is read from the environment; see the three `.env.example` files. The maps need **no keys**.

| Where | Variable | What it is / where to get it |
|---|---|---|
| backend | `JWT_SECRET` | Random 32+ byte hex. **Required in production.** |
| backend | `MONGODB_URI` | MongoDB Atlas → Connect → Drivers. Empty = in-memory. |
| backend | `NOMINATIM_URL`, `OSRM_URL`, `GEOCODER_USER_AGENT` | Defaults point at the free public OpenStreetMap servers; change only to self-host. |
| backend | `FIREBASE_SERVICE_ACCOUNT_JSON` | Free Firebase project → Project settings → Service accounts → Generate key. Raw JSON or base64. |
| backend | `CALL_PROVIDER`, `EMERGENCY_CALL_NUMBERS` | `exotel` (default) or `log`; exactly three E.164 numbers. `twilio` remains available as an optional alternative. |
| backend | `EXOTEL_SID`, `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_SUBDOMAIN`, `EXOTEL_CALLER_ID`, `EXOTEL_FLOW_URL`, `EXOTEL_WEBHOOK_TOKEN` | Exotel dashboard → API settings, your ExoPhone, and a call flow (setup below). |
| backend | `CORS_ORIGINS` | Dashboard origin(s), for example `https://your-dashboard.vercel.app`. |
| backend | `SIM_TIME_SCALE`, `SIM_TRACKING_TIME_SCALE`, … | Demo pacing (see below). |
| dashboard | `VITE_API_URL` | Backend URL. |
| dashboard | `VITE_MAP_TILE_URL` | Optional XYZ tile URL. Default: CARTO dark OpenStreetMap basemap, no key. |
| mobile | `EXPO_PUBLIC_API_URL` | Backend URL reachable from the phones. |
| mobile | `EXPO_PUBLIC_MAP_TILE_URL` | Optional XYZ tile URL. Default: CARTO Voyager OpenStreetMap basemap, no key. |
| mobile | `GOOGLE_SERVICES_JSON` | Path to `google-services.json` (free Firebase project → add Android app `com.hackathon.disasterresponse`). This is for FCM only, not maps. |

The weather and disaster feeds (Open-Meteo, USGS, NASA EONET, NDMA SACHET) need no keys.

### Exotel call setup

1. In Exotel, build a call flow (App Bazaar) with a **Greeting** applet. Set it to read **dynamic text from a URL**: `https://<backend>/api/exotel/greeting?key=<EXOTEL_WEBHOOK_TOKEN>`. Add `&lang=ta` for the Tamil script, if your Exotel text-to-speech supports Tamil; otherwise use English or upload a recorded Tamil clip in the flow.
2. Copy the flow's URL (`http://my.exotel.com/<sid>/exoml/start_voice/<app_id>`) into `EXOTEL_FLOW_URL`.
3. Set the SID, API key/token, your ExoPhone as `EXOTEL_CALLER_ID`, and the three numbers.

**Call 3 numbers** then makes Exotel call each number and connect it to the flow, which reads the live alert ("Earthquake magnitude 6.8, severity Severe…"). The greeting URL returns plain text and needs no JWT, so keep `EXOTEL_WEBHOOK_TOKEN` set. Trial accounts may only call numbers you've verified in Exotel.

## Deploy

- **Backend on Render:** New Web Service from this repo. Root Directory `disaster-management/backend`, Build `npm ci`, Start `npm start`, Node 20+. Add the backend env vars and `NODE_ENV=production`. Render clones the whole repo, so `../shared` resolves. Free instances sleep, so open `/health` a minute before the demo.
- **Dashboard on Vercel:** Import the repo. Root Directory `disaster-management/dashboard`, framework Vite. Set `VITE_API_URL`. Keep "Include files outside the root directory" enabled (the default) for `../shared`.
- **Mobile:** an EAS development or preview APK (`eas.json` included) installed on the three Android phones.

## Demo pacing

The real tracking intervals (2/5/10 min) are too slow to watch live, so Simulation Mode divides them by `SIM_TRACKING_TIME_SCALE` (default 12: Severe/High every **10 s**, Mild/Moderate 25 s, Normal 50 s). Live Mode always uses the real intervals. `SIM_TIME_SCALE` stretches the earthquake progression: 1 runs it over 40 s, and **3 runs it over 2 minutes, which is better for narrating**.

## Three-phone demo script (about 6 minutes)

**Setup (before judges arrive)**
1. Backend running (`SIM_TIME_SCALE=3`), with `/health` returning `ok`. The dashboard is open on the laptop or Phone 1.
2. Phone 2 is signed in as Rescue Team Alpha and Phone 3 as the citizen. Location permission is granted on both, and the voice language on Phone 3 is "English + தமிழ்".
3. Optional: run **Reset** on the dashboard so the map starts clean.

**Walkthrough**

| # | Who | Action | What the audience sees |
|---|---|---|---|
| 1 | Phone 1 | Type **Japan** → **Find**. | Map flies to Japan (geocoded by Nominatim); panel lists live weather, elevation, seismic, satellite, hydrological, oceanographic and SACHET readings (or "Unavailable" with fallback). |
| 2 | Phone 1 | Mode **Simulation**, pick *Selected location* (or *Centre on registered devices* to put the phones inside the zone), then **Start simulated earthquake**. | Red affected-area polygon and four green safe zones appear. The severity strip steps through Normal → Mild → Moderate → High → Severe. |
| 3 | Phones 2 + 3 | (automatic) | Each severity step pushes a notification. Phone 3 vibrates and speaks the alert in English, then Tamil. "Location shared every …" shrinks to 10 s at High/Severe. |
| 4 | Phone 1 | Point at the right panel. | Live counts by colour, simulated residents moving (orange inside the zone), Phone 3 green or orange, and Phone 2 blue. Click a person to see last-known GPS, accuracy and age. |
| 5 | Phone 3 | Walk a few metres. | Within one interval the marker moves on Phone 1 **and** Phone 2. |
| 6 | Phone 3 | Press **SOS** → confirm. | Phone 3 speaks "SOS received…". Phone 1 shows a red pulsing marker and a pending request with the suggested nearest team. Phone 2 vibrates, says "New S O S request" and opens the request. |
| 7 | Phone 2 | **Accept**, then **Show route** (OSRM) / **Navigate ↗** (opens the phone's map app). Walk towards Phone 3 and press **Mark en route**, then **Arrived on site**. | Distance to target counts down. Status updates on Phone 1, and Phone 3's banner reads "A rescue team accepted…", then "on the way". |
| 8 | Phone 2 | **Found / Rescued**. | Phone 3's marker turns **green** on Phone 1 and Phone 2, the request reads Rescued, and the "Safe" count goes up. |
| 9 | Phone 1 | (optional) **Push + voice alert** with a custom message; **Call 3 numbers**. | Devices speak the alert. The three designated phones ring via Exotel and hear the live alert. Without Exotel credentials, the console logs the calls. |

**Fallbacks if something fails on stage:** tiles don't load → zones, people and routes still draw on a dark background. OSRM down → straight-line route. Nominatim down → Open-Meteo geocoding. No FCM → alerts still arrive over Socket.IO with a local notification. Feeds down → simulated earthquake. Atlas down → leave `MONGODB_URI` empty and restart (in-memory).

## Assumptions (where the source notes were unclear)

Each assumption sits behind a small interface or config value so it can be swapped.

1. **Progression timestamps** "00:10 … 00:40" are read as mm:ss seconds; `SIM_TIME_SCALE` rescales them (60 = minutes).
2. **Moderate tracking interval** is not specified; it uses **5 minutes** like Mild (`shared/severity.json`).
3. **Magnitude bands** are fictional: Normal under 3.0, Mild 3.0, Moderate 4.0, High 5.0, Severe 6.5 and up. They reproduce the brief's progression exactly.
4. **Affected radius** is a fictional formula, `max(2 km, 10^(0.5·M − 1.8))`, giving about 40 km at M6.8 (`severity.js`).
5. **Safe zones:** no shelter registry was provided, so four shelters are generated just outside the danger zone (`zones.js`, `safeZoneProvider`).
6. **Green** is defined as "verified safe". People who are rescued, verified safe by a rescue team, or self-reported safe outside a danger zone are green. A **fresh** location outside every danger zone is also shown green ("safe by location"). Self-reported "I'm Safe" while *inside* a danger zone stays orange.
7. **Red overrides an outdated location.** A person with an open SOS stays red, and the panel marks the position as outdated, rather than turning grey.
8. **Outdated (grey)** means older than 2.5 tracking intervals, with a 60 s minimum.
9. **Alert audience:** in Simulation, every registered user (`NOTIFY_ALL_IN_SIMULATION`), so the demo works wherever the phones physically are. In Live, authority and rescue always, plus citizens within radius + 5 km or with no known location.
10. **Home addresses are reference only.** They are stored and displayed but never written to `lastLocation` (comment-flagged in `people.js`, `models.js`, `factories.js`).
11. **GPS off:** the device tries a precise fix, then a coarse network fix, then the OS last-known fix. Each is labelled with source, accuracy and the time it was taken. A "precise" fix worse than 100 m is labelled `network`. No server-side IP geolocation is used.
12. **Rescue-team devices** are treated as powered duty devices. They watch GPS continuously for navigation and send at most every 10 s. Only citizens use the severity interval.
13. **Assignment:** the nearest free team is *suggested* and every rescue device is alerted. The first team to accept owns the request. Teams can skip forward (for example accepted → rescued) but never move backwards.
14. **"I'm Safe"** cancels the citizen's own open SOS or help request. Missing-person requests close only through rescue-team verification.
15. **Non-app users:** family missing-person reports create a person plus a `missing_person` request. Community sightings create or update a person, and raise a request only when flagged `needsHelp`. A report whose phone matches an existing person is attached to that person.
16. **Tamil text** was written for this POC and must be reviewed by a native speaker before real use. Free-text authority messages are not machine-translated; the Tamil voice plays a fixed "check your notification" instruction.
17. **Voice calls use Exotel.** Each number is connected to the flow at `EXOTEL_FLOW_URL`, whose Greeting applet reads the live alert from `/api/exotel/greeting`. Whether Exotel can speak the Tamil script depends on its text-to-speech languages for your account; a recorded clip is the fallback. Calls are triggered manually from the authority console. Twilio stays as an optional provider behind the same interface.
18. **FCM** targets Android, the demo platform. iOS returns an APNs token and would need FCM iOS setup.
19. **Feed category mapping:** weather = Open-Meteo forecast; geospatial = Open-Meteo elevation (plus the generated GeoJSON zones); hydrological = Open-Meteo flood (GloFAS); oceanographic = Open-Meteo marine; seismic = USGS M2.5+ past day within 500 km (strongest becomes the live event); satellite = NASA EONET (wildfires, storms, floods); geological = NASA EONET (volcanoes, landslides); NDMA SACHET = public CAP RSS. Any other source can push readings or events to `POST /api/ingest`.
20. **Live fallback:** if no live quake is found, Live Mode runs the same simulated progression (`source: simulated_fallback`) with real device locations and no simulated people.
21. **Authority accounts** are provisioned by the server (seeded), not self-registered.
22. **Phone 1** can be the laptop dashboard (recommended, bigger map) or the mobile Authority screen.
23. **Maps are free and open:** Leaflet with OpenStreetMap data (CARTO basemap tiles), Nominatim geocoding and OSRM routing replace the Google Maps, Geocoding and Directions APIs named in the original brief. Turn-by-turn guidance opens whatever map app is installed (`geo:` link on Android, Apple Maps on iOS), with OpenStreetMap's web router as a fallback.
24. **Public map servers** (Nominatim, OSRM, CARTO tiles) are fine for a hackathon demo but have fair-use limits. For production, self-host them or use a provider plan; only the URLs change.

## Known limitations

- Single backend instance: Socket.IO rooms and simulation timers are in-process, which is fine for the POC. Scaling out would need the Socket.IO Redis adapter.
- Background location and FCM need a development build. In Expo Go, tracking runs only while the app is open.
- Live feeds are queried on demand (Scan / Find), not polled.
- The map tiles still need internet. Leaflet itself is bundled, so the map never fails to load because a CDN is blocked.
