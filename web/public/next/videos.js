import { get, put, post, mediaUrl, TRACE_MS } from "/next/api.js?v=15";
import { user, ensure, auth } from "/next/auth.js?v=6";
import { children, json, districtOf, unit } from "/next/data.js?v=4";
import { placeAt, position } from "/next/map.js?v=6";
import { esc, html, toast } from "/next/ui.js?v=1";
import { uploadMedia } from "/next/compose.js?v=17";
import { openIssue } from "/next/issues.js?v=17";
import { followButton, bellButton, paintBells, mine, anonymousDialog } from "/next/alerts.js?v=6";
import { readerLang, inReaderScript, autoTranslate, translatePost, langPicker } from "/next/i18n.js?v=6";
import { guestTag } from "/next/anon.js?v=5";

const MAX_BYTES = 30 * 1024 * 1024;
const MAX_SECONDS = 180;
const YOUTUBE =
  /^(?:https?:\/\/)?(?:(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#/]\S*)?$/;
const STYLES = [
  [/road|transport|pothole/, "🛣️", "#ff8a3d"],
  [/water|drain/, "💧", "#3db8ff"],
  [/waste|clean|garbage/, "♻️", "#4fd27b"],
  [/power|electric|light/, "⚡", "#ffd23d"],
  [/health|safety|crime|police/, "🚨", "#ff5d73"],
  [/educat|school/, "🎒", "#a78bfa"],
];
let tab = "";
let generation = 0;
let cleanup = [];
let loading = 0;
// Feed search and filters stay while switching between For you and All India.
const filter = { q: "", cat: "", tag: "" };
// The feed's sections, left to right; readers tap or swipe between them.
const TABS = [
  ["foryou", "✨ For you"],
  ["trending", "🔥 Trending"],
  ["latest", "🕒 Latest"],
  ["following", "👥 Following"],
  ["news", "📰 News"],
  ["mine", "🙋 My posts"],
];

// Offer translation when the post is not in the reader's own script.
function wantsTranslate(item) {
  const text = (item.title || "") + " " + (item.text || "");
  return readerLang() !== "en" ? !inReaderScript(text) : !inReaderScript(text, "en");
}

// A note from the team, pinned above the feed until the reader dismisses it.
const PINNED = {
  id: "ads-2026-12",
  title: "Why there is now a small ad in the app",
  text: "Sorry! To keep the servers running for lakhs of riders, the Android app now shows one small banner on its Home screen. It hides after 30 seconds and never appears while you ride or in this feed. Prefer no ads at all? A donation of any size helps us remove them.",
};

export function youtubeId(value) {
  const text = String(value || "").trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return text;
  return text.match(YOUTUBE)?.[1] || "";
}

function look(id = "") {
  const hit = STYLES.find(([pattern]) => pattern.test(id));
  return { emoji: hit?.[1] || "📣", color: hit?.[2] || "#b48cff" };
}

// Extra words people use for each topic (English, Hindi and Hinglish), so topic search finds "paani" or "bijli".
const ALIASES = {
  roads: "road sadak sarak gaddha gadda pothole footpath highway bridge pul flyover street",
  water: "paani pani jal nal tap tanker borewell drinking",
  sewage: "nali naala nala drain gutter sewer toilet shauchalay waterlogging",
  waste: "kachra kooda kuda garbage trash dustbin safai cleanliness",
  electricity: "bijli light power current transformer streetlight",
  transport: "bus metro auto rickshaw traffic parking jam",
  railways: "train rail railway station platform",
  health: "hospital aspatal doctor dawai dawa medicine ambulance clinic",
  education: "school college teacher padhai shiksha exam",
  jobs: "naukri rozgar job berozgari unemployment mgnrega salary",
  environment: "pollution pradushan hawa smoke trees ped noise",
  agriculture: "kheti kisan kisaan farmer fasal crop mandi",
  land: "zameen jameen ghar makaan housing property",
  police: "thana crime chori theft safety",
  women: "mahila aurat bachche children child",
  corruption: "bhrashtachar rishwat ghoos bribe scam",
  welfare: "ration pension yojana scheme",
  digital: "internet mobile network aadhaar online",
  courts: "court adalat nyay case",
  economy: "tax mehngai mehangai inflation bank price",
  disaster: "baadh flood aag fire bhukamp earthquake cyclone",
  heritage: "mandir temple tourism monument",
  animals: "kutta dog cow gaay stray janwar",
};

function normText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\u0900-\u0dff]+/g, " ")
    .trim();
}

function near(a, b) {
  const limit = a.length < 7 ? 1 : 2;
  if (Math.abs(a.length - b.length) > limit) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1]));
    if (Math.min(...cur) > limit) return false;
    prev = cur;
  }
  return prev[b.length] <= limit;
}

/** Every typed word appears in the text, as part of a word or with a small typo ("rod" finds "roads"). */
function fuzzy(query, text) {
  const words = normText(text).split(" ");
  const all = words.join(" ");
  return normText(query)
    .split(" ")
    .filter(Boolean)
    .every((q) => all.includes(q) || (q.length >= 3 && words.some((w) => near(q, w) || near(q, w.slice(0, q.length)))));
}

const topicText = (c) => [c.name, c.id, ALIASES[c.id] || "", ...(c.subs || []).map((s) => s.name)].join(" ");
const tagSlug = (value) => normText(value).replace(/ /g, "-").slice(0, 30).replace(/-+$/, "");
const tagLabel = (key) => "#" + key.replace(/^x:/, "");

/** A search box that narrows a set of topic chips as you type. */
function topicSearch(input, chips, categories, onMiss = null, onEnter = null) {
  input.onkeydown = (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault(); // stay in the form; Enter only picks
    onEnter?.();
  };
  const byId = new Map(categories.map((c) => [c.id, c]));
  input.oninput = () => {
    const q = input.value.trim();
    let shown = 0;
    for (const chip of chips.querySelectorAll(".vx-chip")) {
      if (chip.classList.contains("vx-auto")) continue; // "Auto" always stays
      const c = byId.get(chip.querySelector("input")?.value.replace(/^c:/, ""));
      const hit = !q || fuzzy(q, c ? topicText(c) : chip.textContent);
      chip.hidden = !hit;
      shown += hit;
    }
    onMiss?.(q, shown);
  };
}

function initials(name = "Citizen") {
  return (
    name
      .split(/\s+/)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "C"
  );
}

function hue(text = "") {
  let value = 0;
  for (const char of text) value = (value * 31 + char.charCodeAt(0)) % 360;
  return value;
}

function ago(at) {
  const seconds = Math.max(1, (Date.now() - at) / 1000);
  for (const [unit, size] of [["y", 31536000], ["mo", 2592000], ["d", 86400], ["h", 3600], ["m", 60]])
    if (seconds >= size) return Math.floor(seconds / size) + unit;
  return "now";
}

function onLeave(fn) {
  cleanup.push(fn);
}

function leave() {
  for (const fn of cleanup.splice(0)) {
    try {
      fn();
    } catch {}
  }
}

function placePicker(container, onChange = () => {}) {
  const path = [{ id: "IN", name: "India", path: ["IN"] }];
  container.innerHTML = html`<button type="button" class="vx-locate">📍 Use my current location</button>
    <div class="vx-crumb" aria-live="polite"></div>
    <div class="vx-levels"></div>
    <small class="vx-hint"></small>`;
  const crumb = container.querySelector(".vx-crumb");
  const levels = container.querySelector(".vx-levels");
  const hint = container.querySelector(".vx-hint");
  const locateButton = container.querySelector(".vx-locate");
  let generation = 0;
  function levelSelect(parent, options, depth) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Areas in " + parent.name);
    select.add(new Option("Everywhere in " + parent.name, ""));
    for (const area of options) select.add(new Option(area.name, area.id));
    select.onchange = () => {
      while (select.nextSibling) select.nextSibling.remove();
      path.length = depth;
      if (select.value) {
        path.push(options[select.selectedIndex - 1]);
        expand();
      } else {
        generation++;
        hint.textContent = "";
        show();
      }
    };
    return select;
  }
  // Opens every level down to the given place, as if the person had picked each one.
  async function goTo(ids) {
    const request = ++generation;
    levels.replaceChildren();
    path.length = 1;
    for (const id of ids.slice(1)) {
      const parent = path.at(-1);
      const options = await children(parent.id, parent);
      if (request !== generation) return;
      const index = options.findIndex((area) => area.id === id);
      if (index < 0) break;
      const select = levelSelect(parent, options, path.length);
      select.value = id;
      levels.append(select);
      path.push(options[index]);
    }
    await expand();
  }
  locateButton.onclick = async () => {
    locateButton.disabled = true;
    locateButton.textContent = "📍 Finding where you are…";
    try {
      const p = await position();
      const found = await placeAt(p.coords.latitude, p.coords.longitude);
      if (!found) throw Error("No boundary data is available for this location.");
      const place = await unit(found.id, { district: found.district, id: found.id, name: found.name });
      await goTo(place.path || ["IN"]);
      const accuracy = p.coords.accuracy > 100 ? " Accuracy is about " + Math.round(p.coords.accuracy) + " metres, so check it." : "";
      hint.textContent = (found.note || "") + "Set from your location; your exact position is not sent." + accuracy;
    } catch (error) {
      hint.textContent = error.message || "Could not find your location.";
    } finally {
      locateButton.disabled = false;
      locateButton.textContent = "📍 Use my current location";
    }
  };
  const show = () => {
    crumb.innerHTML = path.map((p) => html`<span>${esc(p.name)}</span>`).join("<i>›</i>");
    onChange(path.at(-1));
  };
  async function expand() {
    const request = ++generation;
    const parent = path.at(-1);
    show();
    hint.textContent = "Loading smaller areas…";
    try {
      const options = await children(parent.id, parent);
      if (request !== generation) return;
      hint.textContent = options.length ? "Go as small as a village or ward, or keep the whole area." : "";
      if (!options.length) return;
      levels.append(levelSelect(parent, options, path.length));
    } catch (error) {
      if (request === generation) hint.textContent = "Could not load smaller areas: " + error.message;
    }
  }
  expand();
  const current = () => path.at(-1);
  // Opens the picker at a known place (from Explore); places missing from the static data are kept as they are.
  current.preset = async (place) => {
    try {
      const known = await unit(place.id, { district: place.district, id: place.id, name: place.name });
      if (known.path?.length > 1 && known.path.at(-1) === place.id) {
        await goTo(known.path);
        if (path.at(-1)?.id === place.id) return;
      }
    } catch {}
    generation++;
    levels.replaceChildren();
    path.length = 1;
    path.push({ id: place.id, name: place.name || place.id, district: place.district, path: ["IN", ...(place.district && place.district !== place.id ? [place.district] : []), place.id] });
    hint.textContent = "";
    show();
  };
  return current;
}

