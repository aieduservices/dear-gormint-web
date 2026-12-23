import { get, put, post, mediaUrl, deleteKeys } from "/next/api.js?v=10";
import { user, ensure } from "/next/auth.js?v=1";
import { children, json, districtOf } from "/next/data.js?v=1";
import { esc, html, toast } from "/next/ui.js?v=1";
import { uploadMedia } from "/next/compose.js?v=10";
import { openIssue } from "/next/issues.js?v=10";
import { guestTag } from "/next/anon.js?v=1";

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

export function youtubeId(value) {
  const text = String(value || "").trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return text;
  return text.match(YOUTUBE)?.[1] || "";
}

function look(id = "") {
  const hit = STYLES.find(([pattern]) => pattern.test(id));
  return { emoji: hit?.[1] || "📣", color: hit?.[2] || "#b48cff" };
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
  container.innerHTML = html`<div class="vx-crumb" aria-live="polite"></div>
    <div class="vx-levels"></div>
    <small class="vx-hint"></small>`;
  const crumb = container.querySelector(".vx-crumb");
  const levels = container.querySelector(".vx-levels");
  const hint = container.querySelector(".vx-hint");
  let generation = 0;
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
      const select = document.createElement("select");
      select.setAttribute("aria-label", "Areas in " + parent.name);
      select.add(new Option("Everywhere in " + parent.name, ""));
      for (const area of options) select.add(new Option(area.name, area.id));
      levels.append(select);
      const depth = path.length;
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
    } catch (error) {
      if (request === generation) hint.textContent = "Could not load smaller areas: " + error.message;
    }
  }
  expand();
  return () => path.at(-1);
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
      <span class="vx-title">${esc(item.title)}</span>`,
    video: html`<video muted loop playsinline preload="none" data-src="${esc(mediaUrl(hosted?.url))}"></video>
      <span class="vx-source-tag">● Video</span><span class="vx-play" aria-hidden="true"></span>
      <span class="vx-title">${esc(item.title)}</span>`,
    photo: html`<img src="${esc(mediaUrl(photos[0]?.url))}" alt="${esc(item.title)}" loading="lazy" />
      ${photos.length > 1 ? html`<span class="vx-source-tag">1 / ${photos.length}</span>` : ""}`,
    text: html`<span class="vx-quote">${esc(item.text.length > 280 ? item.text.slice(0, 277) + "…" : item.text)}</span>`,
  }[kind];
  node.innerHTML = html`<header class="vx-head">
      <span class="vx-avatar ${anonymous ? "anon" : ""}" style="--h:${hue(author)}">${anonymous ? "🕶️" : esc(initials(author))}</span>
      <div>
        <b>${esc(author)} ${guestTag(item)}</b>
        <small>📍 ${esc(item.place || item.unitName || "India")} · ${esc(ago(item.at))}</small>
      </div>
      <span class="vx-badge">${emoji} ${esc(category?.name || item.customCategory || "Community")}</span>
    </header>
    <button class="vx-media" type="button" aria-label="Open and discuss: ${esc(item.title)}">${media}</button>
    <footer class="vx-actions">
      <button type="button" class="vx-up" aria-pressed="${pressed}" aria-label="Upvote">
        <span>▲</span><b>${esc(item.up || 0)}</b>
      </button>
      <button type="button" class="vx-talk"><span>💬</span><b>${esc(item.comments || 0)}</b> Discuss</button>
      <button type="button" class="vx-share" aria-label="Share"><span>↗</span> Share</button>
    </footer>
    ${kind === "text" ? "" : kind === "photo" ? html`<p class="vx-text vx-full"><b>${esc(item.title)}</b>${esc(caption(item))}</p>` : !caption(item) ? "" : html`<p class="vx-text">${esc(caption(item))}</p>`}`;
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
  node.querySelector(".vx-up").onclick = async (event) => {
    const button = event.currentTarget;
    try {
      await ensure();
      const on = button.getAttribute("aria-pressed") !== "true";
      const next = await post("/v2/issues/" + item.id + "/vote", { v: on ? 1 : 0 }, { auth: true });
      button.setAttribute("aria-pressed", String(next.my?.vote === 1));
      button.querySelector("b").textContent = next.up || 0;
      if (on) {
        button.classList.remove("pop");
        void button.offsetWidth;
        button.classList.add("pop");
      }
    } catch (error) {
      toast(error.message);
    }
  };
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

/** The caption without its first line when that line is already shown as the title. */
function caption(item) {
  const text = (item.text || "").trim();
  const [first, ...rest] = text.split("\n");
  return first.trim() === (item.title || "").trim() ? rest.join("\n").trim() : text;
}

function chips(profile) {
  const labels = profile?.subLabels || {};
  const subs = (profile?.subs || []).filter((t) => /^(u|c):/.test(t));
  return subs
    .map((t) => {
      const name = labels[t] || t.slice(2);
      return t.startsWith("u:")
        ? html`<span class="vx-story"><i>📍</i>${esc(name)}</span>`
        : html`<span class="vx-story topic"><i>${look(t.slice(2)).emoji}</i>${esc(name)}</span>`;
    })
    .join("");
}

function timeline(root, categories, profile) {
  const personal = !!profile && tab === "foryou";
  root.innerHTML = html`${personal
      ? html`<div class="vx-stories" aria-label="Your areas and interests">
          ${chips(profile)}<button type="button" class="vx-story edit">✏️ Edit</button>
        </div>`
      : ""}
    <div class="vx-feed">${skeletons()}</div>
    <p class="vx-status" role="status"></p>
    <button type="button" class="vx-more" hidden>Load more videos</button>`;
  root.querySelector(".vx-story.edit")?.addEventListener("click", () => preferences(root, profile, categories));
  const feed = root.querySelector(".vx-feed");
  const more = root.querySelector(".vx-more");
  const status = root.querySelector(".vx-status");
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
    more.disabled = true;
    status.textContent = "";
    try {
      const scope = personal ? "" : "&scope=all";
      const result = await get("/v2/videos?limit=6" + scope + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""), {
        auth: personal,
      });
      if (!feed.isConnected) return;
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
        feed.innerHTML = html`<div class="vx-empty">
          <span>🎬</span>
          <h3>${personal ? "Quiet here… for now" : "Nothing here yet"}</h3>
          <p>${personal
            ? "Nothing new in your areas and interests. Be the first reporter, or widen your feed."
            : "Be the first to put your street on the record."}</p>
          <a class="vx-cta" href="#/report-video">➕ Share the first post</a>
        </div>`;
    } catch (error) {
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
  const original = (profile.subs || []).filter((t) => /^(u|c):/.test(t));
  const areas = new Map(original.filter((t) => t.startsWith("u:")).map((t) => [t, profile.subLabels?.[t] || t.slice(2)]));
  root.innerHTML = html`<form class="vx-panel vx-prefs">
    <h3>${firstTime ? "Make this feed yours ✨" : "Your feed"}</h3>
    <p>Follow any place, from all of India to a single village. A state includes every district, town and village in it.</p>
    <fieldset>
      <legend><span>1</span> Places you care about</legend>
      <div class="vx-place"></div>
      <button type="button" class="vx-add">＋ Follow <b>India</b></button>
      <div class="vx-chosen" aria-live="polite"></div>
    </fieldset>
    <fieldset>
      <legend><span>2</span> What you care about</legend>
      <div class="vx-topics">
        ${categories
          .map((c) => {
            const { emoji, color } = look(c.id);
            return html`<label class="vx-chip" style="--accent:${color}">
              <input type="checkbox" value="${esc(c.id)}" ${original.includes("c:" + c.id) ? "checked" : ""} />
              <span>${emoji} ${esc(c.name)}</span>
            </label>`;
          })
          .join("")}
      </div>
    </fieldset>
    <p class="vx-error" role="alert"></p>
    <div class="vx-row">
      ${firstTime ? "" : html`<button type="button" class="vx-ghost">Cancel</button>`}
      <button class="vx-cta">Show my feed →</button>
    </div>
  </form>`;
  const add = root.querySelector(".vx-add");
  const current = placePicker(root.querySelector(".vx-place"), (place) => {
    add.querySelector("b").textContent = place.name;
  });
  const chosen = root.querySelector(".vx-chosen");
  function draw() {
    chosen.replaceChildren();
    for (const [key, name] of areas) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "vx-story";
      chip.innerHTML = html`<i>📍</i>${esc(name)} <s aria-hidden="true">×</s>`;
      chip.setAttribute("aria-label", "Unfollow " + name);
      chip.onclick = () => {
        areas.delete(key);
        draw();
      };
      chosen.append(chip);
    }
  }
  draw();
  add.onclick = () => {
    const place = current();
    areas.set("u:" + place.id, place.name);
    draw();
  };
  root.querySelector(".vx-ghost")?.addEventListener("click", () => timeline(root, categories, profile));
  root.querySelector("form").onsubmit = async (event) => {
    event.preventDefault();
    const topics = categories.filter((c) => root.querySelector(`.vx-topics input[value="${CSS.escape(c.id)}"]`).checked);
    const alert = root.querySelector(".vx-error");
    if (!areas.size || !topics.length) {
      alert.textContent = !areas.size ? "Follow at least one place." : "Pick at least one interest.";
      return;
    }
    const labels = Object.fromEntries([...areas, ...topics.map((c) => ["c:" + c.id, c.name])]);
    const keep = Object.keys(labels);
    event.submitter.disabled = true;
    try {
      const next = await put("/v2/me/subs", { add: keep, labels, remove: original.filter((t) => !keep.includes(t)) }, { auth: true });
      tab = "foryou";
      if (root.isConnected) timeline(root, categories, { ...profile, ...next, subs: next.subs || keep, subLabels: next.subLabels || labels });
    } catch (error) {
      alert.textContent = error.message;
      event.submitter.disabled = false;
    }
  };
}

async function feedPage(panel, categories, current) {
  const profile = user() ? await get("/v2/me", { auth: true }).catch(() => null) : null;
  if (!current()) return;
  const ready = !!profile && ["u:", "c:"].every((prefix) => (profile.subs || []).some((t) => t.startsWith(prefix)));
  if (!tab) tab = ready ? "foryou" : "all";
  panel.innerHTML = html`<div class="vx">
    ${hero(
      "LIVE FROM YOUR STREETS",
      "Citizen <em>reporter</em>",
      "News from real people in real places. Anonymous by default.",
      html`<a class="vx-cta" href="#/report-video">➕ Post</a>`,
    )}
    <div class="vx-tabs" role="tablist">
      <button role="tab" data-tab="foryou" aria-selected="${tab === "foryou"}">✨ For you</button>
      <button role="tab" data-tab="all" aria-selected="${tab === "all"}">🗺️ All India</button>
    </div>
    <div class="vx-body"></div>
  </div>`;
  const root = panel.querySelector(".vx-body");
  const draw = () => {
    leave();
    for (const button of panel.querySelectorAll("[data-tab]")) button.setAttribute("aria-selected", String(button.dataset.tab === tab));
    if (tab === "foryou" && !profile) {
      root.innerHTML = html`<div class="vx-panel vx-empty">
        <span>🧭</span>
        <h3>Your streets, your feed</h3>
        <p>Sign in and follow anything from a whole state to your own village. We’ll show you only what happens there.</p>
        <button type="button" class="vx-cta">Sign in to personalise</button>
      </div>`;
      root.querySelector("button").onclick = () => ensure();
    } else if (tab === "foryou" && !ready) preferences(root, profile, categories, true);
    else timeline(root, categories, profile);
  };
  for (const button of panel.querySelectorAll("[data-tab]"))
    button.onclick = () => {
      tab = button.dataset.tab;
      draw();
    };
  draw();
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
        <div class="vx-topics" role="radiogroup" aria-label="Topic">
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
  for (const input of form.querySelectorAll('[name="category"]'))
    input.onchange = () => {
      const sub = form.elements.sub;
      sub.replaceChildren();
      const selected = categories.find((c) => c.id === input.value);
      for (const topic of selected?.subs || []) sub.add(new Option(topic.name, topic.id));
      if (sub.querySelector('[value="other"]')) sub.value = "other";
      form.querySelector(".vx-sub").hidden = sub.options.length < 2;
    };
  form.elements.caption.oninput = () => {
    form.querySelector(".vx-count").textContent = form.elements.caption.value.length + " / 4000";
  };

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
        sub: form.elements.sub.value || "other",
        type: "news",
        severity: 2,
        geo: {},
        tags: [],
        post: true,
        asMe: !!form.elements.asMe?.checked,
      };
      const district = districtOf(place.id, place.path || []);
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
          photo.id ||= await uploadMedia(photo.file, "photo", (share) => {
            bar.style.width = Math.round(((i + share) / photos.length) * 100) + "%";
          });
        }
        payload.media = photos.map((p) => p.id);
      }
      bar.style.width = "100%";
      const item = await post("/v2/issues", payload);
      deleteKeys.set(item.id, item.deleteKey);
      celebrate(payload.asMe);
      location.hash = "#/videos";
      setTimeout(() => openIssue(item.id), 300);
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
    : "Posted anonymously. Only this device can delete it."}</span>`;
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
    if (reporting) reportPage(panel, categories);
    else await feedPage(panel, categories, current);
  } catch (error) {
    if (!current()) return;
    panel.innerHTML = html`<div class="vx"><div class="vx-panel vx-empty"><span>📡</span><h3>Couldn’t open Citizen reporter</h3><p>${esc(
      error.message,
    )}</p></div></div>`;
  }
}

window.addEventListener("hashchange", () => {
  if (!["#/videos", "#/report-video"].includes(location.hash)) leave();
});
