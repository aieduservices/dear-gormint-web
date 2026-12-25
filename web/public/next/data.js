const cache = new Map();
const config = () => window.NX || {};

export const mock = () =>
  new URLSearchParams(location.search).get("mock") === "1" && ["localhost", "127.0.0.1"].includes(location.hostname);

export const realData = () => mock() && new URLSearchParams(location.search).get("real") === "1";

export function configured(key) {
  const value = config()[key];
  return value && !value.startsWith("__") ? value.replace(/\/$/, "") : "";
}

export async function json(path) {
  if (cache.has(path)) return cache.get(path);
  const promise = (async () => {
    if (mock() && !realData()) {
      const fixture = await import("/next/dev/fixtures.js?v=5");
      if (!(path in fixture.data)) throw Error("No open data yet");
      return fixture.data[path];
    }
    const base = configured("DATA");
    if (!base) throw Error("Data is not available yet");
    const response = await fetch(base + "/v1/" + path, { headers: { Accept: "application/json" } });
    if (!response.ok) throw Error("Data is not available yet");
    return response.json();
  })();
  cache.set(path, promise);
  promise.catch(() => cache.delete(path));
  return promise;
}

export function clear() {
  cache.clear();
}

export function unitType(id = "") {
  return (
    {
      IN: "nation",
      S: "state",
      D: "district",
      T: "subdistrict",
      B: "block",
      G: "panchayat",
      V: "village",
      U: "urban",
      W: "ward",
      P: "pc",
      A: "ac",
    }[id.match(/^[A-Z]+/)?.[0]] || "nation"
  );
}

export function levelName(id, index, place) {
  const key = unitType(id);
  const level = index?.levels?.find((item) => item.key === key);
  return (
    level?.stateNames?.[place?.state] ||
    level?.name ||
    {
      nation: "India",
      state: "State",
      district: "District",
      subdistrict: "Sub-district",
      block: "Block",
      panchayat: "Panchayat",
      village: "Village",
      urban: "Urban local body",
      ward: "Ward",
      pc: "Parliament seat",
      ac: "Assembly seat",
    }[key]
  );
}

export function synonyms(id, index) {
  const level = index?.levels?.find((item) => item.key === unitType(id));
  return (level?.synonyms || []).filter((value) => !/[\u0900-\u097f]/.test(value));
}

export function districtOf(id = "", path = []) {
  if (id.startsWith("D")) return id;
  if (["G", "V", "U", "W", "T", "B", "A"].includes(id[0])) return path.find((x) => x.startsWith("D")) || "";
  return "";
}

export function norm(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const IN = { id: "IN", name: "India", path: ["IN"], lat: 22.5, lon: 79, level: "nation" };

export function mapState(row) {
  return {
    id: row[0],
    name: row[1],
    lat: row[2],
    lon: row[3],
    bbox: row[4]?.bbox,
    ut: row[4]?.ut,
    parent: "IN",
    path: ["IN", row[0]],
    state: row[0],
  };
}

export function mapDistrict(row) {
  return {
    id: row[0],
    name: row[1],
    parent: row[2],
    lat: row[3],
    lon: row[4],
    bbox: row[5],
    path: ["IN", row[2], row[0]],
    state: row[2],
  };
}

export async function index() {
  return json("index.json");
}

export async function unit(id = "IN", hint = {}) {
  if (id === "IN") return IN;
  const idx = await index();
  const state = idx.states?.find((row) => row[0] === id);
  if (state) return mapState(state);
  const district = idx.districts?.find((row) => row[0] === id);
  if (district) return mapDistrict(district);
  const pc = idx.pcs?.find((row) => row[0] === id);
  if (pc) return { id, name: pc[1], parent: pc[2], state: pc[2], path: ["IN", pc[2], id] };
  const districtId = hint.district || hint.path?.find((x) => x.startsWith("D")) || "";
  if (districtId) {
    const data = await json("d/" + districtId + ".json");
    const row = data.units?.find((x) => x[0] === id) || data.acs?.find((x) => x[0] === id);
    if (row) {
      const parents = [];
      const seen = new Set();
      function parent(value) {
        if (seen.has(value)) return;
        seen.add(value);
        const row = data.units?.find((x) => x[0] === value);
        if (row) {
          parent(row[2]);
          parents.push(value);
        }
      }
      parent(row[2]);
      return {
        id,
        name: row[1],
        parent: row[2],
        lat: row[3],
        lon: row[4],
        extra: row[5] || {},
        path: ["IN", data.state, districtId, ...parents.filter((x) => x !== districtId), id],
        state: data.state,
        district: districtId,
      };
    }
  }
  if (hint.id === id && hint.name && hint.name !== "Place") return hint;
  throw Error("This place is not in the available open data");
}

export async function children(id = "IN", hint = {}) {
  const idx = await index();
  if (id === "IN") return (idx.states || []).map(mapState).sort((a, b) => a.name.localeCompare(b.name));
  if (id.startsWith("S"))
    return (idx.districts || [])
      .filter((row) => row[2] === id)
      .map(mapDistrict)
      .sort((a, b) => a.name.localeCompare(b.name));
  if (id.startsWith("D")) {
    const data = await json("d/" + id + ".json");
    return (data.units || [])
      .filter((row) => row[2] === id)
      .sort((a, b) => Number(a[0][0] === "B") - Number(b[0][0] === "B") || a[1].localeCompare(b[1]))
      .map((row) => ({
        id: row[0],
        name: row[1],
        parent: row[2],
        lat: row[3],
        lon: row[4],
        extra: row[5] || {},
        state: data.state,
        district: id,
        path: ["IN", data.state, id, row[0]],
      }));
  }
  const place = await unit(id, hint);
  const district = districtOf(id, place.path);
  if (!district) return [];
  const data = await json("d/" + district + ".json");
  return (data.units || [])
    .filter((row) => row[2] === id)
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map((row) => ({
      id: row[0],
      name: row[1],
      parent: row[2],
      lat: row[3],
      lon: row[4],
      extra: row[5] || {},
      state: data.state,
      district,
      path: [...place.path, row[0]],
    }));
}

export async function search(query, idx, currentDistrict = "") {
  if (!query) return [];
  const value = norm(query);
  const terms = value.split(" ");
  const rows = await json("search.json");
  const list = Array.isArray(rows) ? rows : rows.items || [];
  const local = [];
  if (currentDistrict) {
    const data = await json("d/" + currentDistrict + ".json").catch(() => null);
    for (const row of data?.units || []) {
      if (["G", "V", "W"].includes(row[0][0])) {
        local.push([row[0], row[1], data.name, currentDistrict]);
      }
    }
  }
  const rank = (row) => {
    const name = norm(row[1]);
    if (name === value) return 0;
    if (name.startsWith(value)) return 1;
    if (name.split(" ").some((word) => word.startsWith(value))) return 2;
    return 3;
  };
  const level = (row) => (["S", "D"].includes(row[0][0]) ? 0 : 1);
  return [...list, ...local]
    .filter((row) => terms.every((term) => norm(row[1] + " " + row[2]).includes(term)))
    .sort((a, b) => rank(a) - rank(b) || level(a) - level(b) || a[1].localeCompare(b[1]))
    .slice(0, 12);
}

export async function pathUnit(id, hint = {}) {
  const place = await unit(id, hint);
  const path = place.path || ["IN", id];
  const result = [];
  for (const value of path) {
    try {
      result.push(await unit(value, { path, district: districtOf(id, path) }));
    } catch {
      result.push({ id: value, name: "Place", path: path.slice(0, path.indexOf(value) + 1) });
    }
  }
  return result;
}

export const fixture = () => mock();
