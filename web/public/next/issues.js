import { html } from "/next/ui.js?v=1";
import { get, post, del, scope, mediaUrl, deleteKeys, removeItem } from "/next/api.js?v=15";
import { esc, empty, skeleton, ago, toast, sheet, closeSheet, source, follow, syncFollows } from "/next/ui.js?v=1";
import { icon } from "/next/icons.js?v=1";
import { json, unit as findUnit, districtOf, unitType } from "/next/data.js?v=4";
import { user } from "/next/auth.js?v=6";
import { asMeSwitch, guestTag } from "/next/anon.js?v=5";
import { showGeo } from "/next/map.js?v=6";
import { followButton, viewed, remember } from "/next/alerts.js?v=6";
import { readerLang, autoTranslate, inReaderScript, translatePost, translateComment } from "/next/i18n.js?v=6";

let active;
let myHandle;
let commentsData = [];
let currentUnit;
let currentPath;
let currentRoot;
let category = "";
let allTopics = false;
let withFilters = false;
let subtopic = "";
let sort = "new";
let status = "all";
let cursor = null;
let nextCursor = null;

let topics = {};
let departments = {};
async function taxonomy() {
  const data = await json("taxonomy.json").catch(() => ({ categories: [] }));
  topics = Object.fromEntries((data.categories || []).map((item) => [item.id, item]));
  for (const item of data.categories || [])
    if (item.dept)
      departments[
        item.dept
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
      ] = item.dept;
  return data;
}
taxonomy();

export function categoryName(id) {
  return topics[id]?.name || id || "Other";
}

export function issueCard(item) {
  const category = item.customCategory || categoryName(item.cat);
  return html`<article class="issue-card" data-issue-card="${esc(item.id)}">
    <div class="vote">
      <button
        data-action="vote"
        data-id="${esc(item.id)}"
        data-v="1"
        aria-label="Upvote issue"
        aria-pressed="${item.my?.vote === 1}"
      >
        ${icon("up", 18)}
      </button>
      <strong>${esc(item.score ?? item.up ?? 0)}</strong>
      <button
        data-action="vote"
        data-id="${esc(item.id)}"
        data-v="-1"
        aria-label="Downvote issue"
        aria-pressed="${item.my?.vote === -1}"
      >
        ${icon("down", 18)}
      </button>
    </div>
    <div>
      <div class="issue-meta">
        <button
          class="tag-follow"
          data-action="follow"
          data-tag="c:${esc(item.cat || "other")}"
          data-label="${esc(category)}"
          aria-label="Follow
  ${esc(category)}"
        >
          ${esc(category)} ${icon("plus", 11)}
        </button>
        <i> </i>
        <span>${esc(item.status || "open")}</span>
      </div>
      <button class="issue-title" data-action="issue" data-id="${esc(item.id)}">${esc(item.title)}</button>
      <p>${esc(item.place || item.unitName || "India")}</p>
      <div class="issue-bottom">
        <span>${icon("user", 13)} ${esc(item.author?.name || "Citizen")}</span>
        <button data-action="issue" data-id="${esc(item.id)}">${icon("issue", 14)} ${esc(item.comments || 0)}</button>
        <button data-action="share" data-id="${esc(item.id)}" aria-label="Share issue">${icon("share", 14)}</button>
        <small>${esc(ago(item.at))}</small>
      </div>
    </div>
  </article>`;
}

export async function categoryGrid(root, place, limit = 0) {
  if (!root) return;
  const data = await taxonomy();
  const stats = await get(scope("/v2/stats?unit=" + encodeURIComponent(place.id), place.id, place)).catch(() => ({}));
  const level = unitType(place.id);
  const categories = (data.categories || []).filter((item) => item.levels?.includes(level));
  const sorted = categories.sort((a, b) => (stats.byCat?.[b.id]?.open || 0) - (stats.byCat?.[a.id]?.open || 0));
  // Six topics first; the rest on request. A chosen topic stands alone so that its issues are right below.
  const chosen = !limit && category ? sorted.filter((item) => item.id === category) : null;
  const shown = chosen || (limit || !allTopics ? sorted.slice(0, 6) : sorted);
  root.innerHTML = html`<div class="category-grid">
    ${shown
      .map(
        (item) =>
          html` <button
            data-action="category"
            data-cat="${esc(item.id)}"
            class="${category === item.id ? "active" : ""}"
          >
            ${icon(item.icon || "issue", 20)}<span>${esc(item.name)}</span>
            <b>${stats.byCat?.[item.id]?.open || 0}</b>
          </button>`,
      )
      .join("")}
    </div>
    ${limit
      ? ""
      : html`<button class="text-button" data-action="topics">
          ${chosen ? "Change topic" : allTopics ? "Fewer topics" : "All " + sorted.length + " topics"}
        </button>`}`;
}

