import { html } from "/next/ui.js?v=1";
import { configured, mock, json, index, districtOf } from "/next/data.js?v=3";
import { get, scope } from "/next/api.js?v=14";
import { toast, esc } from "/next/ui.js?v=1";
let map,
  manifest,
  archives = {},
  view = "admin",
  measure = "spend",
  selected = "IN",
  selectedPath = ["IN"],
  selectedUnit = { id: "IN", path: ["IN"] },
  ready = false,
  pick = false,
  points = [],
  street = false,
  stats = {},
  labelItems = [],
  hover,
  legend,
  wardLookup = {},
  statsRun = 0,
  masked = "",
  intro = false;
const listeners = new Set();
const mapNode = () => document.querySelector("#map");
export const subscribe = (f) => {
  listeners.add(f);
  return () => listeners.delete(f);
};
const emit = (k, v) => listeners.forEach((f) => f(k, v));
export const getMap = () => map;
export const currentView = () => view;
const ramp = ["#17343b", "#28565b", "#4d7775", "#7d9a80", "#c49a55", "#ffb020", "#ffe1a3"];
const noData = "#17272d";
const base = {
  version: 8,
  projection: { type: "globe" },
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {},
  // On the globe the background is the land; it darkens towards street level.
  layers: [
    {
      id: "background",
      type: "background",
      paint: { "background-color": ["interpolate", ["linear"], ["zoom"], 1, "#2b4a47", 3.6, "#142024", 6, "#0b1116"] },
    },
  ],
};
const prefixes = {
  states: "S",
  districts: "D",
  subdistricts: "T",
  panchayats: "G",
  villages: "V",
  wards: "W",
  pc: "P",
  ac: "A",
};
function featureId(layer, f) {
  const m = manifest?.[layer];
  if (!m) return "";
  if (f.uid) return /^[UW]\d/.test(f.uid) ? f.uid : "";
  if (m.lookup && f[m.lookupKey]) {
    const code = wardLookup[f[m.lookupKey]];
    if (!code || !f[m.wardProp]) return "";
    return "W" + code + "-" + f[m.wardProp];
  }
  if (m.idTemplate) return m.idTemplate.replace(/\{([^}]+)\}/g, (_, k) => f[k] ?? "");
  const raw = f[m.idProp] ?? f.code ?? f.id;
  return raw == null ? "" : prefixes[layer] + raw;
}
function expression(layer) {
  const m = manifest?.[layer];
  if (layer === "wards") return ["get", "uid"];
  if (m?.idTemplate) {
    const parts = m.idTemplate.split(/(\{[^}]+\})/);
    return [
      "concat",
      ...parts.filter(Boolean).map((x) => (x.startsWith("{") ? ["to-string", ["get", x.slice(1, -1)]] : x)),
    ];
  }
  return [
    "concat",
    prefixes[layer],
    ["to-string", ["coalesce", ["get", m?.idProp || "id"], ["get", "code"], ["get", "id"], 0]],
  ];
}
function file(layer) {
  const m = manifest?.[layer];
  if (!m) return "";
  let f = m.file;
  if (mock() && !new URLSearchParams(location.search).get("real")) {
    const names = {
      states: "states/LGD_States.pmtiles",
      districts: "districts/LGD_Districts.pmtiles",
      subdistricts: "subdistricts/LGD_Subdistricts.pmtiles",
      panchayats: "panchayats/LGD_Panchayats.pmtiles",
      villages: "villages/LGD_Villages.pmtiles",
      wards: "urban/SBM_Wards.pmtiles",
      pc: "constituencies/LGD_Parliament_Constituencies.pmtiles",
      ac: "constituencies/LGD_Assembly_Constituencies.pmtiles",
    };
    return new URL("/devtiles/" + (names[layer] || f), location.origin).href;
  }
  return configured("DATA")
    ? new URL(configured("DATA") + "/v1/" + (f.startsWith("tiles/") ? f : "tiles/" + f), location.origin).href
    : "";
}
async function archive(layer) {
  if (archives[layer]) return archives[layer];
  if (!window.pmtiles || !file(layer)) return null;
  const p = new pmtiles.PMTiles(file(layer));
  archives[layer] = p;
  return p;
}
function indiaZoom() {
  const w = mapNode()?.clientWidth || 1000;
  return w < 500 ? 2.75 : w < 700 ? 3.1 : 3.6;
}
function indiaCenter() {
  return (mapNode()?.clientWidth || 1000) < 500 ? [82.5, 18] : [81, 22];
}
function minimum(layer) {
  return layer === "districts"
    ? 0
    : layer === "subdistricts"
      ? 7
      : layer === "panchayats"
        ? 7
        : layer === "villages" || layer === "wards"
          ? 12
          : layer === "ac"
            ? 5
            : 0;
}
async function boundary(layer) {
  if (!map || !manifest?.[layer] || !file(layer)) return;
  const m = manifest[layer],
    url = file(layer),
    source = "nx-" + layer;
  if (map.getSource(source)) return;
  try {
    if (!window.pmtiles) return;
    const p = await archive(layer),
      h = await p.getHeader();
    if (!h) return;
    if (!window._nxProtocol) {
      maplibregl.addProtocol("pmtiles", new pmtiles.Protocol().tile);
      window._nxProtocol = true;
    }
    map.addSource(source, {
      type: "vector",
      url: "pmtiles://" + url,
      minzoom: m.minzoom || 0,
      maxzoom: m.maxzoom || 14,
    });
    const sl = m.sourceLayer || layer,
      id = expression(layer),
      min = minimum(layer);
    map.addLayer({
      id: source + "-fill",
      type: "fill",
      source,
      "source-layer": sl,
      minzoom: min,
      paint: { "fill-color": "#20383b", "fill-opacity": layer === "districts" ? 0.15 : 0.12 },
    });
    if (layer === "districts" || layer === "states" || layer === "panchayats") {
      map.addLayer({
        id: source + "-3d",
        type: "fill-extrusion",
        source,
        "source-layer": sl,
        minzoom: layer === "panchayats" ? 7 : 0,
        filter: layer === "districts" ? ["has", m.idProp || "id"] : ["==", id, ""],
        paint: {
          "fill-extrusion-color": noData,
          "fill-extrusion-height": 0,
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.86,
          "fill-extrusion-vertical-gradient": true,
          "fill-extrusion-height-transition": { duration: 750 },
          "fill-extrusion-color-transition": { duration: 650 },
        },
      });
    }
    map.addLayer({
      id: source + "-line",
      type: "line",
      source,
      "source-layer": sl,
      minzoom: min,
      paint: {
        "line-color": layer === "states" ? "#8aa399" : layer === "districts" ? "#607e75" : "#607e75",
        "line-width": layer === "states" ? 1.1 : 0.6,
        "line-opacity": layer === "states" ? 0.8 : 0.55,
      },
    });
    map.addLayer({
      id: source + "-active",
      type: "line",
      source,
      "source-layer": sl,
      minzoom: min,
      filter: ["==", id, ""],
      paint: { "line-color": "#ffb020", "line-width": 2.8, "line-opacity": 1 },
    });
    if (selected[0] === prefixes[layer]) map.setFilter(source + "-active", ["==", id, selected]);
    const hoverFn = (e) => {
      const f = e.features?.[0];
      if (!f || !hover) return;
      const p = f.properties || {},
        id = featureId(layer, p),
        v = stats[id];
      hover.innerHTML = html`<strong>${esc(p[m.nameProp] || p.name || "Place")}</strong>
        <small
          >${v == null
            ? "No open data yet"
            : measure === "spend"
              ? "Rs " + (v / 1e7).toFixed(2) + " crore"
              : measure === "done"
                ? v + " completed"
                : v + " open issues"}</small
        >`;
      hover.style.left = Math.min(e.point.x + 15, mapNode().clientWidth - 190) + "px";
      hover.style.top = Math.max(10, e.point.y - 38) + "px";
      hover.hidden = false;
    };
    map.on("mousemove", source + "-fill", hoverFn);
    if (layer === "districts" || layer === "panchayats") map.on("mousemove", source + "-3d", hoverFn);
    map.on("mouseleave", source + "-fill", () => {
      if (hover) hover.hidden = true;
    });
    if (layer === "districts" || layer === "panchayats") {
      paint();
      dim();
    }
    if (layer === "panchayats") {
      if (map.getLayer("nx-subdistricts-line")) map.moveLayer("nx-subdistricts-line");
      if (map.getLayer("nx-districts-active")) map.moveLayer("nx-districts-active");
    }
  } catch {}
}
function quantiles() {
  const values = Object.entries(stats)
    .filter(([key]) =>
      selected.startsWith("D") || selected.startsWith("T") ? key.startsWith("G") : key.startsWith("D"),
    )
    .map(([, value]) => value)
    .filter((x) => Number.isFinite(x) && x > 0)
    .sort((a, b) => a - b);
  if (!values.length) return [];
  return Array.from(
    { length: 6 },
    (_, i) => values[Math.min(values.length - 1, Math.floor(((i + 1) * values.length) / 7))],
  );
}
function paint() {
  if (!map || !manifest) return;
  const q = quantiles(),
    id = expression("districts");
  if (map.getLayer("nx-districts-3d")) {
    const color = ["match", id],
      height = ["match", id];
    for (const [k, v] of Object.entries(stats)) {
      if (!Number.isFinite(v) || v <= 0) continue;
      let n = q.findIndex((x) => v <= x);
      if (n < 0) n = 6;
      color.push(k, ramp[n]);
      height.push(
        k,
        Math.min(
          300000,
          (7500 + Math.sqrt(Math.min(1.2, v / Math.max(q.at(-1) || 1, 1))) * 22500) *
            2 ** Math.max(0, 6 - Math.max(map.getZoom(), indiaZoom())),
        ),
      );
    }
    color.push(noData);
    height.push(0);
    map.setPaintProperty("nx-districts-3d", "fill-extrusion-color", color);
    map.setPaintProperty("nx-districts-3d", "fill-extrusion-height", height);
    map.setLayoutProperty("nx-districts-3d", "visibility", view === "admin" ? "visible" : "none");
  }
  if (map.getLayer("nx-panchayats-3d")) {
    const color = ["match", expression("panchayats")],
      height = ["match", expression("panchayats")];
    for (const [key, value] of Object.entries(stats)) {
      if (!key.startsWith("G") || !Number.isFinite(value) || value <= 0) continue;
      let rank = q.findIndex((x) => value <= x);
      if (rank < 0) rank = 6;
      color.push(key, ramp[rank]);
      height.push(key, 1500 + Math.sqrt(Math.min(1.2, value / Math.max(q.at(-1) || 1, 1))) * 9000);
    }
    color.push(noData);
    height.push(0);
    map.setPaintProperty("nx-panchayats-3d", "fill-extrusion-color", color);
    map.setPaintProperty("nx-panchayats-3d", "fill-extrusion-height", height);
  }
  if (legend) {
    legend.hidden = /^[GVWUPA]/.test(selected) || view !== "admin"; // single places have no shades to explain
    legend.innerHTML = html`<span
        >${measure === "spend" ? "Panchayat works spend" : measure === "done" ? "Works completed" : "Open issues"}</span
      >
      <div>${ramp.map((c) => html`<i style="background:${c}"></i>`).join("")}</div>
      <small
        >${q.length
          ? measure === "spend"
            ? "Rs crore: " + q.map((x) => (x / 1e7).toFixed(x >= 1e8 ? 0 : 1)).join(" / ")
            : q.map((x) => Math.round(x)).join(" / ")
          : "No open data yet"}
        · ${measure === "spend" || measure === "done" ? "to 2024" : "current"}</small
      >`;
  }
}
async function loadStats() {
  const run = ++statsRun;
  const found = {};
  try {
    if (measure === "open") {
      const j = await get(scope("/v2/map?parent=" + encodeURIComponent(selected), selected, { path: selectedPath }));
      for (const [k, v] of Object.entries(j.children || {})) found[k] = v.open || 0;
      // The country view draws districts, so each shows the number of its state.
      if (selected === "IN") for (const row of (await index()).districts) found[row[0]] = found[row[2]] || 0;
    } else {
      const j = await json("works/index.json");
      for (const [k, v] of Object.entries(j.districts || {})) found[k] = measure === "spend" ? v.cost : v.done;
      const d = districtOf(selected, selectedPath);
      if (d) {
        const x = await json("works/" + d + ".json").catch(() => null);
        for (const [k, v] of Object.entries(x?.byUnit || {})) found[k] = measure === "spend" ? v.cost : v.done;
      }
    }
  } catch {}
  if (run !== statsRun) return; // a newer place or measure was chosen meanwhile
  stats = found;
  paint();
}
function drawLabels() {
  if (!map || !labelItems.length || intro || map.isMoving()) return;
  let host = document.querySelector("#map-labels");
  if (!host) {
    host = document.createElement("div");
    host.id = "map-labels";
    document.querySelector(".map-area").append(host);
  }
  host.innerHTML = "";
  const used = [];
  for (const x of labelItems) {
    if (x.lat == null || x.lon == null) continue;
    const p = map.project([x.lon, x.lat]);
    if (p.x < 15 || p.y < 90 || p.x > mapNode().clientWidth - 70 || p.y > mapNode().clientHeight - 130) continue;
    if (used.some((y) => Math.abs(y[0] - p.x) < 75 && Math.abs(y[1] - p.y) < 25)) continue;
    used.push([p.x, p.y]);
    const e = document.createElement("span");
    e.textContent = x.name;
    e.style.left = p.x + "px";
    e.style.top = p.y + "px";
    host.append(e);
    if (used.length >= (mapNode().clientWidth < 500 ? 12 : mapNode().clientWidth < 700 ? 18 : 24)) break;
  }
}
async function labels() {
  if (!map || !ready) return;
  try {
    const i = await index();
    let list = i.states.map((a) => ({ id: a[0], name: a[1], lat: a[2], lon: a[3], kind: "state" }));
    const d = i.districts.map((a) => ({ id: a[0], name: a[1], lat: a[3], lon: a[4], state: a[2] }));
    if (selected.startsWith("S")) list = d.filter((x) => x.state === selected);
    else if (selected.startsWith("D")) {
      const q = await json("d/" + selected + ".json").catch(() => ({ units: [] }));
      list = (q.units || [])
        .filter((x) => x[0].startsWith("T") || x[0].startsWith("U"))
        .map((x) => ({ id: x[0], name: x[1], lat: x[3], lon: x[4] }));
    } else if (map.getZoom() > 5.5) list = d.map((x) => ({ ...x, kind: "district" }));
    labelItems = list;
    drawLabels();
  } catch {}
}
function dim() {
  if (!map) return;
  if (map.getLayer("nx-districts-3d")) {
    if (selected.startsWith("S"))
      map.setFilter("nx-districts-3d", ["==", ["get", "state_lgd"], Number(selected.slice(1))]);
    else if (selected.startsWith("D")) map.setFilter("nx-districts-3d", ["==", expression("districts"), ""]);
    else if (selected !== "IN") map.setFilter("nx-districts-3d", ["==", expression("districts"), ""]);
    else map.setFilter("nx-districts-3d", ["has", manifest?.districts?.idProp || "dist_lgd"]);
    if (selected.startsWith("S"))
      map.setPaintProperty("nx-districts-3d", "fill-extrusion-opacity", [
        "match",
        ["get", "state_lgd"],
        Number(selected.slice(1)),
        0.9,
        0.15,
      ]);
    else if (selected.startsWith("D"))
      map.setPaintProperty("nx-districts-3d", "fill-extrusion-opacity", [
        "match",
        expression("districts"),
        selected,
        0.9,
        0.15,
      ]);
    else map.setPaintProperty("nx-districts-3d", "fill-extrusion-opacity", selected === "IN" ? 0.86 : 0.15);
  }
  if (map.getLayer("nx-panchayats-3d")) {
    if (selected.startsWith("D"))
      map.setFilter("nx-panchayats-3d", ["==", ["get", "dt_lgd"], Number(selected.slice(1))]);
    else if (selected.startsWith("T"))
      map.setFilter("nx-panchayats-3d", ["==", ["get", "sdt_lgd"], Number(selected.slice(1))]);
    else map.setFilter("nx-panchayats-3d", ["==", expression("panchayats"), ""]);
  }
  for (const l of ["states", "districts", "subdistricts", "panchayats", "villages", "wards"]) {
    const s = "nx-" + l;
    if (!map.getLayer(s + "-fill")) continue;
    const p = selected.startsWith(prefixes[l]);
    if (map.getLayer(s + "-fill")) {
      map.setPaintProperty(
        s + "-fill",
        "fill-opacity",
        selected === "IN" ? (l === "districts" ? 0.15 : 0.12) : p ? 0.2 : 0.06,
      );
      if (p && manifest[l])
        map.setPaintProperty(s + "-fill", "fill-color", ["match", expression(l), selected, "#ffb020", "#20383b"]);
    }
    if (map.getLayer(s + "-line"))
      map.setPaintProperty(
        s + "-line",
        "line-opacity",
        selected === "IN" ? (l === "states" ? 0.8 : 0.45) : p ? 0.8 : 0.2,
      );
  }
}
async function mask() {
  // Runs whenever the map is idle; changing the map makes it busy again, so do each place and zoom only once.
  const current = selected + ":" + Math.floor(map?.getZoom() || 0);
  if (masked === current) return;
  if (!map || selected === "IN") {
    masked = current;
    if (map.getLayer("nx-mask")) map.setLayoutProperty("nx-mask", "visibility", "none");
    return;
  }
  const layer = selected.startsWith("S")
    ? "states"
    : selected.startsWith("D")
      ? "districts"
      : selected.startsWith("G")
        ? "panchayats"
        : selected.startsWith("T")
          ? "subdistricts"
          : selected.startsWith("W")
            ? "wards"
            : selected.startsWith("V")
              ? "villages"
              : "";
  if (!layer || !map.getSource("nx-" + layer)) return;
  const m = manifest[layer];
  const fs = map.querySourceFeatures("nx-" + layer, {
    sourceLayer: m.sourceLayer,
    filter: ["==", expression(layer), selected],
  });
  const f = fs.find((x) => x.geometry);
  if (!f) return;
  let holes =
    f.geometry.type === "Polygon"
      ? f.geometry.coordinates
      : f.geometry.type === "MultiPolygon"
        ? f.geometry.coordinates.flat()
        : [];
  holes = holes.map((r) => {
    let a = 0;
    for (let i = 0; i < r.length - 1; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
    return a > 0 ? r.slice().reverse() : r;
  });
  if (!holes.length) return;
  const outer = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85],
  ];
  const geo = { type: "Feature", geometry: { type: "Polygon", coordinates: [outer, ...holes] }, properties: {} };
  if (map.getSource("nx-mask")) map.getSource("nx-mask").setData(geo);
  else {
    map.addSource("nx-mask", { type: "geojson", data: geo });
    map.addLayer(
      { id: "nx-mask", type: "fill", source: "nx-mask", paint: { "fill-color": "#071015", "fill-opacity": 0.5 } },
      map.getLayer("nx-labels") ? "nx-labels" : undefined,
    );
  }
  map.setLayoutProperty("nx-mask", "visibility", "visible");
  masked = current;
}
let worldStyle;
async function streetStyle(globe = false) {
  try {
    if (!worldStyle)
      worldStyle = fetch("https://tiles.openfreemap.org/styles/dark", { signal: AbortSignal.timeout(4000) }).then(
        (r) => (r.ok ? r.json() : null),
      );
    const s = await worldStyle;
    if (!s) return;
    for (const [k, v] of Object.entries(s.sources || {})) {
      const id = "ofm-" + k;
      if (!map.getSource(id)) map.addSource(id, v);
    }
    const before = map.getStyle().layers.find((l) => l.id.startsWith("nx-"))?.id;
    for (const l of s.layers || []) {
      if (globe && !(l.type === "fill" && l["source-layer"] === "water")) continue;
      if (
        l.type === "background" ||
        /boundary|admin|border|country|continent/i.test(l.id + " " + (l["source-layer"] || ""))
      )
        continue;
      const x = { ...l, id: (globe ? "globe-" : "ofm-") + l.id };
      if (map.getLayer(x.id)) continue;
      if (x.source) x.source = "ofm-" + x.source;
      if (x.type === "symbol") x.minzoom = Math.max(x.minzoom || 0, 7);
      if (globe) {
        x.minzoom = 0;
        x.maxzoom = 7;
        x.paint = {
          "fill-color": ["interpolate", ["linear"], ["zoom"], 1, "#0c2a3c", 3.6, "#0a171e", 6, "#081116"],
          "fill-antialias": false,
        };
      }
      try {
        map.addLayer(x, before);
      } catch {}
    }
  } catch {}
}
// One click means one place: what is drawn on top wins, and the country view opens states before districts.
function choose(e) {
  const order = ["panchayats-3d", "districts-3d", "wards-fill", "panchayats-fill", "villages-fill", "subdistricts-fill"]
    .concat(["ac-fill", "pc-fill", "districts-fill", "states-fill"])
    .map((name) => "nx-" + name)
    .filter((name) => map.getLayer(name));
  const hits = map.queryRenderedFeatures(e.point, { layers: order });
  for (const name of order) {
    const hit = hits.find((f) => f.layer.id === name);
    if (!hit) continue;
    const layer = name.slice(3).replace(/-(3d|fill)$/, "");
    const p = hit.properties || {};
    if (selected === "IN" && layer === "districts" && p.state_lgd)
      return emit("feature", { id: "S" + p.state_lgd, name: p.stname || "State" });
    const code = p.dt_lgd || p.dist_lgd || p.Dist_LGD;
    const district = p.did || (code ? "D" + code : "");
    const id = featureId(layer, p) || district;
    if (id) return emit("feature", { id, name: p[manifest[layer].nameProp] || p.name || "Place", district });
  }
}
export async function init() {
  if (!window.maplibregl) {
    toast("Map unavailable. Browse places in the list.");
    return;
  }
  try {
    map = new maplibregl.Map({
      container: "map",
      style: base,
      center: [38, 14],
      zoom: (mapNode()?.clientWidth || 1000) < 500 ? 1 : 1.9,
      pitch: 0,
      bearing: 0,
      antialias: true,
      attributionControl: false,
      maxZoom: 18,
      minZoom: 0,
    });
    map.once("style.load", () => {
      streetStyle(true);
      if (map.setSky) {
        try {
          map.setSky({
            "sky-color": "#071019",
            "horizon-color": "#24464b",
            "fog-color": "#0b1116",
            "sky-horizon-blend": 0.5,
            "horizon-fog-blend": 0.4,
            "fog-ground-blend": 0.2,
            "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 2, 0.9, 3.4, 0.3, 7, 0],
          });
        } catch {}
      }
    });
    hover = document.createElement("div");
    hover.className = "map-tooltip";
    hover.hidden = true;
    mapNode().append(hover);
    legend = document.createElement("div");
    legend.className = "map-legend";
    document.querySelector(".map-area").append(legend);
    map.on("load", async () => {
      ready = true;
      intro =
        selected === "IN" &&
        !matchMedia("(prefers-reduced-motion: reduce)").matches &&
        !sessionStorage.getItem("nx-visited");
      try {
        manifest = await json("tiles.json");
        wardLookup = await json("census-to-lgd.json").catch(() => ({}));
        await boundary("districts");
        await boundary("states");
      } catch {}
      select(selectedUnit);
      if (selected !== "IN") return;
      if (intro) {
        sessionStorage.setItem("nx-visited", "1");
        setTimeout(() => {
          intro = false;
          if (selected === "IN")
            map.flyTo({
              center: indiaCenter(),
              zoom: indiaZoom(),
              pitch: 48,
              bearing: -8,
              duration: 5200,
              curve: 1.1,
              essential: true,
            });
        }, 1400);
      } else map.jumpTo({ center: indiaCenter(), zoom: indiaZoom(), pitch: 48, bearing: -8 });
    });
    map.on("movestart", () => document.querySelector("#map-labels")?.replaceChildren());
    map.on("moveend", drawLabels);
    map.on("zoomend", () => {
      const z = map.getZoom();
      labels();
      paint();
      if (z > 7) boundary("subdistricts");
      if (z > 7) boundary("panchayats");
      if (z > 12) {
        boundary("villages");
        boundary("wards");
      }
      if (z > 7 && !street) {
        street = true;
        streetStyle();
      }
    });
    map.on("idle", () => {
      mask();
    });
    map.on("click", (e) => {
      if (!pick) return choose(e);
      if (pick) {
        points.push([e.lngLat.lat, e.lngLat.lng]);
        emit("point", points);
        drawPoints();
      }
    });
    map.on("error", (e) => {
      if (e.error?.message?.includes("WebGL")) toast("Map unavailable. Browse places in the list.");
    });
    new ResizeObserver(() => {
      map?.resize();
      requestAnimationFrame(() => map?.resize());
    }).observe(mapNode());
  } catch {}
}
export async function select(u) {
  selected = u?.id || "IN";
  selectedPath = u?.path || ["IN"];
  selectedUnit = u || { id: "IN", path: ["IN"] };
  if (!ready || !map) return;
  masked = "";
  if (map.getLayer("nx-mask")) map.setLayoutProperty("nx-mask", "visibility", "none");
  if (intro && selected === "IN") {
    // The opening flight moves the camera.
  } else if (u?.bbox) {
    map.fitBounds(u.bbox, {
      padding: { top: 100, bottom: 120, left: 90, right: 90 },
      duration: 900,
      maxZoom: u.id.startsWith("G") ? 12 : 10,
      pitch: u.id.startsWith("S") ? 48 : u.id.startsWith("D") ? 38 : 35,
      essential: true,
    });
  } else if (u?.lat && u?.lon)
    map.flyTo({
      center: u.id === "IN" ? indiaCenter() : [u.lon, u.lat],
      zoom:
        u.id.startsWith("G") || u.id.startsWith("V") || u.id.startsWith("W") || u.id.startsWith("U")
          ? 12
          : u.id.startsWith("B") || u.id.startsWith("T")
            ? 10
            : u.id.startsWith("D")
            ? 8
            : u.id.startsWith("S")
              ? 5.4
              : indiaZoom(),
      pitch: u.id === "IN" || u.id.startsWith("S") ? 48 : u.id.startsWith("D") ? 38 : 35,
      bearing: u.id === "IN" ? -8 : 0,
      duration: 900,
      essential: true,
    });
  for (const layer of Object.keys(prefixes)) {
    const m = manifest?.[layer];
    if (!m || !map.getLayer("nx-" + layer + "-active")) continue;
    map.setFilter("nx-" + layer + "-active", ["==", expression(layer), selected]);
  }
  dim();
  labels();
  loadStats();
  setTimeout(() => map?.triggerRepaint(), 200);
  if (selected.startsWith("D") || selected.startsWith("T")) {
    boundary("subdistricts");
    boundary("panchayats");
  }
  if (selected.startsWith("G")) boundary("panchayats");
  if (selected.startsWith("W")) boundary("wards");
  if (selected.startsWith("V")) boundary("villages");
}
export async function setView(v) {
  view = v;
  await Promise.all((v === "admin" ? ["states", "districts"] : ["pc", "ac"]).map(boundary));
  if (!map) return;
  for (const l of Object.keys(prefixes))
    for (const x of ["fill", "line", "active", "3d"]) {
      const n = "nx-" + l + "-" + x;
      if (map.getLayer(n))
        map.setLayoutProperty(
          n,
          "visibility",
          (v === "admin" ? !["pc", "ac"].includes(l) : ["pc", "ac"].includes(l)) ? "visible" : "none",
        );
    }
  paint();
}
export async function setMeasure(v) {
  measure = v;
  await loadStats();
  paint();
}
export async function mapStats() {
  await loadStats();
}
export function zoom(d) {
  if (map) map.zoomTo(map.getZoom() + d, { duration: 400 });
}
export function reset() {
  if (map) map.flyTo({ center: indiaCenter(), zoom: indiaZoom(), pitch: 48, bearing: -8, duration: 900 });
}
function pointFeature(p) {
  return { type: "Feature", geometry: { type: "Point", coordinates: [p[1], p[0]] }, properties: {} };
}
function drawPoints() {
  if (!map || !ready) return;
  const data = { type: "FeatureCollection", features: points.map(pointFeature) };
  if (map.getSource("nx-points")) map.getSource("nx-points").setData(data);
  else {
    map.addSource("nx-points", { type: "geojson", data });
    map.addLayer({
      id: "nx-points",
      type: "circle",
      source: "nx-points",
      paint: {
        "circle-radius": 6,
        "circle-color": "#ffb020",
        "circle-stroke-color": "#111619",
        "circle-stroke-width": 2,
      },
    });
  }
  if (points.length === 4) {
    const coords = [points[0], points[2], points[3], points[1], points[0]].map((x) => [x[1], x[0]]);
    const geo = { type: "Feature", geometry: { type: "Polygon", coordinates: [coords] }, properties: {} };
    if (map.getSource("nx-stretch")) map.getSource("nx-stretch").setData(geo);
    else {
      map.addSource("nx-stretch", { type: "geojson", data: geo });
      map.addLayer({
        id: "nx-stretch",
        type: "fill",
        source: "nx-stretch",
        paint: { "fill-color": "#ffb020", "fill-opacity": 0.25 },
      });
    }
  }
}
export function picking(on) {
  pick = on;
  points = [];
  drawPoints();
  if (map) map.getCanvas().style.cursor = on ? "crosshair" : "";
}
export function showGeo(geo) {
  if (!geo) return;
  points = Object.values({ a: geo.startLeft, b: geo.startRight, c: geo.endLeft, d: geo.endRight }).filter(Boolean);
  if (geo.point) points = [geo.point];
  drawPoints();
  if (geo.point && map) map.flyTo({ center: [geo.point[1], geo.point[0]], zoom: 15 });
}
export function clearGeo() {
  points = [];
  drawPoints();
}

