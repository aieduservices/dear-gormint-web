# The citizen’s charter

This is a static ES-module application. It has no build step. Serve `index.html` at `/next`; deploy-time configuration is in `config.js` and asset URLs are absolute.

- `app.js` handles routing, actions and navigation. `data.js` caches static JSON and resolves unit paths; `api.js` wraps the REST API.
- `map.js` owns MapLibre, official PMTiles boundaries, zoom levels, measures, point-in-polygon lookup and road geometry. OpenFreeMap is loaded only for street detail; boundary and country-label layers are removed.
- `dossier.js`, `issues.js`, `compose.js`, `feed.js`, `ask.js` and `auth.js` implement the corresponding views. `ui.js` and `icons.js` provide shared accessible UI and SVG icons.
- The mock is enabled only with `?mock=1` on localhost or 127.0.0.1. Fixtures are under `dev/` and do not run in production. Add `&real=1` to use configured static data while retaining the API mock.

Reading does not require authentication. Accounts use Firebase REST endpoints only. Public boundaries and published data are never replaced with invented geometry.

Fonts: Barlow Condensed and DM Sans, both under the SIL Open Font License 1.1 (`fonts-OFL-barlow.txt`, `fonts-OFL-dm-sans.txt`).