export async function toggleTopics() {
  if (category) {
    allTopics = true;
    return selectCategory("");
  }
  allTopics = !allTopics;
  await categoryGrid(currentRoot.querySelector("#issue-categories"), { id: currentUnit, path: currentPath });
}

async function renderFilters(root) {
  const data = await taxonomy();
  const selected = (data.categories || []).find((item) => item.id === category);
  const filters = root.querySelector("#issue-filters");
  if (!filters) return;
  filters.innerHTML = html`<div class="issue-sort">
      <select id="issue-sort" aria-label="Sort issues">
        <option value="new" ${sort === "new" ? "selected" : ""}>Newest</option>
        <option value="top" ${sort === "top" ? "selected" : ""}>Most supported</option>
        <option value="discussed" ${sort === "discussed" ? "selected" : ""}>Most discussed</option>
      </select>
      <select id="issue-status" aria-label="Issue status">
        <option value="all" ${status === "all" ? "selected" : ""}>All</option>
        <option value="open" ${status === "open" ? "selected" : ""}>Open</option>
        <option value="closed" ${status === "closed" ? "selected" : ""}>Closed</option>
      </select>
    </div>
    ${selected
      ? html`<div class="subtopics">
            ${(selected.subs || [])
              .filter((item) => !item.levels || item.levels.includes(unitType(currentUnit)))
              .map(
                (item) =>
                  html`<button
                    data-action="subtopic"
                    data-sub="${esc(item.id)}"
                    class="${subtopic === item.id ? "active" : ""}"
                  >
                    ${esc(item.name)}
                  </button>`,
              )
              .join("")}
          </div>
          <div class="ministry">
            <a
              href="${esc(selected.ministryUrl?.startsWith("https:") ? selected.ministryUrl : "#")}"
              target="_blank"
              rel="noopener"
              >${esc(selected.ministry || "Ministry")}</a
            >${follow("c:" + selected.id, selected.name)}<button
              data-action="compose-category"
              data-cat="${esc(selected.id)}"
            >
              Report in this category
            </button>
          </div>`
      : ""}`;
  filters.querySelector("#issue-sort").onchange = (event) => {
    sort = event.target.value;
    loadIssues(true);
  };
  filters.querySelector("#issue-status").onchange = (event) => {
    status = event.target.value;
    loadIssues(true);
  };
}

export async function issueCards(root, { unit = "IN", path = [], limit = 20, filters = false } = {}) {
  if (!root) return;
  if (!filters || !currentRoot?.isConnected || !withFilters || unit !== currentUnit) {
    category = subtopic = "";
    status = "all";
    sort = filters ? "new" : "top";
  }
  withFilters = filters;
  currentUnit = unit;
  currentPath = path;
  currentRoot = root;
  if (filters) {
    root.innerHTML = html`<div id="issue-categories"></div>
      <div id="issue-filters"></div>
      <div id="issue-list"></div>
      <button id="issue-more" class="text-button" hidden>Load more</button>`;
    await categoryGrid(root.querySelector("#issue-categories"), { id: unit, path });
    await renderFilters(root);
    root.querySelector("#issue-more").onclick = () => loadIssues(false);
  } else root.innerHTML = skeleton();
  await loadIssues(true, limit);
}

async function loadIssues(reset, limit = 20) {
  const root = currentRoot?.querySelector("#issue-list") || currentRoot;
  if (!root) return;
  if (reset) {
    cursor = null;
    root.innerHTML = skeleton();
  }
  const params = new URLSearchParams({ unit: currentUnit, sort, limit: String(limit) });
  if (status !== "all") params.set("status", status);
  if (category) params.set("cat", category);
  if (category && subtopic) params.set("tag", "s:" + category + "/" + subtopic);
  if (cursor) params.set("cursor", cursor);
  try {
    let data = await get(scope("/v2/issues?" + params, currentUnit, { path: currentPath }));
    const seen = new Set();
    while (!data.items?.length && data.next && !seen.has(data.next)) {
      seen.add(data.next);
      params.set("cursor", data.next);
      data = await get(scope("/v2/issues?" + params, currentUnit, { path: currentPath }));
    }
    if (reset) root.innerHTML = "";
    root.insertAdjacentHTML("beforeend", (data.items || []).map(issueCard).join(""));
    if (!root.innerHTML)
      root.innerHTML = empty("No issues here yet", "Be the first to tell the public what needs fixing.");
    nextCursor = data.next || null;
    cursor = nextCursor;
    const more = currentRoot.querySelector("#issue-more");
    if (more) more.hidden = !nextCursor;
  } catch {
    root.innerHTML = empty("Issues are not available yet", "Try again when the service is available.");
  }
}

