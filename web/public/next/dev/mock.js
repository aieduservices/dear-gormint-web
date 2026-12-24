import { issues, comments, t } from "/next/dev/fixtures.js?v=1";
import { user } from "/next/auth.js?v=1";

let sequence = 1003;
const saved = new Map();
const signedIn = () => !!localStorage.getItem("nx-auth");
const kinds = new Map();
const me = {
  uid: "sample-user",
  handle: "sample-person",
  name: "Sample Person",
  subs: [],
  subLabels: {},
  createdAt: t,
};
const votes = new Map();
const closeVotes = new Map();

function issue(id) {
  return saved.get(id) || issues.find((item) => item.id === id);
}

function normalize(item) {
  const normalized = {
    ...item,
    at: typeof item.at === "number" ? item.at : Date.parse(item.at),
    media: (item.media || []).map((m) => ({ ...m, url: m.url || "/v2/media/" + m.id })),
    my: item.my || { vote: 0, close: null, following: false },
  };
  if (!user()) delete normalized.my;
  return normalized;
}

// Set sessionStorage "nx-mock-human" to "1" to simulate a spike: guest writes then need the human check.
async function humanChallenge() {
  const salt = Math.random().toString(16).slice(2) + "?expires=" + (Math.floor(Date.now() / 1000) + 600);
  const number = Math.floor(Math.random() * 2000);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + number));
  const challenge = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return { algorithm: "SHA-256", salt, challenge, maxnumber: 2000, signature: "mock" };
}

