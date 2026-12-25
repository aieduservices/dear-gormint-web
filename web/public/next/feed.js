import { html } from "/next/ui.js?v=1";
import { get, put } from "/next/api.js?v=12";
import { esc, empty, skeleton, toast, follow, syncFollows } from "/next/ui.js?v=1";
import { icon } from "/next/icons.js?v=1";
import { user } from "/next/auth.js?v=3";
import { issueCard } from "/next/issues.js?v=12";
import { json } from "/next/data.js?v=1";

let cursor = null;
let loading = false;
let observer;

export async function feed() {
  const root = document.querySelector("#dossier-content");
  document.querySelector("#breadcrumbs").replaceChildren();
  const taxonomy = await json("taxonomy.json").catch(() => ({ categories: [] }));
  const popular = ["roads", "water", "electricity"]
    .map((id) => taxonomy.categories?.find((item) => item.id === id))
    .filter(Boolean);
  root.innerHTML = html`<div class="dossier-heading">
      <div>
        <span class="eyebrow">YOUR PUBLIC RECORD</span>
        <h2>My feed</h2>
        <p>Follow places, topics and departments that matter to you.</p>
      </div>
      ${icon("feed", 30)}
    </div>
    <div id="feed-content">
      <div class="feed-suggestions">
        <h3>Make it yours.</h3>
        <button class="text-button" data-action="manage-tags">Manage tags</button>
        <p>Start with a place or a popular topic.</p>
        <div id="feed-tags">
          ${follow("u:IN", "India")}${popular.map((item) => follow("c:" + item.id, item.name)).join("")}
        </div>
      </div>
      <div id="feed-items">${skeleton()}</div>
      <button id="feed-more" class="text-button">Load more</button>
    </div>`;
  cursor = null;
  loading = false;
  if (user()) {
    try {
      const profile = await get("/v2/me", { auth: true });
      syncFollows(profile.subs || [], profile.subLabels || {});
      if (profile.home)
        document.querySelector("#feed-tags").insertAdjacentHTML("afterbegin", follow("u:" + profile.home, "My home"));
      await load();
    } catch {}
  } else
    document.querySelector("#feed-items").innerHTML = empty(
      "Sign in to see your feed",
      "Your followed places and topics will appear here.",
    );
  document.querySelector("#feed-more").onclick = load;
  observer?.disconnect();
  observer = new IntersectionObserver(
    (entries) => {
      if (entries[0].isIntersecting) load();
    },
    { root: document.querySelector(".dossier"), threshold: 0.1 },
  );
  observer.observe(document.querySelector("#feed-more"));
}

async function load() {
  if (!user() || loading || cursor === false) return;
  loading = true;
  const root = document.querySelector("#feed-items");
  const seen = new Set();
  try {
    let data = await get("/v2/feed" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""), { auth: true });
    while (!data.items?.length && data.next && !seen.has(data.next)) {
      seen.add(data.next);
      data = await get("/v2/feed?cursor=" + encodeURIComponent(data.next), { auth: true });
    }
    if (!cursor) root.innerHTML = "";
    root.insertAdjacentHTML("beforeend", (data.items || []).map(issueCard).join(""));
    if (!root.innerHTML) root.innerHTML = empty("Nothing here yet", "Follow a place or topic to see new issues.");
    cursor = data.next || false;
    document.querySelector("#feed-more").hidden = !cursor;
  } catch {
    root.innerHTML = empty("Sign in to see your feed", "Your followed places and topics will appear here.");
    cursor = false;
  } finally {
    loading = false;
  }
}

export async function toggle(tag) {
  try {
    const profile = await get("/v2/me", { auth: true });
    const has = profile.subs?.includes(tag);
    const button = [...document.querySelectorAll("[data-tag]")].find((item) => item.dataset.tag === tag);
    const label = button?.dataset.label || button?.textContent.trim() || tag.replace(/^.:/, "");
    await put("/v2/me/subs", has ? { add: [], remove: [tag] } : { add: [tag], remove: [], labels: { [tag]: label } }, {
      auth: true,
    });
    syncFollows(has ? profile.subs.filter((x) => x !== tag) : [...(profile.subs || []), tag], {
      ...(profile.subLabels || {}),
      [tag]: label,
    });
    toast(has ? "Unfollowed." : "Following.");
  } catch (error) {
    toast(error.message);
  }
}

export async function manage() {
  const root = document.querySelector("#feed-tags");
  if (!root || !user()) return;
  try {
    const profile = await get("/v2/me", { auth: true });
    root.innerHTML =
      (profile.subs || [])
        .map((tag) =>
          follow(tag, profile.subLabels?.[tag] || (tag.startsWith("u:") ? "Followed place" : tag.replace(/^.:/, ""))),
        )
        .join("") || empty("No followed tags yet", "Use a follow button on a place, topic or department.");
    syncFollows(profile.subs || [], profile.subLabels || {});
  } catch {}
}