export async function selectCategory(value) {
  category = value;
  subtopic = "";
  if (currentRoot) {
    await categoryGrid(currentRoot.querySelector("#issue-categories"), { id: currentUnit, path: currentPath });
    await renderFilters(currentRoot);
    await loadIssues(true);
  }
}

export async function selectSubtopic(value) {
  subtopic = value;
  await renderFilters(currentRoot);
  await loadIssues(true);
}

async function placeNames(item) {
  const path = item.path || [];
  const district = districtOf(item.unit, path);
  const names = await Promise.all(path.map((id) => findUnit(id, { path, district }).catch(() => null)));
  return Object.fromEntries(names.filter(Boolean).map((place) => [place.id, place.name]));
}

function tagLabel(tag, item, places) {
  const value = tag.slice(2);
  if (tag.startsWith("u:")) return places[value] || (value === item.unit ? item.unitName : "");
  if (tag.startsWith("c:")) return categoryName(value);
  if (tag.startsWith("s:")) {
    const [cat, sub] = value.split("/");
    return topics[cat]?.subs?.find((entry) => entry.id === sub)?.name || "";
  }
  if (tag.startsWith("d:")) return departments[value] || value.replaceAll("-", " ");
  if (tag.startsWith("t:")) return value[0].toUpperCase() + value.slice(1);
  return value.replaceAll("-", " ");
}

function tagButtons(item, places) {
  const seen = new Set();
  return (item.tags || [])
    .map((tag) => {
      const label = tagLabel(tag, item, places);
      if (!label || seen.has(label)) return "";
      seen.add(label);
      return follow(tag, label);
    })
    .join("");
}

function media(item) {
  const youtube = /^[A-Za-z0-9_-]{11}$/.test(item.youtube || "")
    ? html`<div class="yt-frame">
        <iframe
          src="https://www.youtube-nocookie.com/embed/${item.youtube}?rel=0&playsinline=1"
          title="${esc(item.title || "YouTube video")}"
          allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerpolicy="strict-origin-when-cross-origin"
          allowfullscreen
          loading="lazy"
        ></iframe>
      </div>`
    : "";
  return youtube + (item.media || [])
    .map((value) => {
      const url = mediaUrl(value.url);
      if (!url) return "";
      const alt = esc(item.title || "Issue media");
      return value.kind === "photo"
        ? html`<a href="${esc(url)}" target="_blank" rel="noopener">
            <img class="issue-media" loading="lazy" src="${esc(url)}" alt="${alt}" />
          </a>`
        : html`<video class="issue-media" controls playsinline preload="metadata" src="${esc(url)}" aria-label="${alt}"></video>`;
    })
    .join("");
}

