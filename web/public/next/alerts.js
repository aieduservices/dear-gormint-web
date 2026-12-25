import { get, post, deleteKeys, TRACE_MS } from "/next/api.js?v=12";
import { user } from "/next/auth.js?v=3";
import { html, esc, toast, sheet } from "/next/ui.js?v=1";
import { readerLang } from "/next/i18n.js?v=2";

/*
 * Follows, notifications and the 24 hour local trace of posts made from this browser.
 * nx-mine:   { id: { at, title, key? } }  posts made here; dropped (with their delete key) 24 h after `at`.
 * nx-follow: { id: { at, until?, seen: { comments, status, agentAt, updatedAt } } }  posts this browser follows;
 *            `until` marks the 24 h auto-follow of an anonymous post of one's own.
 */
const MINE = "nx-mine";
const FOLLOW = "nx-follow";
const POLL_MS = 60e3;
const MAX_IDS = 50;

const known = new Map(); // id -> latest issue view seen on a card or the detail sheet
const counts = new Map(); // id -> followers
let latest = new Map(); // id -> latest digest item
let lastPoll = 0;
let polling = null;
let lastWatch = "";

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "{}") || {};
  } catch {
    return {};
  }
}
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

function seenOf(view) {
  return {
    comments: view?.comments || 0,
    status: view?.status || "open",
    agentAt: view?.agent?.at || 0,
    updatedAt: view?.updatedAt ?? null,
  };
}

function remember(view) {
  if (!view?.id) return;
  known.set(view.id, { ...(known.get(view.id) || {}), ...view });
  if (typeof view.followers === "number") counts.set(view.id, view.followers);
}

export const follows = {
  all() {
    const all = read(FOLLOW);
    const now = Date.now();
    let changed = false;
    for (const [id, entry] of Object.entries(all))
      if (!entry || (entry.until && entry.until <= now)) {
        delete all[id];
        changed = true;
      }
    if (changed) write(FOLLOW, all);
    return all;
  },
  has(id) {
    return !!this.all()[id];
  },
  /** `until` adds a time-limited auto-follow; an explicit follow (no `until`) always wins. */
  add(id, view, until) {
    const all = this.all();
    const old = all[id];
    const limit = until && (!old || old.until) ? Math.max(until, old?.until || 0) : undefined;
    all[id] = { at: old?.at || Date.now(), seen: old?.seen || seenOf(latest.get(id) || view), ...(limit ? { until: limit } : {}) };
    write(FOLLOW, all);
    changed();
  },
  drop(id) {
    const all = this.all();
    if (!all[id]) return;
    delete all[id];
    write(FOLLOW, all);
    latest.delete(id);
    changed();
  },
};

export const mine = {
  all() {
    const all = read(MINE);
    const now = Date.now();
    let changed = false;
    for (const [id, entry] of Object.entries(all))
      if (!entry || now - (entry.at || 0) >= TRACE_MS) {
        delete all[id];
        deleteKeys.drop(id);
        dropAuto(id);
        changed = true;
      }
    if (changed) write(MINE, all);
    return all;
  },
  list() {
    return Object.entries(this.all())
      .map(([id, entry]) => ({ id, ...entry }))
      .sort((a, b) => b.at - a.at);
  },
  /** Records a post made from this browser; anonymous ones are auto-followed for the same 24 hours. */
  add(item, anonymous) {
    if (!item?.id) return;
    const at = Date.now();
    const all = this.all();
    all[item.id] = { at, title: String(item.title || "").slice(0, 120), ...(item.deleteKey ? { key: item.deleteKey } : {}) };
    write(MINE, all);
    if (item.deleteKey) deleteKeys.set(item.id, item.deleteKey, at);
    remember(item);
    if (anonymous) follows.add(item.id, item, at + TRACE_MS);
    else follow(item.id, true).catch(() => follows.add(item.id, item));
  },
  /** Drops this browser's link to the post: its delete key, the entry and the auto-follow. */
  forget(id) {
    const all = read(MINE);
    delete all[id];
    write(MINE, all);
    deleteKeys.drop(id);
    dropAuto(id);
    changed();
  },
  clear() {
    for (const id of Object.keys(read(MINE))) dropAuto(id);
    localStorage.removeItem(MINE);
    deleteKeys.clear();
    changed();
  },
};

function dropAuto(id) {
  const all = read(FOLLOW);
  if (all[id]?.until) {
    delete all[id];
    write(FOLLOW, all);
  }
}

/* ---------- Follow button ---------- */

