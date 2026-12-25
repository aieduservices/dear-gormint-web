import { issues, comments, t } from "/next/dev/fixtures.js?v=4";
import { places, directory, explore } from "/next/dev/places.js?v=2";
import { user } from "/next/auth.js?v=5";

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
const followers = new Map();
// Hints sent by this browser (dev only); inspect with nxMock.hints.
const hints = []; // issue id -> Set of follower identities
const when = (value) => (typeof value === "number" ? value : Date.parse(value));
const thread = (id) => comments.filter((item) => !item.issue || item.issue === id);
const identity = (headers) => (signedIn() ? "uid:" + me.uid : "voter:" + (headers["X-Voter"] || "?"));

function digest(value) {
  const list = thread(value.id).map((item) => ({ ...item, at: when(item.at) })).sort((a, b) => a.at - b.at);
  const last = list.at(-1);
  return {
    id: value.id,
    title: value.title,
    status: value.status || "open",
    up: value.up || 0,
    comments: value.comments || 0,
    followers: value.followers || 0,
    at: when(value.at),
    updatedAt: Math.max(when(value.at), value.statusAt || 0, value.agent?.at || 0, ...list.map((item) => item.at)),
    last: last ? { id: last.id, at: last.at, name: last.author?.name || "Citizen", text: String(last.text).slice(0, 160), agent: !!last.agent } : null,
    agent: value.agent ? { state: value.agent.state, at: value.agent.at } : null,
  };
}

// Dev helpers to see notifications: nxMock.comment("NX1001"), nxMock.agent("NX1002", "drafted"), nxMock.status("NX1001", "closed").
globalThis.nxMock = {
  hints,
  comment(id, text = "Same problem on our street since Monday.") {
    const value = issue(id);
    comments.push({ id: "C" + Date.now(), issue: id, text, author: { handle: "", name: "Anonymous citizen" }, guest: true, at: Date.now(), up: 0, my: 0 });
    value.comments = (value.comments || 0) + 1;
  },
  agent(id, state = "drafted") {
    issue(id).agent = { state, at: Date.now(), priority: 10 };
  },
  status(id, status = "closed") {
    Object.assign(issue(id), { status, statusAt: Date.now() });
  },
};

function issue(id) {
  return saved.get(id) || issues.find((item) => item.id === id);
}