export async function openIssue(id) {
  try {
    const item = await get("/v2/issues/" + encodeURIComponent(id));
    active = item;
    const places = await placeNames(item);
    if (user()) {
      try {
        const profile = await get("/v2/me", { auth: true });
        myHandle = profile?.handle;
        syncFollows(profile?.subs || [], profile?.subLabels || {});
      } catch {}
    }
    sheet(
      html`<div class="sheet-head">
          <span class="eyebrow">COMMUNITY REPORT / ${esc(item.status || "open").toUpperCase()}</span>
          <h2 id="sheet-title" translate="no">${esc(item.title)}</h2>
          <p>${esc(item.place || item.unitName || "India")}</p>
        </div>
        <div class="issue-actions">
          <button
            data-action="vote"
            data-id="${esc(item.id)}"
            data-v="1"
            aria-label="Upvote"
            aria-pressed="${item.my?.vote === 1}"
          >
            ${icon("up", 17)} ${esc(item.up || 0)}
          </button>
          <button
            data-action="vote"
            data-id="${esc(item.id)}"
            data-v="-1"
            aria-label="Downvote"
            aria-pressed="${item.my?.vote === -1}"
          >
            ${icon("down", 17)} ${esc(item.down || 0)}
          </button>
          <button data-action="share" data-id="${esc(item.id)}">${icon("share", 17)} Share</button>${followButton(item)}${follow(
            "u:" + item.unit,
            "Follow place",
          )}
        </div>
        <div class="sheet-body">
          <p class="issue-text" translate="no">${esc(item.text)}</p>
          ${wantsTranslate(item) ? html`<button type="button" class="text-button tr-toggle" data-tr-post>🌐 Translate</button>` : ""}
          ${agentLine(item)}
          ${item.geo?.address ? html`<p class="address">${icon("pin", 18)} ${esc(item.geo.address)}</p>` : ""}${media(
            item,
          )}
          <div class="responsible">
            <span>${icon("people", 22)}</span>
            <div>
              <strong>${esc(item.responsible?.org?.name || "No open data yet")}</strong
              ><small
                >${esc(
                  [item.responsible?.person?.name, item.responsible?.person?.role].filter(Boolean).join(", ") ||
                    "Responsible organisation",
                )}</small
              >${source({
                name: item.responsible?.basis,
                url: item.responsible?.url,
              })}
            </div>
          </div>
          <div class="issue-tags">${tagButtons(item, places)}</div>
          <h3>Discussion</h3>
          <p class="muted">People who live closest to this place appear first.</p>
          <div id="comments">${skeleton()}</div>
          <form id="comment-form">
            <div id="reply-label"></div>
            <label for="comment-text">Add to the discussion</label
            ><textarea id="comment-text" required placeholder="Share something useful. Be kind."></textarea>
            ${asMeSwitch("comment-as-me", false, "Comment as me", "Off: you stay anonymous. On: your profile name is shown.")}<button class="primary" type="submit">Post comment ${icon("send", 17)}</button>
          </form>
          <div class="issue-moderation">
            <button data-action="close-issue" data-id="${esc(item.id)}">
              ${item.status === "closed" ? "Vote to reopen" : "Vote to close"}</button
            ><button data-action="report" data-id="${esc(item.id)}">${icon("flag", 17)} Report</button> ${mine(item)
              ? html`<button class="danger" data-action="delete-issue" data-id="${esc(item.id)}">
                  ${icon("trash", 17)} Delete
                </button>`
              : ""}
          </div>
          <p class="muted">
            ${item.closeVotes || 0} close votes · ${item.reopenVotes || 0} reopen votes. Three different people must
            agree and outnumber opposing votes. The author can close immediately.
          </p>
          <div id="issue-inline"></div>
        </div>`,
    );
    if (user())
      get("/v2/me", { auth: true })
        .then((profile) => syncFollows(profile.subs || [], profile.subLabels || {}))
        .catch(() => {});
    showGeo(item.geo);
    departmentOfficer(item);
    remember(item);
    postTranslation(item);
    await comments(item);
    viewed(item);
    document.querySelector("#comment-form").onsubmit = async (event) => {
      event.preventDefault();
      const input = document.querySelector("#comment-text");
      const asMe = document.querySelector("#comment-as-me");
      try {
        const created = await post(
          "/v2/issues/" + id + "/comments",
          { text: input.value, parent: input.dataset.parent || undefined, asMe: !!asMe?.checked },
        );
        deleteKeys.set(created.id, created.deleteKey);
        input.value = "";
        if (asMe) asMe.checked = false;
        delete input.dataset.parent;
        document.querySelector("#reply-label").innerHTML = "";
        document.querySelector("#comment-form").classList.remove("answering");
        await comments(item);
      } catch (error) {
        toast(error.message);
      }
    };
  } catch (error) {
    toast(error.message);
  }
}

async function comments(item) {
  const root = document.querySelector("#comments");
  if (!root) return;
  try {
    const data = await get("/v2/issues/" + item.id + "/comments");
    commentsData = data.items || [];
    root.innerHTML =
      commentsData
        .map(
          (comment) =>
            comment.agent
              ? agentComment(comment, item)
              : html`<article class="comment ${comment.parent ? "reply" : ""}" data-depth="${esc(comment.depth || 0)}" data-comment="${esc(comment.id)}">
              <div class="avatar small">${icon("user", 18)}</div>
              <div>
                <strong ${comment.author?.handle ? 'translate="no"' : ""}>${esc(comment.author?.name || "Citizen")}</strong> ${guestTag(comment)}${comment.localLabel
                  ? html`<span class="local">${esc(comment.localLabel)}</span>`
                  : ""}
                <p class="comment-text" translate="no">${esc(comment.text)}</p>
                ${comment.depth >= 3 ? "" : html`<button data-action="reply" data-id="${esc(comment.id)}">Reply</button>`}
                <button data-action="comment-vote" data-id="${esc(comment.id)}" data-issue="${esc(item.id)}">
                  ${icon("up", 13)} ${esc(comment.up || 0)}
                </button>
                ${mine(comment)
                  ? html`<button data-action="delete-comment" data-id="${esc(comment.id)}" data-issue="${esc(item.id)}">
                      Delete
                    </button>`
                  : ""}
              </div>
            </article>`,
        )
        .join("") || empty("No discussion yet", "Share something useful.");
    root.onclick = (event) => assistantAction(event, item);
    commentTranslations(item, root);
  } catch {
    root.innerHTML = empty("Discussion is not available yet", "Please try again.");
  }
}

