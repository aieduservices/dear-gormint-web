import { get } from "/next/api.js?v=14";
import { html, esc, toast, money } from "/next/ui.js?v=1";
import { unit as findUnit } from "/next/data.js?v=3";
import { position, placeAt, select } from "/next/map.js?v=5";
import { issueCard } from "/next/issues.js?v=16";
import { helpFind, tipForm, sourcesPanel, researchTask, openDataHints } from "/next/research.js?v=1";

/*
 * Explore: search first. A place page shows who is responsible in all three branches, public works, posts and news.
 * The map stays hidden until the reader asks for it.
 */

// Role keys of the people directory, bottom to top within each branch.
const ROLES = {
  legislative: [
    ["ward_member", "Ward member"],
    ["sarpanch", "Sarpanch / Mukhiya"],
    ["ward_councillor", "Ward councillor"],
    ["mla", "MLA (state assembly)"],
    ["mp", "MP (Lok Sabha)"],
  ],
  executive: [
    ["gp_secretary", "Panchayat secretary"],
    ["ward_office", "Ward office"],
    ["assistant_engineer", "Assistant engineer"],
    ["bdo", "Block Development Officer"],
    ["commissioner", "Municipal Commissioner"],
    ["ceo_zp", "Zila Parishad CEO"],
    ["collector", "District Collector / DC"],
    ["state_dept", "State department"],
    ["cpgrams", "Union grievance portal (CPGRAMS)"],
  ],
  judiciary: [
    ["dlsa", "District Legal Services Authority"],
    ["district_court", "District & Sessions Court"],
    ["high_court", "High Court"],
  ],
};
const BRANCHES = [
  ["legislative", "🏛️", "Legislative", "Elected representatives"],
  ["executive", "🏢", "Executive", "Offices that do the work"],
  ["judiciary", "⚖️", "Judiciary", "Free legal aid and courts, for escalation"],
];
const branchOf = (role) => Object.keys(ROLES).find((b) => ROLES[b].some(([key]) => key === role)) || "";
const rank = (branch, role) => {
  const i = ROLES[branch]?.findIndex(([key]) => key === role);
  return i < 0 ? 99 : i;
};
const roleLabel = (role) => Object.values(ROLES).flat().find(([key]) => key === role)?.[1] || role;

export function placeHash(unit, district = "", road = "") {
  const query = new URLSearchParams();
  if (district) query.set("d", district);
  if (road) query.set("road", road);
  return "#/place/" + encodeURIComponent(unit) + (query.toString() ? "?" + query : "");
}