function hero(kicker, title, text, link) {
  return html`<header class="vx-hero">
    <div>
      <span class="vx-kicker"><i class="vx-pulse"></i>${kicker}</span>
      <h2>${title}</h2>
      <p>${text}</p>
    </div>
    ${link}
  </header>`;
}

/* ---------- Feed ---------- */

function skeletons(count = 2) {
  return Array.from({ length: count }, () => html`<div class="vx-card vx-skeleton" aria-hidden="true"><i></i><b></b><s></s></div>`).join(
    "",
  );
}

function card(item, categories) {
  const category = categories.find((c) => c.id === item.cat);
  const { emoji, color } = look(item.cat);
  const anonymous = !item.author?.handle;
  const author = anonymous ? "Anonymous citizen" : item.author?.name || "Citizen";
  const hosted = (item.media || []).find((m) => m.kind === "video");
  const photos = (item.media || []).filter((m) => m.kind === "photo");
  const yt = /^[A-Za-z0-9_-]{11}$/.test(item.youtube || "") ? item.youtube : "";
  const kind = yt ? "youtube" : hosted ? "video" : photos.length ? "photo" : "text";
  const pressed = item.my?.vote === 1;
  const node = document.createElement("article");
  node.className = "vx-card vx-k-" + kind;
  node.style.setProperty("--accent", color);
  const media = {
    youtube: html`<img src="https://i.ytimg.com/vi/${yt}/hqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer" />
      <span class="vx-source-tag yt">▶ YouTube</span><span class="vx-play" aria-hidden="true"></span>
      <span class="vx-title" translate="no" data-tr="title">${esc(item.title)}</span>`,
    video: html`<video muted loop playsinline preload="none" data-src="${esc(mediaUrl(hosted?.url))}"></video>
      <span class="vx-source-tag">● Video</span><span class="vx-play" aria-hidden="true"></span>
      <span class="vx-title" translate="no" data-tr="title">${esc(item.title)}</span>`,
    photo: html`<img src="${esc(mediaUrl(photos[0]?.url))}" alt="${esc(item.title)}" loading="lazy" />
      ${photos.length > 1 ? html`<span class="vx-source-tag">1 / ${photos.length}</span>` : ""}`,
    text: html`<span class="vx-quote" translate="no" data-tr="quote">${esc(clip(item.text))}</span>`,
  }[kind];
  node.innerHTML = html`<header class="vx-head">
      <span class="vx-avatar ${anonymous ? "anon" : ""}" style="--h:${hue(author)}">${anonymous ? "🕶️" : esc(initials(author))}</span>
      <div>
        <b>${anonymous ? esc(author) : html`<a class="vx-author" href="#/p/${esc(item.author.handle)}" translate="no">${esc(author)}</a>`} ${guestTag(item)}</b>
        <small>📍 ${esc(item.place || item.unitName || "India")} · ${esc(ago(item.at))}</small>
      </div>
      <span class="vx-badge">${emoji} ${esc(category?.name || item.customCategory || "Community")}</span>
    </header>
    <button class="vx-media" type="button" aria-label="Open and discuss: ${esc(item.title)}">${media}</button>
    <footer class="vx-actions">
      <span class="vx-votes">
        <button type="button" class="vx-up" aria-pressed="${pressed}" aria-label="Upvote">
          <span>▲</span><b>${esc(item.up || 0)}</b>
        </button>
        <button type="button" class="vx-down" aria-pressed="${item.my?.vote === -1}" aria-label="Downvote"><span>▼</span></button>
      </span>
      <button type="button" class="vx-talk"><span>💬</span><b>${esc(item.comments || 0)}</b> Discuss</button>
      ${wantsTranslate(item) ? html`<button type="button" class="vx-tr" aria-label="Translate">🌐</button>` : ""}
      ${followButton(item, true)}
      <button type="button" class="vx-share" aria-label="Share"><span>↗</span> <i>Share</i></button>
    </footer>
    ${kind === "text" ? "" : kind === "photo" ? html`<p class="vx-text vx-full" translate="no"><b data-tr="title">${esc(item.title)}</b><span data-tr="caption">${esc(caption(item))}</span></p>` : !caption(item) ? "" : html`<p class="vx-text" translate="no" data-tr="caption">${esc(caption(item))}</p>`}
    ${(() => {
      const own = (item.tags || []).filter((t) => t.startsWith("x:"));
      return own.length
        ? html`<div class="vx-tags" translate="no">${own.map((t) => html`<button type="button" data-tag="${esc(t.slice(2))}">${esc(tagLabel(t))}</button>`).join("")}</div>`
        : "";
    })()}`;
  const open = async () => {
    node.querySelector("video")?.pause();
    await openIssue(item.id);
    const frame = document.querySelector("#sheet .yt-frame iframe");
    if (frame && yt) {
      frame.src = `https://www.youtube-nocookie.com/embed/${yt}?rel=0&playsinline=1&autoplay=1`;
      frame.scrollIntoView({ block: "center" });
      return;
    }
    const player = [...document.querySelectorAll("#sheet video")].find((v) => hosted && v.src.endsWith(hosted.url));
    if (player) {
      player.scrollIntoView({ block: "center" });
      player.play().catch(() => {});
    }
  };
  node.querySelector(".vx-media").onclick = open;
  node.querySelector(".vx-talk").onclick = async () => {
    await open();
    document.querySelector("#comment-text")?.focus();
  };
  const vote = async (value, event) => {
    const button = event.currentTarget;
    try {
      const mine = item.my?.vote || 0;
      const next = await post("/v2/issues/" + item.id + "/vote", { v: mine === value ? 0 : value });
      item.my = { ...(item.my || {}), vote: next.my?.vote || 0 };
      item.up = next.up || 0;
      node.querySelector(".vx-up").setAttribute("aria-pressed", String(item.my.vote === 1));
      node.querySelector(".vx-down").setAttribute("aria-pressed", String(item.my.vote === -1));
      node.querySelector(".vx-up b").textContent = item.up;
      if (item.my.vote === value) {
        button.classList.remove("pop");
        void button.offsetWidth;
        button.classList.add("pop");
      }
    } catch (error) {
      toast(error.message);
    }
  };
  node.querySelector(".vx-up").onclick = (event) => vote(1, event);
  node.querySelector(".vx-down").onclick = (event) => vote(-1, event);
  const trButton = node.querySelector(".vx-tr");
  let originals = null;
  const translate = async (manual) => {
    if (originals) {
      for (const [box, text] of originals) box.textContent = text;
      originals = null;
      trButton.setAttribute("aria-pressed", "false");
      trButton.setAttribute("aria-label", "Translate");
      return;
    }
    trButton.disabled = true;
    try {
      const out = await translatePost(item.id);
      const text = out.text || "";
      const body = out.title && text.startsWith(out.title) ? text.slice(out.title.length).trim() : text;
      const value = { title: out.title, quote: clip(text || out.title || ""), caption: body };
      originals = [];
      for (const box of node.querySelectorAll("[data-tr]")) {
        if (!value[box.dataset.tr]) continue;
        originals.push([box, box.textContent]);
        box.textContent = value[box.dataset.tr];
      }
      trButton.setAttribute("aria-pressed", "true");
      trButton.setAttribute("aria-label", "Show original");
    } catch (error) {
      if (manual) toast(error.message);
    } finally {
      trButton.disabled = false;
    }
  };
  trButton?.addEventListener("click", () => translate(true));
  if (trButton && autoTranslate((item.title || "") + " " + (item.text || ""))) translate(false);
  node.querySelector(".vx-share").onclick = async () => {
    const url = location.origin + "/next#/i/" + item.id;
    try {
      if (navigator.share) await navigator.share({ title: item.title, url });
      else {
        await navigator.clipboard.writeText(url);
        toast("Link copied. Share it where it matters.");
      }
    } catch {}
  };
  return node;
}

function clip(text = "") {
  return text.length > 280 ? text.slice(0, 277) + "…" : text;
}

/** The caption without its first line when that line is already shown as the title. */
function caption(item) {
  const text = (item.text || "").trim();
  const [first, ...rest] = text.split("\n");
  return first.trim() === (item.title || "").trim() ? rest.join("\n").trim() : text;
}

