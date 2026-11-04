# Shared contract

The one place where both clients and the server agree on real-time traffic.

| File | Contents | Used by |
|---|---|---|
| `events.json` | Every Socket.IO event name | backend, dashboard, mobile |
| `types.ts` | Payload shape per event (`EventPayloads`) and the domain types | dashboard, mobile (backend emits them via `backend/src/services/serialize.js`) |
| `stateReducer.ts` | Pure reducer that applies server events to client state | dashboard, mobile |
| `severity.json` | Magnitude bands, tracking interval per severity, the simulated progression | backend, dashboard |
| `markers.json` | Map marker colours and labels | dashboard, mobile |

## Connection

`io(API_URL, { auth: { token: <JWT from POST /api/auth/login> } })`. Unauthenticated sockets are refused.
On connect the server joins the socket to `authed`, `role:<role>` and `user:<userId>`, then emits `state:snapshot`.

## Client to server

Every client event takes a Socket.IO acknowledgement callback that receives `{ ok: true, data } | { ok: false, error }`.

| Event | Payload | Who | Ack `data` |
|---|---|---|---|
| `location:update` | `{ fix: LocationFix }` | citizen, rescue | `{ person, tracking }` |
| `citizen:status` | `{ status: 'safe' \| 'need_help' \| 'sos', fix? }` | citizen | `{ person, request, voice }` |
| `rescue:accept` | `{ requestId }` | rescue | `RescueRequest` |
| `rescue:progress` | `{ requestId, status: 'en_route' \| 'on_site' \| 'rescued' \| 'cancelled', note? }` | rescue (authority may also close) | `RescueRequest` |

HTTP twins exist for clients that cannot hold a socket (background task): `POST /api/me/location`, `POST /api/me/status`, `POST /api/rescue/:id/accept`, `POST /api/rescue/:id/progress`.

## Server to client

"Staff" means the authority and rescue rooms. Citizens only ever receive their own person and request.

| Event | Payload | Sent to |
|---|---|---|
| `state:snapshot` | `StateSnapshot` | the connecting socket |
| `state:refresh` | `{}`: re-fetch `GET /api/state` | staff |
| `mode:changed` | `{ mode }` | all |
| `disaster:updated` | `Disaster \| null` | all |
| `zones:updated` | `Zone[]` (danger + safe, GeoJSON polygons) | all |
| `tracking:interval` | `{ severity, intervalMs }` | all |
| `alert:new` | `Alert` (title, body, `voice.en`, `voice.ta`) | all |
| `person:updated` | `Person` (incl. `markerStatus`) | staff + that person's user |
| `rescue:created` | `RescueRequest` | staff + the citizen |
| `rescue:updated` | `RescueRequest` | staff + the citizen |
| `zone:warning` | `ZoneWarning` (`inside_danger` / `approaching_danger` / `safe_zone_notice`, EN+TA text) | that user |
| `calls:placed` | `{ results[] }` | staff |

## SOS sequence

```
Phone 3 citizen:status {sos, fix} ──► server: Person.selfStatus=sos, RescueRequest(pending),
                                       nearest free team -> suggestedTeamId, FCM to all rescue users
          ◄── ack {request, voice}
Phone 1/2 ◄── rescue:created, person:updated (markerStatus=rescue_required, red)
Phone 2 rescue:accept ──► rescue:updated(accepted) ──► Phone 1, Phone 3 (+FCM "team assigned")
Phone 2 rescue:progress en_route / on_site / rescued ──► rescue:updated
on rescued ──► person:updated (selfStatus=rescued, markerStatus=safe, green) to Phone 1, 2, 3
```
