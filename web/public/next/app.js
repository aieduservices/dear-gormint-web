import { html } from "/next/ui.js?v=1";
import { hydrate, icon } from "/next/icons.js?v=1";
import { index, unit, children, search, unitType, levelName, districtOf, mock, pathUnit } from "/next/data.js?v=4";
import { toast, closeSheet, trap, esc, syncFollows } from "/next/ui.js?v=1";
import { get } from "/next/api.js?v=15";
import { render, breadcrumb, list, setTab } from "/next/dossier.js?v=7";
import {
  auth,
  account,
  signout,
  resend,
  deleteAccount,
  deleteAccountConfirm,
  confirmed,
  user,
  ensure,
} from "/next/auth.js?v=6";
import { init, select, subscribe, zoom, reset, setView, setMeasure, locate, potholes } from "/next/map.js?v=6";
import {
  openIssue,
  vote,
  share,
  closeIssue,
  report,
  remove,
  reply,
  commentVote,
  deleteComment,
  removeConfirmed,
  cancelInline,
  cancelReply,
  selectCategory,
  selectSubtopic,
  toggleTopics,
} from "/next/issues.js?v=17";
import { compose, next, back, category, setPoint } from "/next/compose.js?v=17";
import { toggle, manage } from "/next/feed.js?v=7";
import { videos } from "/next/videos.js?v=21";
import { ask } from "/next/ask.js?v=5";
import { exploreHome, placePage, placeHash, leavePlace } from "/next/place.js?v=4";
import { startI18n, langPicker } from "/next/i18n.js?v=6";
import { startAlerts, bellButton } from "/next/alerts.js?v=6";
let selected = { id: "IN", name: "India", path: ["IN"] },
  idx,
  searchTimer,
  searchItems = [],
  searchActive = -1,
  locatedUnit,
  featureNames = {},
  pendingCategory = "",
  lastExplore = "";
