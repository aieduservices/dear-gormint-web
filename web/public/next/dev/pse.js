// Dev-only stand-ins for the Programmable Search Element and the Wikipedia / Wikidata / Nominatim lookups.
const RESULTS = [
  { url: "https://hazaribag.nic.in/directory/", titleNoFormatting: "Who's Who | District Hazaribagh | India", contentNoFormatting: "Block Development Officer, Sadar … Email: bdo-sadar-hzb[at]example[dot]gov[dot]in" },
  { url: "https://hazaribag.nic.in/contact-us/", titleNoFormatting: "Contact Us | District Hazaribagh", contentNoFormatting: "Office of the Deputy Commissioner, Hazaribagh. Phone 06546-000200" },
  { url: "https://jharkhand.gov.in/rural-development", titleNoFormatting: "Rural Development Department | Government of Jharkhand", contentNoFormatting: "Block offices and contact numbers." },
];

export function install() {
  const elements = new Map();
  const element = {
    render({ div, gname }) {
      elements.set(gname, document.getElementById(div));
    },
    getElement(gname) {
      return {
        execute(query) {
          const box = elements.get(gname);
          if (box)
            box.innerHTML = RESULTS.map(
              (r) => `<div class="gsc-result"><a class="gs-title" href="${r.url}" target="_blank" rel="noopener">${r.titleNoFormatting}</a><div class="gs-snippet">${r.contentNoFormatting}</div><small>${new URL(r.url).hostname}</small></div>`,
            ).join("");
          window.__gcse?.searchCallbacks?.web?.ready?.(gname, query, [], RESULTS);
        },
      };
    },
  };
  window.google = { search: { cse: { element } } };
  setTimeout(() => window.__gcse?.initializationCallback?.(), 50);
}

export const calls = [];
export async function external(url) {
  calls.push(url);
  if (url.includes("wikipedia.org"))
    return { query: { search: [{ title: "Hazaribagh", snippet: "<span>Hazaribagh</span> is a city in Jharkhand" }, { title: "Hazaribagh district", snippet: "district of Jharkhand" }] } };
  if (url.includes("wbsearchentities")) return { search: [{ id: "Q1023961" }] };
  if (url.includes("wbgetentities"))
    return { entities: { Q1023961: { labels: { en: { value: "Hazaribagh district" } }, claims: { P856: [{ mainsnak: { datavalue: { value: "https://hazaribag.nic.in/" } } }] } } } };
  if (url.includes("nominatim")) return [{ osm_type: "relation", osm_id: 1234567, display_name: "Hazaribagh, Jharkhand, India", extratags: {} }];
  return {};
}