function inner(id, compact) {
  const on = follows.has(id);
  const n = counts.get(id) ?? 0;
  return compact
    ? html`<span aria-hidden="true">${on ? "🔕" : "🔔"}</span><b>${esc(n)}</b><i>${on ? "Following" : "Follow"}</i>`
    : html`<span aria-hidden="true">${on ? "🔕" : "🔔"}</span> <span>${on ? "Following" : "Follow"}</span> <b>${esc(n)}</b>`;
}

/** 🔔 Follow / 🔕 Following with the number of followers. */
export function followButton(item, compact = false) {
  remember(item);
  if (item.my?.follow && !follows.has(item.id)) follows.add(item.id, item);
  return html`<button
    type="button"
    class="nx-follow${compact ? " compact" : ""}"
    data-follow-id="${esc(item.id)}"
    aria-pressed="${follows.has(item.id)}"
  >${inner(item.id, compact)}</button>`;
}

function paint(id) {
  for (const button of document.querySelectorAll(`[data-follow-id="${CSS.escape(id)}"]`)) {
    button.setAttribute("aria-pressed", String(follows.has(id)));
    button.innerHTML = inner(id, button.classList.contains("compact"));
  }
}

export async function follow(id, on) {
  const out = await post("/v2/issues/" + encodeURIComponent(id) + "/follow", { on });
  if (typeof out.followers === "number") counts.set(id, out.followers);
  if (out.following ?? on) follows.add(id, known.get(id));
  else follows.drop(id);
  paint(id);
  setTimeout(() => poll(true), 500);
  return out;
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-follow-id]");
  if (button) {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    const id = button.dataset.followId;
    try {
      const out = await follow(id, !follows.has(id));
      toast(out.following ? "Following. You’ll hear about new comments and progress." : "Unfollowed.");
    } catch (error) {
      toast(error.message);
    } finally {
      button.disabled = false;
    }
    return;
  }
  if (event.target.closest("[data-alerts]")) {
    event.preventDefault();
    openAlerts();
  }
});

/* ---------- Notifications ---------- */

function unread(digest, seen) {
  return seen?.updatedAt != null && (digest.updatedAt || 0) > (seen.updatedAt || 0);
}

function reasons(d, seen) {
  const out = [];
  if (d.agent && (d.agent.at || 0) > (seen.agentAt || 0)) {
    const step = {
      asking: "🤖 The assistant has a question about this post",
      drafted: "✉️ An email draft for the authority is ready",
      sent: "📨 The email was sent to the authority",
      resolved: "✅ Marked as resolved",
    }[d.agent.state];
    if (step) out.push(html`<span>${step}</span>`);
  }
  const n = (d.comments || 0) - (seen.comments || 0);
  if (n > 0) out.push(html`<span>💬 <b>${n}</b> <span>${n === 1 ? "new comment" : "new comments"}</span></span>`);
  if (d.status && seen.status && d.status !== seen.status)
    out.push(html`<span>📌 <span>Status changed:</span> <b>${esc(d.status)}</b></span>`);
  if (!out.length) out.push(html`<span>🔄 Updated</span>`);
  return out;
}

function plain(d, seen) {
  const box = document.createElement("div");
  box.innerHTML = reasons(d, seen).join(" · ");
  return box.textContent;
}

export function unreadCount() {
  const all = follows.all();
  return Object.entries(all).filter(([id, f]) => latest.has(id) && unread(latest.get(id), f.seen)).length;
}

export function bellButton(cls = "") {
  return html`<button type="button" class="nx-bell ${esc(cls)}" data-alerts aria-label="Notifications"
    ><span aria-hidden="true">🔔</span><b class="nx-count" hidden>0</b></button
  >`;
}

function paintBells() {
  const n = unreadCount();
  for (const bell of document.querySelectorAll(".nx-bell")) {
    const badge = bell.querySelector(".nx-count");
    badge.textContent = n > 9 ? "9+" : String(n);
    badge.hidden = !n;
    bell.classList.toggle("has-unread", !!n);
  }
}

/** Marks a followed post as read, using the newest digest when there is one. */
export function markSeen(id) {
  const all = follows.all();
  if (!all[id]) return;
  const d = latest.get(id);
  all[id].seen = d ? seenOf(d) : { ...seenOf(known.get(id)), updatedAt: all[id].seen?.updatedAt ?? null };
  write(FOLLOW, all);
  changed();
}

/** The reader opened the post: what it shows now counts as read. */
export function viewed(item) {
  remember(item);
  if (!follows.has(item.id)) return;
  poll(true).finally(() => markSeen(item.id));
}