function reader(bytes) {
  return {
    b: bytes,
    p: 0,
    var() {
      let v = 0,
        m = 1;
      while (this.p < this.b.length) {
        let n = this.b[this.p++];
        v += (n & 127) * m;
        if (n < 128) return v;
        m *= 128;
      }
      return v;
    },
    signed() {
      const n = this.var();
      return n & 1 ? -(n >> 1) : n >> 1;
    },
    fields(fn) {
      while (this.p < this.b.length) {
        const t = this.var();
        const k = t >> 3,
          w = t & 7;
        if (w === 2) {
          const n = this.var(),
            end = this.p + n;
          fn(k, this, end);
          this.p = end;
        } else if (w === 0) fn(k, this.var());
        else if (w === 5) this.p += 4;
        else if (w === 1) this.p += 8;
        else throw Error("Invalid tile");
      }
    },
    sub(end) {
      return reader(this.b.subarray(this.p, end));
    },
    str(end) {
      return new TextDecoder().decode(this.b.subarray(this.p, end));
    },
  };
}
function tileFeatures(bytes, layer) {
  const r = reader(bytes),
    features = [];
  r.fields((k, v, end) => {
    if (k !== 3) return;
    const t = v.sub(end);
    let keys = [],
      values = [],
      extent = 4096,
      raw = [],
      name = "";
    t.fields((k, v, e) => {
      if (k === 1) name = v.str(e);
      if (k === 2) raw.push(v.b.slice(v.p, e));
      if (k === 3) keys.push(v.str(e));
      if (k === 4) {
        const x = v.sub(e);
        let val;
        x.fields((a, b, c) => {
          if (a === 1) val = b.str(c);
          if (a === 2) val = b;
          if (a === 3) val = b;
          if (a === 4) val = b;
          if (a === 5) val = b;
          if (a === 6) val = b.signed();
          if (a === 7) val = !!b;
        });
        values.push(val);
      }
      if (k === 5) extent = v;
    });
    if (name !== layer) return;
    for (const bytes of raw) {
      const f = reader(bytes),
        props = {};
      let tags = [],
        geom,
        type;
      f.fields((k, v, e) => {
        if (k === 2) {
          const x = v.sub(e);
          while (x.p < x.b.length) tags.push(x.var());
        }
        if (k === 3) type = v;
        if (k === 4) geom = v.b.slice(v.p, e);
      });
      for (let n = 0; n < tags.length; n += 2) props[keys[tags[n]]] = values[tags[n + 1]];
      if (type !== 3 || !geom) continue;
      const g = reader(geom),
        rings = [];
      let x = 0,
        y = 0,
        line = [],
        left = 0,
        cmd = 0;
      while (g.p < g.b.length) {
        if (!left) {
          const n = g.var();
          cmd = n & 7;
          left = n >> 3;
        }
        left--;
        if (cmd === 1 || cmd === 2) {
          if (cmd === 1 && line.length) {
            rings.push(line);
            line = [];
          }
          x += g.signed();
          y += g.signed();
          line.push([x, y]);
        } else if (cmd === 7 && line.length) line.push(line[0]);
      }
      if (line.length) rings.push(line);
      features.push({ props, rings, extent });
    }
  });
  return features;
}
function inside(p, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
async function tile(layer, lat, lon) {
  const a = await archive(layer);
  if (!a || !manifest?.[layer]) return null;
  const h = await a.getHeader(),
    z = h.maxZoom;
  const n = 2 ** z,
    x = Math.floor(((lon + 180) / 360) * n),
    y = Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
  const t = await a.getZxy(z, x, y);
  if (!t) return null;
  let b = new Uint8Array(t.data);
  if (b[0] === 31 && b[1] === 139 && window.DecompressionStream) {
    b = new Uint8Array(
      await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(),
    );
  }
  const fs = tileFeatures(b, manifest[layer].sourceLayer);
  for (const f of fs) {
    const px = (((lon + 180) / 360) * n - x) * f.extent,
      py = (((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n - y) * f.extent;
    let hits = 0;
    for (const ring of f.rings) if (inside([px, py], ring)) hits++;
    if (hits % 2) return f.props;
  }
  return null;
}

export async function constituencyAt(lat, lon) {
  if (!manifest) return {};
  const p = await tile("pc", lat, lon).catch(() => null),
    a = await tile("ac", lat, lon).catch(() => null);
  return { pc: p ? featureId("pc", p) : "", ac: a ? featureId("ac", a) : "" };
}
/** The smallest local unit (ward, village, panchayat or block) at a point, worked out in the browser. */
export async function placeAt(lat, lon) {
  if (!manifest) manifest = await json("tiles.json").catch(() => null);
  const districtFeature = await tile("districts", lat, lon).catch(() => null);
  const districtHint = districtFeature?.dist_lgd ? "D" + districtFeature.dist_lgd : "";
  const data = districtHint ? await json("d/" + districtHint + ".json").catch(() => null) : null;
  const known = new Map((data?.units || []).map((row) => [row[0], row[1]]));
  const at = async (layer) => {
    const f = manifest?.[layer] ? await tile(layer, lat, lon).catch(() => null) : null;
    const id = f ? featureId(layer, f) : "";
    // A city can span districts (Mumbai): its wards are listed under one of them.
    if (f?.did && f.did !== districtHint) {
      const other = await json("d/" + f.did + ".json").catch(() => null);
      const row = other?.units.find((unit) => unit[0] === id);
      if (row) return { id, name: row[1], district: f.did };
    }
    return known.has(id) ? { id, name: known.get(id) } : null;
  };
  // City: the ward. Countryside: the village inside its panchayat. Old village outlines inside cities are ignored.
  const panchayat = await at("panchayats");
  const place =
    (await at("wards")) || (panchayat && ((await at("villages")) || panchayat)) || (await at("subdistricts"));
  if (!place && !known.size) return null;
  const unmapped = (data?.units || []).some((row) => row[5]?.wardsNotMapped);
  return {
    district: districtHint,
    ...(place || { id: districtHint, name: data.name }),
    note:
      unmapped && /^[TU]/.test(place?.id || "")
        ? "Ward boundaries for this city are not in open data yet, so this is the smallest area we can show. "
        : "",
  };
}

/** The phone's or browser's position, as a promise. */
export function position() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(Error("Location is not available in this browser."));
    navigator.geolocation.getCurrentPosition(resolve, (e) => reject(Error(e?.code === 1 ? "Location permission was not given." : "Could not get your location right now. Try again, or pick the place below.")), {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 60000,
    });
  });
}