function normalize(item) {
  const normalized = {
    ...item,
    at: typeof item.at === "number" ? item.at : Date.parse(item.at),
    media: (item.media || []).map((m) => ({ ...m, url: m.url || "/v2/media/" + m.id })),
    followers: item.followers || 0,
    my: { ...(item.my || { vote: 0, close: null, following: false }), follow: !!followers.get(item.id)?.has("uid:" + me.uid) },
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
  if (route === "/v2/translate") {
    if (Array.isArray(body.texts)) {
      if (body.texts.length > 60) throw Object.assign(Error("too many texts"), { status: 400 });
      return { to: body.to, texts: body.texts.map((text) => "[" + body.to + "] " + text) };
    }
    if (body.comment) {
      const found = comments.find((item) => item.id === body.comment);
      return { to: body.to, from: "en", text: "[" + body.to + "] " + (found?.text || "translated comment") };
    }
    const value = issue(body.id);
    return { to: body.to, from: "en", title: "[" + body.to + "] " + (value?.title || "translated title"), text: "[" + body.to + "] " + (value?.text || "translated text") };
  }
  if (route === "/v2/research/task") {
    const unit = params.get("unit") || "";
    const role = params.get("role") || "";
    const place = places(unit === "U802" ? "Hazaribag" : unit === "G930101" ? "Bahadko Kalan" : unit)[0]?.name || unit;
    const label = { bdo: "Block Development Officer", commissioner: "Municipal Commissioner", ward_councillor: "Ward councillor", ward_office: "Ward office", gp_secretary: "Panchayat secretary", sarpanch: "Sarpanch" }[role] || role;
    return { task: "mock-" + unit + "-" + role + "-" + new Date().toISOString().slice(0, 10), unit, role, label, query: label + " " + place + " email phone", why: "No official email or phone has been found for this office yet." };
  }
  if (route === "/v2/research/hints") {
    const results = Array.isArray(body.results) ? body.results : [];
    if (!body.task || !["app-google", "pse", "wiki", "tip", "paste"].includes(body.source) || results.length > 10 || JSON.stringify(body).length > 65536)
      throw Object.assign(Error("These hints could not be accepted."), { status: 400 });
    if (body.source === "tip" && !/^https?:\/\//.test(body.tip?.source || "")) throw Object.assign(Error("A source link is required."), { status: 400 });
    hints.push({ ...body, at: Date.now() });
    return { ok: true, accepted: results.length + (body.tip ? 1 : 0) + (body.overview ? 1 : 0) };
  }
  if (route === "/v2/places") return { items: places(params.get("q") || "") };
  if (route === "/v2/directory") return directory(params.get("unit") || "");
  if (route === "/v2/explore") {
    const id = params.get("unit") || "";
    const here = [...saved.values(), ...issues].filter((item) => item.unit === id || item.path?.includes(id)).map(normalize);
    return explore(id, params.get("road") || "", here);
  }
  if (route === "/v2/digest") {
    const ids = (params.get("ids") || "").split(",").filter(Boolean).slice(0, 50);
    return { items: ids.map(issue).filter(Boolean).map(digest) };
  }
  if (route === "/v2/me/posts")
    return { items: [...saved.values(), ...issues].filter((item) => item.author?.handle === me.handle).slice(0, 50).map(normalize) };
  if (route === "/v2/me/follows")
    return { ids: [...followers].filter(([, set]) => set.has("uid:" + me.uid)).map(([id]) => id) };
  if (route === "/v2/authorities")
    return {
      items: [
        {
          unit: params.get("unit"),
          org: "Kannamangala Gram Panchayat",
          role: "Panchayat Development Officer",
          person: "",
          email: "pdo.kannamangala@example.gov.in",
          phone: "080-0000-0000",
          portal: "https://panchatantra.kar.gov.in/",
          sources: ["https://lgdirectory.gov.in/"],
          verifiedAt: Date.now() - 10 * 86400e3,
          method: "open-data",
          confidence: 0.8,
          notes: "",
        },
      ],
    };
  const follow = route.match(/^\/v2\/issues\/([^/]+)\/follow$/);
  if (follow && method === "POST") {
    const value = issue(follow[1]);
    if (!value) throw Object.assign(Error("Issue not found"), { status: 404 });
    if (!followers.has(value.id)) followers.set(value.id, new Set());
    const set = followers.get(value.id);
    const who = identity(headers);
    const had = set.has(who);
    if (body.on && !had) value.followers = (value.followers || 0) + 1;
    if (!body.on && had) value.followers = Math.max(0, (value.followers || 0) - 1);
    if (body.on) set.add(who);
    else set.delete(who);
    return { following: !!body.on, followers: value.followers || 0 };
  }
  const sent = route.match(/^\/v2\/issues\/([^/]+)\/agent\/sent$/);
  if (sent && method === "POST") {
    const value = issue(sent[1]);
    if (!value) throw Object.assign(Error("Issue not found"), { status: 404 });
    const owner = signedIn() && value.author?.handle === me.handle;
    if (!owner && headers["X-Delete-Key"] !== "mock-key-" + value.id) throw Object.assign(Error("Only the reporter can mark this as sent"), { status: 403 });
    value.agent = { ...(value.agent || {}), state: "sent", at: Date.now() };
    return { agent: value.agent };
  }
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
        followers: 0,
        agent: null,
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
        const { unit } = await import("/next/data.js?v=3");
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
          issue: value.id,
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
        items: thread(value.id).map((item) => ({ ...item, at: when(item.at) })),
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
      if (count >= 3 || value.author?.handle === me.handle) Object.assign(value, { status: body.vote === "close" ? "closed" : "open", statusAt: Date.now() });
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