function chips(profile) {
  const labels = profile?.subLabels || {};
  const own = profile?.placeTopics || {};
  const subs = (profile?.subs || []).filter((t) => /^(u|c|x|p):/.test(t));
  return subs
    .map((t) => {
      const name = labels[t] || t.slice(2);
      if (t.startsWith("u:"))
        return html`<span class="vx-story"><i>📍</i>${esc(t === "u:IN" ? "India-wide" : name)}${own[t]?.length ? html` <small>· ${own[t].length} ${own[t].length === 1 ? "topic" : "topics"}</small>` : ""}</span>`;
      if (t.startsWith("x:")) return html`<span class="vx-story topic"><i>#</i>${esc(t.slice(2))}</span>`;
      if (t.startsWith("p:")) return html`<a class="vx-story" href="#/p/${esc(t.slice(2))}"><i>👤</i>${esc(name)}</a>`;
      return html`<span class="vx-story topic"><i>${look(t.slice(2)).emoji}</i>${esc(name)}</span>`;
    })
    .join("");
}

function timeline(root, categories, profile) {
  const personal = !!profile && (tab === "foryou" || tab === "following");
  const inApp = document.documentElement.classList.contains("in-app");
  const pinnedHidden = localStorage.getItem("nx-pinned-" + PINNED.id) === "1";
  root.innerHTML = html`${personal
      ? html`<div class="vx-stories" aria-label="Your areas and interests">
          ${chips(profile)}<button type="button" class="vx-story edit">✏️ Edit</button>
        </div>`
      : ""}
    <div class="vx-filters" role="search">
      <input type="search" class="vx-search" placeholder="🔎 Search posts, places, #topics" aria-label="Search posts" value="${esc(filter.q)}" />
      <div class="vx-topic-pick">
        <input type="search" class="vx-topic-q" placeholder="Topic…" aria-label="Filter by topic" autocomplete="off" />
        <div class="vx-suggest" role="listbox" hidden></div>
      </div>
    </div>
    <div class="vx-toolbar">
      ${langPicker("vx-lang")}
    </div>
    <div class="vx-active" aria-live="polite"></div>
    ${pinnedHidden
      ? ""
      : html`<article class="vx-card vx-pinned">
          <header class="vx-head"><span class="vx-avatar">📌</span><div><b>Pinned · Dear Gormint team</b><small>A note from us</small></div>
            <button type="button" class="vx-x" aria-label="Hide this note">×</button></header>
          <p class="vx-text vx-full"><b>${esc(PINNED.title)}</b>${esc(inApp ? PINNED.text.replace(/ Prefer no ads at all\?.*$/, "") : PINNED.text)}</p>
          ${inApp ? "" : html`<p class="vx-pin-link"><a href="https://razorpay.me/@aieduservices" target="_blank" rel="noopener">❤ Support Dear Gormint</a></p>`}
        </article>`}
    <div class="vx-feed">${skeletons()}</div>
    <p class="vx-status" role="status"></p>
    <button type="button" class="vx-more" hidden>Load more videos</button>`;
  root.querySelector(".vx-pinned .vx-x")?.addEventListener("click", (event) => {
    localStorage.setItem("nx-pinned-" + PINNED.id, "1");
    event.target.closest(".vx-pinned").remove();
  });
  root.querySelector(".vx-story.edit")?.addEventListener("click", () => preferences(root, profile, categories));
  const feed = root.querySelector(".vx-feed");
  const more = root.querySelector(".vx-more");
  const status = root.querySelector(".vx-status");
  const active = root.querySelector(".vx-active");
  const search = root.querySelector(".vx-search");
  const topicQ = root.querySelector(".vx-topic-q");
  const suggest = root.querySelector(".vx-suggest");
  const filtering = () => !!(filter.q || filter.cat || filter.tag);
  const restart = () => {
    cursor = "";
    first = true;
    feed.innerHTML = skeletons();
    drawActive();
    load();
  };
  function drawActive() {
    const parts = [];
    const c = categories.find((x) => x.id === filter.cat);
    if (c) parts.push(html`<button type="button" class="vx-story topic" data-clear="cat"><i>${look(c.id).emoji}</i>${esc(c.name)} <s>×</s></button>`);
    if (filter.tag) parts.push(html`<button type="button" class="vx-story topic" data-clear="tag"><i>#</i>${esc(filter.tag)} <s>×</s></button>`);
    active.innerHTML = parts.join("");
    active.hidden = !parts.length;
  }
  active.onclick = (event) => {
    const which = event.target.closest("[data-clear]")?.dataset.clear;
    if (!which) return;
    filter[which] = "";
    restart();
  };
  let typing;
  search.oninput = () => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      if (filter.q === search.value.trim()) return;
      filter.q = search.value.trim();
      restart();
    }, 450);
  };
  const pick = (kind, value) => {
    filter.cat = kind === "cat" ? value : filter.cat;
    filter.tag = kind === "tag" ? value : filter.tag;
    topicQ.value = "";
    suggest.hidden = true;
    restart();
  };
  topicQ.oninput = () => {
    const q = topicQ.value.trim();
    if (!q) {
      suggest.hidden = true;
      return;
    }
    // Closest first: the topic's own name, then its other words, then near misses.
    const rank = (c) => (normText(c.name).includes(normText(q)) ? 3 : normText(topicText(c)).includes(normText(q)) ? 2 : fuzzy(q, topicText(c)) ? 1 : 0);
    const hits = categories.map((c) => [c, rank(c)]).filter(([, r]) => r).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([c]) => c);
    const slugged = tagSlug(q.replace(/^#/, ""));
    suggest.innerHTML =
      hits.map((c) => html`<button type="button" role="option" data-cat="${esc(c.id)}">${look(c.id).emoji} ${esc(c.name)}</button>`).join("") +
      (slugged ? html`<button type="button" role="option" data-tag="${esc(slugged)}"># ${esc(slugged)} <small>custom topic</small></button>` : "");
    suggest.hidden = false;
  };
  topicQ.onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      suggest.querySelector("button")?.click();
    } else if (event.key === "Escape") suggest.hidden = true;
  };
  suggest.onclick = (event) => {
    const b = event.target.closest("button");
    if (b) pick(b.dataset.cat ? "cat" : "tag", b.dataset.cat || b.dataset.tag);
  };
  feed.addEventListener("click", (event) => {
    const t = event.target.closest("[data-tag]");
    if (!t) return;
    event.stopPropagation();
    pick("tag", t.dataset.tag);
    root.scrollIntoView({ block: "start" });
  });
  drawActive();
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let cursor = "";
  let first = true;
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const video = entry.target;
        if (!video.src && video.dataset.src) video.src = video.dataset.src;
        if (entry.isIntersecting && entry.intersectionRatio > 0.6 && !still) video.play().catch(() => {});
        else video.pause();
      }
    },
    { threshold: [0, 0.6] },
  );
  const sentinel = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting && !more.hidden && !more.disabled) load();
  });
  sentinel.observe(more);
  onLeave(() => {
    observer.disconnect();
    sentinel.disconnect();
  });
  async function load() {
    const mine = ++loading;
    more.disabled = true;
    status.textContent = "";
    try {
      const scope = personal ? "" : "&scope=all";
      const params = ["q", "cat", "tag"].map((k) => (filter[k] ? "&" + k + "=" + encodeURIComponent(filter[k]) : "")).join("") + "&sort=" + (tab === "latest" || tab === "following" ? "new" : "hot") + (tab === "following" ? "&only=people" : "");
      const result = await get("/v2/videos?limit=6" + scope + params + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""), {
        auth: personal,
      });
      if (!feed.isConnected || mine !== loading) return;
      if (first) feed.replaceChildren();
      first = false;
      for (const item of result.items || []) {
        const node = card(item, categories);
        feed.append(node);
        const video = node.querySelector("video");
        if (video) observer.observe(video);
      }
      cursor = result.next || "";
      more.hidden = !cursor;
      if (!feed.childElementCount)
        feed.innerHTML = filtering()
          ? html`<div class="vx-empty">
              <span>🔍</span>
              <h3>No posts match</h3>
              <p>Try fewer words, another topic, or clear the filters.</p>
            </div>`
          : html`<div class="vx-empty">
          <span>🎬</span>
          <h3>${personal ? "Quiet here… for now" : "Nothing here yet"}</h3>
          <p>${personal
            ? tab === "following"
              ? "The people you follow haven’t posted yet."
              : "Nothing new in your areas and interests. Be the first reporter, or widen your feed."
            : "Be the first to put your street on the record."}</p>
          <a class="vx-cta" href="#/report-video">➕ Share the first post</a>
        </div>`;
    } catch (error) {
      if (mine !== loading) return;
      if (first) feed.replaceChildren();
      status.textContent = "Couldn’t load posts: " + error.message;
      more.hidden = false;
      more.textContent = "Try again";
    } finally {
      more.disabled = false;
    }
  }
  more.onclick = load;
  load();
}