export async function request(path, { method = "GET", body = {}, headers = {} } = {}) {
  if (method !== "GET" && sessionStorage.getItem("nx-mock-human") === "1" && !headers["X-Human"] && !headers["X-Human-Pass"] && !signedIn()) {
    const error = Error("please confirm you are human");
    error.status = 428;
    error.human = await humanChallenge();
    throw error;
  }
  const [route, query] = path.split("?");
  const params = new URLSearchParams(query);
  if (sessionStorage.getItem("nx-unverified") === "1" && method !== "GET" && route.startsWith("/v2/")) {
    const error = Error("email verification required");
    error.status = 403;
    throw error;
  }
  if (route === "/v2/health") return { ok: true, ai: "rules" };
  if (route === "/v2/news")
    return {
      place: params.get("unit") === "IN" ? "India" : "Sample district",
      items: [1, 2, 3].map((n) => ({ title: `Sample civic headline ${n}: road repairs and water supply update`, url: "https://example.com/news/" + n, source: "Sample Times", at: Date.now() - n * 3600e3 })),
    };
  if (route === "/v2/translate") return { to: body.to, from: "en", title: "[" + body.to + "] translated title", text: "[" + body.to + "] translated text" };
  if (route.startsWith("/v2/users/"))
    return { handle: route.split("/").pop(), name: "Sample Person", home: "Sample district", joined: Date.now() - 86400e3 * 30, posts: 0, up: 0, items: [] };
  if (route === "/v2/me") {
    if (method === "DELETE") return {};
    return method === "PUT" ? Object.assign(me, body) : me;
  }
  if (route === "/v2/me/subs") {
    me.subs = [...new Set([...(me.subs || []), ...(body.add || [])])]
      .filter((tag) => !(body.remove || []).includes(tag))
      .slice(0, 60);
    Object.assign(me.subLabels, body.labels || {});
    if (body.placeTopics) me.placeTopics = body.placeTopics;
    return me;
  }
  if (route === "/v2/ai/brief")
    return {
      ai: false,
      text: "The available public record is shown below.",
      facts: [{ label: "Open reports", value: 2, source: "Community reports" }],
      at: Date.now(),
    };
  if (route === "/v2/ai/ask")
    return {
      ai: false,
      text: "The available records show two open reports.",
      sources: [{ name: "Community reports", url: "https://deargormint.com/next#/feed" }],
    };
  if (route === "/v2/ai/draft") {
    const text = body.text || "";
    const cat = /drain|water/i.test(text) ? "water" : /light|power/i.test(text) ? "electricity" : "roads";
    return {
      ai: false,
      title: text.slice(0, 90),
      cat,
      sub: cat === "water" ? "waterlogging" : "other",
      type: "problem",
      severity: 2,
      level: "panchayat",
      tags: ["c:" + cat],
      why: "Matched your description.",
      similar: issues.filter((item) => item.cat === cat).map((item) => ({ id: item.id, title: item.title })),
    };
  }
  if (route === "/v2/responsible")
    return {
      person: { role: "Panchayat secretary" },
      org: { name: "Local public authority" },
      basis: "Local body responsibility",
      url: "https://lgdirectory.gov.in/",
    };
  if (route === "/v2/stats")
    return { open: 2, closed: 0, byCat: { water: { open: 1, closed: 0 }, electricity: { open: 1, closed: 0 } } };
  if (route === "/v2/map") return { children: {} };
  if (route === "/v1/potholes") return { items: [] };
  if (route === "/v2/feed" || route === "/v2/issues" || route === "/v2/videos") {
    if (method === "POST") {
      const value = {
        ...issues[0],
        ...body,
        id: "NX" + sequence++,
        at: Date.now(),
        status: "open",
        closeVotes: 0,
        reopenVotes: 0,
        up: 0,
        down: 0,
        score: 0,
        comments: 0,
        author: body.asMe && signedIn() ? { handle: me.handle, name: me.name } : { handle: "", name: "Anonymous citizen" },
        ...(signedIn() ? {} : { guest: true }),
        media: (body.media || []).map((id) => ({ id, kind: kinds.get(id), url: "/v2/media/" + id })),
      };
      saved.set(value.id, value);
      return { ...normalize(value), ...(body.asMe ? {} : { deleteKey: "mock-key-" + value.id }) };
    }
    let list = [...saved.values(), ...issues];
    if (route === "/v2/videos") list = list.filter(item => item.post || item.youtube || item.media?.some(m => m.kind === "video"));
    if (params.get("unit") && params.get("unit") !== "IN") {
      const id = params.get("unit");
      if (new URLSearchParams(location.search).get("real") === "1") {
        const { unit } = await import("/next/data.js?v=1");
        const place = await unit(id, {
          district: params.get("district"),
          path: ["IN", "S29", params.get("district"), id],
        }).catch(() => null);
        if (place)
          list = list.map((item) => ({ ...item, unit: id, unitName: place.name, place: place.name, path: place.path }));
      } else list = list.filter((item) => item.unit === id || item.path?.includes(id));
    }
    if (params.get("cat")) list = list.filter((item) => item.cat === params.get("cat"));
    if (params.get("tag")) list = list.filter((item) => (item.tags || []).includes(params.get("tag")));
    if (params.get("status") && params.get("status") !== "all")
      list = list.filter((item) => item.status === params.get("status"));
    if (params.get("sort") === "top") list.sort((a, b) => (b.score || 0) - (a.score || 0));
    if (params.get("sort") === "discussed") list.sort((a, b) => (b.comments || 0) - (a.comments || 0));
    if (sessionStorage.getItem("nx-empty-next") === "1" && !params.get("cursor")) return { items: [], next: "next1" };
    return { items: list.map(normalize), next: null };
  }
  const match = route.match(/^\/v2\/issues\/([^/]+)(?:\/(comments|vote|close|report)(?:\/([^/]+)(?:\/vote)?)?)?$/);
  if (match) {
    const value = issue(match[1]);
    if (!value) throw Error("Issue not found");
    if (match[2] === "comments") {
      if (method === "POST") {
        const parent = comments.find((item) => item.id === body.parent);
        const created = {
          id: "C" + Date.now(),
          parent: body.parent,
          depth: parent ? (parent.depth || 0) + 1 : 0,
          text: body.text,
          author: body.asMe && signedIn() ? { handle: me.handle, name: me.name } : { handle: "", name: "Anonymous citizen" },
          ...(signedIn() ? {} : { guest: true }),
          at: Date.now(),
          local: 0,
          up: 0,
          my: 0,
        };
        comments.push(created);
        value.comments++;
        return body.asMe ? created : { ...created, deleteKey: "mock-key-" + created.id };
      }
      if (method === "DELETE") {
        const at = comments.findIndex((item) => item.id === match[3]);
        if (at >= 0) comments.splice(at, 1);
        return {};
      }
      if (match[3] && method === "POST") return {};
      return {
        items: comments.map((item) => ({ ...item, at: typeof item.at === "number" ? item.at : Date.parse(item.at) })),
      };
    }
    if (match[2] === "vote") {
      const old = votes.get(value.id) || 0;
      value.up = Math.max(0, (value.up || 0) - (old === 1 ? 1 : 0) + (body.v === 1 ? 1 : 0));
      value.down = Math.max(0, (value.down || 0) - (old === -1 ? 1 : 0) + (body.v === -1 ? 1 : 0));
      value.score = value.up - value.down;
      votes.set(value.id, body.v);
      value.my = { ...value.my, vote: body.v };
    }
    if (match[2] === "close") {
      const key = value.id + body.vote;
      const count = (closeVotes.get(key) || 0) + 1;
      closeVotes.set(key, count);
      if (body.vote === "close") value.closeVotes = count;
      else value.reopenVotes = count;
      if (count >= 3 || value.author?.handle === me.handle) value.status = body.vote === "close" ? "closed" : "open";
      value.my = { ...value.my, close: body.vote };
    }
    if (method === "DELETE") return {};
    if (method === "PUT") Object.assign(value, body);
    return normalize(value);
  }
  if (route.startsWith("/v2/media/")) return { url: location.origin + "/next/dev/sample.png" };
  if (route === "/v2/media") {
    const id = "M" + Date.now();
    kinds.set(id, body.kind);
    return { id, put: location.origin + "/next/dev/upload" };
  }
  if (route.endsWith("/done")) return {};
  return {};
}
