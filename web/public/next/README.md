# The citizen’s charter

This is a static ES-module application. It has no build step. Serve `index.html` at `/next`; deploy-time configuration is in `config.js` and asset URLs are absolute.

- `app.js` handles routing, actions and navigation. `data.js` caches static JSON and resolves unit paths; `api.js` wraps the REST API.
- `map.js` owns MapLibre, official PMTiles boundaries, zoom levels, measures, point-in-polygon lookup and road geometry. OpenFreeMap is loaded only for street detail; boundary and country-label layers are removed.
- `dossier.js`, `issues.js`, `compose.js`, `feed.js`, `ask.js` and `auth.js` implement the corresponding views. `ui.js` and `icons.js` provide shared accessible UI and SVG icons.
- The mock is enabled only with `?mock=1` on localhost or 127.0.0.1. Fixtures are under `dev/` and do not run in production. Add `&real=1` to use configured static data while retaining the API mock.

Reading does not require authentication. Accounts use Firebase REST endpoints only. Public boundaries and published data are never replaced with invented geometry.

`#/report-video` offers three sources: a YouTube link (recommended, so the community site stays free), in-browser camera recording (MediaRecorder, about 1 Mbps, stops at 3 minutes or 29 MB) with a `capture` file fallback, or an MP4/WebM upload up to 30 MB with progress. `#/videos` is a card feed with muted autoplay in view, YouTube thumbnails (embedded with `youtube-nocookie.com` on open), and "For you" / "All India" tabs. "All India" sends `scope=all`. "For you" requires at least one followed area and one interest. A report matches a selected area or any descendant, and must also match a selected category. Opening a video uses the shared issue discussion with three reply levels below each root. The "My feed" tab opens `#/videos`; the old `#/feed` link redirects there.

The feed has a `🙋 My posts` tab, follow buttons and a notifications bell (`alerts.js`), and an interface translator (`i18n.js`):

- `nx-mine` (localStorage) `{id: {at, title, key?}}` lists posts made in this browser for 24 hours. Anonymous delete keys (`nx-delete-keys`, now `{id: {key, at}}`) expire at the same moment, so after 24 hours nobody, this browser included, can link a post to its author. After an anonymous post a dialog explains this and offers "Forget now"; My posts has "Forget" per post and "Clear all traces".
- `nx-follow` `{id: {at, until?, seen: {comments, status, agentAt, updatedAt}}}` holds followed posts (`POST /v2/issues/{id}/follow`, guests identified by `X-Voter`). Own anonymous posts are followed locally for 24 hours only (no server call, so the follow cannot link the post to the browser). `GET /v2/digest?ids=` is polled on load and every 60 s while the page is visible; the bell counts posts whose `updatedAt` is newer than what was seen. Inside the Android app `DGApp.watch(JSON.stringify({ids, seen, lang}))` is called whenever the followed set, what was read, or the language changes.
- Assistant comments (`agent: true`) are styled apart; `ask` adds an Answer button that opens a reply to it, and `draft` renders an email card (To/Cc/Subject/Body, "Open email app" mailto with every part `encodeURIComponent`-encoded, Copy, "I sent it" → `POST /v2/issues/{id}/agent/sent` for the reporter, or a comment for anyone else, and source links).
- One reading-language picker sits in the header (and in the feed). When it is not English, interface text, `placeholder`, `aria-label` and `title` are translated in batches of up to 60 through `POST /v2/translate {texts, to}` and cached in `nx-i18n-<lang>`; a MutationObserver picks up new UI. Elements with `translate="no"` (post and comment text, names, tags) are skipped; posts and comments are translated with `{id}` / `{id, comment}` instead and get a "Show original" toggle.
- With `?mock=1` all of these routes are mocked; `nxMock.comment(id)`, `nxMock.agent(id, state)` and `nxMock.status(id)` in the console change a post so the bell lights up on the next poll.

Fonts: Barlow Condensed and DM Sans, both under the SIL Open Font License 1.1 (`fonts-OFL-barlow.txt`, `fonts-OFL-dm-sans.txt`).