export async function poll(force = false) {
  if (polling) {
    if (!force) return polling;
    await polling.catch(() => {});
  }
  polling = (async () => {
    const all = follows.all();
    const ids = Object.entries(all)
      .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))
      .slice(0, MAX_IDS)
      .map(([id]) => id);
    lastPoll = Date.now();
    if (!ids.length) {
      latest = new Map();
      paintBells();
      return;
    }
    try {
      const out = await get("/v2/digest?ids=" + ids.map(encodeURIComponent).join(","));
      const fresh = [];
      let dirty = false;
      const next = new Map();
      for (const d of out.items || []) {
        const before = latest.get(d.id);
        next.set(d.id, d);
        if (typeof d.followers === "number") counts.set(d.id, d.followers);
        const entry = all[d.id];
        if (!entry) continue;
        if (entry.seen?.updatedAt == null) {
          entry.seen = seenOf(d);
          dirty = true;
        } else if (before && (d.updatedAt || 0) > (before.updatedAt || 0) && unread(d, entry.seen)) fresh.push(d);
      }
      latest = next;
      if (dirty) {
        const now = follows.all();
        for (const id of Object.keys(now)) if (all[id]?.seen) now[id].seen = all[id].seen;
        write(FOLLOW, now);
        sendWatch();
      }
      for (const id of ids) paint(id);
      paintBells();
      if (fresh.length) {
        window.dispatchEvent(new CustomEvent("nx-alerts"));
        notifyBrowser(fresh, all);
      }
    } catch {
      // The bell stays as it was; the next poll tries again.
    }
  })();
  try {
    await polling;
  } finally {
    polling = null;
  }
}

function notifyBrowser(items, all) {
  if (window.DGApp || !("Notification" in window) || Notification.permission !== "granted" || document.hasFocus()) return;
  for (const d of items.slice(0, 3)) {
    try {
      const note = new Notification(d.title || "Dear Gormint", { body: plain(d, all[d.id]?.seen || {}), tag: "nx-" + d.id });
      note.onclick = () => {
        window.focus();
        location.hash = "#/i/" + d.id;
      };
    } catch {}
  }
}

/** Tells the Android app what to watch in the background, whenever the followed set or what was read changes. */
function sendWatch() {
  if (typeof window.DGApp?.watch !== "function") return;
  const all = follows.all();
  const ids = Object.entries(all)
    .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))
    .slice(0, MAX_IDS)
    .map(([id]) => id);
  const seen = Object.fromEntries(
    ids.map((id) => {
      const s = all[id].seen || {};
      return [id, { comments: s.comments || 0, status: s.status || "open", agentAt: s.agentAt || 0, updatedAt: s.updatedAt || 0 }];
    }),
  );
  const json = JSON.stringify({ ids, seen, lang: readerLang() });
  if (json === lastWatch) return;
  lastWatch = json;
  try {
    window.DGApp.watch(json);
  } catch {}
}

function changed() {
  paintBells();
  sendWatch();
  window.dispatchEvent(new CustomEvent("nx-follows"));
}

function ago(at) {
  const s = Math.max(1, (Date.now() - (at || 0)) / 1000);
  for (const [unit, size] of [["d", 86400], ["h", 3600], ["m", 60]]) if (s >= size) return Math.floor(s / size) + unit;
  return "now";
}

