import { configured, mock, districtOf } from "/next/data.js?v=4";
import { token, user, ensure, verificationPanel } from "/next/auth.js?v=6";

const overrides = {};
const PASS = "nx-human-pass";

export function setMock(value) {
  Object.assign(overrides, value);
}

/** A random id for this browser so a guest holds one vote per item; it is not linked to the person. */
export function voterId() {
  let id = localStorage.getItem("nx-voter");
  if (!id) {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    id = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    localStorage.setItem("nx-voter", id);
  }
  return id;
}

function guestHeaders(path, method) {
  if (user() || method === "GET") return {};
  const headers = {};
  const pass = sessionStorage.getItem(PASS);
  if (pass) headers["X-Human-Pass"] = pass;
  if (/\/(vote|follow)$/.test(path.split("?")[0])) headers["X-Voter"] = voterId();
  return headers;
}

export async function api(path, options = {}) {
  try {
    return await request(path, options);
  } catch (error) {
    // Background requests (quiet) never interrupt the reader with the human check.
    if (error.status !== 428 || !error.human || options.quiet) throw error;
    // The server saw unusual guest activity: ask for a tick, then send the same request once more.
    const { verify } = await import("/next/human.js?v=1");
    const answer = await verify(error.human);
    if (answer.signIn) {
      await ensure();
      return request(path, options);
    }
    sessionStorage.removeItem(PASS);
    return request(path, { ...options, headers: { ...(options.headers || {}), "X-Human": answer.proof } });
  }
}

async function request(path, { method = "GET", body, auth = false, headers: extra = {} } = {}) {
  if (mock()) {
    if (auth) await ensure();
    const override = overrides[path.split("?")[0]] || overrides["*"];
    if (override) return override(path, { method, body, auth });
    const fixture = await import("/next/dev/mock.js?v=6");
    const headers = { ...guestHeaders(path, method), ...extra };
    try {
      return await fixture.request(path, { method, body, auth, headers });
    } catch (error) {
      if (error.status === 403 && /email verification required/i.test(error.message)) {
        await token(true);
        try {
          return await fixture.request(path, { method, body, auth, headers });
        } catch (retry) {
          verificationPanel();
          throw retry;
        }
      }
      throw error;
    }
  }
  const base = configured("API");
  if (!base) throw Error("Live data is not available yet");
  if (auth) await ensure();
  const headers = { Accept: "application/json", ...guestHeaders(path, method), ...extra };
  if (body && !(body instanceof FormData)) headers["Content-Type"] = "application/json";
  if (user() && path.startsWith("/v2/")) {
    try {
      const value = await token();
      if (value) headers.Authorization = "Bearer " + value;
    } catch (error) {
      // An expired session must not stop anyone from reading.
      if (auth) throw error;
    }
  }
  const options = {
    method,
    headers,
    body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined,
  };
  let response = await fetch(base + path, options);
  if (response.status === 403) {
    const error = await response
      .clone()
      .json()
      .catch(() => ({}));
    if (/email verification required/i.test(error.error || "")) {
      const value = await token(true);
      if (value) headers.Authorization = "Bearer " + value;
      response = await fetch(base + path, options);
      if (response.status === 403) verificationPanel();
    }
  }
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const failure = Error(error.error || "The service is not available. Try again.");
    failure.status = response.status;
    if (error.human) failure.human = error.human;
    throw failure;
  }
  const pass = response.headers.get("X-Human-Pass");
  if (pass) sessionStorage.setItem(PASS, pass);
  if (response.status === 204) return {};
  return response.json();
}

export function mediaUrl(value) {
  if (!value) return "";
  if (value.startsWith("https://")) return value;
  if (!value.startsWith("/v2/media/")) return "";
  return (configured("API") || location.origin) + value;
}

export function scope(path, unit, extra = {}) {
  const district = extra.district || districtOf(unit, extra.path || []);
  if (!district) return path;
  const separator = path.includes("?") ? "&" : "?";
  return path + separator + "district=" + encodeURIComponent(district);
}

export function below(body, unit) {
  const district = body.district || districtOf(unit, body.path || []);
  if (district) body.district = district;
  return body;
}

export const get = (path, options) => api(path, options);
export const post = (path, body, options = {}) => api(path, { ...options, method: "POST", body });
export const put = (path, body, options = {}) => api(path, { ...options, method: "PUT", body });
export const del = (path, options = {}) => api(path, { ...options, method: "DELETE" });

// Anonymous posts and comments carry no account. Their one-time delete keys live only in this browser,
// and only for 24 hours: after that nobody, this browser included, can link the item to the person.
const KEYS = "nx-delete-keys";
export const TRACE_MS = 24 * 3600e3;
export const deleteKeys = {
  all() {
    let all;
    try {
      all = JSON.parse(localStorage.getItem(KEYS) || "{}") || {};
    } catch {
      all = {};
    }
    const now = Date.now();
    let changed = false;
    for (const [id, value] of Object.entries(all)) {
      // Keys saved before the 24 hour rule get their 24 hours from now.
      if (typeof value === "string") {
        all[id] = { key: value, at: now };
        changed = true;
      } else if (!value?.key || now - (value.at || 0) >= TRACE_MS) {
        delete all[id];
        changed = true;
      }
    }
    if (changed) localStorage.setItem(KEYS, JSON.stringify(all));
    return all;
  },
  get(id) {
    return this.all()[id]?.key || "";
  },
  at(id) {
    return this.all()[id]?.at || 0;
  },
  set(id, value, at = Date.now()) {
    if (!id || !value) return;
    localStorage.setItem(KEYS, JSON.stringify({ ...this.all(), [id]: { key: value, at } }));
  },
  drop(id) {
    const all = this.all();
    delete all[id];
    localStorage.setItem(KEYS, JSON.stringify(all));
  },
  clear() {
    localStorage.removeItem(KEYS);
  },
};

/** Deletes an anonymous item with its key, or a named one with the signed-in account. */
export async function removeItem(path, id) {
  const value = deleteKeys.get(id);
  await (value ? del(path, { headers: { "X-Delete-Key": value } }) : del(path, { auth: true }));
  deleteKeys.drop(id);
}
