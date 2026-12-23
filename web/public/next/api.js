import { configured, mock, districtOf } from "/next/data.js?v=1";
import { token, user, ensure, verificationPanel } from "/next/auth.js?v=1";

const overrides = {};

export function setMock(value) {
  Object.assign(overrides, value);
}

export async function api(path, { method = "GET", body, auth = false, headers: extra = {} } = {}) {
  if (mock()) {
    if (auth) await ensure();
    const override = overrides[path.split("?")[0]] || overrides["*"];
    if (override) return override(path, { method, body, auth });
    const fixture = await import("/next/dev/mock.js?v=1");
    try {
      return await fixture.request(path, { method, body, auth });
    } catch (error) {
      if (error.status === 403 && /email verification required/i.test(error.message)) {
        await token(true);
        try {
          return await fixture.request(path, { method, body, auth });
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
  const headers = { Accept: "application/json", ...extra };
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
    throw failure;
  }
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

// Anonymous posts and comments carry no account. Their one-time delete keys live only in this browser.
const KEYS = "nx-delete-keys";
export const deleteKeys = {
  all() {
    try {
      return JSON.parse(localStorage.getItem(KEYS) || "{}");
    } catch {
      return {};
    }
  },
  get(id) {
    return this.all()[id] || "";
  },
  set(id, value) {
    if (!id || !value) return;
    localStorage.setItem(KEYS, JSON.stringify({ ...this.all(), [id]: value }));
  },
  drop(id) {
    const all = this.all();
    delete all[id];
    localStorage.setItem(KEYS, JSON.stringify(all));
  },
};

/** Deletes an anonymous item with its key, or a named one with the signed-in account. */
export async function removeItem(path, id) {
  const value = deleteKeys.get(id);
  await (value ? del(path, { headers: { "X-Delete-Key": value } }) : del(path, { auth: true }));
  deleteKeys.drop(id);
}
