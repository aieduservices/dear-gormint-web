import { get, post } from "/next/api.js?v=14";
import { html, esc, toast } from "/next/ui.js?v=1";
import { configured, mock } from "/next/data.js?v=3";

/*
 * Helping the server find official contacts without paid search: the reader's own device looks things up and sends
 * what it saw as hints. Hints are never proof: the server only trusts a contact once it finds it on a fetched page.
 */

const tasks = new Map(); // "unit|role" -> promise of the research task
export function researchTask(unit, district, role) {
  const key = unit + "|" + role;
  if (!tasks.has(key)) {
    const query = new URLSearchParams({ unit, role });
    if (district) query.set("district", district);
    tasks.set(
      key,
      get("/v2/research/task?" + query).catch((error) => {
        tasks.delete(key);
        throw error;
      }),
    );
  }
  return tasks.get(key);
}

export function sendHints(body, quiet = false) {
  return post("/v2/research/hints", body, quiet ? { quiet: true } : {});
}

const https = (value) => {
  try {
    const url = new URL(String(value || "").trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
};
const clean = (text, max = 300) => String(text || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, max);

/* ---------- Android app: a visible Google search screen ---------- */

export const inApp = () => typeof window.DGApp?.research === "function";
const waiting = new Map(); // task -> callback

// The app calls this after the reader sent (or cancelled) what the search page showed.
window.dgResearchDone = (task, ok) => {
  const done = waiting.get(task);
  waiting.delete(task);
  toast(ok ? "Thank you! We will check what you sent against official pages." : "Nothing was sent.");
  done?.(!!ok);
};

/** Starts the "help find this contact" flow: the app's search screen, or the Official sources panel in a browser. */
export async function helpFind({ unit, district, role, panel, onDone }) {
  const task = await researchTask(unit, district, role);
  if (inApp()) {
    waiting.set(task.task, onDone || (() => {}));
    window.DGApp.research(JSON.stringify({ task: task.task, query: task.query, unit: task.unit || unit, role: task.role || role }));
    return task;
  }
  if (panel) {
    sourcesPanel(panel, task);
    panel.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  return task;
}

/* ---------- Browser: Official sources (Programmable Search Element) and the paste box ---------- */

function pseCx() {
  const value = configured("PSE_CX");
  if (value) return value;
  return mock() ? new URLSearchParams(location.search).get("pse") || "" : "";
}

let pse = null;
const readyFor = new Map(); // gname -> task
function loadPse(cx) {
  if (pse) return pse;
  pse = new Promise((resolve, reject) => {
    window.__gcse = {
      parsetags: "explicit",
      initializationCallback: () => resolve(window.google.search.cse.element),
      searchCallbacks: {
        web: {
          ready: (gname, query, promos, results) => {
            const task = readyFor.get(gname);
            if (!task) return;
            const list = (results || [])
              .slice(0, 10)
              .map((r) => ({ url: https(r.url || r.unescapedUrl), title: clean(r.titleNoFormatting || r.title, 200), snippet: clean(r.contentNoFormatting || r.content) }))
              .filter((r) => r.url);
            if (list.length) sendHints({ task: task.task, source: "pse", results: list }, true).catch(() => {});
          },
        },
      },
    };
    if (mock() && cx === "mock") return import("/next/dev/pse.js?v=1").then((m) => m.install()).catch(reject);
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://cse.google.com/cse.js?cx=" + encodeURIComponent(cx);
    script.onerror = () => reject(Error("Official search is not available right now."));
    document.head.append(script);
  });
  pse.catch(() => (pse = null));
  return pse;
}

let panels = 0;
/** Official search results for the task's query (when configured), a Google link and a paste box. */
export function sourcesPanel(container, task) {
  const cx = pseCx();
  const gname = "nx-sources-" + ++panels;
  readyFor.set(gname, task);
  const google = "https://www.google.com/search?hl=en&q=" + encodeURIComponent(task.query || "");
  container.hidden = false;
  container.innerHTML = html`<h2><span aria-hidden="true">🔎</span> Official sources</h2>
    <p class="px-why">Looking for: <b>${esc(task.label || task.role || "")}</b>${task.why ? html` <span>${esc(task.why)}</span>` : ""}</p>
    ${cx
      ? html`<p class="muted">Results from official government sites for “<span translate="no">${esc(task.query)}</span>”. Links you see here help our checker.</p>
          <div class="rs-pse" id="${gname}"><div class="skeleton"><i></i><i></i></div></div>`
      : ""}
    <form class="rs-paste">
      <p>
        <a class="px-btn" href="${esc(google)}" target="_blank" rel="noopener">🔎 Search Google for this ↗</a>
      </p>
      <label for="${gname}-text">Searched Google? Paste what it says</label>
      <textarea id="${gname}-text" name="text" rows="4" maxlength="4000"
        placeholder="Paste the answer or the result text that shows the office, the person, an email or a phone number"></textarea>
      <label for="${gname}-link">Link to the page it came from <small>(optional)</small></label>
      <input id="${gname}-link" name="link" type="url" inputmode="url" placeholder="https://…" />
      <button type="submit" class="primary">Send to help verify</button>
      <small class="muted">What you send is only a hint. We publish a contact only after we find it on an official page.</small>
    </form>`;
  const form = container.querySelector(".rs-paste");
  form.onsubmit = async (event) => {
    event.preventDefault();
    const text = clean(form.elements.text.value, 4000);
    const link = https(form.elements.link.value);
    if (text.length < 10 && !link) return toast("Paste some text or a link first.");
    const button = form.querySelector("button");
    button.disabled = true;
    try {
      await sendHints({ task: task.task, source: "paste", overview: text, results: link ? [{ url: link, title: "Link from a reader", snippet: "" }] : [] });
      form.reset();
      toast("Thank you! We will check it against official pages.");
    } catch (error) {
      toast(error.message);
    } finally {
      button.disabled = false;
    }
  };
  if (cx)
    loadPse(cx)
      .then((element) => {
        const box = container.querySelector("#" + gname);
        if (!box) return;
        box.replaceChildren();
        element.render({ div: gname, tag: "searchresults-only", gname, attributes: { enableHistory: false } });
        element.getElement(gname)?.execute(task.query);
      })
      .catch((error) => {
        const box = container.querySelector("#" + gname);
        if (box) box.innerHTML = html`<p class="muted">${esc(error.message)}</p>`;
      });
}

/* ---------- Reader tips ---------- */

const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
/** "Know their contact? Add it": email and/or phone, with the page that shows it. */
export function tipForm(container, { unit, district, role, label }) {
  container.hidden = false;
  container.innerHTML = html`<form class="rs-tip" novalidate>
    <b>Know their contact? Add it</b>
    <label>Email<input name="email" type="email" inputmode="email" autocomplete="off" placeholder="office@….gov.in" /></label>
    <label>Phone<input name="phone" type="tel" inputmode="tel" autocomplete="off" placeholder="0651-…" /></label>
    <label>Name of the officer <small>(optional)</small><input name="person" type="text" autocomplete="off" /></label>
    <label>Where did you see it? <small>(link, required)</small><input name="source" type="url" inputmode="url" required placeholder="https://…" /></label>
    <p class="rs-error" role="status"></p>
    <div class="rs-actions"><button type="submit" class="primary">Send tip</button><button type="button" class="rs-cancel">Cancel</button></div>
    <small class="muted">Only official contacts, please. We check every tip on the linked page before showing it.</small>
  </form>`;
  const form = container.querySelector("form");
  const error = form.querySelector(".rs-error");
  form.querySelector(".rs-cancel").onclick = () => {
    container.hidden = true;
    container.replaceChildren();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const email = form.elements.email.value.trim();
    const phone = form.elements.phone.value.trim();
    const source = https(form.elements.source.value);
    error.textContent =
      !email && !phone
        ? "Add an email or a phone number."
        : email && !EMAIL.test(email)
          ? "That email does not look right."
          : phone && (phone.replace(/\D/g, "").length < 6 || phone.replace(/\D/g, "").length > 13)
            ? "That phone number does not look right."
            : !source
              ? "Add the link to the page where you saw it."
              : "";
    if (error.textContent) return;
    const button = form.querySelector("[type=submit]");
    button.disabled = true;
    try {
      const task = await researchTask(unit, district, role);
      await sendHints({
        task: task.task,
        source: "tip",
        tip: { email, phone, person: form.elements.person.value.trim().slice(0, 120), source },
        results: [{ url: source, title: "Reader tip: " + (label || role), snippet: "" }],
      });
      container.innerHTML = html`<p class="rs-thanks">✅ Thank you! We will check it on the page you linked.</p>`;
    } catch (failure) {
      error.textContent = failure.message;
      button.disabled = false;
    }
  };
  form.elements.email.focus();
}

/* ---------- Open data looked up from the reader's own connection ---------- */

const WIKI_KEY = "nx-wiki-hints";
const DAY = 86400e3;
async function external(url) {
  if (mock()) return (await import("/next/dev/pse.js?v=1")).external(url);
  const response = await fetch(url, { headers: { Accept: "application/json" }, referrerPolicy: "no-referrer" });
  if (!response.ok) throw Error("lookup failed");
  return response.json();
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Wikipedia search, Wikidata's official website (P856) and OpenStreetMap for the place, sent as hints for the first
 * missing role. At most once per place per day from this browser, four small requests, one at a time.
 */
export async function openDataHints(place, role, district = "") {
  if (!place?.unit || !role) return 0;
  let seen = {};
  try {
    seen = JSON.parse(localStorage.getItem(WIKI_KEY) || "{}") || {};
  } catch {}
  const now = Date.now();
  for (const [k, at] of Object.entries(seen)) if (now - at > DAY) delete seen[k];
  if (seen[place.unit]) return 0;
  seen[place.unit] = now;
  localStorage.setItem(WIKI_KEY, JSON.stringify(seen));
  const name = place.name || "";
  const area = (place.path || []).filter((p) => p && p !== "India" && p !== name).slice(-2).join(", ");
  const results = [];
  try {
    const wiki = await external(
      "https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&origin=*&srlimit=4&srsearch=" + encodeURIComponent(name + " " + area),
    );
    for (const hit of wiki.query?.search || [])
      results.push({ url: "https://en.wikipedia.org/wiki/" + encodeURIComponent(hit.title.replace(/ /g, "_")), title: hit.title, snippet: clean(hit.snippet) });
    await pause(300);
    const found = await external(
      "https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&origin=*&language=en&limit=2&search=" + encodeURIComponent(name),
    );
    const ids = (found.search || []).map((e) => e.id).filter((id) => /^Q\d+$/.test(id));
    if (ids.length) {
      await pause(300);
      const data = await external(
        "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&origin=*&props=claims|labels&languages=en&ids=" + ids.join("|"),
      );
      for (const [id, entity] of Object.entries(data.entities || {})) {
        const site = entity.claims?.P856?.[0]?.mainsnak?.datavalue?.value;
        if (https(site)) results.push({ url: https(site), title: (entity.labels?.en?.value || id) + " — official website", snippet: "Wikidata " + id + " P856" });
      }
    }
    await pause(1100); // Nominatim allows one request per second
    const osm = await external(
      "https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=in&limit=1&extratags=1&q=" + encodeURIComponent([name, area].filter(Boolean).join(", ")),
    );
    for (const hit of osm || []) {
      const website = https(hit.extratags?.website || hit.extratags?.["contact:website"]);
      results.push({
        url: website || "https://www.openstreetmap.org/" + hit.osm_type + "/" + hit.osm_id,
        title: clean(hit.display_name, 200),
        snippet: clean(["email", "contact:email", "phone", "contact:phone"].map((k) => hit.extratags?.[k]).filter(Boolean).join(" ")),
      });
    }
  } catch {}
  const list = results.filter((r) => r.url).slice(0, 10);
  if (!list.length) return 0;
  try {
    const task = await researchTask(place.unit, district, role);
    await sendHints({ task: task.task, source: "wiki", results: list }, true);
  } catch {}
  return list.length;
}
