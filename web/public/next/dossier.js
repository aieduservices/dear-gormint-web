import { html } from "/next/ui.js?v=1";
import { index, unit, children, levelName, synonyms, json, districtOf, unitType } from "/next/data.js?v=1";
import { get, scope } from "/next/api.js?v=12";
import { esc, fmt, money, empty, skeleton, source, follow, btn, date } from "/next/ui.js?v=1";
import { icon } from "/next/icons.js?v=1";
import { issueCards, categoryGrid } from "/next/issues.js?v=13";
let idx,
  selected,
  tab = "overview",
  workData;
const target = () => document.querySelector("#dossier-content");
export const getTab = () => tab;
export function setTab(v) {
  tab = v;
}
const tabs = [
  ["overview", "Overview"],
  ["issues", "Issues"],
  ["people", "People"],
  ["works", "Works"],
  ["charter", "Charter"],
];
const groups = {
  administrative: "Administration",
  executive: "Administration",
  legislative: "Elected representatives",
  judiciary: "Judiciary",
};
const cash = (n) =>
  n == null
    ? "—"
    : "Rs " + (n >= 1e7 ? (n / 1e7).toFixed(2) + " crore" : n >= 1e5 ? (n / 1e5).toFixed(2) + " lakh" : fmt(n));
export function breadcrumb(path) {
  const e = document.querySelector("#breadcrumbs");
  if (!path.length) return;
  const b = (u) =>
    html`<button
      data-action="unit"
      data-id="${esc(u.id)}"
      data-path="${esc(JSON.stringify(u.path || []))}"
      ${u.id === path.at(-1).id ? 'aria-current="page"' : ""}
    >
      ${esc(u.name || "Place")}
    </button>`;
  const last = path.slice(-2);
  const middle = path.slice(1, -2);
  e.innerHTML = middle.length
    ? `${b(path[0])}${icon("chevron", 13)}<details class="crumb-menu">
  <summary aria-label="Show ancestors">…</summary>
  <div>${middle.map(b).join("")}</div>
  </details>${icon("chevron", 13)}${last.map(b).join(icon("chevron", 13))}`
    : path.map(b).join(icon("chevron", 13));
}
export async function render(u, t = "overview") {
  selected = u;
  tab = t;
  idx = await index().catch(() => null);
  const root = target();
  const state = idx?.states?.find((x) => x[0] === u.state)?.[1];
  const shown = levelName(u.id, idx, u).toLowerCase();
  const syn = synonyms(u.id, idx)
    .filter((x) => x.toLowerCase() !== shown && !/[\u0900-\u097f]/.test(x))
    .slice(0, 4);
  root.innerHTML = html`<div class="dossier-heading">
      <div>
        <span class="eyebrow">${esc(u.id === "IN" ? "INDIA" : levelName(u.id, idx, u).toUpperCase())}</span>
        <h2>${esc(u.name)}</h2>
        <p>
          ${esc(
            u.id === "IN"
              ? "28 states and 8 union territories"
              : state && u.id !== u.state
                ? "in " + state
                : idx?.states?.find((x) => x[0] === u.id)?.[4]?.ut
                  ? "Union territory of India"
                  : "State of India",
          )}
        </p>
        ${u.id !== "IN" && !u.id.startsWith("S") && syn.length ? html`<small class="synonyms">Also called: ${esc(syn.join(", "))}</small>` : ""}
      </div>
      ${follow("u:" + u.id, "Follow place")}${["W", "V", "G", "U", "T"].includes(u.id[0])
        ? html`<button class="text-button" data-action="set-home" data-id="${esc(u.id)}">Set as my home</button>`
        : ""}
    </div>
    <div class="tabs" role="tablist" aria-label="Place information">
      ${tabs
        .map(
          ([k, n]) =>
            html`<button
              role="tab"
              aria-selected="${k === tab}"
              tabindex="${k === tab ? 0 : -1}"
              data-action="tab"
              data-tab="${k}"
            >
              <span>${n}</span>
            </button>`,
        )
        .join("")}
    </div>
    <div
      id="tab-content"
      class="tab-content"
      role="tabpanel"
      aria-label="${esc(tabs.find((x) => x[0] === tab)?.[1] || "Overview")}"
    >
      ${skeleton()}
    </div>`;
  const content = document.querySelector("#tab-content");
  if (tab === "overview") await overview(u, content);
  if (tab === "issues") await issueCards(content, { unit: u.id, path: u.path, filters: true });
  if (tab === "people") await people(u, content);
  if (tab === "works") await works(u, content);
  if (tab === "charter") await charter(u, content);
}
async function overview(u, root) {
  root.innerHTML = html`<div class="section-title">
      <div><h3>Public record</h3></div>
      <span></span>
    </div>
    <div class="metric-grid">
      <div>
        <span>${icon("issue", 18)} Open issues</span><strong id="metric-open">—</strong
        ><small
          ><a href="https://deargormint.com/next#/u/${esc(u.id)}/issues" target="_blank" rel="noopener"
            >Community reports</a
          >
          · current</small
        >
      </div>
      <div>
        <span>${icon("works", 18)} Works completed</span><strong id="metric-done">—</strong
        ><small
          ><a href="https://egramswaraj.gov.in/" target="_blank" rel="noopener">Published local works</a> · to
          2024</small
        >
      </div>
    </div>
    <div class="brief">
      <span class="brief-icon">${icon("spark", 22)}</span>
      <div>
        <h4 id="brief-title">Automatic summary</h4>
        <p id="brief-text">Loading the available public record…</p>
        <small id="brief-source"></small>
      </div>
    </div>
    <div id="overview-categories"></div>
    <div class="section-title browse-title">
      <div>
        <h3>${u.id === "IN" ? "Explore by state" : "Explore this place"}</h3>
        <small id="child-count" class="muted"></small>
      </div>
      <button class="text-button" data-action="list">View all ${icon("arrow", 17)}</button>
    </div>
    <div class="browse-list" id="browse-list">${skeleton()}</div>
    <div class="ask-inline">
      <span>${icon("spark", 20)}</span>
      <div><strong>Ask about this place</strong><small>Questions are answered from public records.</small></div>
      <button data-action="ask" aria-label="Ask about this place">${icon("arrow", 20)}</button>
    </div>
    <div class="section-title">
      <div><h3>Trending issues</h3></div>
      <button class="text-button" data-action="tab" data-tab="issues">All issues ${icon("arrow", 17)}</button>
    </div>
    <div id="overview-issues">${skeleton()}</div>`;
  get(scope("/v2/stats?unit=" + encodeURIComponent(u.id), u.id, u))
    .then((j) => {
      const e = document.querySelector("#metric-open");
      if (e) e.textContent = fmt(j.open);
    })
    .catch(() => {});
  get(scope("/v2/ai/brief?unit=" + encodeURIComponent(u.id), u.id, u))
    .then((j) => {
      const e = document.querySelector("#brief-text"),
        h = document.querySelector("#brief-title"),
        s = document.querySelector("#brief-source");
      if (e) e.textContent = j.text || "No open data yet";
      if (h) h.textContent = j.ai ? "AI summary" : "Automatic summary";
      if (s) s.textContent = j.at ? "As of " + date(j.at) : "";
    })
    .catch(() => {
      const e = document.querySelector("#brief-text");
      if (e) e.textContent = "No open data yet. The available public records are shown below.";
    });
  worksMetric(u);
  children(u.id, u)
    .then(async (list) => {
      const e = document.querySelector("#browse-list"),
        c = document.querySelector("#child-count");
      if (!e) return;
      if (c && list.length) {
        const counts = {};
        let all = list;
        if (u.id.startsWith("D"))
          try {
            const d = await json("d/" + u.id + ".json");
            all = (d.units || []).map((x) => ({ id: x[0] }));
          } catch {}
        for (const x of all) {
          if (u.id.startsWith("D") && ["block", "village"].includes(unitType(x.id))) continue;
          const k = unitType(x.id);
          counts[k] = (counts[k] || 0) + 1;
        }
        c.textContent = Object.entries(counts)
          .map(
            ([k, n]) =>
              n +
              " " +
              (n === 1
                ? levelName(all.find((x) => unitType(x.id) === k).id, idx, u).toLowerCase()
                : (k === "urban"
                    ? "towns"
                    : k === "panchayat"
                      ? "panchayats"
                      : k === "subdistrict"
                        ? levelName(all.find((x) => unitType(x.id) === k).id, idx, u).toLowerCase() + "s"
                        : idx?.levels?.find((x) => x.key === k)?.plural || k
                  ).toLowerCase()),
          )
          .join(", ");
      }
      if (!list.length) {
        e.innerHTML = empty("No smaller units yet", "Official boundary data is not available for this place.");
        return;
      }
      e.innerHTML = list
        .slice(0, 5)
        .map(
          (x) =>
            html`<button
              class="place-row"
              data-action="unit"
              data-id="${esc(x.id)}"
              data-path="${esc(JSON.stringify(x.path || []))}"
            >
              <span class="place-no">${icon("pin", 16)}</span
              ><span><strong>${esc(x.name)}</strong><small>${esc(levelName(x.id, idx, x))}</small></span
              >${icon("arrow", 18)}
            </button>`,
        )
        .join("");
    })
    .catch(() => {
      const e = document.querySelector("#browse-list");
      if (e) e.innerHTML = empty("No open data yet", "Places will appear when official data is available.");
    });
  await categoryGrid(document.querySelector("#overview-categories"), u, 6);
  issueCards(document.querySelector("#overview-issues"), { unit: u.id, path: u.path, limit: 2 });
}
async function workFor(u) {
  const d = districtOf(u.id, u.path);
  if (d) {
    const j = await json("works/" + d + ".json");
    const rollup = await json("works/index.json").catch(() => ({}));
    const district = rollup.districts?.[d] || {};
    return { j, w: u.id.startsWith("D") ? { ...j.total, ...district } : j.byUnit?.[u.id], d };
  }
  const j = await json("works/index.json");
  return {
    j,
    w:
      u.id === "IN"
        ? j.IN ||
          Object.values(j.states || {}).reduce(
            (a, x) => ({
              n: (a.n || 0) + (x.n || 0),
              cost: (a.cost || 0) + (x.cost || 0),
              done: (a.done || 0) + (x.done || 0),
            }),
            {},
          )
        : j.states?.[u.id],
    d: "",
  };
}
async function worksMetric(u) {
  try {
    const { w } = await workFor(u);
    const e = document.querySelector("#metric-done");
    if (e) e.textContent = fmt(w?.done);
  } catch {}
}
function recordValue(v, u) {
  return u === "%" ? Number(v).toFixed(1) + "%" : fmt(v) + (u ? " " + u : "");
}
function initials(name) {
  return (name || "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((x) => x[0])
    .join("")
    .toUpperCase();
}
function office(o) {
  const url = o.contact?.url || o.source?.url || o.source || "https://lgdirectory.gov.in/";
  return html`<article class="office">
    <div class="avatar">
      ${o.person?.photo?.startsWith("https:") && !o.person.photo.includes("sansad.in")
        ? html`<img src="${esc(o.person.photo)}" alt="${esc(o.person.name || o.role)}" loading="lazy" />`
        : o.person?.name
          ? esc(initials(o.person.name))
          : icon("user", 24)}
    </div>
    <div>
      <h4>${esc(o.role)}</h4>
      <p>
        ${o.person?.name ? esc(o.person.name) : '<span class="muted">Name not in open data</span>'}${o.person?.party
          ? " · " + esc(o.person.party)
          : ""}${o.person?.since ? " · Since " + esc(date(o.person.since)) : ""}
      </p>
      ${o.does ? html`<p class="muted">${esc(o.does)}</p>` : ""}${!(o.record || []).length && o.branch === "legislative"
        ? '<div class="record"><span>Public record <b>No open data yet</b></span><div><i style="width:0%"></i></div><small>Average not available</small></div>'
        : ""}${(o.record || [])
        .map(
          (r) =>
            html`<div class="record">
              <span>${esc(r.label)} <b>${esc(recordValue(r.value, r.unit))}</b> </span>
              <div>
                <i
                  style="width:${Math.min(
                    100,
                    r.unit === "%"
                      ? Number(r.value)
                      : (100 * Number(r.value)) / Math.max(Number(r.value), Number(r.avg) || 1),
                  )}%"
                >
                </i
                >${r.avg != null
                  ? html`<b
                      class="avg-mark"
                      style="left:${Math.min(
                        100,
                        r.unit === "%"
                          ? Number(r.avg)
                          : (100 * Number(r.avg)) / Math.max(Number(r.value), Number(r.avg) || 1),
                      )}%"
                    ></b>`
                  : ""}${r.stateAvg != null
                  ? html`<b
                      class="avg-mark state"
                      style="left:${Math.min(
                        100,
                        r.unit === "%"
                          ? Number(r.stateAvg)
                          : (100 * Number(r.stateAvg)) / Math.max(Number(r.value), Number(r.avg) || 1),
                      )}%"
                    ></b>`
                  : ""}
              </div>
              <small
                >${r.avg != null
                  ? "National average " + esc(recordValue(r.avg, r.unit))
                  : "No average available"}${r.stateAvg != null
                  ? " · State average " + esc(recordValue(r.stateAvg, r.unit))
                  : ""}
                ${esc(r.period || r.note || "")}</small
              >
            </div>`,
        )
        .join("")}${source(
        typeof o.source === "string" ? { name: "Official source", url: o.source } : o.source,
        o.asOf,
      )}${o.source?.credit || o.source?.name?.includes("PRS")
        ? '<small class="source"><a href="https://prsindia.org/" target="_blank" rel="noopener">PRS Legislative Research · CC BY 4.0</a></small>'
        : ""}${url?.startsWith?.("https:")
        ? html`<a class="text-link" href="${esc(url)}" target="_blank" rel="noopener"
            >Official site ${icon("external", 13)}</a
          >`
        : ""}
    </div>
  </article>`;
}
async function people(u, root) {
  const list = [];
  try {
    if (u.id.startsWith("P") || u.id.startsWith("A")) {
      const data = await json(u.id.startsWith("P") ? "gov/pc.json" : "gov/ac.json");
      list.push(...(data[u.id]?.offices || []));
    }
    const state = u.state || u.id;
    const j = await json("gov/" + (state.startsWith("S") ? state : "IN") + ".json");
    const own = j.offices || j[u.id]?.offices || [];
    if (u.id.startsWith("S") || u.id === "IN") list.push(...own);
    else if (j[u.id]?.offices) list.push(...j[u.id].offices);
    if (u.id.startsWith("D") || ["T", "B", "G", "V", "U", "W"].includes(u.id[0])) {
      const d = districtOf(u.id, u.path);
      if (d) {
        const data = await json("d/" + d + ".json");
        let acs = data.acs || [];
        if (u.lat && u.lon && ["G", "V", "W"].includes(u.id[0])) {
          try {
            const { constituencyAt } = await import("/next/map.js?v=3");
            const q = await constituencyAt(u.lat, u.lon);
            if (q.ac) acs = acs.filter((x) => x[0] === q.ac);
            if (q.pc && !acs.some((x) => x[2] === q.pc)) acs.push([q.ac || "", "", q.pc]);
          } catch {}
        }
        const pcs = [...new Set(acs.map((x) => x[2]).filter(Boolean))];
        const [p, a] = await Promise.all([
          json("gov/pc.json").catch(() => ({})),
          json("gov/ac.json").catch(() => ({})),
        ]);
        for (const id of pcs) list.push(...(p[id]?.offices || []));
        for (const x of acs) list.push(...(a[x[0]]?.offices || []));
      }
    }
    const templates = await json("gov/templates.json").catch(() => ({}));
    if (!list.some((x) => x.branch === "administrative" || x.branch === "executive"))
      list.push(...(templates[unitType(u.id)] || []));
  } catch {}
  if (!list.length) {
    root.innerHTML = empty("No open data yet", "Official office holders are not available for this place.");
    return;
  }
  list.sort(
    (a, b) =>
      Number(/Member of Parliament|Member of Legislative Assembly/.test(b.role)) -
      Number(/Member of Parliament|Member of Legislative Assembly/.test(a.role)),
  );
  root.innerHTML = html`<div class="section-title"><h3>Who runs it</h3></div>
    ${(u.id === "IN" || u.id.startsWith("S")
      ? ["administrative", "legislative", "judiciary"]
      : ["legislative", "administrative", "judiciary"]
    )
      .map((k) => {
        const items = list.filter((x) =>
          k === "administrative" ? ["administrative", "executive"].includes(x.branch) : x.branch === k,
        );
        return items.length
          ? html`<section class="people-group">
              <h4>${k === "administrative" && (u.id === "IN" || u.id.startsWith("S")) ? "Government" : groups[k]}</h4>
              ${items.map(office).join("")}
            </section>`
          : "";
      })
      .join("")}`;
  root.querySelectorAll(".avatar img").forEach((img) => {
    img.onerror = () => {
      const span = document.createElement("span");
      span.innerHTML = icon("user", 24);
      img.replaceWith(span);
    };
    if (img.complete && !img.naturalWidth) img.onerror();
  });
}
async function portals(u) {
  try {
    const j = await json("procure.json"),
      list = [...(j[u.state] || []), ...(j.IN || [])];
    const e = document.querySelector("#portals");
    if (e)
      e.innerHTML = html`<h4>Official tender portals</h4>
        ${list
          .map(
            (x) =>
              html`<a
                class="portal"
                href="${esc(x.url.startsWith("https:") ? x.url : "#")}"
                target="_blank"
                rel="noopener"
                >${esc(x.name)} ${icon("external", 16)}</a
              >`,
          )
          .join("") || empty("No open data yet", "No official portal is listed for this place.")}`;
  } catch {}
}
function barGroup(title, values) {
  const entries = Object.entries(values || {});
  if (!entries.length) return "";
  const max = Math.max(1, ...entries.map(([, value]) => (Array.isArray(value) ? value[1] : value)));
  const shown = title.includes("year")
    ? entries.sort((a, b) => b[0].localeCompare(a[0])).slice(0, 4)
    : entries
        .sort((a, b) => (Array.isArray(b[1]) ? b[1][1] : b[1]) - (Array.isArray(a[1]) ? a[1][1] : a[1]))
        .slice(0, 4);
  return html`<section>
    <h4>${esc(title)}</h4>
    <div class="work-bars">
      ${shown
        .map(([name, value]) => {
          const amount = Array.isArray(value) ? value[1] : value;
          return html`<div>
            <span>${esc(name)}<b>${cash(amount)}</b> </span>
            <i style="width:${Math.max(2, (100 * amount) / max)}%"> </i>
          </div>`;
        })
        .join("")}
    </div>
  </section>`;
}
function workRows(w) {
  return (
    (w?.top || [])
      .map(
        (x) =>
          html`<article class="work">
            <span>${icon("works", 20)}</span>
            <div>
              <strong>${esc(x[0])}</strong><small>${esc(x[2] || "Stage not in open data")} · ${esc(x[3])}</small>
            </div>
            <b>${cash(x[1])}</b>
          </article>`,
      )
      .join("") || empty("No work details yet", "Published totals are shown above.")
  );
}
async function works(u, root) {
  let j, w, d;
  try {
    ({ j, w, d } = await workFor(u));
  } catch {}
  if (u.id.startsWith("D") && j?.byUnit)
    w = {
      ...w,
      top: Object.values(j.byUnit)
        .flatMap((x) => x.top || [])
        .sort((a, b) => String(b[3]).localeCompare(String(a[3])))
        .slice(0, 5),
    };
  workData = { j, w, d };
  const p = Math.round(((w?.done || 0) / (w?.n || 1)) * 100);
  let areas = [];
  if (j?.byUnit && u.id.startsWith("D")) areas = Object.entries(j.byUnit);
  else if (u.id === "IN") areas = Object.entries(j?.states || {});
  else if (u.id.startsWith("S"))
    areas = Object.entries(j?.districts || {}).filter(([id]) =>
      idx?.districts?.some((x) => x[0] === id && x[2] === u.id),
    );
  const names = {};
  if (d)
    try {
      const q = await json("d/" + d + ".json");
      for (const x of q.units || []) names[x[0]] = x[1];
    } catch {}
  for (const x of idx?.states || []) names[x[0]] = x[1];
  for (const x of idx?.districts || []) names[x[0]] = x[1];
  const max = Math.max(1, ...areas.map((x) => x[1].cost || 0));
  root.innerHTML = html`<div class="section-title">
      <div>
        <h3>Works & money</h3>
        <small class="muted">Panchayat works · to 2024</small>
      </div>
    </div>
    <div class="works-total">
      <div class="ring" style="--progress:${p}%"><strong>${p}%</strong><small>completed</small></div>
      <div>
        <strong>${cash(w?.cost)}</strong><span>Approved cost</span
        ><small>${fmt(w?.n)} works · ${fmt(w?.done)} recorded as completed</small>
      </div>
    </div>
    ${areas.length
      ? html`<h4>Spend by child area</h4>
          <div class="work-bars">
            ${areas
              .sort((a, b) => (b[1].cost || 0) - (a[1].cost || 0))
              .slice(0, 5)
              .map(
                ([id, x]) =>
                  html`<div>
                    <span>${esc(names[id] || "Area")}<b>${cash(x.cost)}</b> </span>
                    <i style="width:${Math.max(2, (100 * (x.cost || 0)) / max)}%"> </i>
                  </div>`,
              )
              .join("")}
          </div>`
      : ""}
    <div class="work-breakdown">
      ${barGroup("Approved cost by year", w?.years || w?.yearly)}${barGroup("Kinds of work", w?.kinds)}
    </div>
    <h4>Latest works</h4>
    <input class="work-search" id="work-search" type="search" placeholder="Search works" aria-label="Search works" />
    <div id="work-list">${workRows(w)}</div>
    <p class="muted">${esc(j?.method?.cost || "Obvious junk outliers are removed from published totals.")}</p>
    ${source(j?.source, j?.asOf)}
    <div id="portals"></div>`;
  await portals(u);
  const s = document.querySelector("#work-search");
  if (s)
    s.oninput = () => {
      const q = s.value.toLowerCase(),
        list = { top: (w?.top || []).filter((x) => String(x[0]).toLowerCase().includes(q)) };
      const e = document.querySelector("#work-list");
      if (e) e.innerHTML = workRows(list);
    };
}
async function charter(u, root) {
  let list = [];
  try {
    const j = await json("charter.json");
    list = Object.values(j)
      .flat()
      .filter((x) => x.scope === "IN" || x.scope === u.state);
  } catch {}
  root.innerHTML = html`<div class="section-title">
      <h3>Your charter</h3>
    </div>
    <input
      id="charter-search"
      class="work-search"
      type="search"
      placeholder="Search services"
      aria-label="Search services"
    />
    <div id="charter-list">${charterCards(list)}</div>`;
  const s = document.querySelector("#charter-search");
  if (s)
    s.oninput = () => {
      const q = s.value.toLowerCase();
      document.querySelector("#charter-list").innerHTML = charterCards(
        list.filter((x) => (x.service + " " + x.who + " " + x.timeline).toLowerCase().includes(q)),
      );
    };
}
function charterCards(list) {
  return list.length
    ? list
        .map(
          (x) =>
            html`<article class="charter">
              <div>
                <h4>${esc(x.service)}</h4>
                <strong class="time-limit">${esc(x.timeline)}</strong>
                <p><b>Who:</b> ${esc(x.who)}</p>
                <ol>
                  ${(x.escalate || []).map((y) => html`<li>${esc(y)}</li>`).join("")}
                </ol>
                ${source({ name: x.basis, url: x.url })}
              </div>
            </article>`,
        )
        .join("")
    : empty("No open data yet", "Only officially sourced rights and timelines are shown.");
}
export async function list() {
  const u = selected || (await unit());
  const list = await children(u.id, u);
  target().innerHTML = html`<div class="section-title">
      <div><h3>${esc(u.name)}</h3></div>
      ${btn("Back", "back", "text-button")}
    </div>
    <div class="browse-list">
      ${list
        .map(
          (x) =>
            html`<button
              class="place-row"
              data-action="unit"
              data-id="${esc(x.id)}"
              data-path="${esc(JSON.stringify(x.path || []))}"
            >
              <span class="place-no">${icon("pin", 16)}</span>
              <span>
                <strong>${esc(x.name)}</strong>
                <small>${esc(levelName(x.id, idx, x))}</small> </span
              >${icon("arrow", 18)}
            </button>`,
        )
        .join("") || empty()}
    </div>`;
}
