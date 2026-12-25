import { post, put } from "/next/api.js?v=15";
import { user } from "/next/auth.js?v=6";
import { html, esc } from "/next/ui.js?v=1";

// Reading languages (Azure Translator codes) with their own names.
export const LANGS = [
  ["en", "English"], ["hi", "हिन्दी"], ["bn", "বাংলা"], ["te", "తెలుగు"], ["mr", "मराठी"], ["ta", "தமிழ்"], ["gu", "ગુજરાતી"],
  ["kn", "ಕನ್ನಡ"], ["ml", "മലയാളം"], ["pa", "ਪੰਜਾਬੀ"], ["or", "ଓଡ଼ିଆ"], ["ur", "اردو"], ["as", "অসমীয়া"],
];
const SCRIPTS = {
  hi: /[\u0900-\u097f]/g, mr: /[\u0900-\u097f]/g, bn: /[\u0980-\u09ff]/g, as: /[\u0980-\u09ff]/g, te: /[\u0c00-\u0c7f]/g,
  ta: /[\u0b80-\u0bff]/g, gu: /[\u0a80-\u0aff]/g, kn: /[\u0c80-\u0cff]/g, ml: /[\u0d00-\u0d7f]/g, pa: /[\u0a00-\u0a7f]/g,
  or: /[\u0b00-\u0b7f]/g, ur: /[\u0600-\u06ff]/g,
};

export function readerLang() {
  const saved = localStorage.getItem("nx-lang");
  if (saved && LANGS.some(([c]) => c === saved)) return saved;
  const browser = (navigator.language || "en").slice(0, 2);
  return LANGS.some(([c]) => c === browser) ? browser : "en";
}

/** True when the text is mostly written in the reader's own script already. */
export function inReaderScript(text, code = readerLang()) {
  const own = SCRIPTS[code];
  if (!own) return !/[^\u0000-\u024f\s\p{P}\p{S}\d]/u.test(text);
  const mine = (String(text).match(own) || []).length;
  const latin = (String(text).match(/[A-Za-z]/g) || []).length;
  return mine > latin;
}

/** Posts and comments are translated automatically when the reader does not read English. */
export function autoTranslate(text) {
  return readerLang() !== "en" && !!String(text || "").trim() && !inReaderScript(text);
}

export function langPicker(cls = "") {
  const now = readerLang();
  return html`<label class="nx-lang ${esc(cls)}" translate="no"
    ><span aria-hidden="true">🌐</span
    ><select data-lang-picker aria-label="Reading language">
      ${LANGS.map(([c, n]) => html`<option value="${c}" ${c === now ? "selected" : ""}>${esc(n)}</option>`).join("")}
    </select></label
  >`;
}

/* ---------- Interface text ---------- */

const ATTRS = ["placeholder", "aria-label", "title"];
const SKIP = "script,style,noscript,code,pre,textarea,svg,[translate=no],[contenteditable]";
const BATCH = 60;
const MAX = 300;
let lang = "en";
let cache = {};
let saveTimer;
let flushTimer;
let observer;
const waiting = new Map(); // text -> Set of targets waiting for it
const failed = new Set();
const done = new WeakMap(); // text node or element -> { [attr or "#text"]: { orig, value } }
const touched = new Set();

function load(code) {
  try {
    cache = JSON.parse(localStorage.getItem("nx-i18n2-" + code) || "{}") || {};
  } catch {
    cache = {};
  }
}

function save() {
  clearTimeout(saveTimer);
  const code = lang;
  saveTimer = setTimeout(() => {
    let entries = Object.entries(cache);
    if (entries.length > 4000) entries = entries.slice(-3000);
    try {
      localStorage.setItem("nx-i18n2-" + code, JSON.stringify(Object.fromEntries(entries)));
    } catch {
      localStorage.removeItem("nx-i18n2-" + code);
    }
  }, 400);
}