const isLocal = () => ["localhost", "127.0.0.1"].includes(location.hostname);
// Inside the Android app the app's own top bar replaces this header, so the page shows only its content.
if (/DearGormintApp/.test(navigator.userAgent)) document.documentElement.classList.add("in-app");
const q = document.querySelector("#search");
function route() {
  const h = location.hash.slice(1);
  if (h.startsWith("/i/")) {
    const id = decodeURIComponent(h.slice(3));
    if (!document.querySelector("#dossier-content").childElementCount) {
      document.body.classList.add("place-mode");
      exploreHome(document.querySelector("#dossier-content"));
    }
    openIssue(id);
    return;
  }
  closeSheet();
  if (h === "/feed" || !h || h === "/") {
    // The feed is the landing page; "#/feed" is an old link.
    location.replace("#/videos");
    return;
  }
  const videoMode = h === "/videos" || h === "/report-video" || h.startsWith("/p/");
  // The video pages are full pages: the map stays hidden until the reader goes back to Explore.
  document.body.classList.toggle("video-mode", videoMode);
  if (videoMode) {
    setNav("feed");
    videos(h.startsWith("/p/") ? decodeURIComponent(h.slice(3)) : h === "/report-video");
    return;
  }
  setNav("explore");
  // Explore is search first: a place page with the people responsible; the map only on request.
  const placeMode = h === "/explore" || h.startsWith("/place/");
  document.body.classList.toggle("place-mode", placeMode);
  if (!placeMode) leavePlace();
  if (placeMode) {
    lastExplore = location.hash || "#/explore";
    document.querySelector("#breadcrumbs")?.replaceChildren();
    const panel = document.querySelector("#dossier-content");
    document.querySelector(".dossier").scrollTop = 0;
    panel.scrollTop = 0;
    if (h.startsWith("/place/")) {
      const [path, query = ""] = h.slice(7).split("?");
      const params = new URLSearchParams(query);
      placePage(panel, decodeURIComponent(path), params.get("d") || "", params.get("road") || "");
    } else exploreHome(panel);
    return;
  }
  if (h.startsWith("/u/")) {
    const p = h.slice(3).split("/"),
      ids = p.filter((x) => /^[A-Z]+[0-9]/.test(x) || x === "IN"),
      id = ids.at(-1) || "IN",
      tab = p.at(-1) && ["issues", "people", "works", "charter", "overview"].includes(p.at(-1)) ? p.at(-1) : "overview";
    navigate(id, tab, ids);
  } else navigate("IN", "overview");
}
async function navigate(id, tab = "overview", ids = []) {
  try {
    const d = ids.find((x) => x.startsWith("D"));
    selected = await unit(id, { id, path: ids, district: d });
  } catch {
    toast("This place is not in the open data.");
    selected = await unit("IN");
  }
  const path = await pathUnit(selected.id, selected).catch(() => [selected]);
  breadcrumb(path);
  document.querySelector(".dossier").scrollTop = 0;
  document.querySelector("#dossier-content").scrollTop = 0;
  window.scrollTo(0, 0);
  await render(selected, tab);
  if (tab === "issues" && pendingCategory) {
    const value = pendingCategory;
    pendingCategory = "";
    await selectCategory(value);
  }
  if (user())
    get("/v2/me", { auth: true })
      .then((profile) => syncFollows(profile.subs || [], profile.subLabels || {}))
      .catch(() => {});
  if (locatedUnit?.id === selected.id && !["W", "V", "G", "U", "T"].includes(selected.id[0])) {
    const h = document.querySelector(".dossier-heading");
    if (h && !h.querySelector('[data-action="set-home"]'))
      h.insertAdjacentHTML("beforeend", '<button class="text-button" data-action="set-home">Set as my home</button>');
  }
  select(selected);
  document.querySelector(".map-info").classList.toggle("hidden", selected.id !== "IN");
}
function url(id, tab = "overview", p = []) {
  const x = p.length ? p : selected.path || [];
  let route =
    "/u/" +
    (id === "IN"
      ? "IN"
      : x
          .filter(
            (i) => i !== "IN" && !i.startsWith("S") && !i.startsWith("T") && !i.startsWith("B") && !i.startsWith("U"),
          )
          .join("/"));
  if (id === "IN") route = "/u/IN";
  else if (!route.endsWith("/" + id)) {
    if (route === "/u/") route = "/u/" + id;
    else route += "/" + id;
  }
  if (id !== "IN" && (id.startsWith("D") || id.startsWith("S")) && !p.length) route = "/u/" + id;
  return "#" + route + (tab !== "overview" ? "/" + tab : "");
}
async function go(id, tab = "overview", p = [], district = "") {
  const hint = district || p.find((x) => x.startsWith("D")) || "";
  if (id !== "IN" && !["S", "D", "P"].includes(id[0]) && !hint) {
    toast("Choose the district first.");
    return;
  }
  const place = await unit(id, { district: hint, path: p }).catch(() => null);
  if (!place && hint) {
    toast("This unit is not in open data. Showing its district.");
    id = hint;
  }
  const route =
    id === "IN" ? "#/u/IN" : hint && id !== hint && !id.startsWith("P") ? "#/u/" + hint + "/" + id : "#/u/" + id;
  const target = route + (tab !== "overview" ? "/" + tab : "");
  if (location.hash === target) navigate(id, tab, hint ? [hint, id] : []);
  else location.hash = target;
}
function setNav(n) {
  document
    .querySelectorAll(".nav")
    .forEach((e) => e.classList.toggle("active", e.dataset.action === (n === "feed" ? "feed" : "explore")));
}
function searchRows(list) {
  searchItems = list;
  searchActive = list.length ? 0 : -1;
  const e = document.querySelector("#search-results");
  e.hidden = !list.length;
  e.innerHTML = list
    .map(
      (x, i) =>
        html`<button
          role="option"
          aria-selected="${i === 0}"
          data-action="search-unit"
          data-id="${esc(x[0])}"
          data-district="${esc(x[3] || "")}"
        >
          <span>${icon("pin", 16)}</span>
          <span>${esc(x[1])}<small>${esc(x[2])}</small> </span>${icon("arrow", 16)}
        </button>`,
    )
    .join("");
  q.setAttribute("aria-expanded", String(!!list.length));
}
q.addEventListener("focus", () => document.querySelector(".map-info").classList.add("hidden"));
q.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    try {
      searchRows(await search(q.value, idx, districtOf(selected.id, selected.path)));
    } catch {
      searchRows([]);
    }
  }, 120);
});
q.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    document.querySelector("#search-results").hidden = true;
    q.setAttribute("aria-expanded", "false");
  }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    searchActive = Math.max(0, Math.min(searchItems.length - 1, searchActive + (e.key === "ArrowDown" ? 1 : -1)));
    document
      .querySelectorAll("#search-results button")
      .forEach((b, i) => b.setAttribute("aria-selected", String(i === searchActive)));
  }
  if (e.key === "Enter" && searchItems[searchActive]) {
    go(searchItems[searchActive][0], "overview", [], searchItems[searchActive][3] || "");
    q.value = "";
    searchRows([]);
  }
});
function about() {
  import("/next/ui.js?v=1").then(({ sheet }) =>
    sheet(
      html`<div class="sheet-head">
          <span class="eyebrow">DEAR GORMINT</span>
          <h2 id="sheet-title">A clearer public record.</h2>
          <p>
            Know who runs your place, what you are owed and what needs fixing. This is independent civic information,
            not a government service.
          </p>
        </div>
        <div class="sheet-body">
          <p>
            Official boundaries come from the Local Government Directory. Community reports are public and are not
            official findings.
          </p>
          <h3>Your data</h3>
          <p>Reading needs no account. “Locate me” works inside your browser; your coordinates are not sent to us.</p>
          <p>
            An account needs an email address, which Google Firebase keeps for sign-in. It is never shown. Your name,
            handle, posts, comments, photos and the home district you choose are public.
          </p>
          <p>
            Photos are resized before upload, which removes hidden location data. You can delete a post, or your whole
            account, at any time.
          </p>
          <h3>Sources</h3>
          <p>
            Places: Local Government Directory. Boundaries and panchayat works: open data collected by the DataMeet
            community (CC0). MPs and MLAs: Digital Sansad and PRS Legislative Research (CC BY 4.0). Every record shows
            its own source and date.
          </p>
          <a class="portal" href="/privacy">Privacy ${icon("external", 16)}</a>
          ${/DearGormintApp/.test(navigator.userAgent)
            ? "" // donations are not offered inside the Android app (Google Play rules)
            : html`<h3>Support</h3>
                <p>Dear Gormint is free and open source. Donations keep the servers running.</p>
                <a class="portal" href="https://razorpay.me/@aieduservices" target="_blank" rel="noopener">&#10084; Donate via Razorpay ${icon("external", 16)}</a>`}
        </div>`,
    ),
  );
}
function accountLabel() {
  const e = document.querySelector('[data-action="auth"] span:last-child');
  if (e) e.textContent = user() ? "Account" : "Sign in";
}
const actions = {
  explore: () => {
    if (location.hash === "#/explore") route();
    else location.hash = "#/explore";
  },
  feed: () => (location.hash = "#/videos"),
  auth: () => auth(),
  "auth-signup": () => auth("signup"),
  "auth-reset": () => auth("reset"),
  verify: resend,
  signout,
  "delete-account": deleteAccount,
  "delete-account-confirm": deleteAccountConfirm,
  verified: confirmed,
  "change-home": () => {
    closeSheet();
    toast("Open a place and choose Set as my home.");
  },
  "cancel-inline": cancelInline,
  "cancel-reply": cancelReply,
  "delete-issue-confirm": (e) => removeConfirmed(e.dataset.id),
  category: (e) => {
    if (!document.querySelector("#issue-filters")) {
      pendingCategory = e.dataset.cat;
      go(selected.id, "issues", selected.path);
    } else selectCategory(e.dataset.cat);
  },
  topics: toggleTopics,
  subtopic: (e) => selectSubtopic(e.dataset.sub),
  "compose-category": (e) => compose(selected, e.dataset.cat),
  about,
  locate: () => locate(),
  "zoom-in": () => zoom(1),
  "zoom-out": () => zoom(-1),
  reset: () => {
    reset();
    go("IN");
  },
  "view-admin": () => {
    setView("admin");
    document
      .querySelectorAll(".map-switch button")
      .forEach((e) => e.classList.toggle("active", e.dataset.action === "view-admin"));
  },
  "view-const": () => {
    setView("const");
    document
      .querySelectorAll(".map-switch button")
      .forEach((e) => e.classList.toggle("active", e.dataset.action === "view-const"));
  },
  unit: (e) => go(e.dataset.id, "overview", JSON.parse(e.dataset.path || "[]")),
  tab: (e) => {
    if (innerWidth <= 760) {
      const panel = document.querySelector(".dossier");
      panel.classList.remove("snap", "snap-full");
      panel.classList.add(e.dataset.tab === "issues" ? "snap-full" : "snap");
    }
    go(selected.id, e.dataset.tab, selected.path);
  },
  "search-unit": (e) => {
    go(e.dataset.id, "overview", [], e.dataset.district || "");
    q.value = "";
    searchRows([]);
  },
  list,
  back: () => render(selected),
  issue: (e) => (location.hash = "#/i/" + e.dataset.id),
  vote: (e) => vote(e.dataset.id, Number(e.dataset.v)),
  share: (e) => share(e.dataset.id),
  "close-sheet": () => {
    closeSheet();
    if (location.hash.startsWith("#/i/")) location.hash = afterSheet();
  },
  "close-issue": (e) => closeIssue(e.dataset.id),
  report: (e) => report(e.dataset.id),
  "delete-issue": (e) => remove(e.dataset.id),
  reply: (e) => reply(e.dataset.id),
  "comment-vote": (e) => commentVote(e.dataset.id, e.dataset.issue),
  "delete-comment": (e) => deleteComment(e.dataset.id, e.dataset.issue),
  compose: () => compose(selected),
  "compose-next": next,
  "compose-back": back,
  "compose-point": () => setPoint("point"),
  "compose-stretch": () => setPoint("stretch"),
  ask: () => ask(selected),
  follow: (e) => toggle(e.dataset.tag),
  "manage-tags": manage,
  "set-home": async (e) => {
    const { put } = await import("/next/api.js?v=15");
    const place = e?.dataset.id
      ? await unit(e.dataset.id, { district: districtOf(selected.id, selected.path), path: selected.path })
      : selected;
    const district = districtOf(place.id, place.path);
    try {
      await put("/v2/me", { home: place.id, ...(district ? { district } : {}) }, { auth: true });
      toast("Home saved.");
    } catch (error) {
      toast(error.message);
    }
  },
  measure: (e) => {
    setMeasure(e.dataset.measure);
    document.querySelectorAll('[data-action="measure"]').forEach((x) => x.classList.toggle("active", x === e));
  },
};
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-action],.map-area")) document.querySelector(".map-info").classList.add("hidden");
  const b = e.target.closest("[data-action]");
  if (b && actions[b.dataset.action]) {
    e.preventDefault();
    actions[b.dataset.action](b);
  }
  if (!e.target.closest(".search-wrap")) searchRows([]);
});
document.addEventListener("change", (e) => {
  if (e.target.id === "compose-cat") category();
  if (e.target.id === "potholes") potholes(e.target.checked);
});
document.addEventListener("keydown", (e) => {
  trap(e);
  if (e.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) {
    e.preventDefault();
    q.focus();
  }
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    const t = e.target.closest('[role="tab"]');
    if (t) {
      const a = [...t.parentElement.querySelectorAll('[role="tab"]')],
        i = a.indexOf(t),
        n = a[(i + (e.key === "ArrowRight" ? 1 : -1) + a.length) % a.length];
      n.focus();
      n.click();
    }
  }
});
// Closing a post returns to the place page or search when that is where the reader came from.
function afterSheet() {
  return document.body.classList.contains("place-mode") ? lastExplore || "#/explore" : url(selected.id);
}
document.querySelector("#sheet-backdrop").onclick = () => {
  closeSheet();
  if (location.hash.startsWith("#/i/")) location.hash = afterSheet();
};
window.addEventListener("hashchange", route);
window.addEventListener("nx-auth", () => {
  accountLabel();
  if (location.hash === "#/videos") videos(false);
  if (user())
    get("/v2/me", { auth: true })
      .then((profile) => syncFollows(profile.subs || [], profile.subLabels || {}))
      .catch(() => {});
});
subscribe((k, v) => {
  if (document.body.classList.contains("place-mode") && (k === "feature" || k === "located")) {
    location.hash = placeHash(v.id, v.district || "");
    return;
  }
  if (k === "feature") {
    featureNames[v.id] = v.name;
    go(v.id, "overview", [], v.district || "");
    toast(v.name || v.id);
  }
  if (k === "located") {
    locatedUnit = v;
    featureNames[v.id] = v.name;
    go(v.id, "overview", [], v.district || "");
    toast(
      (v.note || "") +
        "Found " +
        v.name +
        (v.accuracy > 100 ? " (accuracy about " + Math.round(v.accuracy) + " metres)" : "") +
        ". You can set it as your home.",
    );
  }
});
const grip = document.querySelector(".drag-handle");
let startY = 0;
grip.addEventListener("pointerdown", (e) => {
  startY = e.clientY;
  grip.setPointerCapture(e.pointerId);
});
grip.addEventListener("pointerup", (e) => {
  const d = e.clientY - startY,
    p = document.querySelector(".dossier");
  if (d < -30) {
    if (p.classList.contains("snap")) {
      p.classList.remove("snap");
      p.classList.add("snap-full");
    } else p.classList.add("snap");
  } else if (d > 30) {
    if (p.classList.contains("snap-full")) {
      p.classList.remove("snap-full");
      p.classList.add("snap");
    } else p.classList.remove("snap");
  }
});
grip.addEventListener("dblclick", () => {
  const p = document.querySelector(".dossier");
  p.classList.toggle("snap-full");
});
hydrate();
accountLabel();
// Notifications and the reading language are reachable from the header on every page.
document.querySelector(".top-actions")?.insertAdjacentHTML("afterbegin", bellButton("top-bell") + langPicker("top-lang"));
document.querySelector(".brand")?.setAttribute("translate", "no");
startI18n();
startAlerts();
index()
  .then((x) => (idx = x))
  .catch(() => {});
route();
init();
if (mock()) document.body.classList.add("mock");
const measures = document.createElement("div");
measures.className = "map-measures";
measures.innerHTML =
  "<span>SHOW</span>" +
  [
    ["spend", "Works spend"],
    ["done", "Works done"],
    ["open", "Open issues"],
  ]
    .map(
      ([k, n]) =>
        '<button data-action="measure" data-measure="' +
        k +
        '" class="' +
        (k === "spend" ? "active" : "") +
        '">' +
        n +
        "</button>",
    )
    .join("");
document.querySelector(".map-bottom").prepend(measures);
const fab = document.createElement("button");
fab.className = "report";
fab.dataset.action = "compose";
fab.innerHTML = icon("plus", 19) + "<span>Report an issue</span>";
document.querySelector("#panel-action").append(fab);
