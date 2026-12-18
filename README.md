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
| API | `$API_BASE` (deployment secret) | Separate private service; public contract in [API.md](API.md) |
| Website (`web/`) | https://deargormint.com | Firebase Hosting |

API contract: [API.md](API.md). Email template used by the apps: [docs/email-template.txt](docs/email-template.txt).

## How it works
- Apps upload jolts after each ride (opt-in) → each jolt increments a ~150 m geohash cell (count, riders, worst severity, first/last seen).
- Pothole status: `active` (reported in the last 7 days), `stale` (no report for 7+ days → map asks riders to verify), `confirmed` (verified still there), `fixed` (2 "fixed" votes, or more fixed than confirmations). A new report re-opens a fixed pothole.
- Who maintains the road (`/v1/authority`): OpenStreetMap Nominatim reverse geocode (free, cached per cell, ≤1 req/s) → road ref (NH/SH/MDR) and OSM highway class → urban (city corporation / ward via CivicAtlas `data/ulb_wards.json`) or rural; contacts and legal basis from `data/authorities.json`. MoRTH is always copied.
- Costs: no paid APIs. Map basemap is Esri (free, keyless) with Google Maps embeds/links per pothole (keyless).

## Deploy
Deployments run from a private pipeline; no credentials or hosting details live in this repository.

```bash
python scripts/validate_directory.py   # checks the road-authority directory
```

## Configuration (no deployment details in git)
The API endpoint and every credential are **deployment configuration**, never committed. They live only as
secrets in the protected `production` environment, which only `main` can use.

| Setting | Where it is set |
|---|---|
| `API_BASE` | Environment secret. Android: injected at release build time (release builds refuse to build without it). Website: substituted for `__API_BASE__` at deploy time. |
| Signing keys, store and hosting credentials | Environment secrets |

For local development set `API_BASE` (or `apiBase=` in git-ignored `local.properties`); without it the app runs with backend features off.