function updateIssue(item) {
  active = item;
  document.querySelectorAll(`[data-issue-card="${CSS.escape(item.id)}"]`).forEach((card) => {
    card.querySelector(".vote strong").textContent = item.score ?? item.up ?? 0;
    const status = card.querySelector(".issue-meta span");
    if (status) status.textContent = item.status || "open";
    card
      .querySelectorAll("[data-action=vote]")
      .forEach((button) => button.setAttribute("aria-pressed", String(Number(button.dataset.v) === item.my?.vote)));
  });
  document.querySelectorAll(`.issue-actions [data-action=vote][data-id="${CSS.escape(item.id)}"]`).forEach((button) => {
    button.setAttribute("aria-pressed", String(Number(button.dataset.v) === item.my?.vote));
    button.innerHTML =
      icon(Number(button.dataset.v) === 1 ? "up" : "down", 17) +
      " " +
      (Number(button.dataset.v) === 1 ? item.up || 0 : item.down || 0);
  });
}

export async function vote(id, value) {
  const button = document.querySelector(`[data-action=vote][data-id="${CSS.escape(id)}"][data-v="${value}"]`);
  const old = button?.getAttribute("aria-pressed") === "true" ? value : 0;
  if (old === value) value = 0;
  try {
    const item = await post("/v2/issues/" + id + "/vote", { v: value });
    updateIssue(item);
    toast("Vote recorded.");
  } catch (error) {
    toast(error.message);
  }
}

function inlineForm(title, label, action, id) {
  const root = document.querySelector("#issue-inline");
  if (!root) return;
  root.innerHTML = html`<form id="inline-form">
    <h3>${esc(title)}</h3>
    <label>${esc(label)}<textarea name="note" ${action === "report" ? "required" : ""}></textarea></label
    ><button class="primary" type="submit">Submit</button
    ><button type="button" data-action="cancel-inline">Cancel</button>
  </form>`;
  root.querySelector("form").onsubmit = async (event) => {
    event.preventDefault();
    const note = new FormData(event.target).get("note");
    try {
      if (action === "close") {
        const direction = active?.status === "closed" ? "reopen" : "close";
        const item = await post(
          "/v2/issues/" + id + "/close",
          { vote: direction === "reopen" ? "open" : "close", note },
          { auth: true },
        );
        updateIssue(item);
        const votes = direction === "close" ? item.closeVotes || 0 : item.reopenVotes || 0;
        const done = item.status === (direction === "close" ? "closed" : "open");
        toast(
          done
            ? direction === "close"
              ? "This issue is now closed."
              : "This issue is open again."
            : `Your vote to ${direction} was recorded (${votes} of 3).`,
        );
        await openIssue(id);
      } else if (action === "report") {
        await post("/v2/issues/" + id + "/report", { reason: note }, { auth: true });
        toast("Report sent.");
        root.innerHTML = "";
      }
    } catch (error) {
      toast(error.message);
    }
  };
}

export function closeIssue(id) {
  inlineForm("Close or reopen", "Why? (optional)", "close", id);
}
export function report(id) {
  inlineForm("Report this issue", "Why are you reporting it?", "report", id);
}
export function cancelInline() {
  const root = document.querySelector("#issue-inline");
  if (root) root.innerHTML = "";
}

export async function remove(id) {
  const root = document.querySelector("#issue-inline");
  if (!root) return;
  root.innerHTML = html`<h3>Delete this issue?</h3>
    <button class="danger" data-action="delete-issue-confirm" data-id="${esc(id)}">Delete</button
    ><button data-action="cancel-inline">Cancel</button>`;
}

export async function removeConfirmed(id) {
  try {
    await removeItem("/v2/issues/" + id, id);
    toast("Deleted.");
    closeSheet();
  } catch (error) {
    toast(error.message);
  }
}

export async function share(id) {
  const url = location.origin + "/next#/i/" + id;
  try {
    await navigator.clipboard.writeText(url);
    toast("Link copied.");
  } catch {
    toast(url);
  }
}

export function reply(id) {
  const comment = commentsData.find((item) => item.id === id);
  const input = document.querySelector("#comment-text");
  if (!input) return;
  input.dataset.parent = id;
  document.querySelector("#reply-label").innerHTML =
    `Replying to ${esc(comment?.author?.name || "Citizen")} <button type="button" data-action="cancel-reply">Cancel</button>`;
  input.focus();
}

export function cancelReply() {
  const input = document.querySelector("#comment-text");
  if (input) delete input.dataset.parent;
  const label = document.querySelector("#reply-label");
  if (label) label.innerHTML = "";
  document.querySelector("#comment-form")?.classList.remove("answering");
}

export async function commentVote(id, issue) {
  try {
    await post("/v2/issues/" + issue + "/comments/" + id + "/vote", { v: 1 });
    await comments(active);
  } catch (error) {
    toast(error.message);
  }
}

