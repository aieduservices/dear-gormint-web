# Dear Gormint / Dear Government – backend API contract (v1)

Base URL: `$API_BASE` — deployment configuration, never committed (the website injects it at deploy time; the apps at build time).
All requests/responses are JSON (UTF-8) unless stated. CORS allows `*`.

Common request headers from the Android apps:
- `X-App`: `com.app.deargovernment` or `com.app.deargormint`
- `X-App-Version`: e.g. `1.1.0`
- `X-Device`: random UUID generated once per install (stored in SharedPreferences). No personal data.

## POST /v1/jolts  – upload detected jolts of a finished ride
Request:
```json
{
  "rideId": "uuid",
  "startedAt": 1797300000000,
  "distanceMeters": 10400.5,
  "events": [
    {"id": "uuid", "t": 1797300123456, "lat": 12.9716, "lon": 77.5946,
     "severity": "MINOR|MAJOR|SEVERE", "score": 72, "accel": 9.8, "jerk": 120.0, "speed": 8.3}
  ]
}
```
- Events without lat/lon are skipped by the server. `t` = epoch ms of the jolt. `speed` m/s or null.
- Max 2000 events per request (send in chunks).
Response `200`: `{"accepted": 14, "skipped": 0}`

## POST /v1/marks  – manual pothole mark (optionally with photo), sent during a ride
Request:
```json
{"id": "uuid", "t": 1797300123456, "lat": 12.97, "lon": 77.59, "note": "deep pothole, left lane",
 "photo": "<base64 JPEG, longest side <= 1600 px, <= 1.5 MB>"}
```
`photo` and `note` are optional.
Response `200`: `{"id": "uuid", "photoUrl": "https://.../photos/uuid.jpg" | null}`

## GET /v1/authority?lat=12.97&lon=77.59  – who is responsible for this road
Response `200`:
```json
{
  "road": {"type": "NH|SH|MDR|URBAN|RURAL|UNKNOWN", "ref": "NH 44", "name": "Hosur Road", "highway": "trunk"},
  "place": {"ward": "Koramangala", "wardNumber": "151", "city": "Bengaluru", "ulb": "Bruhat Bengaluru Mahanagara Palike",
            "ulbType": "Municipal Corporation", "district": "Bengaluru Urban", "state": "Karnataka"},
  "authority": {"name": "National Highways Authority of India", "level": "central|state|local",
                "to": ["email@..."], "cc": ["email@..."], "portal": "https://...", "phone": "1033",
                "twitter": "@NHAI_Official"},
  "legal": "One-paragraph legal basis (act / section) for this authority's responsibility.",
  "default": {"name": "Ministry of Road Transport and Highways", "to": ["..."]},
  "source": "osm-overpass+nominatim+civicatlas"
}
```
On any lookup failure the server still returns 200 with `road.type = "UNKNOWN"` and `authority` = the default (MoRTH).

## POST /v1/authority/batch – group many points (e.g. all jolts of a ride) into recipients
Request: `{"points": [{"lat": 12.97, "lon": 77.59}, ...]}` (max 50 points; the app sends up to 50 jolts, most severe first)
Response `200`:
```json
{"results": [ <same object as GET /v1/authority>, ... ],
 "recipients": {"to": ["..."], "cc": ["..."]},
 "authorities": [{"name": "...", "count": 9, "roads": ["NH 44", "Hosur Road"]}]}
```

## GET /v1/potholes?bbox=south,west,north,east&zoom=12  – map data
Response `200`:
```json
{"zoom": 12, "clusters": false,
 "items": [{"id": "tdr1v9y2", "lat": 12.97, "lon": 77.59, "count": 37, "devices": 6, "maxSeverity": "SEVERE", "avgScore": 71,
            "firstSeen": 1797000000000, "lastSeen": 1797300000000, "status": "active|stale|fixed|confirmed",
            "photos": ["https://.../photos/uuid.jpg"], "road": "NH 44", "authority": "NHAI"}]}
```
Filters, at every zoom: `since=<epoch ms>` hides potholes not reported after that time, `photos=1` keeps only potholes with a photo.
Zoomed in, `hidden` is the number dropped by `since`, and `truncated` is true if only the 3,000 most recent are returned.
At low zoom (`zoom < 11`) the server returns aggregated `clusters: true` items, one per area of about 39 x 20 km: `count` (reports),
`cells` (potholes), `photoCells` (potholes with a photo), `sev` (potholes per severity: minor, major, severe), `lat`, `lon`, `lastSeen`.
These come from a snapshot that is rebuilt every 5 minutes, and any `since` means "the last 30 days".
Status rule: `active` = reported in the last 7 days; `stale` = not reported for 7+ days ("maybe fixed – please verify");
`fixed` = verified fixed by users; `confirmed` = user verified still there.

## POST /v1/potholes/{id}/verify  – `{"stillThere": true|false}` → `{"status": "..."}`

## GET /v1/stats  – `{"jolts": 1234, "potholes": 321, "devices": 45, "webDevices": 3, "photos": 12, "rides": 99, "updatedAt": ...}`
`devices` is the number of contributors: distinct random IDs that sent at least one accepted report. The apps create one per install and the
website one per browser (`webDevices`), so a reinstall or a second app on the same phone counts again.

## GET /health  – `{"ok": true}`

## v2 routes used by the citizen reporter feed (`/next`)

The v2 API lives in the API repository; the website relies on these feed routes (all under `/v2`):
`POST /issues/{id}/follow {"on"}` → `{"following","followers"}` (guests send `X-Voter`), `GET /digest?ids=a,b` (public, max 50,
`{"items":[{"id","title","status","up","comments","followers","at","updatedAt","last","agent"}]}`), `GET /me/posts`, `GET /me/follows`,
`POST /issues/{id}/agent/sent` (owner or `X-Delete-Key`), `GET /authorities?unit=`, and `POST /translate` with either
`{"id","comment?","to"}` or `{"texts":[...],"to"}` (max 60 strings of up to 300 characters) → `{"to","texts":[...]}`.
Explore uses `GET /places?q=` → `{"items":[{"unit","district","name","label","path","lat","lon","road","score"}]}`,
`GET /explore?unit=&district=&road=` → `{"place","directory","works","stats","posts","news"}` and `GET /directory?unit=&district=` →
`{"unit","place","rural","branches":{"legislative","executive","judiciary"},"missing"}`; drafts may carry `levels` and `calls`.
Reader tips: `POST /research/hints` `{"source":"tip","unit","district","role","tip":{email,phone,person,source},"results":[{url,title,snippet}]}`
→ `{"ok","accepted"}` (other sources are rejected; `GET /research/task` is gone). Directories may carry `candidates` per branch
(method `crowd`), entries with method `crowd-verified`, and `missing` items as `{role, fallback:{role,label,org,person,email,phone}}`;
drafts may carry `intended: {role,label,org,person,reason}` when they go to the nearest office.
`POST /ai/classify {title,text,media:[ids],unit,district}` → `{cat,sub,tags,type,severity,confidence,reason,dept?:{role,label}}`; posts may be sent with
`cat:"auto"` (no `sub`) for the server to classify and route.
Directories may also carry `departments: [{cat, label, entries:[entry], missing:[role|{role,label}]}]` (one officer chain per topic) with
fallbacks in the `fallbacks` map by role.
Issue views carry `followers`, `my.follow` (signed in) and `agent: {"state","at","priority"}`; assistant comments carry
`agent: true`, `ask` and `draft`.