function https(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}
const host = (url) => new URL(url).hostname.replace(/^www\./, "");
const day = (at) => new Date(at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const tel = (phone) => String(phone || "").replace(/[^\d+]/g, "");

/* ---------- Search ---------- */

let typing;
let lastItems = [];

export function exploreHome(panel) {
  panel.innerHTML = html`<div class="px">
    <header class="px-hero">
      <span class="eyebrow">EXPLORE</span>
      <h1>Who is responsible for your place?</h1>
      <p>Search any road, village, town or ward. See the elected representatives, the offices and the courts for it,
        with phone numbers and emails, plus public works, posts and news.</p>
    </header>
    <form class="px-search" role="search" autocomplete="off">
      <span aria-hidden="true">🔎</span>
      <input id="px-q" type="search" enterkeyhint="search"
        placeholder="Search a road, village, town or ward — e.g. Khan Road, Hazaribagh"
        aria-label="Search a road, village, town or ward" aria-controls="px-suggest" aria-expanded="false" />
      <button type="submit" class="primary">Search</button>
    </form>
    <div id="px-suggest" class="px-suggest" role="listbox" aria-label="Places" hidden></div>
    <p class="px-status" role="status"></p>
    <button type="button" class="px-locate">📍 Use my location</button>
    <section class="px-try">
      <h2>Try</h2>
      <div>
        <button type="button" data-try="Khan Road, Hazaribagh, Jharkhand">Khan Road, Hazaribagh</button>
        <button type="button" data-try="Bahadko Kalan">Bahadko Kalan</button>
        <button type="button" data-try="Kannamangala">Kannamangala</button>
      </div>
    </section>
    <p class="px-foot"><a class="text-button" href="#/u/IN">Browse the map of India and its public record</a></p>
  </div>`;
  const form = panel.querySelector(".px-search");
  const input = form.querySelector("input");
  const box = panel.querySelector("#px-suggest");
  const status = panel.querySelector(".px-status");
  let active = -1;
  let request = 0;
  const show = (items) => {
    lastItems = items;
    active = items.length ? 0 : -1;
    box.hidden = !items.length;
    input.setAttribute("aria-expanded", String(!!items.length));
    box.innerHTML = items
      .map(
        (item, i) => html`<button type="button" role="option" aria-selected="${i === 0}" data-pick="${i}">
          <span aria-hidden="true">📍</span>
          <span><b>${esc(item.name)}</b><small>${esc(item.label || (item.path || []).join(", "))}</small>
            ${item.road ? html`<em>🛣️ ${esc(item.road)}</em>` : ""}</span>
        </button>`,
      )
      .join("");
  };
  const lookup = async (q) => {
    const mine = ++request;
    status.textContent = "";
    if (q.trim().length < 2) return show([]);
    try {
      const data = await get("/v2/places?q=" + encodeURIComponent(q.trim()));
      if (mine !== request) return;
      show(data.items || []);
      if (!data.items?.length) status.textContent = "No place found. Add the district or state, e.g. “Khan Road, Hazaribagh”.";
    } catch (error) {
      if (mine === request) status.textContent = error.message;
    }
    return lastItems;
  };
  const open = (item) => {
    if (!item) return;
    sessionStorage.setItem("nx-place-" + item.unit, JSON.stringify(item));
    location.hash = placeHash(item.unit, item.district, item.road || "");
  };
  input.oninput = () => {
    clearTimeout(typing);
    typing = setTimeout(() => lookup(input.value), 300);
  };
  input.onkeydown = (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      active = Math.max(0, Math.min(lastItems.length - 1, active + (event.key === "ArrowDown" ? 1 : -1)));
      box.querySelectorAll("[data-pick]").forEach((b, i) => b.setAttribute("aria-selected", String(i === active)));
    }
    if (event.key === "Escape") show([]);
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    clearTimeout(typing);
    const items = lastItems.length && active >= 0 ? lastItems : await lookup(input.value);
    open(items?.[Math.max(0, active)]);
  };
  box.onclick = (event) => {
    const pick = event.target.closest("[data-pick]");
    if (pick) open(lastItems[Number(pick.dataset.pick)]);
  };
  panel.querySelector(".px-try").onclick = async (event) => {
    const value = event.target.closest("[data-try]")?.dataset.try;
    if (!value) return;
    input.value = value;
    await lookup(value);
    input.focus();
  };
  const locate = panel.querySelector(".px-locate");
  locate.onclick = async () => {
    locate.disabled = true;
    locate.textContent = "📍 Finding where you are…";
    try {
      const p = await position();
      const found = await placeAt(p.coords.latitude, p.coords.longitude);
      if (!found) throw Error("No boundary data is available for this location.");
      location.hash = placeHash(found.id, found.district || "");
    } catch (error) {
      toast(error.message || "Could not find your location.");
    } finally {
      locate.disabled = false;
      locate.textContent = "📍 Use my location";
    }
  };
}

/* ---------- Place page ---------- */

function badge(entry) {
  if (entry.stale) return html`<span class="px-badge wait">⏳ Being re-checked</span>`;
  if (entry.method === "official") return html`<span class="px-badge ok">✅ Verified</span>`;
  if (entry.method === "directory") return html`<span class="px-badge dir">📒 Listed in a public directory</span>`;
  if (entry.method === "open-data") return html`<span class="px-badge ok">📂 Open data</span>`;
  if (entry.method === "crowd-verified") return html`<span class="px-badge crowd">👥 Confirmed by readers</span>`;
  if (!entry.method || (!entry.email && !entry.phone && !entry.person))
    return html`<span class="px-badge wait">🔍 Being researched</span>`;
  return html`<span class="px-badge web">🔎 Found online</span>`;
}