export async function deleteComment(id, issue) {
  try {
    await removeItem("/v2/issues/" + issue + "/comments/" + id, id);
    await comments(active);
  } catch (error) {
    toast(error.message);
  }
}

/** True for my named items, and for anonymous ones whose delete key this browser holds. */
function mine(item) {
  return (!!myHandle && item.author?.handle === myHandle) || !!deleteKeys.get(item.id);
}

/* ---------- The post topic's department officer ---------- */

/** Replaces the responsible card with the officer of the post's topic department (e.g. SP for police) when known. */
async function departmentOfficer(item) {
  if (!item.cat || !item.unit) return;
  try {
    const query = new URLSearchParams({ unit: item.unit });
    const district = item.district || districtOf(item.unit, item.path || []);
    if (district) query.set("district", district);
    const directory = await get("/v2/directory?" + query);
    const dept = (directory.departments || []).find((d) => d.cat === item.cat);
    const entries = dept?.entries || [];
    const officer = entries.find((e) => e.email || e.phone) || entries.find((e) => e.person || e.org);
    const card = document.querySelector("#sheet .responsible");
    if (!officer || !card || active?.id !== item.id) return;
    const email = EMAIL.test(officer.email || "") ? officer.email : "";
    const sources = (officer.sources || []).map(safeHttps).filter(Boolean);
    card.classList.add("dept-officer");
    card.querySelector("div").innerHTML = html`<small class="dept-label">${esc(dept.label || "Department")}</small>
      <strong>${esc(officer.label || officer.role || "")}${officer.org ? html`, <span>${esc(officer.org)}</span>` : ""}</strong>
      ${officer.person ? html`<small translate="no">${esc(officer.person)}</small>` : ""}
      ${officer.phone || email ? html`<small translate="no">${[officer.phone, email].filter(Boolean).map(esc).join(" · ")}</small>` : ""}
      <span class="dept-contact">
        ${officer.phone ? html`<a href="tel:${esc(String(officer.phone).replace(/[^\d+]/g, ""))}">📞 Call</a>` : ""}
        ${email ? html`<a href="mailto:${esc(encodeURIComponent(email))}">✉️ Email</a>` : ""}
      </span>
      ${sources.length
        ? html`<small class="source">${sources.map((u) => html`<a href="${esc(u)}" target="_blank" rel="noopener nofollow" translate="no">${esc(new URL(u).hostname)}</a>`).join(" · ")}</small>`
        : ""}`;
  } catch {
    // The open-data card stays.
  }
}

/* ---------- Translation of the post and its comments ---------- */

function wantsTranslate(item) {
  const text = (item.title || "") + " " + (item.text || "");
  return readerLang() !== "en" ? !inReaderScript(text) : !inReaderScript(text, "en");
}

/** Swaps an element between its original and translated text with a "Show original" toggle. */
function toggleText(button, parts) {
  let translated = true;
  button.hidden = false;
  button.textContent = "Show original";
  button.onclick = () => {
    translated = !translated;
    for (const [element, original, value] of parts) element.textContent = translated ? value : original;
    button.textContent = translated ? "Show original" : "🌐 Show translation";
  };
}

async function postTranslation(item, force = false) {
  const button = document.querySelector("#sheet [data-tr-post]");
  if (!button) return;
  const run = async () => {
    button.disabled = true;
    try {
      const out = await translatePost(item.id);
      const title = document.querySelector("#sheet-title");
      const text = document.querySelector("#sheet .issue-text");
      if (!title?.isConnected) return;
      const parts = [];
      if (out.title) parts.push([title, item.title, out.title]);
      if (out.text) parts.push([text, item.text, out.text]);
      for (const [element, , value] of parts) element.textContent = value;
      toggleText(button, parts);
    } catch (error) {
      if (force) toast(error.message);
    } finally {
      button.disabled = false;
    }
  };
  button.onclick = () => run().then(() => {});
  if (force || autoTranslate((item.title || "") + " " + (item.text || ""))) await run();
}

function commentTranslations(item, root) {
  if (readerLang() === "en") return;
  const queue = commentsData.filter((comment) => autoTranslate(comment.text));
  const next = async () => {
    const comment = queue.shift();
    if (!comment || !root.isConnected) return;
    const node = root.querySelector(`[data-comment="${CSS.escape(comment.id)}"]`);
    const text = node?.querySelector(":scope > div > .comment-text");
    if (text) {
      try {
        const out = await translateComment(item.id, comment.id);
        if (out.text && text.isConnected) {
          text.textContent = out.text;
          const button = document.createElement("button");
          button.type = "button";
          button.className = "tr-toggle";
          text.after(button);
          toggleText(button, [[text, comment.text, out.text]]);
        }
      } catch {}
    }
    await next();
  };
  for (let i = 0; i < 3; i++) next();
}

/* ---------- Resolution assistant ---------- */