function preferences(root, profile, categories, firstTime = false) {
  const original = (profile.subs || []).filter((t) => /^(u|c|x):/.test(t));
  const labels = profile.subLabels || {};
  const areas = new Map(original.filter((t) => t.startsWith("u:")).map((t) => [t, labels[t] || t.slice(2)]));
  const custom = new Set(original.filter((t) => t.startsWith("x:")));
  // Optional topics for single places; a place without its own set uses the main topics.
  const own = new Map(Object.entries(profile.placeTopics || {}).map(([k, v]) => [k, new Set(v)]));
  let editing = "";
  const chip = (value, name, checked, emoji = "#", color = "#b48cff") =>
    html`<label class="vx-chip" style="--accent:${color}">
      <input type="checkbox" value="${esc(value)}" ${checked ? "checked" : ""} />
      <span>${emoji} ${esc(name)}</span>
    </label>`;
  root.innerHTML = html`<form class="vx-panel vx-prefs">
    <h3>${firstTime ? "Make this feed yours ✨" : "Your feed"}</h3>
    <p>
      Follow a state, district, town or village: each includes everything inside it. “India” adds only India-wide
      posts; the All India tab shows everything.
    </p>
    <fieldset>
      <legend><span>1</span> Places you care about</legend>
      <div class="vx-place"></div>
      <button type="button" class="vx-add">＋ Follow <b>India-wide posts</b></button>
      <div class="vx-chosen" aria-live="polite"></div>
    </fieldset>
    <fieldset>
      <legend><span>2</span> What you care about</legend>
      <input type="search" class="vx-find" placeholder="🔎 Find a topic: pothole, paani, bijli…" aria-label="Find a topic" autocomplete="off" />
      <div class="vx-topics vx-main">
        ${categories
          .map((c) => {
            const { emoji, color } = look(c.id);
            return chip("c:" + c.id, c.name, original.includes("c:" + c.id), emoji, color);
          })
          .join("")}
        <span class="vx-custom-chips"></span>
      </div>
      <button type="button" class="vx-own-add" hidden></button>
      <small class="vx-hint">These topics apply to every place. Tap “All my topics” on a place to pick different ones there.</small>
    </fieldset>
    <p class="vx-error" role="alert"></p>
    <div class="vx-row">
      ${firstTime ? "" : html`<button type="button" class="vx-ghost">Cancel</button>`}
      <button class="vx-cta">Show my feed →</button>
    </div>
  </form>`;
  const add = root.querySelector(".vx-add");
  const current = placePicker(root.querySelector(".vx-place"), (place) => {
    add.querySelector("b").textContent = place.id === "IN" ? "India-wide posts" : place.name;
  });
  const chosen = root.querySelector(".vx-chosen");
  const main = root.querySelector(".vx-main");
  const customChips = root.querySelector(".vx-custom-chips");
  const find = root.querySelector(".vx-find");
  const ownAdd = root.querySelector(".vx-own-add");
  const mainTopics = () => [...main.querySelectorAll("input:checked")].map((i) => i.value);
  const allTopics = () => [...categories.map((c) => ["c:" + c.id, c.name, look(c.id)]), ...[...custom].map((t) => [t, t.slice(2), { emoji: "#", color: "#b48cff" }])];

  function drawCustom() {
    customChips.innerHTML = [...custom].map((t) => chip(t, t.slice(2), true)).join("");
  }
  // Unticking a custom topic forgets it.
  customChips.onchange = (event) => {
    if (!event.target.checked) {
      custom.delete(event.target.value);
      for (const set of own.values()) set.delete(event.target.value);
      drawCustom();
      draw();
    }
  };
  topicSearch(find, main, categories, (q, shown) => {
    const slug = tagSlug(q.replace(/^#/, ""));
    const exact = categories.some((c) => normText(c.name) === normText(q));
    ownAdd.hidden = !slug || exact || custom.has("x:" + slug);
    ownAdd.innerHTML = html`＋ Follow <b>#${esc(slug)}</b> as your own topic${shown ? "" : html` <small>(no topic matches)</small>`}`;
    ownAdd.dataset.slug = slug;
  }, () => {
    if (!ownAdd.hidden) ownAdd.click();
  });
  ownAdd.onclick = () => {
    custom.add("x:" + ownAdd.dataset.slug);
    find.value = "";
    find.oninput();
    drawCustom();
    draw();
  };

  function draw() {
    chosen.replaceChildren();
    for (const [key, name] of areas) {
      const set = own.get(key);
      const row = document.createElement("div");
      row.className = "vx-placerow";
      row.innerHTML = html`<span class="vx-story"><i>📍</i>${esc(key === "u:IN" ? "India-wide posts" : name)}</span>
        <button type="button" class="vx-pt" aria-expanded="${editing === key}">
          ${set?.size ? esc(set.size + (set.size === 1 ? " topic here" : " topics here")) : "All my topics"} ▾
        </button>
        <button type="button" class="vx-x" aria-label="Unfollow ${esc(name)}">×</button>`;
      row.querySelector(".vx-pt").onclick = () => {
        editing = editing === key ? "" : key;
        draw();
      };
      row.querySelector(".vx-x").onclick = () => {
        areas.delete(key);
        own.delete(key);
        if (editing === key) editing = "";
        draw();
      };
      chosen.append(row);
      if (editing !== key) continue;
      const panel = document.createElement("div");
      panel.className = "vx-ptopics";
      panel.innerHTML = html`<p>Topics for <b>${esc(name)}</b>. Leave all unticked to use your main topics.</p>
        <input type="search" class="vx-find" placeholder="🔎 Find a topic" aria-label="Find a topic for ${esc(name)}" autocomplete="off" />
        <div class="vx-topics">${allTopics()
          .map(([value, label, look]) => chip(value, label, set?.has(value), look.emoji, look.color))
          .join("")}</div>
        <div class="vx-row"><button type="button" class="vx-ghost vx-reset">Use all my topics</button><button type="button" class="vx-ghost vx-done">Done</button></div>`;
      topicSearch(panel.querySelector(".vx-find"), panel.querySelector(".vx-topics"), categories);
      panel.querySelector(".vx-topics").onchange = () => {
        const picked = [...panel.querySelectorAll(".vx-topics input:checked")].map((i) => i.value);
        if (picked.length) own.set(key, new Set(picked));
        else own.delete(key);
        const label = row.querySelector(".vx-pt");
        label.textContent = (picked.length ? picked.length + (picked.length === 1 ? " topic here" : " topics here") : "All my topics") + " ▾";
      };
      panel.querySelector(".vx-reset").onclick = () => {
        own.delete(key);
        editing = "";
        draw();
      };
      panel.querySelector(".vx-done").onclick = () => {
        editing = "";
        draw();
      };
      chosen.append(panel);
    }
  }
  drawCustom();
  draw();
  add.onclick = () => {
    const place = current();
    areas.set("u:" + place.id, place.name);
    draw();
  };
  root.querySelector(".vx-ghost")?.addEventListener("click", () => timeline(root, categories, profile));
  root.querySelector("form").onsubmit = async (event) => {
    event.preventDefault();
    const topics = mainTopics();
    const alert = root.querySelector(".vx-error");
    const covered = [...areas.keys()].every((k) => topics.length || own.get(k)?.size);
    if (!areas.size || !covered) {
      alert.textContent = !areas.size ? "Follow at least one place." : "Pick at least one topic.";
      return;
    }
    const names = Object.fromEntries([
      ...areas,
      ...categories.map((c) => ["c:" + c.id, c.name]).filter(([k]) => topics.includes(k)),
      ...[...custom].map((t) => [t, "#" + t.slice(2)]),
    ]);
    const keep = [...areas.keys(), ...topics];
    const placeTopics = Object.fromEntries([...own].filter(([k, v]) => areas.has(k) && v.size).map(([k, v]) => [k, [...v]]));
    event.submitter.disabled = true;
    try {
      const next = await put(
        "/v2/me/subs",
        { add: keep, labels: names, remove: original.filter((t) => !keep.includes(t)), placeTopics },
        { auth: true },
      );
      tab = "foryou";
      if (root.isConnected)
        timeline(root, categories, { ...profile, ...next, subs: next.subs || keep, subLabels: next.subLabels || names, placeTopics: next.placeTopics || placeTopics });
    } catch (error) {
      alert.textContent = error.message;
      event.submitter.disabled = false;
    }
  };
}

async function feedPage(panel, categories, current) {
  const profile = user() ? await get("/v2/me", { auth: true }).catch(() => null) : null;
  if (!current()) return;
  const subs = profile?.subs || [];
  const ready =
    !!profile &&
    (subs.some((t) => t.startsWith("p:")) ||
      (subs.some((t) => t.startsWith("u:")) &&
        (subs.some((t) => /^[cx]:/.test(t)) || Object.values(profile.placeTopics || {}).some((v) => v.length))));
  if (!TABS.some(([id]) => id === tab)) tab = ready ? "foryou" : "trending";
  const inApp = document.documentElement.classList.contains("in-app");
  const NUDGE = "nx-signin-nudge";
  const nudge = !user() && Date.now() - Number(localStorage.getItem(NUDGE) || 0) > 3 * 86400000;
  panel.innerHTML = html`<div class="vx">
    ${hero(
      "LIVE FROM YOUR STREETS",
      "Citizen <em>reporter</em>",
      "News from real people in real places. Anonymous by default.",
      html`<div class="vx-hero-actions">
        <span class="vx-hero-row">${bellButton("vx-bell")}<a class="vx-cta" href="#/report-video">➕ Post</a></span>
        ${user()
          ? inApp
            ? html`<button type="button" class="vx-ghost vx-account" aria-label="Your account">👤</button>`
            : ""
          : html`<button type="button" class="vx-ghost vx-signin">Sign in</button>`}
      </div>`,
    )}
    ${nudge
      ? html`<div class="vx-nudge" role="note">
          <span>👋</span>
          <p><b>Get a feed for your area.</b> Sign in to follow your state, district or village and the topics you care about. Posting stays anonymous.</p>
          <div><button type="button" class="vx-cta vx-signin">Sign in</button><button type="button" class="vx-ghost vx-later">Not now</button></div>
        </div>`
      : ""}
    <nav class="vx-tabs vx-scrolltabs" role="tablist" aria-label="What to show">
      ${TABS.map(([id, label]) => html`<button role="tab" data-tab="${id}" aria-selected="${tab === id}">${label}</button>`).join("")}
    </nav>
    <div class="vx-body"></div>
  </div>`;
  for (const b of panel.querySelectorAll(".vx-signin"))
    b.onclick = async () => {
      await ensure();
      tab = "foryou"; // land on the setup for a personal feed
      if (current()) feedPage(panel, categories, current);
    };
  panel.querySelector(".vx-later")?.addEventListener("click", (event) => {
    localStorage.setItem(NUDGE, String(Date.now()));
    event.target.closest(".vx-nudge").remove();
  });
  panel.querySelector(".vx-account")?.addEventListener("click", () => auth("signin"));
  const root = panel.querySelector(".vx-body");
  const draw = () => {
    leave();
    for (const button of panel.querySelectorAll("[data-tab]")) {
      const on = button.dataset.tab === tab;
      button.setAttribute("aria-selected", String(on));
      if (on) button.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    }
    if (tab === "mine") {
      myPosts(root, categories, current);
      return;
    }
    if (tab === "news") {
      root.innerHTML = html`<section class="vx-news vx-news-page" aria-label="Local news"></section>`;
      localNews(root.querySelector(".vx-news"), profile);
      return;
    }
    if (tab === "following" && (!profile || !subs.some((t) => t.startsWith("p:")))) {
      root.innerHTML = html`<div class="vx-panel vx-empty">
        <span>👥</span>
        <h3>${profile ? "You’re not following anyone yet" : "Follow the people who report well"}</h3>
        <p>Tap a reporter’s name on any post to open their profile, then tap Follow. Their posts will show up here.</p>
        ${profile ? html`<button type="button" class="vx-cta vx-go-trending">See trending posts</button>` : html`<button type="button" class="vx-cta vx-go-signin">Sign in</button>`}
      </div>`;
      root.querySelector(".vx-go-trending")?.addEventListener("click", () => go("trending"));
      root.querySelector(".vx-go-signin")?.addEventListener("click", async () => {
        await ensure();
        if (current()) feedPage(panel, categories, current);
      });
      return;
    }
    if (tab === "foryou" && !profile) {
      root.innerHTML = html`<div class="vx-panel vx-empty">
        <span>🧭</span>
        <h3>Your streets, your feed</h3>
        <p>Sign in and follow anything from a whole state to your own village. We’ll show you only what happens there.</p>
        <button type="button" class="vx-cta">Sign in to personalise</button>
      </div>`;
      root.querySelector("button").onclick = async () => {
        await ensure();
        if (current()) feedPage(panel, categories, current);
      };
    } else if (tab === "foryou" && !ready) preferences(root, profile, categories, true);
    else timeline(root, categories, profile);
  };
  const go = (id) => {
    if (id === tab) return;
    tab = id;
    draw();
  };
  for (const button of panel.querySelectorAll("[data-tab]")) button.onclick = () => go(button.dataset.tab);
  paintBells();
  // Swipe left or right on the feed to move to the next or previous section.
  let sx = 0,
    sy = 0,
    st = 0;
  root.addEventListener("touchstart", (event) => {
    const t = event.touches[0];
    if (event.target.closest("input, select, textarea, .vx-news:not(.vx-news-page) .vx-news-row, .vx-stories, video, iframe")) {
      st = 0;
      return;
    }
    sx = t.clientX;
    sy = t.clientY;
    st = Date.now();
  }, { passive: true });
  root.addEventListener("touchend", (event) => {
    if (!st) return;
    const t = event.changedTouches[0];
    const dx = t.clientX - sx,
      dy = t.clientY - sy;
    st = Date.now() - st > 600 ? 0 : st;
    if (!st || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    const i = TABS.findIndex(([id]) => id === tab);
    const next = TABS[i + (dx < 0 ? 1 : -1)];
    if (!next) return;
    // A swipe is not a tap: stop the browser from opening a link under the finger.
    if (event.cancelable) event.preventDefault();
    go(next[0]);
  });
  draw();
}

/* ---------- My posts ---------- */

/** Posts made from this device (kept 24 hours) and, when signed in, every post made under the reader's name. */
async function myPosts(root, categories, current) {
  const local = mine.list();
  root.innerHTML = html`<section class="vx-panel vx-mine-head">
      <h3>🙋 My posts</h3>
      <p>Posts made on this device stay listed here for 24 hours. For anonymous posts this device also keeps the delete
        key for those 24 hours only. After that nobody, not even this device, can link them to you.</p>
      ${local.length ? html`<button type="button" class="vx-ghost vx-clear">🧹 Clear all traces</button>` : ""}
    </section>
    <div class="vx-feed">${skeletons(1)}</div>`;
  const feed = root.querySelector(".vx-feed");
  const clear = root.querySelector(".vx-clear");
  if (clear)
    clear.onclick = () => {
      if (!clear.dataset.armed) {
        clear.dataset.armed = "1";
        clear.textContent = "Tap again to forget every post on this device";
        return;
      }
      mine.clear();
      toast("All traces cleared from this device.");
      myPosts(root, categories, current);
    };
  const views = await Promise.all(local.map((entry) => get("/v2/issues/" + encodeURIComponent(entry.id)).catch(() => null)));
  const named = user() ? await get("/v2/me/posts", { auth: true }).then((d) => d.items || []).catch(() => []) : [];
  if (!current() || !feed.isConnected || tab !== "mine") return;
  feed.replaceChildren();
  const shown = new Set();
  local.forEach((entry, i) => {
    const left = Math.max(1, Math.ceil((entry.at + TRACE_MS - Date.now()) / 3600e3));
    const bar = document.createElement("div");
    bar.className = "vx-trace";
    bar.innerHTML = html`<span>${entry.key ? "🕶️" : "🙋"}</span>
      <span><span>${entry.key ? "Anonymous. This device can delete it for" : "Listed on this device for"}</span> <b>${left} h</b></span>
      <button type="button" class="vx-forget" data-forget="${esc(entry.id)}">Forget</button>`;
    feed.append(bar);
    shown.add(entry.id);
    if (views[i]) feed.append(card(views[i], categories));
    else {
      const gone = document.createElement("p");
      gone.className = "vx-gone";
      gone.innerHTML = html`<b translate="no">${esc(entry.title)}</b> <small>Deleted or hidden</small>`;
      feed.append(gone);
    }
  });
  for (const item of named) if (!shown.has(item.id)) feed.append(card(item, categories));
  if (!feed.childElementCount)
    feed.innerHTML = html`<div class="vx-empty">
      <span>🙋</span>
      <h3>No posts yet</h3>
      <p>${user() ? "Your posts will show up here." : "Posts you make on this device show up here for 24 hours. Sign in to see posts made under your name."}</p>
      <a class="vx-cta" href="#/report-video">➕ Post</a>
    </div>`;
  feed.onclick = (event) => {
    const forget = event.target.closest("[data-forget]");
    if (!forget) return;
    mine.forget(forget.dataset.forget);
    toast("Forgotten. This device no longer holds a link to that post.");
    myPosts(root, categories, current);
  };
}

/* ---------- Local news and profiles ---------- */

async function localNews(section, profile) {
  const labels = profile?.subLabels || {};
  const places = profile
    ? (profile.subs || []).filter((t) => t.startsWith("u:") && t !== "u:IN").slice(0, 3).map((t) => [t.slice(2), labels[t] || t.slice(2)])
    : [];
  if (!places.length) places.push(["IN", "India"]);
  const draw = async (unitId) => {
    try {
      const data = await get("/v2/news?unit=" + encodeURIComponent(unitId) + "&lang=" + readerLang());
      if (!section.isConnected) return;
      if (!data.items?.length) {
        if (section.classList.contains("vx-news-page")) {
          section.hidden = false;
          section.innerHTML = html`<div class="vx-panel vx-empty"><span>📰</span><h3>No civic news this week</h3><p>Nothing about roads, water, power or local offices for ${esc(data.place)} in the last 7 days.</p></div>`;
        } else section.hidden = true;
        return;
      }
      section.hidden = false;
      section.innerHTML = html`<header>
          <b>📰 News ${places.length > 1 ? "" : html`about ${esc(data.place)}`}</b>
          ${places.length > 1
            ? html`<span class="vx-news-tabs">${places
                .map(([id, name]) => html`<button type="button" data-unit="${esc(id)}" aria-pressed="${id === unitId}">${esc(name)}</button>`)
                .join("")}</span>`
            : ""}
        </header>
        <div class="vx-news-row">${data.items
          .map(
            (n) => html`<a class="vx-news-card" href="${esc(n.url)}" target="_blank" rel="noopener">
              <b>${esc(n.title)}</b><small>${esc(n.source || "News")}${n.at ? " · " + esc(ago(n.at)) : ""}</small>
            </a>`,
          )
          .join("")}</div>
        <small class="vx-news-note">Headlines from Google News, linked to each publisher.</small>`;
      for (const b of section.querySelectorAll("[data-unit]")) b.onclick = () => draw(b.dataset.unit);
    } catch {
      section.hidden = true;
    }
  };
  draw(places[0][0]);
}

async function profilePage(panel, categories, handle, current) {
  handle = String(handle || "").toLowerCase();
  let data;
  try {
    data = await get("/v2/users/" + encodeURIComponent(handle), { auth: !!user() });
  } catch (error) {
    if (!current()) return;
    panel.innerHTML = html`<div class="vx"><div class="vx-panel vx-empty"><span>🙈</span><h3>No such profile</h3><p>${esc(error.message)}</p>
      <a class="vx-cta" href="#/videos">Back to the feed</a></div></div>`;
    return;
  }
  if (!current()) return;
  const me = user() ? await get("/v2/me", { auth: true }).catch(() => null) : null;
  const following = (me?.subs || []).includes("p:" + handle);
  panel.innerHTML = html`<div class="vx">
    <a class="vx-back" href="#/videos">← Feed</a>
    <header class="vx-panel vx-profile">
      <span class="vx-avatar big" style="--h:${hue(data.name)}">${esc(initials(data.name))}</span>
      <div>
        <h2>${esc(data.name)}</h2>
        <small>@${esc(data.handle)}${data.home ? " · 📍 " + esc(data.home) : ""}${data.joined ? " · joined " + esc(new Date(data.joined).toLocaleDateString(undefined, { month: "short", year: "numeric" })) : ""}</small>
        <p class="vx-stats"><b>${esc(data.posts)}</b> posts · <b>${esc(data.up)}</b> upvotes</p>
      </div>
      ${me?.handle === data.handle ? "" : html`<button type="button" class="${following ? "vx-ghost" : "vx-cta"} vx-follow">${following ? "Following" : "Follow"}</button>`}
    </header>
    <div class="vx-feed"></div>
  </div>`;
  const feed = panel.querySelector(".vx-feed");
  for (const item of data.items) feed.append(card(item, categories));
  if (!data.items.length)
    feed.innerHTML = html`<div class="vx-empty"><span>📝</span><h3>No public posts yet</h3><p>Only posts published “as me” appear here. Anonymous posts never do.</p></div>`;
  panel.querySelector(".vx-follow")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    await ensure();
    const on = button.textContent.trim() !== "Following";
    button.disabled = true;
    try {
      await put(
        "/v2/me/subs",
        on ? { add: ["p:" + handle], labels: { ["p:" + handle]: data.name } } : { remove: ["p:" + handle] },
        { auth: true },
      );
      button.textContent = on ? "Following" : "Follow";
      button.className = (on ? "vx-ghost" : "vx-cta") + " vx-follow";
      toast(on ? "You will see their posts in For you." : "Unfollowed.");
    } catch (error) {
      toast(error.message);
    } finally {
      button.disabled = false;
    }
  });
}

/* ---------- Report ---------- */

function recorder(pane, setFile) {
  pane.innerHTML = html`<div class="vx-cam">
      <video class="vx-live" muted playsinline></video>
      <div class="vx-cam-idle">
        <span>🎥</span>
        <p>Point, shoot, publish. Clips stop automatically at 3 minutes.</p>
        <button type="button" class="vx-cta vx-start">Open camera</button>
      </div>
      <span class="vx-timer" hidden>● 0:00</span>
      <div class="vx-cam-bar" hidden>
        <button type="button" class="vx-flip" aria-label="Switch camera">🔄</button>
        <button type="button" class="vx-shutter" aria-label="Start recording"></button>
        <button type="button" class="vx-close" aria-label="Close camera">✕</button>
      </div>
    </div>
    <label class="vx-fallback" hidden>
      Your browser can’t open the camera here. Use your phone’s camera app instead:
      <input type="file" accept="video/*" capture="environment" />
    </label>`;
  const live = pane.querySelector(".vx-live");
  const idle = pane.querySelector(".vx-cam-idle");
  const bar = pane.querySelector(".vx-cam-bar");
  const timer = pane.querySelector(".vx-timer");
  const shutter = pane.querySelector(".vx-shutter");
  const fallback = pane.querySelector(".vx-fallback");
  let stream, rec, facing = "environment", started, tick;
  const stop = () => {
    clearInterval(tick);
    if (rec?.state === "recording") rec.stop();
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    live.srcObject = null;
    idle.hidden = false;
    bar.hidden = timer.hidden = true;
  };
  async function open() {
    stop();
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      live.srcObject = stream;
      await live.play();
      idle.hidden = true;
      bar.hidden = false;
    } catch (error) {
      stop();
      fallback.hidden = false;
      toast(error.name === "NotAllowedError" ? "Camera permission was denied." : "Camera is not available here.");
    }
  }
  pane.querySelector(".vx-start").onclick = () => {
    // The Android app grants no in-page camera; its WebView opens the phone's camera app for capture inputs.
    if (/DearGormintApp/.test(navigator.userAgent)) fallback.querySelector("input").click();
    else if (navigator.mediaDevices?.getUserMedia) open();
    else fallback.hidden = false;
  };
  pane.querySelector(".vx-close").onclick = stop;
  pane.querySelector(".vx-flip").onclick = () => {
    if (rec?.state === "recording") return;
    facing = facing === "environment" ? "user" : "environment";
    open();
  };
  fallback.querySelector("input").onchange = (event) => setFile(event.target.files[0]);
  shutter.onclick = () => {
    if (rec?.state === "recording") return rec.stop();
    const type = ["video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find(
      (t) => window.MediaRecorder?.isTypeSupported(t),
    );
    if (!type) {
      fallback.hidden = false;
      return;
    }
    const chunks = [];
    let size = 0;
    rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 1_000_000, audioBitsPerSecond: 96_000 });
    rec.ondataavailable = (event) => {
      chunks.push(event.data);
      size += event.data.size;
      if (size > MAX_BYTES - 1024 * 1024 && rec.state === "recording") rec.stop();
    };
    rec.onstop = () => {
      clearInterval(tick);
      shutter.classList.remove("on");
      shutter.setAttribute("aria-label", "Start recording");
      timer.hidden = true;
      const base = type.split(";")[0];
      const file = new File(chunks, "recording." + (base === "video/mp4" ? "mp4" : "webm"), { type: base });
      stop();
      setFile(file);
    };
    rec.start(1000);
    started = Date.now();
    shutter.classList.add("on");
    shutter.setAttribute("aria-label", "Stop recording");
    timer.hidden = false;
    tick = setInterval(() => {
      const s = Math.floor((Date.now() - started) / 1000);
      timer.textContent = `● ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      if (s >= MAX_SECONDS) rec.stop();
    }, 250);
  };
  return stop;
}

const MAX_PHOTOS = 4;

/** Downscales a photo to at most 1600 px JPEG; also drops the camera's location metadata. */
async function shrinkPhoto(file) {
  const bitmap = await createImageBitmap(file);
  const ratio = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * ratio);
  canvas.height = Math.round(bitmap.height * ratio);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob || blob.size > 3 * 1024 * 1024) throw Error("That photo is too large even after resizing.");
  return new File([blob], "photo.jpg", { type: "image/jpeg" });
}

function reportPage(panel, categories) {
  panel.innerHTML = html`<div class="vx">
    ${hero(
      "CITIZEN REPORTER",
      "Seen something? <em>Share it.</em>",
      "Post a few words, a photo or a video. Anonymous unless you choose otherwise.",
      html`<a class="vx-ghost" href="#/videos">▶ Watch</a>`,
    )}
    <form class="vx-form" novalidate>
      <section class="vx-panel">
        <h3><span>1</span> What are you sharing?</h3>
        <div class="vx-sources" role="radiogroup" aria-label="Post type">
          <button type="button" role="radio" data-source="text" aria-checked="true"><i>📝</i><b>Text</b></button>
          <button type="button" role="radio" data-source="photo" aria-checked="false"><i>📷</i><b>Photo</b></button>
          <button type="button" role="radio" data-source="video" aria-checked="false"><i>🎥</i><b>Video</b></button>
          <button type="button" role="radio" data-source="youtube" aria-checked="false"><i class="yt">▶</i><b>YouTube</b></button>
        </div>
        <div class="vx-pane" data-pane="photo" hidden>
          <label class="vx-drop">
            <input name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple />
            <span>📷</span><b>Add up to ${MAX_PHOTOS} photos</b><small>Take one or pick from your gallery</small>
          </label>
          <div class="vx-thumbs"></div>
        </div>
        <div class="vx-pane" data-pane="video" hidden>
          <div class="vx-row vx-video-choice">
            <button type="button" class="vx-ghost" data-video="record">🎥 Record now</button>
            <button type="button" class="vx-ghost" data-video="upload">📁 Choose a clip</button>
          </div>
          <div class="vx-record" hidden></div>
          <input name="clip" type="file" accept="video/mp4,video/webm" hidden />
          <small class="vx-hint">MP4 or WebM, up to 30 MB. Longer? Use YouTube.</small>
        </div>
        <div class="vx-pane" data-pane="youtube" hidden>
          <p class="vx-note">
            🙏 We’re a free community site. For long videos, upload to YouTube and paste the link.
            <a href="https://www.youtube.com/upload" target="_blank" rel="noopener">Open YouTube ↗</a>
          </p>
          <label>YouTube link<input name="youtube" type="url" inputmode="url" placeholder="https://youtu.be/…" autocomplete="off" /></label>
          <div class="vx-yt-preview" hidden></div>
        </div>
        <div class="vx-clip" hidden>
          <video controls playsinline></video>
          <div class="vx-row"><small class="vx-meta"></small><button type="button" class="vx-ghost vx-redo">Remove</button></div>
        </div>
      </section>
      <section class="vx-panel">
        <h3><span>2</span> Where?</h3>
        <div class="vx-place"></div>
      </section>
      <section class="vx-panel">
        <h3><span>3</span> What happened?</h3>
        <textarea name="caption" maxlength="4000" rows="4" aria-label="What happened"
          placeholder="What happened, when, and who should fix it?"></textarea>
        <small class="vx-count">0 / 4000</small>
        <div class="vx-suggestion" aria-live="polite" hidden></div>
        <input type="search" class="vx-find" placeholder="🔎 Find a topic: pothole, paani, bijli…" aria-label="Find a topic" autocomplete="off" />
        <div class="vx-topics" role="radiogroup" aria-label="Topic">
          <label class="vx-chip vx-auto" style="--accent:#b48cff">
            <input type="radio" name="category" value="auto" checked />
            <span>✨ Auto — we’ll route it</span>
          </label>
          ${categories
            .map((c) => {
              const { emoji, color } = look(c.id);
              return html`<label class="vx-chip" style="--accent:${color}">
                <input type="radio" name="category" value="${esc(c.id)}" />
                <span>${emoji} ${esc(c.name)}</span>
              </label>`;
            })
            .join("")}
        </div>
        <label class="vx-sub" hidden>Be more specific<select name="sub"></select></label>
        <label class="vx-tagbox">Your own topics <small>(optional, up to 5)</small>
          <span class="vx-tagline"><span class="vx-taglist"></span><input name="tagInput" type="text" placeholder="#flyover, #school-bus…" autocomplete="off" /></span>
        </label>
      </section>
      <div class="vx-submit">
        ${user()
          ? html`<label class="vx-asme">
              <input type="checkbox" name="asMe" />
              <span><b>Post as me</b><small>Off: anonymous, nothing links this post to you. On: your profile name is shown.</small></span>
            </label>`
          : html`<p class="vx-guest-note">🕶️ No sign-in needed: you’ll post anonymously as a guest.
              <button type="button" class="vx-link" data-action="auth">Sign in</button> to post under your name.</p>`}
        <div class="vx-progress" hidden><i></i></div>
        <p class="vx-error" role="status"></p>
        <button class="vx-cta vx-publish">Publish</button>
      </div>
      <small class="vx-legal">Public post. Only share what you have the right to publish; blur faces and number plates
        where you can. Not an emergency service: call 112.
        <a href="/privacy" target="_blank" rel="noopener">Privacy</a> ·
        <a href="/terms" target="_blank" rel="noopener">Terms</a></small>
    </form>
  </div>`;
  const form = panel.querySelector("form");
  const error = form.querySelector(".vx-error");
  const clip = form.querySelector(".vx-clip");
  const preview = clip.querySelector("video");
  const ytPreview = form.querySelector(".vx-yt-preview");
  const thumbs = form.querySelector(".vx-thumbs");
  const recordBox = form.querySelector(".vx-record");
  const current = placePicker(form.querySelector(".vx-place"));
  const preset = JSON.parse(sessionStorage.getItem("nx-report-place") || "null");
  sessionStorage.removeItem("nx-report-place");
  if (preset?.id) {
    current.preset(preset);
    if (preset.road) form.elements.caption.value = preset.road + ", " + (preset.name || "") + ": ";
    form.querySelector(".vx-count").textContent = form.elements.caption.value.length + " / 4000";
  }
  // Signing in from the guest note swaps in the "Post as me" switch without losing what was typed.
  const signedIn = () => {
    const note = form.querySelector(".vx-guest-note");
    if (!note || !user()) return;
    note.outerHTML = html`<label class="vx-asme"><input type="checkbox" name="asMe" />
      <span><b>Post as me</b><small>Off: anonymous, nothing links this post to you. On: your profile name is shown.</small></span></label>`;
  };
  window.addEventListener("nx-auth", signedIn);
  onLeave(() => window.removeEventListener("nx-auth", signedIn));
  let source = "text";
  let file = null;
  let uploaded = null;
  let photos = [];
  let stopCamera = () => {};
  onLeave(() => {
    stopCamera();
    if (preview.src) URL.revokeObjectURL(preview.src);
    photos.forEach((p) => URL.revokeObjectURL(p.url));
  });

  function setFile(next) {
    uploaded = null;
    error.textContent = "";
    if (preview.src) URL.revokeObjectURL(preview.src);
    preview.removeAttribute("src");
    file = null;
    clip.hidden = true;
    if (!next) return;
    stopCamera();
    recordBox.hidden = true;
    const type = next.type || (/\.webm$/i.test(next.name) ? "video/webm" : "video/mp4");
    if (!["video/mp4", "video/webm"].includes(type)) {
      error.textContent = "This format isn’t supported. Use MP4 or WebM, or a YouTube link.";
      return;
    }
    if (!next.size || next.size > MAX_BYTES) {
      error.textContent = "That clip is over 30 MB. Upload it to YouTube and paste the link instead.";
      return;
    }
    file = next.type === type ? next : new File([next], next.name, { type });
    preview.src = URL.createObjectURL(file);
    clip.querySelector(".vx-meta").textContent = `${(file.size / 1048576).toFixed(1)} MB · ready`;
    clip.hidden = false;
  }
  preview.onerror = () => {
    if (file) error.textContent = "This clip can’t be played here. Try an MP4, or use a YouTube link.";
  };
  clip.querySelector(".vx-redo").onclick = () => {
    setFile(null);
    form.elements.clip.value = "";
  };

  function drawThumbs() {
    thumbs.innerHTML = photos
      .map(
        (p, i) => html`<figure><img src="${p.url}" alt="Photo ${i + 1}" />
          <button type="button" data-remove="${i}" aria-label="Remove photo ${i + 1}">×</button></figure>`,
      )
      .join("");
    for (const button of thumbs.querySelectorAll("[data-remove]"))
      button.onclick = () => {
        const [gone] = photos.splice(Number(button.dataset.remove), 1);
        URL.revokeObjectURL(gone.url);
        drawThumbs();
      };
    form.querySelector('[data-pane="photo"] .vx-drop b').textContent = photos.length
      ? `${photos.length} of ${MAX_PHOTOS} added · add more`
      : `Add up to ${MAX_PHOTOS} photos`;
  }
  async function addPhotos(list) {
    error.textContent = "";
    for (const raw of [...list]) {
      if (photos.length >= MAX_PHOTOS) {
        error.textContent = `Up to ${MAX_PHOTOS} photos per post.`;
        break;
      }
      if (!["image/jpeg", "image/png", "image/webp"].includes(raw.type)) {
        error.textContent = "Use JPEG, PNG or WebP photos.";
        continue;
      }
      try {
        const small = await shrinkPhoto(raw);
        photos.push({ file: small, url: URL.createObjectURL(small), id: null });
      } catch (failure) {
        error.textContent = failure.message;
      }
    }
    drawThumbs();
    // Photos are small after resizing: upload them now, then suggest a topic from text and photos.
    const waiting = photos.filter((p) => !p.id && !p.pending);
    for (const photo of waiting)
      photo.pending = uploadMedia(photo.file, "photo", () => {})
        .then((id) => (photo.id = id))
        .catch(() => null);
    if (waiting.length) Promise.all(waiting.map((p) => p.pending)).then(() => form.isConnected && classify());
  }
  form.elements.photos.onchange = async (event) => {
    await addPhotos(event.target.files);
    event.target.value = "";
  };

  function choose(next) {
    source = next;
    stopCamera();
    recordBox.hidden = true;
    error.textContent = "";
    for (const button of form.querySelectorAll("[data-source]")) button.setAttribute("aria-checked", String(button.dataset.source === next));
    for (const pane of form.querySelectorAll("[data-pane]")) pane.hidden = pane.dataset.pane !== next;
    clip.hidden = next !== "video" || !file;
  }
  for (const button of form.querySelectorAll("[data-source]")) button.onclick = () => choose(button.dataset.source);
  form.querySelector('[data-video="upload"]').onclick = () => form.elements.clip.click();
  form.querySelector('[data-video="record"]').onclick = () => {
    recordBox.hidden = false;
    stopCamera = recorder(recordBox, setFile);
    recordBox.querySelector(".vx-start").click();
  };
  form.elements.clip.onchange = (event) => setFile(event.target.files[0]);

  form.elements.youtube.oninput = () => {
    const id = youtubeId(form.elements.youtube.value);
    ytPreview.hidden = !id;
    ytPreview.innerHTML = id
      ? html`<img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="" referrerpolicy="no-referrer" /><span>✅ Video found</span>`
      : "";
    form.elements.youtube.setAttribute("aria-invalid", String(!!form.elements.youtube.value.trim() && !id));
  };
  for (const drop of form.querySelectorAll(".vx-drop")) {
    drop.ondragover = (event) => {
      event.preventDefault();
      drop.classList.add("over");
    };
    drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = (event) => {
      event.preventDefault();
      drop.classList.remove("over");
      addPhotos(event.dataTransfer.files);
    };
  }
  // Topic: "Auto" by default; a suggestion may pre-select one, but never over the reporter's own choice.
  let chosen = false;
  let preselected = false;
  function setCategory(cat, subId = "") {
    const input = [...form.querySelectorAll('[name="category"]')].find((x) => x.value === cat);
    if (!input) return false;
    input.checked = true;
    const sub = form.elements.sub;
    sub.replaceChildren();
    const selected = categories.find((c) => c.id === cat);
    for (const topic of selected?.subs || []) sub.add(new Option(topic.name, topic.id));
    if (subId && sub.querySelector(`[value="${CSS.escape(subId)}"]`)) sub.value = subId;
    else if (sub.querySelector('[value="other"]')) sub.value = "other";
    form.querySelector(".vx-sub").hidden = cat === "auto" || sub.options.length < 2;
    return true;
  }
  for (const input of form.querySelectorAll('[name="category"]'))
    input.onchange = () => {
      chosen = true;
      preselected = false;
      setCategory(input.value);
      drawSuggestion();
    };
  const suggestionBox = form.querySelector(".vx-suggestion");
  let suggestion = null;
  let dismissed = false;
  let lastAsked = "";
  let asking;
  const topicName = (id) => categories.find((c) => c.id === id)?.name || (id === "other" ? "Other" : id);
  const subName = (cat, sub) => categories.find((c) => c.id === cat)?.subs?.find((x) => x.id === sub)?.name || "";
  function drawSuggestion() {
    const s = suggestion;
    if (!s?.cat || dismissed || s.cat === "auto") {
      suggestionBox.hidden = true;
      return;
    }
    const current = form.elements.category.value;
    const sub = s.sub && s.sub !== "other" ? subName(s.cat, s.sub) : "";
    const tags = (s.tags || []).map((t) => tagSlug(String(t).replace(/^[a-z]:/, ""))).filter((t) => t && !ownTags.includes(t)).slice(0, 5);
    suggestionBox.hidden = false;
    suggestionBox.innerHTML = html`<div class="vx-sugg-row">
        <span class="vx-sugg-label">${current === s.cat ? "✅ Selected:" : "Suggested:"}</span>
        <button type="button" class="vx-sugg-cat" data-accept aria-pressed="${current === s.cat}">${look(s.cat).emoji} <span>${esc(topicName(s.cat))}</span>${sub ? html` › <span>${esc(sub)}</span>` : ""}</button>
        <button type="button" class="vx-link" data-change>Change</button>
        <button type="button" class="vx-x" data-dismiss aria-label="Dismiss the suggestion">×</button>
      </div>
      ${tags.length
        ? html`<div class="vx-sugg-tags">${tags.map((t) => html`<button type="button" data-tag-add="${esc(t)}">#${esc(t)} +</button>`).join("")}</div>`
        : ""}
      ${s.dept?.label ? html`<small class="vx-goes">📨 <span>Goes to:</span> <b>${esc(s.dept.label)}</b></small>` : ""}
      ${s.reason ? html`<small class="vx-why">${esc(s.reason)}</small>` : ""}`;
  }
  suggestionBox.onclick = (event) => {
    if (event.target.closest("[data-accept]") && suggestion) {
      chosen = true;
      preselected = false;
      setCategory(suggestion.cat, suggestion.sub);
      drawSuggestion();
    } else if (event.target.closest("[data-change]")) {
      form.querySelector(".vx-find").focus();
      form.querySelector(".vx-topics").scrollIntoView({ block: "nearest", behavior: "smooth" });
    } else if (event.target.closest("[data-dismiss]")) {
      dismissed = true;
      if (preselected && !chosen) setCategory("auto");
      preselected = false;
      drawSuggestion();
    } else {
      const add = event.target.closest("[data-tag-add]");
      if (add && ownTags.length < 5 && !ownTags.includes(add.dataset.tagAdd)) {
        ownTags.push(add.dataset.tagAdd);
        drawTags();
        drawSuggestion();
      }
    }
  };
  /** Asks the server which topic and office fit what was written (and the uploaded photos). */
  async function classify() {
    const text = form.elements.caption.value.trim();
    const media = photos.map((p) => p.id).filter(Boolean);
    if (text.length < 15 && !media.length) return;
    const key = text + "|" + media.join(",");
    if (key === lastAsked) return;
    lastAsked = key;
    const mine = (asking = {});
    try {
      const place = current();
      const body = { title: text.split("\n")[0].slice(0, 90), text, media, unit: place.id };
      const district = place.district || districtOf(place.id, place.path || []);
      if (district) body.district = district;
      const out = await post("/v2/ai/classify", body, { quiet: true });
      if (mine !== asking || !form.isConnected) return;
      suggestion = out;
      if (!chosen && !dismissed && out.cat && out.cat !== "auto" && (out.confidence || 0) >= 0.7 && setCategory(out.cat, out.sub)) preselected = true;
      drawSuggestion();
    } catch {
      lastAsked = "";
    }
  }
  let classifyTimer;
  form.elements.caption.oninput = () => {
    form.querySelector(".vx-count").textContent = form.elements.caption.value.length + " / 4000";
    clearTimeout(classifyTimer);
    if (form.elements.caption.value.trim().length >= 15) classifyTimer = setTimeout(classify, 800);
  };
  topicSearch(form.querySelector(".vx-find"), form.querySelector(".vx-topics"), categories);
  const ownTags = [];
  const tagList = form.querySelector(".vx-taglist");
  const tagInput = form.elements.tagInput;
  const drawTags = () => {
    tagList.innerHTML = ownTags.map((t, i) => html`<button type="button" data-i="${i}" aria-label="Remove #${esc(t)}">#${esc(t)} ×</button>`).join("");
    tagInput.hidden = ownTags.length >= 5;
  };
  const commitTags = () => {
    for (const part of tagInput.value.split(/[,#]+/)) {
      const slug = tagSlug(part);
      if (slug && !ownTags.includes(slug) && ownTags.length < 5) ownTags.push(slug);
    }
    tagInput.value = "";
    drawTags();
  };
  tagList.onclick = (event) => {
    const b = event.target.closest("[data-i]");
    if (!b) return;
    ownTags.splice(Number(b.dataset.i), 1);
    drawTags();
  };
  tagInput.onkeydown = (event) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      commitTags();
    } else if (event.key === "Backspace" && !tagInput.value && ownTags.length) {
      ownTags.pop();
      drawTags();
    }
  };
  tagInput.onblur = commitTags;

  form.onsubmit = async (event) => {
    event.preventDefault();
    error.textContent = "";
    const yt = source === "youtube" ? youtubeId(form.elements.youtube.value) : "";
    const text = form.elements.caption.value.trim();
    const cat = form.elements.category.value;
    const problem =
      source === "youtube" && !yt
        ? "Paste a valid YouTube link (youtube.com or youtu.be)."
        : source === "photo" && !photos.length
          ? "Add at least one photo."
          : source === "video" && !file
            ? "Record or choose a clip first."
            : source === "video" && (preview.error || !preview.videoWidth)
              ? "Wait for the preview to load, or try another clip."
              : !text
                ? "Tell people what happened."
                : !cat
                  ? "Pick a topic."
                  : "";
    if (problem) {
      error.textContent = problem;
      return;
    }
    const button = form.querySelector(".vx-publish");
    const progress = form.querySelector(".vx-progress");
    const bar = progress.querySelector("i");
    try {
      const place = current();
      const payload = {
        title: text.split("\n")[0].slice(0, 90),
        text,
        unit: place.id,
        cat,
        sub: cat === "auto" ? undefined : form.elements.sub.value || "other",
        type: "news",
        severity: 2,
        geo: {},
        tags: (commitTags(), [...ownTags]),
        post: true,
        asMe: !!form.elements.asMe?.checked,
      };
      const district = place.district || districtOf(place.id, place.path || []);
      if (district) payload.district = district;
      if (cat === "other") payload.customCategory = "Community news";
      preview.pause();
      form.inert = true;
      button.textContent = "Publishing…";
      if (yt) payload.youtube = yt;
      if (source === "video") {
        progress.hidden = false;
        uploaded ||= await uploadMedia(file, "video", (share) => (bar.style.width = Math.round(share * 100) + "%"));
        payload.media = [uploaded];
      }
      if (source === "photo") {
        progress.hidden = false;
        for (const [i, photo] of photos.entries()) {
          photo.id ||= (await photo.pending) || await uploadMedia(photo.file, "photo", (share) => {
            bar.style.width = Math.round(((i + share) / photos.length) * 100) + "%";
          });
        }
        payload.media = photos.map((p) => p.id);
      }
      bar.style.width = "100%";
      const item = await post("/v2/issues", payload);
      const anonymous = !payload.asMe || !user();
      mine.add(item, anonymous);
      celebrate(!anonymous);
      location.hash = "#/videos";
      setTimeout(() => {
        openIssue(item.id);
        if (anonymous && item.deleteKey) anonymousDialog(item.id);
      }, 300);
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      form.inert = false;
      progress.hidden = true;
      bar.style.width = "0";
      button.textContent = "Publish";
    }
  };
}