const needsHelp = (entry) => !entry.email && !entry.phone;

/** Research actions on a card: help find the contact (when missing) and the reader tip form. */
function helpers(role, missing) {
  return html`<div class="px-help">
      ${missing ? html`<button type="button" class="px-btn find" data-help="${esc(role)}">🔎 Help find this contact</button>` : ""}
      <button type="button" class="text-button" data-tip="${esc(role)}">Know their contact? Add it</button>
    </div>
    <div class="px-tip" hidden></div>`;
}

/** Contacts only seen in hints so far: shown collapsed, never as the main card. */
function candidates(list = []) {
  if (!list.length) return "";
  return html`<details class="px-cands">
    <summary>Unconfirmed tips (${list.length})</summary>
    <ul>
      ${list
        .map((c) => {
          const sources = (c.sources || []).map(https).filter(Boolean);
          return html`<li>
            ${c.person ? html`<b translate="no">${esc(c.person)}</b>` : ""}
            <span translate="no">${[c.email, c.phone].filter(Boolean).map(esc).join(" · ")}</span>
            ${sources.length
              ? html`<small>${sources.map((u) => html`<a href="${esc(u)}" target="_blank" rel="noopener nofollow" translate="no">${esc(host(u))}</a>`).join(" · ")}</small>`
              : ""}
          </li>`;
        })
        .join("")}
    </ul>
    <small class="muted">Not verified yet: seen only in search results or readers’ tips. Do not rely on these until they appear on an official page.</small>
  </details>`;
}

function person(entry, tips = []) {
  const email = EMAIL.test(entry.email || "") ? entry.email : "";
  const portal = https(entry.portal);
  const sources = (entry.sources || []).map(https).filter(Boolean);
  return html`<article class="px-person" data-role="${esc(entry.role)}">
    <header><span class="px-role">${esc(entry.label || roleLabel(entry.role))}</span>${badge(entry)}</header>
    ${entry.person ? html`<b class="px-name" translate="no">${esc(entry.person)}</b>` : ""}
    ${entry.org ? html`<span class="px-org">${esc(entry.org)}</span>` : ""}
    ${entry.phone || email
      ? html`<p class="px-lines" translate="no">${[entry.phone ? esc(entry.phone) : "", email ? esc(email) : ""].filter(Boolean).join(" · ")}</p>`
      : ""}
    <div class="px-contact">
      ${entry.phone ? html`<a class="px-btn call" href="tel:${esc(tel(entry.phone))}">📞 Call</a>` : ""}
      ${email ? html`<a class="px-btn" href="mailto:${esc(encodeURIComponent(email))}">✉️ Email</a>` : ""}
      ${portal ? html`<a class="px-btn" href="${esc(portal)}" target="_blank" rel="noopener">🌐 Portal</a>` : ""}
      ${!entry.phone && !email && !portal ? html`<small class="px-none">No public contact found yet.</small>` : ""}
    </div>
    ${sources.length || entry.verifiedAt
      ? html`<small class="px-src">${sources.length
          ? html`<span>Sources:</span> ${sources
              .map((url) => html`<a href="${esc(url)}" target="_blank" rel="noopener nofollow" translate="no">${esc(host(url))}</a>`)
              .join(" · ")}`
          : ""}${entry.verifiedAt ? html` · <span>checked</span> ${esc(day(entry.verifiedAt))}` : ""}</small>`
      : ""}
    ${entry.method === "crowd-verified" ? html`<small class="px-none">Reported by several readers; used only as a copy (Cc) until an official page confirms it.</small>` : ""}
    ${candidates(tips)}
    ${helpers(entry.role, needsHelp(entry))}
  </article>`;
}

function pending(role, tips = []) {
  return html`<article class="px-person pending" data-role="${esc(role)}">
    <header><span class="px-role">${esc(roleLabel(role))}</span><span class="px-badge wait">🔍 Being researched</span></header>
    <small class="px-none">We are looking for this office’s official contact. Check back soon.</small>
    ${candidates(tips)}
    ${helpers(role, true)}
  </article>`;
}