const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const emails = (list) => (Array.isArray(list) ? list : []).filter((value) => EMAIL.test(value));

/** mailto: with every part encoded, so a subject or body can never add headers of its own. */
export function mailto(draft) {
  const enc = encodeURIComponent;
  const query = [];
  const cc = emails(draft.cc);
  if (cc.length) query.push("cc=" + cc.map(enc).join(","));
  query.push("subject=" + enc(draft.subject || ""));
  query.push("body=" + enc(draft.body || ""));
  return "mailto:" + emails(draft.to).map(enc).join(",") + "?" + query.join("&");
}

const STATES = {
  new: "🤖 The assistant will look at this post soon.",
  asking: "🤖 The assistant is waiting for an answer below.",
  drafted: "✉️ The assistant drafted an email to the responsible office.",
  sent: "📨 The email was sent. The assistant will follow up if there is no response.",
  resolved: "✅ Resolved.",
};
function agentLine(item) {
  const line = STATES[item.agent?.state];
  return line ? html`<p class="agent-line">${line}</p>` : "";
}

function draftCard(draft, item, comment) {
  const authority = draft.authority || {};
  const sources = (authority.sources || []).map((url) => [url, safeHttps(url)]).filter(([, url]) => url);
  const sent = item.agent?.state === "sent" || item.agent?.state === "resolved";
  return html`<section class="draft-card" aria-label="Email draft">
    <header><span aria-hidden="true">✉️</span> <b>Email draft</b> <small>Send it from your own email address</small></header>
    ${intended(draft.intended)}
    <dl>
      <dt>To</dt>
      <dd>${chips(emails(draft.to), draft.levels) || "—"}</dd>
      ${emails(draft.cc).length ? html`<dt>Cc</dt><dd>${chips(emails(draft.cc), draft.levels)}</dd>` : ""}
      <dt>Subject</dt>
      <dd translate="no">${esc(draft.subject || "")}</dd>
    </dl>
    <pre class="draft-body" translate="no">${esc(draft.body || "")}</pre>
    <div class="draft-actions">
      <a class="primary" href="${esc(mailto(draft))}" data-draft-mail>Open email app</a>
      <button type="button" data-draft-copy="${esc(comment.id)}">Copy</button>
      ${sent
        ? html`<span class="draft-sent">📨 Marked as sent</span>`
        : html`<button type="button" data-draft-sent="${esc(comment.id)}">I sent it</button>`}
    </div>
    ${emails(draft.to).length
      ? ""
      : html`<p class="draft-help"><span>Our researchers are finding this office’s email.</span>${(draft.calls || []).length ? html` <span>Until then, call the numbers below.</span>` : ""}</p>`}
    ${calls(draft.calls)}
    ${authority.org || authority.role
      ? html`<p class="draft-authority">
          <b translate="no">${esc(authority.org || "")}</b>
          ${authority.role ? html`<span>${esc(authority.role)}</span>` : ""}
          ${authority.person ? html`<span translate="no">${esc(authority.person)}</span>` : ""}
          ${authority.phone ? html`<a href="tel:${esc(authority.phone.replace(/[^\d+]/g, ""))}" translate="no">${esc(authority.phone)}</a>` : ""}
          ${safeHttps(authority.portal) ? html`<a href="${esc(safeHttps(authority.portal))}" target="_blank" rel="noopener">Grievance portal ↗</a>` : ""}
        </p>`
      : ""}
    ${sources.length
      ? html`<small class="draft-sources"
          >Sources:
          ${sources
            .map(([, url]) => html`<a href="${esc(url)}" target="_blank" rel="noopener nofollow" translate="no">${esc(new URL(url).hostname)}</a>`)
            .join(" · ")}${authority.verifiedAt ? html` · <span>checked</span> ${esc(new Date(authority.verifiedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }))}` : ""}</small
        >`
      : ""}
  </section>`;
}

/** When the right office could not be reached, the draft goes to the nearest one and names the intended office. */
function intended(value) {
  if (!value || (!value.label && !value.role && !value.org)) return "";
  const office = [value.label || value.role, value.org].filter(Boolean).map(esc).join(", ");
  return html`<p class="draft-intended">
    <b>Intended for:</b> <span>${office}</span>${value.person ? html`, <span translate="no">${esc(value.person)}</span>` : ""}
    — <span>we could not reach them, so this goes to the nearest office.</span>
    ${value.reason ? html`<small>${esc(value.reason)}</small>` : ""}
  </p>`;
}

/** Each address as a chip named after its level (BDO, Collector, MLA…), from the draft's `levels`. */
function chips(list, levels = []) {
  return list
    .map((email) => {
      const level = (Array.isArray(levels) ? levels : []).find((l) => String(l.email || "").toLowerCase() === email.toLowerCase());
      return html`<span class="lv-chip">${level?.label ? html`<small>${esc(level.label)}</small>` : ""}<span translate="no">${esc(email)}</span></span>`;
    })
    .join("");
}

