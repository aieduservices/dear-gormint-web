# The citizen’s charter

This is a static ES-module application. It has no build step. Serve `index.html` at `/next`; deploy-time configuration is in `config.js` and asset URLs are absolute.

- `app.js` handles routing, actions and navigation. `data.js` caches static JSON and resolves unit paths; `api.js` wraps the REST API.
- `map.js` owns MapLibre, official PMTiles boundaries, zoom levels, measures, point-in-polygon lookup and road geometry. OpenFreeMap is loaded only for street detail; boundary and country-label layers are removed.
- `dossier.js`, `issues.js`, `compose.js`, `feed.js`, `ask.js` and `auth.js` implement the corresponding views. `ui.js` and `icons.js` provide shared accessible UI and SVG icons.
- The mock is enabled only with `?mock=1` on localhost or 127.0.0.1. Fixtures are under `dev/` and do not run in production. Add `&real=1` to use configured static data while retaining the API mock.

Reading does not require authentication. Accounts use Firebase REST endpoints only. Public boundaries and published data are never replaced with invented geometry.

`#/report-video` offers three sources: a YouTube link (recommended, so the community site stays free), in-browser camera recording (MediaRecorder, about 1 Mbps, stops at 3 minutes or 29 MB) with a `capture` file fallback, or an MP4/WebM upload up to 30 MB with progress. `#/videos` is a card feed with muted autoplay in view, YouTube thumbnails (embedded with `youtube-nocookie.com` on open), and "For you" / "All India" tabs. "All India" sends `scope=all`. "For you" requires at least one followed area and one interest. A report matches a selected area or any descendant, and must also match a selected category. Opening a video uses the shared issue discussion with three reply levels below each root. The "My feed" tab opens `#/videos`; the old `#/feed` link redirects there.

Fonts: Barlow Condensed and DM Sans, both under the SIL Open Font License 1.1 (`fonts-OFL-barlow.txt`, `fonts-OFL-dm-sans.txt`).