/** Interface strings worth sending: real words, not numbers, emoji, links or #tags. */
function worth(text) {
  if (text.length < 2 || text.length > MAX) return false;
  if (!/\p{L}{2,}/u.test(text)) return false;
  if (/^(https?:|www\.|#|@)|\S+@\S+\.\S+/.test(text)) return false;
  if (/^[\d\s.,:+\-–·%₹]*\d+\s*(y|mo|d|h|m|s|km|k|L|Cr)$/.test(text)) return false;
  return !inReaderScript(text, lang);
}

function current(target) {
  return target.attr ? target.node.getAttribute(target.attr) : target.node.data;
}

function record(target) {
  let entry = done.get(target.node);
  if (!entry) done.set(target.node, (entry = {}));
  return entry;
}

function consider(node, attr = null) {
  const raw = attr ? node.getAttribute(attr) : node.data;
  if (raw == null) return;
  const entry = done.get(node)?.[attr || "#text"];
  if (entry && entry.value === raw) return;
  const text = raw.trim();
  if (!worth(text)) return;
  const target = { node, attr, raw };
  if (cache[text] != null) return apply(target, text, cache[text]);
  if (failed.has(text)) return;
  if (!waiting.has(text)) waiting.set(text, new Set());
  waiting.get(text).add(target);
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, 250);
}

function apply(target, text, translated) {
  if (!translated || !target.node.isConnected || current(target) !== target.raw) return;
  const lead = target.raw.match(/^\s*/)[0];
  const trail = target.raw.match(/\s*$/)[0];
  const value = lead + translated + trail;
  record(target)[target.attr || "#text"] = { orig: target.raw, value };
  touched.add(target);
  if (target.attr) target.node.setAttribute(target.attr, value);
  else target.node.data = value;
}

// Brand names stay as they are; they are swapped for tokens the translator leaves alone.
const BRANDS = [["Dear Gormint", "DGXBRANDA"], ["Dear Government", "DGXBRANDB"]];
const protect = (text) => BRANDS.reduce((t, [name, token]) => t.split(name).join(token), text);
const unprotect = (text) => BRANDS.reduce((t, [name, token]) => t.split(token).join(name), text);
// Short labels machine translation gets wrong (e.g. "Following" as "the following").
const GLOSSARY = {
  hi: { Following: "फ़ॉलो किए गए", Explore: "एक्सप्लोर", Follow: "फ़ॉलो करें", Trending: "ट्रेंडिंग", "For you": "आपके लिए", "My feed": "मेरी फ़ीड" },
};
function glossary(text, code) {
  const words = GLOSSARY[code];
  if (!words) return null;
  const [, lead, core] = text.match(/^([^\p{L}]*)([\s\S]*)$/u) || [, "", text];
  return words[core] != null ? lead + words[core] : null;
}

async function flush() {
  if (lang === "en" || !waiting.size) return;
  const code = lang;
  for (const [text, targets] of [...waiting]) {
    const fixed = glossary(text, code);
    if (fixed == null) continue;
    waiting.delete(text);
    cache[text] = fixed;
    for (const target of targets) apply(target, text, fixed);
  }
  const texts = [...waiting.keys()].slice(0, BATCH);
  const targets = texts.map((t) => waiting.get(t));
  texts.forEach((t) => waiting.delete(t));
  if (waiting.size) flushTimer = setTimeout(flush, 50);
  if (!texts.length) return save();
  try {
    const out = await post("/v2/translate", { texts: texts.map(protect), to: code }, { quiet: true });
    if (code !== lang) return;
    texts.forEach((text, i) => {
      const value = typeof out.texts?.[i] === "string" ? unprotect(out.texts[i]) : out.texts?.[i];
      if (typeof value !== "string" || !value.trim()) return failed.add(text);
      cache[text] = value;
      for (const target of targets[i]) apply(target, text, value);
    });
    save();
  } catch {
    texts.forEach((t) => failed.add(t));
  }
}

function skipped(element) {
  return !element || !!element.closest(SKIP);
}

/** Queues every interface string inside a node; user content sits in translate="no" containers. */
export function scan(root = document.body) {
  if (lang === "en" || !root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    if (!skipped(root.parentElement)) consider(root);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE || skipped(root)) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.nodeType === Node.ELEMENT_NODE && node.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  const visit = (node) => {
    if (node.nodeType === Node.TEXT_NODE) consider(node);
    else for (const attr of ATTRS) if (node.hasAttribute(attr)) consider(node, attr);
  };
  visit(root);
  while (walker.nextNode()) visit(walker.currentNode);
}

function restore() {
  for (const target of touched) {
    const entry = done.get(target.node)?.[target.attr || "#text"];
    if (!entry || !target.node.isConnected || current(target) !== entry.value) continue;
    if (target.attr) target.node.setAttribute(target.attr, entry.orig);
    else target.node.data = entry.orig;
  }
  touched.clear();
  waiting.clear();
}

function watch() {
  observer?.disconnect();
  if (lang === "en") return;
  observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === "childList") m.addedNodes.forEach((node) => scan(node));
      else if (m.type === "characterData") scan(m.target);
      else if (m.type === "attributes" && !skipped(m.target)) consider(m.target, m.attributeName);
    }
    for (const target of touched) if (!target.node.isConnected) touched.delete(target);
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS,
  });
}

export function startI18n() {
  lang = readerLang();
  document.documentElement.lang = lang;
  load(lang);
  watch();
  scan(document.body);
  document.addEventListener("change", (event) => {
    if (event.target.matches?.("select[data-lang-picker]")) setLang(event.target.value);
  });
}

export function setLang(code) {
  if (!LANGS.some(([c]) => c === code) || code === lang) return;
  localStorage.setItem("nx-lang", code);
  if (user()) put("/v2/me", { lang: code }, { auth: true }).catch(() => {});
  restore();
  lang = code;
  document.documentElement.lang = code;
  failed.clear();
  load(code);
  for (const select of document.querySelectorAll("select[data-lang-picker]")) select.value = code;
  watch();
  scan(document.body);
  window.dispatchEvent(new CustomEvent("nx-lang", { detail: code }));
}

/* ---------- Posts and comments ---------- */

const items = new Map();
/** The post (title and text) in the reader's language; cached for this visit. */
export function translatePost(id) {
  const key = id + "|" + readerLang();
  if (!items.has(key))
    items.set(
      key,
      post("/v2/translate", { id, to: readerLang() }, { quiet: true }).catch((error) => {
        items.delete(key);
        throw error;
      }),
    );
  return items.get(key);
}

export function translateComment(id, comment) {
  const key = id + "/" + comment + "|" + readerLang();
  if (!items.has(key))
    items.set(
      key,
      post("/v2/translate", { id, comment, to: readerLang() }, { quiet: true }).catch((error) => {
        items.delete(key);
        throw error;
      }),
    );
  return items.get(key);
}