function celebrate(asMe) {
  const node = document.createElement("div");
  node.className = "vx-confetti";
  node.setAttribute("role", "status");
  node.innerHTML = html`<b>🎉 You’re on the record!</b><span>${asMe
    ? "Your post is live under your name."
    : "Posted anonymously. For 24 hours only this device can delete it."}</span>`;
  document.body.append(node);
  setTimeout(() => node.remove(), 3200);
}

export async function videos(reporting) {
  leave();
  const run = ++generation;
  const current = () => run === generation;
  document.querySelector("#breadcrumbs")?.replaceChildren();
  const panel = document.querySelector("#dossier-content");
  document.querySelector(".dossier").scrollTop = 0;
  panel.scrollTop = 0;
  panel.innerHTML = html`<div class="vx"><div class="vx-feed">${skeletons(2)}</div></div>`;
  try {
    const { categories = [] } = await json("taxonomy.json");
    if (!current()) return;
    if (typeof reporting === "string") await profilePage(panel, categories, reporting, current);
    else if (reporting) reportPage(panel, categories);
    else await feedPage(panel, categories, current);
  } catch (error) {
    if (!current()) return;
    panel.innerHTML = html`<div class="vx"><div class="vx-panel vx-empty"><span>📡</span><h3>Couldn’t open Citizen reporter</h3><p>${esc(
      error.message,
    )}</p></div></div>`;
  }
}

window.addEventListener("hashchange", () => {
  if (!["#/videos", "#/report-video"].includes(location.hash) && !location.hash.startsWith("#/p/")) leave();
});
// A new reading language re-draws the feed so posts are translated (or shown in the original again).
window.addEventListener("nx-lang", () => {
  if (location.hash === "#/videos" || location.hash.startsWith("#/p/")) videos(location.hash === "#/videos" ? false : decodeURIComponent(location.hash.slice(3)));
});