export async function locate() {
  if (!navigator.geolocation) {
    toast("Location is not available in this browser.");
    return;
  }
  toast("Finding your smallest local unit…");
  let p;
  try {
    p = await position();
  } catch (error) {
    toast(error.message);
    return;
  }
  const lat = p.coords.latitude,
    lon = p.coords.longitude;
  if (p.coords.accuracy > 100) toast("Location accuracy is about " + Math.round(p.coords.accuracy) + " metres.");
  try {
    const found = await placeAt(lat, lon);
    if (found) {
      emit("located", { ...found, lat, lon, accuracy: p.coords.accuracy });
      return;
    }
    toast("No boundary data is available for this location.");
  } catch {
    toast("Could not read boundary data for this location.");
  }
}
export async function potholes(on) {
  if (!on) {
    if (map?.getLayer("nx-potholes")) map.setLayoutProperty("nx-potholes", "visibility", "none");
    return;
  }
  try {
    const j = await get("/v1/potholes?bbox=6,68,37.6,97.6&zoom=5&since=1");
    if (!map) return;
    const items = j.items || j,
      data = {
        type: "FeatureCollection",
        features: items.map((x) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [x.lon, x.lat] },
          properties: { sev: x.sev },
        })),
      };
    if (map.getSource("nx-potholes")) {
      map.getSource("nx-potholes").setData(data);
      map.setLayoutProperty("nx-potholes", "visibility", "visible");
    } else {
      map.addSource("nx-potholes", { type: "geojson", data });
      map.addLayer({
        id: "nx-potholes",
        type: "circle",
        source: "nx-potholes",
        paint: { "circle-radius": 4, "circle-color": "#ff724e" },
      });
    }
  } catch {
    toast("Live potholes are not available yet.");
  }
}
