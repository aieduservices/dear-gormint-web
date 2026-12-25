# Dear Gormint — pothole map and road-authority directory

[![CI](https://github.com/aieduservices/dear-gormint-web/actions/workflows/ci.yml/badge.svg)](https://github.com/aieduservices/dear-gormint-web/actions/workflows/ci.yml)

## Why this exists
Every rider in India pays road tax and gets jolts in return. **Dear Gormint** turns those jolts into evidence:
the phone detects potholes, maps them publicly, and drafts a polite, legally grounded email to the authority that
must fix that exact road — NHAI for national highways, the State PWD for state highways, the city corporation and ward
for city roads — with the Ministry of Road Transport and Highways copied.

Our goal: **make road maintenance visible and make the responsible office accountable — with data, not outrage.**

> Inspired by Pankaj Tanwar's original [Dear Gormint](https://github.com/Pankajtanwarbanna/dear-gormint) (@the2ndfloorguy). All credit for the idea goes to him.
> Satire app; not affiliated with any government.

## Join the community
- 💬 [Discussions](https://github.com/aieduservices/dear-gormint-web/discussions): city groups, success stories ("they fixed it!"), questions
- 🗺️ [Live pothole map](https://deargormint.com/map): verify "still there" / "fixed"
- 📇 Help keep the [road-authority directory](https://github.com/aieduservices/dear-gormint-web/blob/main/data/authorities.json) accurate — official sources only
- 🛠️ Read [CONTRIBUTING.md](CONTRIBUTING.md). Every change goes through a pull request approved by the owner.

## What's here

| Part | Where | Notes |
|---|---|---|
| Road-authority directory (`data/`) | [data/authorities.json](data/authorities.json) | Who maintains which road, with official sources |
| API | `$API_BASE` | Separate private service; public contract in [API.md](API.md) |
| Website (`web/public`) | https://deargormint.com | Static files |

API contract: [API.md](API.md). Email template used by the apps: [docs/email-template.txt](docs/email-template.txt).

## How it works
- Apps upload jolts after each ride (opt-in) → each jolt increments a ~150 m geohash cell (count, riders, worst severity, first/last seen).
- Pothole status: `active` (reported in the last 7 days), `stale` (no report for 7+ days → map asks riders to verify), `confirmed` (verified still there), `fixed` (2 "fixed" votes, or more fixed than confirmations). A new report re-opens a fixed pothole.
- Who maintains the road (`/v1/authority`): OpenStreetMap Nominatim reverse geocode (free, cached per cell, ≤1 req/s) → road ref (NH/SH/MDR) and OSM highway class → urban (city corporation / ward via CivicAtlas `data/ulb_wards.json`) or rural; contacts and legal basis from `data/authorities.json`. MoRTH is always copied.
- Costs: no paid APIs. Map basemap is Esri (free, keyless) with Google Maps embeds/links per pothole (keyless).
- Map search: `web/public/places.json` lists every Indian district plus major cities (about 820 places, 36 states/UTs) with old-name aliases (Bangalore, Gurgaon, Allahabad...). Source: Wikidata (CC0) in `data/districts-wikidata.txt`, cleaned and patched by `python scripts/build_places.py`. The search box filters it as you type, the state menu lists every district of a state, and "Search the whole map" asks OpenStreetMap Nominatim (on click or Enter only, one request) for any other town or village.

## Releases
Releases are built and published privately by the maintainers; no credentials, hosting details or deployment
configuration live in this repository or its CI.

```bash
python scripts/validate_directory.py   # checks the road-authority directory
```

## Configuration
The API endpoint is configuration, never committed: the pages reference it through the `__API_BASE__` placeholder. The optional Programmable Search Element id for the "Official sources" panel uses `__PSE_CX__` in `web/public/next/config.js`; left unreplaced, the panel shows only the Google link and paste box.
For local previews replace the placeholder in a temporary copy of `web/public` with any API base URL.