export function openAlerts() {
  const all = follows.all();
  const rows = Object.entries(all).map(([id, f]) => ({ id, f, d: latest.get(id) || known.get(id) || { id } }));
  const updates = rows.filter((r) => latest.has(r.id) && unread(r.d, r.f.seen)).sort((a, b) => (b.d.updatedAt || 0) - (a.d.updatedAt || 0));
  const ask = "Notification" in window && !window.DGApp && Notification.permission === "default";
  sheet(
    html`<div class="sheet-head">
        <span class="eyebrow">UPDATES</span>
        <h2 id="sheet-title">Notifications</h2>
        <p>New comments, questions from the assistant, email drafts and status changes on the posts you follow.</p>
      </div>
      <div class="sheet-body nx-alerts">
        ${updates.length
          ? html`<div class="nx-alert-list">
                ${updates
                  .map(
                    ({ id, f, d }) => html`<a class="nx-alert" href="#/i/${esc(id)}" data-alert-open="${esc(id)}">
                      <b translate="no">${esc(d.title || id)}</b>
                      <span class="nx-alert-why">${reasons(d, f.seen).join("")}</span>
                      ${d.last && !d.last.agent && (d.comments || 0) > (f.seen.comments || 0)
                        ? html`<small class="nx-alert-last" translate="no">“${esc(d.last.text)}” — ${esc(d.last.name || "Citizen")}</small>`
                        : ""}
                      <small>${esc(ago(d.updatedAt))}</small>
                    </a>`,
                  )
                  .join("")}
              </div>
              <button type="button" class="text-button nx-read-all">Mark all as read</button>`
          : html`<div class="empty nx-alerts-empty">
              <span aria-hidden="true">🔔</span>
              <strong>No new updates</strong>
              <p>Tap 🔔 Follow on a post to hear about new comments, the assistant’s questions and status changes.</p>
            </div>`}
        ${ask ? html`<button type="button" class="text-button nx-browser-alerts">Also alert me with browser notifications</button>` : ""}
        <h3>Following <small>${rows.length}</small></h3>
        ${rows.length
          ? html`<ul class="nx-following">
              ${rows
                .map(
                  ({ id, f, d }) => html`<li>
                    <a href="#/i/${esc(id)}" data-alert-open="${esc(id)}" translate="no">${esc(d.title || id)}</a>
                    ${f.until ? html`<small>Your post · 24 h</small>` : ""}
                    <button type="button" class="text-button" data-unfollow="${esc(id)}">Unfollow</button>
                  </li>`,
                )
                .join("")}
            </ul>`
          : html`<p class="muted">You are not following any posts yet.</p>`}
        <p class="muted">Checked every minute while this page is open. Following needs no account.</p>
      </div>`,
  );
  const body = document.querySelector("#sheet-content .nx-alerts");
  body.onclick = async (event) => {
    const open = event.target.closest("[data-alert-open]");
    if (open) {
      markSeen(open.dataset.alertOpen);
      if (location.hash === open.getAttribute("href")) {
        event.preventDefault();
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      }
      return;
    }
    if (event.target.closest(".nx-read-all")) {
      for (const { id } of updates) markSeen(id);
      openAlerts();
    }
    if (event.target.closest(".nx-browser-alerts")) {
      await Notification.requestPermission().catch(() => {});
      openAlerts();
    }
    const un = event.target.closest("[data-unfollow]");
    if (un) {
      un.disabled = true;
      try {
        await follow(un.dataset.unfollow, false);
      } catch {
        follows.drop(un.dataset.unfollow);
      }
      openAlerts();
    }
  };
}

/* ---------- After an anonymous post ---------- */

export function anonymousDialog(id) {
  const dialog = document.createElement("dialog");
  dialog.className = "nx-dialog";
  dialog.setAttribute("aria-labelledby", "nx-dialog-title");
  dialog.innerHTML = html`<h2 id="nx-dialog-title">🕶️ Posted anonymously</h2>
    <p>Your post is public without your name. For the next <b>24 hours</b> this device keeps a private key, so you can
      delete the post and get alerts when someone replies.</p>
    <p>After 24 hours the key is erased. Then nobody, not even this device, can link the post to you.</p>
    <p class="nx-dialog-note">Want to cut the link right now? Choose “Forget now”. You will no longer be able to delete the post.</p>
    <div class="nx-dialog-actions">
      <button type="button" class="nx-forget">Forget now</button>
      <button type="button" class="nx-ok" autofocus>OK</button>
    </div>`;
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove());
  dialog.querySelector(".nx-ok").onclick = () => dialog.close();
  dialog.querySelector(".nx-forget").onclick = () => {
    mine.forget(id);
    dialog.close();
    document.querySelectorAll('#sheet [data-action="delete-issue"]').forEach((b) => b.remove());
    toast("Forgotten. This device no longer holds a link to your post.");
  };
  dialog.showModal();
}

/* ---------- Start ---------- */

async function syncServer() {
  if (!user()) return;
  try {
    const { ids = [] } = await get("/v2/me/follows", { auth: true });
    const all = follows.all();
    for (const id of ids) if (!all[id]) all[id] = { at: Date.now(), seen: seenOf(null) };
    write(FOLLOW, all);
    changed();
    poll(true);
  } catch {}
}

let started = false;
export function startAlerts() {
  if (started) return;
  started = true;
  mine.all();
  sendWatch();
  paintBells();
  poll();
  syncServer();
  setInterval(() => {
    mine.all();
    if (!document.hidden) poll();
  }, POLL_MS);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && Date.now() - lastPoll > POLL_MS) poll();
  });
  window.addEventListener("nx-auth", syncServer);
  window.addEventListener("nx-lang", sendWatch);
  window.addEventListener("storage", (event) => {
    if (event.key === FOLLOW || event.key === MINE) changed();
  });
}

export { remember, paintBells };
