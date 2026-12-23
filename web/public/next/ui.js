import { icon } from "/next/icons.js?v=1";
export const html = (strings, ...values) => strings.reduce((out, text, i) => out + text + (values[i] ?? ""), "");
export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
export const safeUrl = (u) => {
  try {
    const x = new URL(u);
    return x.protocol === "https:" ? x.href : "";
  } catch {
    return "";
  }
};
export const text = (tag, txt, cls) => {
  const e = document.createElement(tag);
  if (txt != null) e.textContent = txt;
  if (cls) e.className = cls;
  return e;
};
export const fmt = (n) => (n == null ? "—" : Number(n).toLocaleString("en-IN"));
export const money = (n) =>
  n == null
    ? "—"
    : n >= 1e7
      ? "₹" + (n / 1e7).toFixed(1) + " Cr"
      : n >= 1e5
        ? "₹" + (n / 1e5).toFixed(1) + " L"
        : "₹" + fmt(n);
export function date(value) {
  if (value == null) return "Date not available";
  const parsed = typeof value === "number" ? new Date(value) : new Date(value);
  return Number.isNaN(parsed.getTime())
    ? "Date not available"
    : parsed.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
export const ago = (x) => {
  if (!x) return "Date not available";
  const d = Math.max(0, Math.floor((Date.now() - new Date(typeof x === "number" ? x : x)) / 86400000));
  return d === 0
    ? "Today"
    : d === 1
      ? "Yesterday"
      : d < 30
        ? d + " days ago"
        : new Date(x).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};
export const live = (s) => {
  const e = document.querySelector("#live");
  if (e) e.textContent = s;
};
let timer;
export function toast(s) {
  const e = document.querySelector("#toast");
  e.textContent = s;
  e.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (e.hidden = true), 4200);
  live(s);
}
let previous, closeHandler;
export function sheet(html, close) {
  previous = document.activeElement;
  const e = document.querySelector("#sheet"),
    b = document.querySelector("#sheet-backdrop");
  document.querySelector("#sheet-content").innerHTML = html;
  e.hidden = false;
  b.hidden = false;
  document.body.classList.add("sheet-open");
  closeHandler = close;
  window.scrollTo(0, 0);
  (e.querySelector("[autofocus]") || e.querySelector("button,input,textarea"))?.focus();
  window.scrollTo(0, 0);
}
export function closeSheet() {
  const e = document.querySelector("#sheet"),
    b = document.querySelector("#sheet-backdrop");
  if (e.hidden) return;
  e.querySelectorAll("video").forEach((video) => video.pause());
  e.hidden = true;
  b.hidden = true;
  document.body.classList.remove("sheet-open");
  if (closeHandler) closeHandler();
  closeHandler = null;
  previous?.focus?.();
}
export function trap(e) {
  const s = document.querySelector("#sheet");
  if (s.hidden) return;
  const list = [
    ...s.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select,textarea,[tabindex="0"]'),
  ].filter((x) => x.getClientRects().length);
  if (e.key === "Escape") {
    e.preventDefault();
    closeSheet();
  }
  if (e.key === "Tab" && list.length) {
    if (e.shiftKey && document.activeElement === list[0]) {
      e.preventDefault();
      list.at(-1).focus();
    } else if (!e.shiftKey && document.activeElement === list.at(-1)) {
      e.preventDefault();
      list[0].focus();
    }
  }
}
export function skeleton() {
  return '<div class="skeleton"><i></i><i></i><i></i></div>';
}
export function empty(title = "No open data yet", sub = "What is known is shown here.") {
  return html`<div class="empty">
    <span>${icon("info", 24)}</span>
    <strong>${esc(title)}</strong>
    <p>${esc(sub)}</p>
  </div>`;
}
export function source(s, at) {
  if (!s) return "";
  const n = typeof s === "string" ? s : s.name;
  const u = typeof s === "object" ? safeUrl(s.url) : "";
  return html`<small class="source"
    >${u ? html`<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n || "Source")}</a>` : esc(n || "Source")}${at
      ? " · " + esc(/^\d{4}-\d\d-\d\d$/.test(at) ? date(at) : at)
      : ""}</small
  >`;
}
export function btn(label, action, kind = "", ic = "") {
  return html`<button class="${kind}" data-action="${esc(action)}">${ic ? icon(ic, 17) : ""}${esc(label)}</button>`;
}
export function follow(tag, label = "Follow") {
  return html`<button
    class="follow"
    data-action="follow"
    data-tag="${esc(tag)}"
    data-label="${esc(label)}"
    aria-pressed="false"
  >
    ${icon("plus", 15)} ${esc(label)}
  </button>`;
}
// "Follow place" turns into "Following"; a topic keeps its name.
const followLabel = (yes, label) => (yes && label.startsWith("Follow") ? "Following" : label);
export function syncFollows(subs = [], labels = {}) {
  document.querySelectorAll("[data-action=follow]").forEach((button) => {
    const tag = button.dataset.tag;
    const yes = subs.includes(tag);
    button.setAttribute("aria-pressed", String(yes));
    button.innerHTML =
      icon(yes ? "check" : "plus", 15) + " " + esc(followLabel(yes, button.dataset.label || labels[tag] || "Follow"));
  });
}