function calls(list) {
  const rows = (Array.isArray(list) ? list : []).filter((c) => /\d{6,}/.test(String(c.phone || "").replace(/\D/g, "")));
  if (!rows.length) return "";
  return html`<div class="draft-calls">
    <p><b>📞 Call</b> <span>Also call them — a call plus an email gets faster action.</span></p>
    <ul>
      ${rows
        .map(
          (c) => html`<li>
            <a class="call" href="tel:${esc(String(c.phone).replace(/[^\d+]/g, ""))}">📞 Call</a>
            <span><b>${esc(c.label || c.role || "")}</b>
              <small>${[c.person ? html`<span translate="no">${esc(c.person)}</span>` : "", c.org ? esc(c.org) : ""].filter(Boolean).join(" · ")}</small>
              <small translate="no">${esc(c.phone)}</small></span>
          </li>`,
        )
        .join("")}
    </ul>
  </div>`;
}

function safeHttps(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function agentComment(comment, item) {
  const ask = comment.ask === "location" || comment.ask === "details" ? comment.ask : "";
  return html`<article class="comment agent ${ask ? "asking" : ""}" data-depth="${esc(comment.depth || 0)}" data-comment="${esc(comment.id)}">
    <div class="avatar small agent-avatar" aria-hidden="true">🤖</div>
    <div>
      <strong>Dear Gormint Assistant</strong> <span class="agent-tag">Assistant</span>
      <p class="comment-text" translate="no">${esc(comment.text)}</p>
      ${ask
        ? html`<div class="agent-ask">
            <span>${ask === "location"
              ? "📍 The assistant needs the exact place: a street, landmark or area."
              : "📝 The assistant needs a few more details."}</span>
            <button type="button" class="primary" data-agent-answer="${esc(comment.id)}" data-ask="${ask}">Answer</button>
          </div>`
        : ""}
      ${comment.draft ? draftCard(comment.draft, item, comment) : ""}
      ${comment.depth >= 3 ? "" : html`<button data-action="reply" data-id="${esc(comment.id)}">Reply</button>`}
      <button data-action="comment-vote" data-id="${esc(comment.id)}" data-issue="${esc(item.id)}">
        ${icon("up", 13)} ${esc(comment.up || 0)}
      </button>
    </div>
  </article>`;
}

async function assistantAction(event, item) {
  const answer = event.target.closest("[data-agent-answer]");
  if (answer) {
    reply(answer.dataset.agentAnswer);
    const input = document.querySelector("#comment-text");
    if (input && !input.value.trim()) input.value = answer.dataset.ask === "location" ? "📍 " : "";
    const form = document.querySelector("#comment-form");
    form?.classList.add("answering");
    form?.scrollIntoView({ block: "center", behavior: "smooth" });
    input?.focus();
    return;
  }
  const copy = event.target.closest("[data-draft-copy]");
  const sent = event.target.closest("[data-draft-sent]");
  const comment = commentsData.find((c) => c.id === (copy || sent)?.dataset[copy ? "draftCopy" : "draftSent"]);
  if (!comment?.draft) return;
  const draft = comment.draft;
  if (copy) {
    const text = ["To: " + emails(draft.to).join(", "), emails(draft.cc).length ? "Cc: " + emails(draft.cc).join(", ") : "", "Subject: " + (draft.subject || ""), "", draft.body || ""]
      .filter((line, i) => line || i === 3)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast("Email copied. Paste it into your email app.");
    } catch {
      toast("Copy is not available here. Use Open email app.");
    }
    return;
  }
  sent.disabled = true;
  try {
    if (mine(item)) {
      const key = deleteKeys.get(item.id);
      const out = await post("/v2/issues/" + item.id + "/agent/sent", {}, key ? { headers: { "X-Delete-Key": key } } : { auth: true });
      item.agent = out.agent || { ...(item.agent || {}), state: "sent", at: Date.now() };
      toast("Thank you. The assistant will follow up if there is no response.");
    } else {
      const created = await post("/v2/issues/" + item.id + "/comments", {
        text: "I sent the email to " + (emails(draft.to).join(", ") || "the office") + ".",
        parent: comment.id,
        asMe: false,
      });
      deleteKeys.set(created.id, created.deleteKey);
      toast("Thank you. Your note was added to the discussion.");
    }
    const line = document.querySelector("#sheet .agent-line");
    if (line) line.outerHTML = agentLine(item);
    await comments(item);
  } catch (error) {
    toast(error.message);
    sent.disabled = false;
  }
}