/** Unconfirmed contacts for a branch: `candidates` may be a per-branch object or a flat list with roles. */
function tipsFor(directory, key, role) {
  const all = directory?.candidates;
  const list = Array.isArray(all) ? all : all?.[key] || directory?.branches?.[key + "Candidates"] || [];
  return list.filter((c) => c.role === role);
}

function branch([key, emoji, title, note], directory) {
  const entries = [...(directory?.branches?.[key] || [])].sort((a, b) => rank(key, a.role) - rank(key, b.role));
  const missing = (directory?.missing || []).filter((role) => branchOf(role) === key && !entries.some((e) => e.role === role));
  const cards = [
    ...entries.map((e) => [rank(key, e.role), person(e, tipsFor(directory, key, e.role))]),
    ...missing.map((role) => [rank(key, role), pending(role, tipsFor(directory, key, role))]),
  ].sort((a, b) => a[0] - b[0]);
  return html`<section class="px-branch" data-branch="${key}">
    <h2><span aria-hidden="true">${emoji}</span> ${title} <small>${note}</small></h2>
    ${cards.length ? cards.map(([, card]) => card).join("") : html`<p class="muted">Nothing found yet.</p>`}
  </section>`;
}

function works(list = []) {
  const rows = list.filter((w) => https(w.source));
  if (!rows.length)
    return html`<p class="muted">No public works with a source yet. Searching for this place asks our researcher to look.</p>`;
  return html`<ul class="px-works">
    ${rows
      .map(
        (w) => html`<li>
          <b>${esc(w.title)}</b>
          <span class="px-work-meta">
            ${w.status ? html`<span class="px-chip">${esc(w.status)}</span>` : ""}
            ${w.amount ? html`<span translate="no">${esc(money(w.amount))}</span>` : ""}
            ${w.date ? html`<span>${esc(/^\d{4}(-\d\d)?(-\d\d)?$/.test(w.date) || typeof w.date === "number" ? day(w.date) : w.date)}</span>` : ""}
            <a href="${esc(https(w.source))}" target="_blank" rel="noopener nofollow" translate="no">${esc(host(https(w.source)))} ↗</a>
          </span>
        </li>`,
      )
      .join("")}
  </ul>`;
}

function news(list = []) {
  const rows = list.filter((n) => https(n.url));
  if (!rows.length) return html`<p class="muted">No local civic news this week.</p>`;
  return html`<div class="px-news">
    ${rows
      .map(
        (n) => html`<a href="${esc(https(n.url))}" target="_blank" rel="noopener"
          ><b translate="no">${esc(n.title)}</b><small>${esc(n.source || "News")}${n.at ? " · " + esc(day(n.at)) : ""}</small></a
        >`,
      )
      .join("")}
  </div>`;
}

let mapOpen = false;

