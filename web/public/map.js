(() => {
  // Inside the Dear Government / Dear Gormint app the page is already in the app, so hide "Get the app".
  if (/DearGormintApp/.test(navigator.userAgent)) document.documentElement.classList.add("in-app");
  const API = window.DG.API;
  const SEV_COL = { MINOR: "#e8710a", MAJOR: "#d93025", SEVERE: "#8e24aa" };
  const STATUS_COL = { stale: "#9aa0a6", fixed: "#1e8e3e" };

const GM_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" style="vertical-align:-3px;margin-right:5px"><defs><clipPath id="gmp"><path d="M12 1.5C7.86 1.5 4.5 4.86 4.5 9c0 5.6 7.5 13.5 7.5 13.5s7.5-7.9 7.5-13.5c0-4.14-3.36-7.5-7.5-7.5z"/></clipPath></defs><g clip-path="url(#gmp)"><rect width="12" height="9.5" fill="#4285F4"/><rect x="12" width="12" height="9.5" fill="#EA4335"/><rect y="9.5" width="24" height="4.5" fill="#FBBC04"/><rect y="14" width="24" height="10" fill="#34A853"/></g><circle cx="12" cy="9" r="2.7" fill="#fff"/></svg>';
  const fmt = n => Number(n || 0).toLocaleString("en-IN");
  const ago = ms => {
    const s = Math.max(1, (Date.now() - ms) / 1000);
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400) return Math.round(s / 3600) + " h ago";
    const d = Math.round(s / 86400);
    if (d > 60) return "in " + new Date(ms).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
    return d + (d === 1 ? " day ago" : " days ago");
  };
  const big = u => u.includes("ik.imagekit.io/blrpotholes/") ? u.replace("ik.imagekit.io/blrpotholes/", "ik.imagekit.io/blrpotholes/tr:w-900/") : u;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const gm = (lat, lon) => `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
  const thumb = u => u.replace("ik.imagekit.io/blrpotholes/", "ik.imagekit.io/blrpotholes/tr:n-ik_ml_thumbnail/");
  const sv = (lat, lon) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lon}`;
  const embed = (lat, lon) => `https://maps.google.com/maps?q=${lat},${lon}&t=k&z=19&output=embed`;

  // ---- base map: Esri street / satellite (free, keyless). Detail panel uses Google Maps embeds and links.
  const map = L.map("map", { zoomControl: true, minZoom: 4, maxZoom: 19, worldCopyJump: true, preferCanvas: true })
    .setView([22.5, 79], 5);
  const street = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    { maxZoom: 19, attribution: "Basemap © Esri, HERE, Garmin, NGA, USGS | Data: Dear Gormint riders, <a href=\"https://blr-potholes.pages.dev\" target=\"_blank\" rel=\"noopener\">Bengaluru Live Pothole Map</a>" }).addTo(map);
  const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    { maxZoom: 19, attribution: "Imagery © Esri, Maxar, Earthstar Geographics | Data: Dear Gormint riders, <a href=\"https://blr-potholes.pages.dev\" target=\"_blank\" rel=\"noopener\">Bengaluru Live Pothole Map</a>" });
  const Toggle = L.Control.extend({
    onAdd() {
      const b = L.DomUtil.create("div", "maptoggle");
      b.textContent = "Satellite";
      L.DomEvent.on(b, "click", e => {
        L.DomEvent.stop(e);
        if (map.hasLayer(street)) { map.removeLayer(street); sat.addTo(map); b.textContent = "Streets"; }
        else { map.removeLayer(sat); street.addTo(map); b.textContent = "Satellite"; }
      });
      return b;
    }
  });
  new Toggle({ position: "topright" }).addTo(map);
  const layer = L.layerGroup().addTo(map);

  // ---- KPIs
  const contribBtn = document.getElementById("contrib"), contribInfo = document.getElementById("contrib-info");
  const toggleContrib = open => { contribInfo.hidden = !open; contribBtn.setAttribute("aria-expanded", String(open)); };
  fetch(API + "/v1/stats").then(r => r.json()).then(s => {
    for (const k of ["potholes", "jolts", "devices", "photos"]) document.getElementById("k-" + k).textContent = fmt(s[k]);
    if (s.webDevices) document.getElementById("contrib-split").innerHTML = `<b>${fmt(s.devices - s.webDevices)}</b> app installs and <b>${fmt(s.webDevices)}</b> website browsers have sent at least one report.`;
  }).catch(() => {});
  contribBtn.onclick = () => toggleContrib(contribInfo.hidden);
  document.addEventListener("click", e => { if (!e.target.closest("#contrib, #contrib-info")) toggleContrib(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") toggleContrib(false); });

  // ---- search: every district and the major cities (places.json), type-ahead; Enter also searches OpenStreetMap for any town
  const qi = document.getElementById("q"), sug = document.getElementById("sug"), stateSel = document.getElementById("state");
  const TOP = ["Bengaluru", "Mumbai", "Delhi", "Chennai", "Hyderabad", "Kolkata", "Pune", "Ahmedabad", "Jaipur", "Lucknow", "Kochi", "Chandigarh"];
  const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  let PLACES = null, placesLoad = null, shown = [], active = -1;
  const loadPlaces = () => placesLoad || (placesLoad = fetch("/places.json").then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(j => {
    PLACES = j.p.map(([n, s, la, lo, k, a]) => ({ n, s, la, lo, k, key: norm(n), alt: norm(a), st: norm(s) }));
    for (const s of [...new Set(PLACES.map(p => p.s))].sort()) stateSel.add(new Option(s + " (" + PLACES.filter(p => p.s === s).length + ")", s));
    return PLACES;
  }).catch(() => { placesLoad = null; return []; }));
  const rank = (p, t) => p.key === t ? 0 : p.key.startsWith(t) ? 1 : p.alt && (p.alt === t || p.alt.split(" ").some(w => w.startsWith(t))) ? 2 : 3;
  function findPlaces(query, state) {
    const list = state ? PLACES.filter(p => p.s === state) : PLACES, t = norm(query);
    if (!t) return state ? list.slice().sort((a, b) => a.n.localeCompare(b.n)) : TOP.map(n => PLACES.find(p => p.n === n && p.k === "c")).filter(Boolean);
    const toks = t.split(" "), out = [];
    for (const p of list) {
      const words = (p.key + " " + p.alt + " " + p.st).split(" ");
      if (toks.every(k => words.some(w => w.startsWith(k)))) out.push([rank(p, t) + (p.k === "c" ? -0.5 : 0), p]);
      else if (p.key.includes(t)) out.push([4, p]);
    }
    return out.sort((a, b) => a[0] - b[0] || a[1].n.localeCompare(b[1].n)).map(x => x[1]).slice(0, state ? 200 : 30);
  }
  function renderSug(items, note) {
    shown = items; active = items.length ? 0 : -1;
    sug.innerHTML = items.map((p, i) => `<li role="option" data-i="${i}" class="${p.k === "o" || p.k === "s" ? "osm " : ""}${i === active ? "on" : ""}"><span>${esc(p.n)}</span><small>${esc(p.k === "o" || p.k === "s" ? p.s : p.s + " · " + (p.k === "c" ? "city" : "district"))}</small></li>`).join("")
      + (note ? `<li class="note">${esc(note)}</li>` : "");
    sug.hidden = !sug.innerHTML; qi.setAttribute("aria-expanded", String(!sug.hidden));
  }
  const mark = i => { active = i; [...sug.querySelectorAll("li[data-i]")].forEach((li, k) => li.classList.toggle("on", k === i)); const el = sug.querySelector("li.on"); if (el) el.scrollIntoView({ block: "nearest" }); };
  const hide = () => { sug.hidden = true; qi.setAttribute("aria-expanded", "false"); };
  function choosePlace(p) {
    if (!p) return;
    if (p.k === "s") { osmSearch(p.q); return; }
    hide(); qi.value = p.k === "o" ? p.n : p.n + ", " + p.s;
    if (p.bb) map.fitBounds([[p.bb[0], p.bb[2]], [p.bb[1], p.bb[3]]], { maxZoom: 14 }); else map.setView([p.la, p.lo], p.k === "c" ? 12 : 11);
  }
  async function osmSearch(query) {
    renderSug([], "Searching the map…");
    try {
      const r = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=in&limit=6&accept-language=en&q=" + encodeURIComponent(query));
      const j = await r.json();
      const items = j.map(x => ({ n: x.name || x.display_name.split(",")[0], s: x.display_name.split(",").slice(1, 4).join(",").trim() || "India", la: +x.lat, lo: +x.lon, k: "o", bb: x.boundingbox && x.boundingbox.map(Number) }));
      renderSug(items, items.length ? "" : "No place found in India. Try a different spelling.");
    } catch { renderSug([], "Place search is unavailable right now."); }
  }
  async function refresh() {
    await loadPlaces(); if (!PLACES.length) { renderSug([], "Could not load the place list. Reload the page."); return; }
    const res = findPlaces(qi.value, stateSel.value);
    if (norm(qi.value).length > 2) res.push({ k: "s", n: "Search the whole map for \u201c" + qi.value.trim() + "\u201d", s: "OpenStreetMap", q: qi.value.trim() });
    renderSug(res, !norm(qi.value) && !stateSel.value ? "Type a city, district or town" : "");
  }
  qi.addEventListener("focus", refresh);
  qi.addEventListener("input", refresh);
  qi.addEventListener("keydown", async e => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (sug.hidden) await refresh(); else mark(Math.min(shown.length - 1, active + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); mark(Math.max(0, active - 1)); }
    else if (e.key === "Escape") hide();
    else if (e.key === "Enter") {
      e.preventDefault();
      if (shown.length && active >= 0) choosePlace(shown[active]);
      else if (norm(qi.value).length > 1) osmSearch(qi.value);
    }
  });
  sug.addEventListener("mousedown", e => { const li = e.target.closest("li[data-i]"); if (li) { e.preventDefault(); choosePlace(shown[+li.dataset.i]); } });
  document.addEventListener("click", e => { if (!e.target.closest(".combo")) hide(); });
  stateSel.addEventListener("change", () => { qi.value = ""; refresh().then(() => qi.focus({ preventScroll: true })); });
    document.getElementById("locate").onclick = () => map.locate({ setView: true, maxZoom: 14 });

  const q = new URLSearchParams(location.search);
  if (q.get("embed")) { document.body.classList.add("embed"); setTimeout(() => map.invalidateSize(), 0); }
  if (q.get("lat") && q.get("lon")) map.setView([+q.get("lat"), +q.get("lon")], +q.get("z") || 15);
  else if (q.get("city") || q.get("district")) {
    const want = norm(q.get("city") || q.get("district"));
    loadPlaces().then(ps => { const p = ps.find(p => p.key === want) || ps.find(p => p.alt.split(" ").includes(want)); if (p) choosePlace(p); });
  }

  // ---- data
  // Reads are tile-aligned and bucketed so many visitors/viewports ask for identical URLs: the browser (and any shared
  // cache) reuses them, and the server answers each distinct URL from its own short-lived cache.
  const INDIA_BBOX = "6,68,37.6,97.6";
  const memo = new Map();       // url -> { exp, data }
  const pending = new Map();    // url -> Promise (de-duplicates concurrent identical requests)
  let reloadNext = false;       // after a write, bypass every cache once
  const bust = () => { memo.clear(); try { for (const k of Object.keys(sessionStorage)) if (k.startsWith("dg-c:")) sessionStorage.removeItem(k); } catch {} reloadNext = true; };
  async function cachedJson(url, ttlMs) {
    const hit = memo.get(url);
    if (hit && hit.exp > Date.now()) return hit.data;
    try {
      const s = JSON.parse(sessionStorage.getItem("dg-c:" + url) || "null");
      if (s && s.exp > Date.now()) { memo.set(url, s); return s.data; }
    } catch {}
    if (pending.has(url)) return pending.get(url);
    const opts = reloadNext ? { cache: "reload" } : {};
    reloadNext = false;
    const p = fetch(url, opts).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(data => {
      const e = { exp: Date.now() + ttlMs, data };
      memo.set(url, e);
      if (memo.size > 40) memo.delete(memo.keys().next().value);
      if (data.clusters) { try { sessionStorage.setItem("dg-c:" + url, JSON.stringify(e)); } catch {} }
      return data;
    }).finally(() => pending.delete(url));
    pending.set(url, p);
    return p;
  }
  const floorTo = (v, s) => Math.floor(v / s + 1e-9) * s;
  const ceilTo = (v, s) => Math.ceil(v / s - 1e-9) * s;
  function viewUrl(b, z) {
    const flt = (showOld ? "" : `&since=${Math.floor((Date.now() - MONTH) / 3600000) * 3600000}`) + (photosOnly ? "&photos=1" : "");
    if (z < 11) return { url: `${API}/v1/potholes?bbox=${INDIA_BBOX}&zoom=5${flt}`, ttl: 300000 };
    const step = z >= 15 ? 0.05 : z >= 13 ? 0.1 : 0.4, zb = z >= 15 ? 15 : z >= 13 ? 13 : 11;
    const bbox = [floorTo(b.getSouth(), step), floorTo(b.getWest(), step), ceilTo(b.getNorth(), step), ceilTo(b.getEast(), step)]
      .map(v => v.toFixed(2)).join(",");
    return { url: `${API}/v1/potholes?bbox=${bbox}&zoom=${zb}${flt}`, ttl: 30000 };
  }
  let items = [], sortBy = "last", reqId = 0, timer;
  const load = (wait = 250) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const { url, ttl } = viewUrl(map.getBounds(), map.getZoom()), id = ++reqId;
      const slow = setTimeout(() => { if (id === reqId) say("Loading potholes…"); }, 400);
      try {
        const d = await cachedJson(url, ttl);
        if (id === reqId) render(d);
      } catch (e) {
        console.warn(e);
        if (id === reqId) say("Could not load potholes.", true);
      } finally { clearTimeout(slow); }
    }, wait);
  };
  const msg = document.getElementById("mapmsg");
  function say(text, retry) {
    msg.hidden = !text; msg.textContent = text || "";
    if (!retry) return;
    const b = document.createElement("button");
    b.type = "button"; b.textContent = "Try again"; b.onclick = () => load(0);
    msg.append(b);
  }

  // Spots not reported for a month are assumed fixed and hidden unless the visitor asks for them.
  const MONTH = 30 * 86400000;
  let showOld = new URLSearchParams(location.search).get("old") === "1";
  const isOld = it => Date.now() - Math.max(it.lastSeen, it.status === "confirmed" ? it.lastVerified || 0 : 0) > MONTH;
  const colorOf = it => (isOld(it) ? "#9aa0a6" : STATUS_COL[it.status]) || SEV_COL[it.maxSeverity] || "#d93025";

  // Filters are applied by the server, so they work the same zoomed out (areas) and zoomed in (single potholes).
  let photosOnly = new URLSearchParams(location.search).get("photos") === "1";
  const oldBtn = document.getElementById("f-old"), photoBtn = document.getElementById("f-photos");
  const showFilters = () => { oldBtn.setAttribute("aria-pressed", String(showOld)); photoBtn.setAttribute("aria-pressed", String(photosOnly)); };
  oldBtn.onclick = () => { showOld = !showOld; showFilters(); load(0); };
  photoBtn.onclick = () => { photosOnly = !photosOnly; showFilters(); load(0); };
  showFilters();

  const justReported = [];   // this visitor's own reports, shown at once while the shared data catches up
  const ownLayer = L.layerGroup().addTo(map);

  function drawOwn() {
    const cutoff = Date.now() - 90000;
    while (justReported.length && justReported[0].t < cutoff) justReported.shift();
    ownLayer.clearLayers();
    if (map.getZoom() < 11) return;
    for (const m of justReported) {
      L.circleMarker([m.lat, m.lon], { radius: 8, color: "#fff", weight: 2, fillColor: SEV_COL[m.sev] || "#d93025", fillOpacity: 0.9 })
        .bindTooltip("Your report: it shows up for everyone in a moment").addTo(ownLayer);
    }
  }

  // Zoomed out, the server sends one entry per ~39 x 20 km area. Areas closer than NEAR pixels are merged, so the map
  // draws tens of markers instead of thousands and none of them cover each other.
  const NEAR = 54;
  let grouped = { data: null, zoom: -1, groups: [] };
  function groupAreas(d, zoom) {
    if (grouped.data === d && grouped.zoom === zoom) return grouped.groups;
    const groups = [];
    for (const a of d.items.slice().sort((x, y) => y.cells - x.cells)) {
      const pt = map.project([a.lat, a.lon], zoom);
      let best = null, dist = NEAR;
      for (const g of groups) { const k = Math.hypot(g.pt.x - pt.x, g.pt.y - pt.y); if (k < dist) { dist = k; best = g; } }
      if (!best) groups.push(best = { pt, lat: a.lat, lon: a.lon, cells: 0, count: 0, photos: 0, sev: [0, 0, 0], areas: [] });
      best.cells += a.cells; best.count += a.count; best.photos += a.photoCells || 0;
      a.sev.forEach((n, i) => { best.sev[i] += n; });
      best.areas.push(a);
    }
    grouped = { data: d, zoom, groups };
    return groups;
  }
  const short = n => n < 1000 ? String(n) : (n < 10000 ? (n / 1000).toFixed(1).replace(".0", "") : Math.round(n / 1000)) + "k";
  const plural = (n, w) => `${fmt(n)} ${w}${n === 1 ? "" : "s"}`;
  function ring([minor, major, severe]) {
    const all = minor + major + severe || 1, a = severe / all * 100, b = a + major / all * 100;
    return `conic-gradient(${SEV_COL.SEVERE} 0 ${a}%,${SEV_COL.MAJOR} ${a}% ${b}%,${SEV_COL.MINOR} ${b}% 100%)`;
  }
  function openArea(areas) {
    const z = map.getZoom(), one = areas.length === 1;
    const b = L.latLngBounds(areas.map(a => [a.lat, a.lon]));
    map.setView(b.getCenter(), one ? 11 : Math.min(11, Math.max(z + 2, map.getBoundsZoom(b))));
  }

  const sevName = p => p.maxSeverity[0] + p.maxSeverity.slice(1).toLowerCase();
  let drawn = null, drawnSmall = false;
  function render(d) {
    items = d.items || [];
    say(!items.length && photosOnly ? "No potholes with photos here. Zoom out to find some." : d.truncated ? `Showing the ${fmt(items.length)} most recent. Zoom in to see all.` : "");
    if (d.clusters) {
      drawn = null;
      layer.clearLayers();
      const view = map.getBounds().pad(0.2);
      for (const g of groupAreas(d, map.getZoom())) {
        if (!view.contains([g.lat, g.lon])) continue;
        const size = Math.round(Math.min(58, 28 + Math.log10(g.cells) * 9));
        const icon = L.divIcon({ className: "", iconSize: [size, size],
          html: `<div class="cl" style="width:${size}px;height:${size}px;background:${ring(g.sev)}"><span>${short(g.cells)}</span></div>` });
        L.marker([g.lat, g.lon], { icon, alt: plural(g.cells, "pothole") })
          .bindTooltip(`${plural(g.cells, "pothole")}${photosOnly ? " with photos" : ""} · reported ${fmt(g.count)}×${!photosOnly && g.photos ? ` · ${fmt(g.photos)} with photos` : ""}`)
          .on("click", () => openArea(g.areas)).addTo(layer);
      }
    } else if (drawn !== d || drawnSmall !== map.getZoom() < 13) {   // panning inside already loaded tiles needs no redraw
      drawn = d; drawnSmall = map.getZoom() < 13;   // smaller dots while a whole city is in view
      layer.clearLayers();
      for (const p of items) {
        const r = Math.min(18, 5 + Math.sqrt(p.count) * 2.2) * (drawnSmall ? 0.6 : 1);
        L.circleMarker([p.lat, p.lon], {
          radius: r, color: "#fff", weight: drawnSmall ? 1 : 2, fillColor: colorOf(p), fillOpacity: p.status === "stale" ? 0.55 : 0.9,
          dashArray: p.status === "stale" ? "3 3" : null
        }).bindTooltip(() => `${sevName(p)} · reported ${p.count}× · ${ago(p.lastSeen)}${p.photos?.length ? " · 📷" : ""}`)
          .on("click", () => show(p)).addTo(layer);
      }
    }
    drawOwn();
    document.getElementById("hint").textContent = d.clusters
      ? "Numbers are potholes in that area; the ring shows how severe they are. Tap one to zoom in." + (showOld ? "" : " Spots with no report for a month are assumed fixed and hidden.")
      : "A bigger circle was reported more often." + (d.hidden ? ` ${plural(d.hidden, "spot")} with no report for a month ${d.hidden === 1 ? "is" : "are"} assumed fixed and hidden.` : "");
    document.querySelector(".tabs").hidden = !!d.clusters;
    const title = document.getElementById("list-title");
    title.hidden = !d.clusters; title.textContent = photosOnly ? "Areas with most photos" : "Areas with most potholes";
    d.clusters ? listAreas() : list();
  }

  const areaPlace = new Map();   // area id -> nearest known city or district
  function nearestPlace(a) {
    let p = areaPlace.get(a.id);
    if (p) return p;
    let best = Infinity;
    const k = Math.cos(a.lat * Math.PI / 180);
    for (const x of PLACES) { const m = (x.la - a.lat) ** 2 + ((x.lo - a.lon) * k) ** 2; if (m < best) { best = m; p = x; } }
    areaPlace.set(a.id, p);
    return p;
  }
  async function listAreas() {
    const ol = document.getElementById("items"), data = items;
    if (!items.length) { ol.innerHTML = `<li class="empty">Nothing to show with these filters.</li>`; return; }
    await loadPlaces();
    if (data !== items || !PLACES) return;
    const here = map.getBounds(), by = new Map();
    for (const a of items) {
      if (!here.contains([a.lat, a.lon])) continue;
      const p = nearestPlace(a), e = by.get(p) || { p, cells: 0, last: 0, areas: [] };
      e.cells += a.cells; e.last = Math.max(e.last, a.lastSeen); e.areas.push(a);
      by.set(p, e);
    }
    const top = [...by.values()].sort((a, b) => b.cells - a.cells).slice(0, 25);
    ol.innerHTML = top.map((e, i) => `<li data-i="${i}" tabindex="0"><span class="n">${i + 1}</span><span>${esc(e.p.n)}<br><small>${esc(e.p.s)} · latest ${ago(e.last)}</small></span><span class="c">${fmt(e.cells)}</span></li>`).join("")
      || `<li class="empty">No potholes in this view.</li>`;
    ol.querySelectorAll("li[data-i]").forEach(li => {
      li.onclick = () => openArea([top[+li.dataset.i].areas.reduce((m, a) => a.cells > m.cells ? a : m)]);
      li.onkeydown = ev => { if (ev.key === "Enter") li.onclick(); };
    });
  }

  function list() {
    const ol = document.getElementById("items");
    const here = map.getBounds();
    const pts = items.filter(i => here.contains([i.lat, i.lon]));
    if (!pts.length) {
      ol.innerHTML = `<li class="empty">${photosOnly ? "No potholes with photos in this view. Zoom out or turn off the photo filter." : (showOld ? "No potholes reported here yet. Ride here with the app and be the first change maker." : "No potholes reported here in the last month. Turn on “Include older spots” to see earlier ones.")}</li>`;
      return;
    }
    let arr = pts.slice();
    if (sortBy === "last") arr.sort((a, b) => b.lastSeen - a.lastSeen);
    if (sortBy === "count") arr.sort((a, b) => b.count - a.count);
    if (sortBy === "stale") arr = arr.filter(p => p.status === "stale").sort((a, b) => a.lastSeen - b.lastSeen);
    if (!arr.length) { ol.innerHTML = `<li class="empty">Nothing to verify here. 🎉</li>`; return; }
    ol.innerHTML = arr.slice(0, 60).map((p, i) =>
      `<li data-i="${pts.indexOf(p)}"><i class="dot" style="background:${colorOf(p)}"></i><span>${esc(p.road || sevName(p) + " pothole")}<br><small>${ago(p.lastSeen)} · ${plural(p.devices, "contributor")}</small></span><span class="c">${p.count}×</span></li>`).join("");
    ol.querySelectorAll("li[data-i]").forEach(li => li.onclick = () => { const p = pts[+li.dataset.i]; map.setView([p.lat, p.lon], Math.max(map.getZoom(), 16)); show(p); });
  }
  document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => {
    document.querySelectorAll(".tabs button").forEach(x => x.classList.toggle("on", x === b));
    sortBy = b.dataset.sort; list();
  });

  async function show(p) {
    stopPicking();
    const el = reportPanel("");
    const cm = p.source === "blr-potholes";
    const when = new Date(p.lastSeen).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    const statusText = isOld(p) && p.status !== "fixed"
      ? `No reports since ${when}, so we assume it was fixed${cm ? ` (community report from <a href="https://blr-potholes.pages.dev" target="_blank" rel="noopener">Bengaluru Live Pothole Map</a>)` : ""}. Still there? Tap “Still there” to bring it back.`
      : { active: "Active", stale: "Not reported for 7+ days – maybe fixed? Please verify", fixed: "Reported fixed", confirmed: "Verified still there" }[p.status] || p.status;
    const badge = isOld(p) && p.status !== "fixed" ? `<span class="badge stale">assumed fixed</span>` : `<span class="badge ${p.status}">${esc(p.status)}</span>`;
    el.innerHTML = `
      <h3 id="rp-title">${esc(p.road || "Pothole")} ${badge}</h3>
      <div class="meta">${statusText}</div>
      ${p.photos?.length ? `<a class="hero-photo" href="${esc(p.photos[p.photos.length - 1])}" target="_blank" rel="noopener"><img src="${esc(big(p.photos[p.photos.length - 1]))}" alt="Pothole photo"></a>` : ""}
      <div class="grid"><div><b>${p.count}×</b>reported</div><div><b>${p.devices}</b>${p.devices === 1 ? "contributor" : "contributors"}</div><div><b style="color:${SEV_COL[p.maxSeverity]}">${p.maxSeverity[0] + p.maxSeverity.slice(1).toLowerCase()}</b>worst</div></div>
      <div class="meta">Latest report ${ago(p.lastSeen)} · first seen ${new Date(p.firstSeen).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} · avg intensity ${p.avgScore}/100${p.marks ? ` · ${p.marks} manual mark${p.marks > 1 ? "s" : ""}` : ""}</div>
      ${p.photos?.length > 1 ? `<div class="photos">${p.photos.slice(0, -1).reverse().map(u => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(thumb(u))}" alt="Pothole photo" loading="lazy"></a>`).join("")}</div>` : ""}
      ${cm && !isOld(p) ? `<div class="meta">Includes community reports from <a href="https://blr-potholes.pages.dev" target="_blank" rel="noopener">Bengaluru Live Pothole Map</a></div>` : ""}
      <iframe loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="${embed(p.lat, p.lon)}" title="Google Maps"></iframe>
      <div class="btns">
        <a href="${gm(p.lat, p.lon)}" target="_blank" rel="noopener">${GM_ICON}Open in Google Maps</a>
        <a href="${sv(p.lat, p.lon)}" target="_blank" rel="noopener">${GM_ICON}Street View</a>
        <button class="yes" data-v="1">Still there</button><button class="no" data-v="0">Fixed</button>
      </div>
      <div class="who" id="who">Finding who maintains this road…</div>`;
    el.querySelectorAll("button[data-v]").forEach(b => b.onclick = async () => {
      const key = "dg-v-" + p.id;
      if (localStorage.getItem(key)) { b.textContent = "Thanks, already noted"; return; }
      b.disabled = true;
      try {
        const r = await fetch(`${API}/v1/potholes/${p.id}/verify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stillThere: b.dataset.v === "1" }) });
        const d = await r.json();
        localStorage.setItem(key, "1");
        b.textContent = "Thanks! Status: " + d.status;
        bust();
        load();
      } catch { b.textContent = "Try again"; b.disabled = false; }
    });
    try {
      const a = await (await fetch(`${API}/v1/authority?lat=${p.lat}&lon=${p.lon}`)).json();
      const pl = a.place || {}, au = a.authority || {}, rd = a.road || {};
      const road = rd.ref || rd.name || "This road";
      const kind = { NH: "National Highway", SH: "State Highway", MDR: "District road", URBAN: "City road", RURAL: "Rural road" }[rd.type] || "Road";
      const where = [pl.ward && "Ward " + (pl.wardNumber ? pl.wardNumber + " · " : "") + pl.ward, pl.city, pl.state].filter(Boolean).join(", ");
      document.getElementById("who").innerHTML =
        `<div><b>${esc(road)}</b> · ${kind}${where ? " · " + esc(where) : ""}</div>
         <div>Responsible: <b>${esc(au.name || "Ministry of Road Transport and Highways")}</b></div>
         ${au.portal ? `<div><a href="${esc(au.portal)}" target="_blank" rel="noopener">Complaint portal</a>${au.phone ? " · Helpline " + esc(au.phone) : ""}${au.twitter ? " · " + esc(au.twitter) : ""}</div>` : ""}
         ${a.legal ? `<div class="meta" style="margin-top:4px">${esc(a.legal)}</div>` : ""}`;
    } catch { document.getElementById("who").textContent = ""; }
  }

  // ---- report a pothole from the website (POST /v1/marks)
  const deviceId = (() => {
    let d = localStorage.getItem("dg-device");
    if (!d) { d = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)); localStorage.setItem("dg-device", d); }
    return d;
  })();
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : "w" + Date.now() + Math.random().toString(16).slice(2, 10));
  const inIndia = (la, lo) => la >= 6 && la <= 37.6 && lo >= 68 && lo <= 97.6;
  let pick = null, pickMarker = null, picking = false;

  const ReportCtl = L.Control.extend({
    onAdd() {
      const b = L.DomUtil.create("button", "reportbtn");
      b.type = "button";
      b.textContent = "＋ Report a pothole";
      L.DomEvent.on(b, "click", e => { L.DomEvent.stop(e); startReport(); });
      return b;
    }
  });
  new ReportCtl({ position: "bottomleft" }).addTo(map);

  // Report UI lives in a modal dialog; picking on the map temporarily hides it behind a banner.
  const modal = document.createElement("div");
  modal.className = "dg-modal"; modal.hidden = true;
  modal.innerHTML = `<div class="dg-dialog" role="dialog" aria-modal="true" aria-labelledby="rp-title"><button type="button" class="dg-x" aria-label="Close">×</button><div class="dg-body" id="rp-form"></div></div>`;
  document.body.appendChild(modal);
  modal.querySelector(".dg-x").onclick = endReport;
  modal.addEventListener("click", ev => { if (ev.target === modal) endReport(); });
  document.addEventListener("keydown", ev => { if (ev.key === "Escape" && !modal.hidden) endReport(); });
  const banner = L.DomUtil.create("div", "dg-banner", map.getContainer());
  banner.hidden = true;
  banner.innerHTML = `<span>Tap the pothole's spot on the map</span><button type="button">Cancel</button>`;
  L.DomEvent.disableClickPropagation(banner);
  banner.querySelector("button").onclick = () => { stopPicking(); pick ? showForm() : startReport(); };

  function reportPanel(html) {
    const el = modal.querySelector(".dg-body");
    el.innerHTML = html;
    modal.hidden = false;
    return el;
  }

  function startPicking() {
    picking = true;
    modal.hidden = true;
    banner.hidden = false;
    map.getContainer().classList.add("picking");
  }

  function stopPicking() {
    picking = false;
    banner.hidden = true;
    map.getContainer().classList.remove("picking");
  }

  function useMyLocation(btn) {
    if (!navigator.geolocation) { alert("Location is not available in this browser. Pick the spot on the map instead."); return; }
    btn.disabled = true; btn.textContent = "Locating…";
    navigator.geolocation.getCurrentPosition(
      p => setPick(p.coords.latitude, p.coords.longitude, true),
      () => { btn.disabled = false; btn.textContent = "◎ Use my current location"; alert("Could not get your location. Pick the spot on the map instead."); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  }

  function startReport() {
    stopPicking();
    if (pickMarker) { map.removeLayer(pickMarker); pickMarker = null; }
    pick = null;
    const el = reportPanel(`
      <h3 id="rp-title">Report a pothole</h3>
      <p class="meta">Where is it? Stand near the pothole and use your location, or pick the spot on the map.</p>
      <div class="dg-choices">
        <button type="button" id="rp-loc" class="yes">◎ Use my current location</button>
        <button type="button" id="rp-map">🗺 Pick on the map</button>
      </div>`);
    el.querySelector("#rp-loc").onclick = ev => useMyLocation(ev.currentTarget);
    el.querySelector("#rp-map").onclick = startPicking;
    el.querySelector("#rp-loc").focus();
  }

  function endReport() {
    stopPicking();
    if (pickMarker) { map.removeLayer(pickMarker); pickMarker = null; }
    pick = null;
    modal.hidden = true;
  }

  map.on("click", e => { if (picking) setPick(e.latlng.lat, e.latlng.lng, false); });

  function setPick(lat, lon, fly) {
    if (!inIndia(lat, lon)) { alert("Please pick a location in India."); return; }
    stopPicking();
    pick = { lat: +lat.toFixed(6), lon: +lon.toFixed(6) };
    if (pickMarker) pickMarker.setLatLng([pick.lat, pick.lon]);
    else pickMarker = L.marker([pick.lat, pick.lon]).addTo(map);
    map.setView([pick.lat, pick.lon], Math.max(map.getZoom(), fly ? 17 : map.getZoom()));
    showForm();
  }

  function showForm() {
    if (!pick) return;
    const f = reportPanel(`
      <h3 id="rp-title">Report a pothole</h3>
      <div class="meta">📍 ${pick.lat}, ${pick.lon} · <a href="${gm(pick.lat, pick.lon)}" target="_blank" rel="noopener">${GM_ICON}check in Google Maps</a> · <button type="button" class="linkbtn" id="rp-move">Change location</button></div>
      <div class="dg-label">How bad is it?</div>      <div class="sevpick">
        <label><input type="radio" name="rp-sev" value="MINOR"> Minor</label>
        <label><input type="radio" name="rp-sev" value="MAJOR" checked> Major</label>
        <label><input type="radio" name="rp-sev" value="SEVERE"> Severe</label>
      </div>
      <label class="rp-file">📷 Add a photo (recommended)<input id="rp-photo" type="file" accept="image/*" capture="environment"></label>
      <div id="rp-prev"></div>
      <textarea id="rp-note" maxlength="280" rows="2" placeholder="Note (optional), e.g. deep pothole, left lane"></textarea>
      <p class="hint">Your report, photo and note become public on this map (anonymous). Please avoid faces and number plates.</p>
      <div class="btns"><button type="button" id="rp-send" class="yes">Submit report</button><button type="button" id="rp-cancel">Cancel</button></div>
      <div id="rp-status" class="meta"></div>`);
    f.querySelector("#rp-photo").onchange = ev => {
      const file = ev.target.files && ev.target.files[0];
      f.querySelector("#rp-prev").innerHTML = file ? `<img src="${URL.createObjectURL(file)}" alt="" style="max-height:120px;border-radius:8px;margin-top:6px">` : "";
    };
    f.querySelector("#rp-send").onclick = submitReport;
    f.querySelector("#rp-cancel").onclick = endReport;
    f.querySelector("#rp-move").onclick = startPicking;
  }

  async function toJpegBase64(file) {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    let q = 0.8, data = c.toDataURL("image/jpeg", q);
    while (data.length > 2_000_000 && q > 0.4) { q -= 0.1; data = c.toDataURL("image/jpeg", q); }
    return data.split(",")[1];
  }

  async function submitReport() {
    const f = document.getElementById("rp-form"), st = f.querySelector("#rp-status"), btn = f.querySelector("#rp-send");
    btn.disabled = true; st.textContent = "Uploading…";
    try {
      const body = { id: newId(), t: Date.now(), lat: pick.lat, lon: pick.lon,
        severity: (f.querySelector('input[name="rp-sev"]:checked') || {}).value || "MAJOR",
        note: f.querySelector("#rp-note").value.trim().slice(0, 280) };
      const file = f.querySelector("#rp-photo").files[0];
      if (file) body.photo = await toJpegBase64(file);
      const r = await fetch(`${API}/v1/marks`, { method: "POST",
        headers: { "Content-Type": "application/json", "X-App": "web", "X-App-Version": "1", "X-Device": deviceId },
        body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "HTTP " + r.status);
      const at = { lat: pick.lat, lon: pick.lon };
      if (pickMarker) { map.removeLayer(pickMarker); pickMarker = null; }
      pick = null;
      reportPanel(`<h3 id="rp-title">Thank you, change maker! 🙏</h3>
        <div class="meta">Your pothole is on the map${d.photoUrl ? " with your photo" : ""}. Share it so the responsible office sees it.</div>
        <div class="btns"><a href="${gm(at.lat, at.lon)}" target="_blank" rel="noopener">${GM_ICON}Open in Google Maps</a>
        <button type="button" id="rp-again">Report another</button><button type="button" id="rp-done">Done</button></div><div class="who" id="who">Finding who maintains this road…</div>`);
      document.getElementById("rp-again").onclick = startReport;
      document.getElementById("rp-done").onclick = endReport;
      map.setView([at.lat, at.lon], Math.max(map.getZoom(), 16));
      justReported.push({ lat: at.lat, lon: at.lon, sev: body.severity, t: Date.now() });
      bust();
      load();
      try {
        const a = await (await fetch(`${API}/v1/authority?lat=${at.lat}&lon=${at.lon}`)).json();
        const au = a.authority || {}, rd = a.road || {};
        const subject = encodeURIComponent(`Pothole report at ${rd.ref || rd.name || "this road"}${a.place && a.place.city ? ", " + a.place.city : ""}`);
        const bodyTxt = encodeURIComponent(`Dear Respected Government (${au.name || "Ministry of Road Transport and Highways"}),\n\nI am reporting a pothole at ${at.lat}, ${at.lon}:\n${gm(at.lat, at.lon)}\n\n${a.legal || ""}\n\nPlease inspect and repair it, and acknowledge this report.\n\nRegards,\nA tax-paying citizen\n\nLive pothole map: https://deargormint.com/map`);
        const to = (au.to || []).join(","), cc = (au.cc || []).join(",");
        document.getElementById("who").innerHTML = `<div>Responsible: <b>${esc(au.name || "Ministry of Road Transport and Highways")}</b></div>
          <div class="btns"><a href="mailto:${to}?cc=${encodeURIComponent(cc)}&subject=${subject}&body=${bodyTxt}">✉️ Email the authority</a>${au.portal ? `<a href="${esc(au.portal)}" target="_blank" rel="noopener">Complaint portal</a>` : ""}</div>`;
      } catch { document.getElementById("who").textContent = ""; }
    } catch (e) {
      st.textContent = "Could not submit: " + e.message;
      btn.disabled = false;
    }
  }

  const hdr = document.getElementById("hdr-report");
  if (hdr) hdr.onclick = startReport;
  if (q.get("report")) startReport();
  window.addEventListener("message", ev => { if (ev.origin === location.origin && ev.data === "dg-report") startReport(); });

  map.on("moveend", () => load());
  load(0);
})();