export async function placePage(panel, id, district = "", road = "") {
  panel.innerHTML = html`<div class="px"><div class="skeleton"><i></i><i></i><i></i></div></div>`;
  const hint = JSON.parse(sessionStorage.getItem("nx-place-" + id) || "null");
  let data;
  try {
    const query = new URLSearchParams({ unit: id });
    if (district) query.set("district", district);
    if (road) query.set("road", road);
    data = await get("/v2/explore?" + query);
  } catch (error) {
    panel.innerHTML = html`<div class="px">
      <a class="px-back" href="#/explore">← Search another place</a>
      <div class="empty"><strong>Could not open this place</strong><p>${esc(error.message)}</p></div>
    </div>`;
    return;
  }
  if (!panel.isConnected || !location.hash.startsWith("#/place/")) return;
  const place = { ...(hint || {}), ...(data.place || {}), unit: data.place?.unit || id };
  const names = (place.path || []).filter((name) => name && name !== place.name);
  const stats = data.stats || {};
  panel.innerHTML = html`<div class="px">
    <a class="px-back" href="#/explore">← Search another place</a>
    <header class="px-head">
      <span class="eyebrow">${esc(names.join(" › ") || "India")}</span>
      <h1>${esc(place.name || id)}</h1>
      ${road ? html`<p class="px-road">🛣️ ${esc(road)}</p>` : ""}
      <p class="px-stats"><b>${esc(stats.open || 0)}</b> <span>open posts</span> · <b>${esc(stats.closed || 0)}</b> <span>resolved</span></p>
      <div class="px-head-actions">
        <button type="button" class="px-report">➕ Report a problem here</button>
        <button type="button" class="px-map-toggle" aria-pressed="false">🗺️ Show on map</button>
      </div>
    </header>
    ${BRANCHES.map((b) => branch(b, data.directory)).join("")}
    <section class="px-section px-sources" id="px-sources" hidden></section>
    <section class="px-section"><h2><span aria-hidden="true">🏗️</span> Public works</h2>${works(data.works)}</section>
    <section class="px-section"><h2><span aria-hidden="true">📣</span> Posts here</h2>
      ${data.posts?.length ? html`<div class="px-posts">${data.posts.map(issueCard).join("")}</div>` : html`<p class="muted">No posts here yet. Be the first to report a problem.</p>`}
    </section>
    <section class="px-section"><h2><span aria-hidden="true">📰</span> Local news</h2>${news(data.news)}</section>
    <p class="px-foot"><a class="text-button" href="#/u/${esc(district && district !== id ? district + "/" + id : id)}">Open the full public record for this place</a></p>
  </div>`;
  panel.querySelector(".px-report").onclick = () => {
    sessionStorage.setItem(
      "nx-report-place",
      JSON.stringify({ id: place.unit, name: place.name, district: district || place.district || "", road }),
    );
    location.hash = "#/report-video";
  };
  // Research: help find missing contacts, reader tips, official sources for the first missing role.
  const sources = panel.querySelector("#px-sources");
  const dist = district || place.district || "";
  const missing = (data.directory?.missing || []).filter(Boolean);
  const first = missing.find((role) => branchOf(role) !== "judiciary") || missing[0];
  for (const button of panel.querySelectorAll("[data-help]"))
    button.onclick = async () => {
      button.disabled = true;
      try {
        await helpFind({
          unit: place.unit,
          district: dist,
          role: button.dataset.help,
          panel: sources,
          onDone: (ok) => {
            if (ok) button.textContent = "✅ Sent — thank you";
          },
        });
      } catch (error) {
        toast(error.message);
      } finally {
        button.disabled = false;
      }
    };
  for (const button of panel.querySelectorAll("[data-tip]"))
    button.onclick = () => {
      const box = button.closest(".px-person").querySelector(".px-tip");
      if (!box.hidden) {
        box.hidden = true;
        return;
      }
      const role = button.dataset.tip;
      tipForm(box, { unit: place.unit, district: dist, role, label: roleLabel(role) });
    };
  if (first) {
    researchTask(place.unit, dist, first)
      .then((task) => {
        if (sources.isConnected && sources.hidden) sourcesPanel(sources, task);
      })
      .catch(() => {});
    // Small, rate-limited open-data lookups from the reader's own connection, only when a contact is missing.
    setTimeout(() => {
      if (panel.isConnected && location.hash.startsWith("#/place/")) openDataHints(place, first, dist);
    }, 1500);
  }
  const toggle = panel.querySelector(".px-map-toggle");
  const paint = () => {
    document.body.classList.toggle("px-map", mapOpen);
    toggle.setAttribute("aria-pressed", String(mapOpen));
    toggle.textContent = mapOpen ? "🗺️ Hide map" : "🗺️ Show on map";
  };
  toggle.onclick = async () => {
    mapOpen = !mapOpen;
    paint();
    if (!mapOpen) return;
    const known = await findUnit(place.unit, { district, id: place.unit, name: place.name }).catch(() => null);
    select({ ...(known || {}), id: place.unit, lat: known?.lat ?? place.lat, lon: known?.lon ?? place.lon, path: known?.path || ["IN", place.unit] });
  };
  paint();
}

export function leavePlace() {
  document.body.classList.remove("px-map");
}
