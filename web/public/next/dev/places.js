// Dev-only sample data for Explore: place search, the three-branch directory, works and news.
// Names, emails and phone numbers are samples (example.gov.in), not real contacts.
const day = 86400e3;
const now = Date.now();

const PLACES = [
  { unit: "S20", district: "", name: "Jharkhand", label: "State", path: ["India", "Jharkhand"], lat: 23.6, lon: 85.3, words: "jharkhand" },
  { unit: "D335", district: "D335", name: "Hazaribagh", label: "District, Jharkhand", path: ["India", "Jharkhand", "Hazaribagh"], lat: 23.99, lon: 85.36, words: "hazaribagh hazaribag hazaribaag" },
  { unit: "U802", district: "D335", name: "Hazaribag Municipal Corporation", label: "Town, Hazaribagh, Jharkhand", path: ["India", "Jharkhand", "Hazaribagh", "Hazaribag Municipal Corporation"], lat: 23.995, lon: 85.361, words: "hazaribagh hazaribag hazaribaag town city municipal corporation" },
  { unit: "B9301", district: "D335", name: "Sadar block (sample)", label: "Block, Hazaribagh, Jharkhand", path: ["India", "Jharkhand", "Hazaribagh", "Sadar block (sample)"], lat: 24.02, lon: 85.33, words: "sadar block" },
  { unit: "G930101", district: "D335", name: "Bahadko Kalan", label: "Gram Panchayat, Sadar block (sample), Hazaribagh, Jharkhand", path: ["India", "Jharkhand", "Hazaribagh", "Sadar block (sample)", "Bahadko Kalan"], lat: 24.05, lon: 85.3, words: "bahadko kalan bahadkokalan" },
  { unit: "S29", district: "", name: "Karnataka", label: "State", path: ["India", "Karnataka"], lat: 14.6, lon: 76.1, words: "karnataka" },
  { unit: "D549", district: "D549", name: "Bengaluru Urban", label: "District, Karnataka", path: ["India", "Karnataka", "Bengaluru Urban"], lat: 12.97, lon: 77.59, words: "bengaluru bangalore urban" },
  { unit: "G254543", district: "D549", name: "Kannamangala", label: "Gram Panchayat, Bengaluru Urban, Karnataka", path: ["India", "Karnataka", "Bengaluru Urban", "Kannamangala"], lat: 13.01, lon: 77.74, words: "kannamangala" },
];
const STOP = new Set(["in", "near", "the", "of", "at", "district", "state", "india"]);
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

export function places(q) {
  const tokens = norm(q).split(" ").filter((t) => t && !STOP.has(t));
  if (!tokens.length) return [];
  const scored = PLACES.map((p) => {
    const words = norm(p.words + " " + p.name).split(" ");
    const used = tokens.filter((t) => words.some((w) => w === t || (t.length > 3 && (w.startsWith(t) || t.startsWith(w)))));
    // Deeper places that also match their parents rank first.
    const parents = tokens.filter((t) => norm(p.label).split(" ").some((w) => w === t || (t.length > 3 && (w.startsWith(t) || t.startsWith(w)))));
    return { p, used, score: used.length * 2 + parents.length + p.path.length * 0.1 };
  }).filter((x) => x.used.length);
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 6).map(({ p, score }) => {
    const known = new Set(norm(p.words + " " + p.name + " " + p.label).split(" "));
    const rest = norm(q)
      .split(" ")
      .filter((t) => t && !STOP.has(t) && ![...known].some((w) => w === t || (t.length > 3 && (w.startsWith(t) || t.startsWith(w)))));
    const road = rest.length ? rest.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") : null;
    const { words, ...item } = p;
    return { ...item, road, score: Math.round(score * 10) / 10 };
  });
}

const entry = (role, label, extra = {}) => ({
  role,
  label,
  level: 0,
  org: "",
  person: "",
  email: "",
  phone: "",
  portal: "",
  sources: [],
  verifiedAt: now - 12 * day,
  method: "official",
  confidence: 0.9,
  stale: false,
  ...extra,
});

const judiciary = [
  entry("dlsa", "District Legal Services Authority", { org: "DLSA Hazaribagh", phone: "06546-000100", portal: "https://nalsa.gov.in/", sources: ["https://hazaribag.dcourts.gov.in/"], method: "official" }),
  entry("district_court", "District & Sessions Court", { org: "Civil Court, Hazaribagh", portal: "https://hazaribag.dcourts.gov.in/", sources: ["https://hazaribag.dcourts.gov.in/"] }),
  entry("high_court", "High Court", { org: "High Court of Jharkhand", portal: "https://jharkhandhighcourt.nic.in/", sources: ["https://jharkhandhighcourt.nic.in/"] }),
];
const upper = [
  entry("collector", "Deputy Commissioner (District Collector)", { org: "District Administration, Hazaribagh", person: "Sample Officer (DC)", email: "dc-hzb@example.gov.in", phone: "06546-000200", portal: "https://hazaribag.nic.in/", sources: ["https://hazaribag.nic.in/"] }),
  entry("state_dept", "State department", { org: "Rural Development Department, Jharkhand", portal: "https://jharkhand.gov.in/", sources: ["https://jharkhand.gov.in/"], method: "open-data" }),
  entry("cpgrams", "Union grievance portal (CPGRAMS)", { org: "Department of Administrative Reforms & Public Grievances", portal: "https://pgportal.gov.in/", sources: ["https://pgportal.gov.in/"], method: "open-data" }),
];
const legislators = [
  entry("mla", "MLA, Hazaribagh assembly seat", { person: "Sample MLA", org: "Jharkhand Legislative Assembly", phone: "94000-00000", sources: ["https://jharkhandvidhansabha.nic.in/"], method: "open-data" }),
  entry("mp", "MP, Hazaribagh (Lok Sabha)", { person: "Sample MP", org: "Lok Sabha", email: "sample.mp@example.sansad.nic.in", sources: ["https://sansad.in/ls"], method: "official" }),
];

const DIRECTORY = {
  U802: {
    rural: false,
    legislative: legislators,
    executive: [
      entry("assistant_engineer", "Assistant engineer (roads)", { org: "Hazaribag Municipal Corporation", email: "ae-roads-hmc@example.gov.in", sources: [], method: "crowd-verified", confidence: 0.5 }),
      entry("commissioner", "Municipal Commissioner", { org: "Hazaribag Municipal Corporation", person: "Sample Commissioner", email: "commissioner-hmc@example.gov.in", phone: "06546-000300", portal: "https://hazaribag.nic.in/", sources: ["https://hazaribag.nic.in/"] }),
      ...upper,
    ],
    judiciary,
    missing: [
      { role: "ward_councillor", fallback: { role: "mla", label: "MLA, Hazaribagh assembly seat", org: "Jharkhand Legislative Assembly", person: "Sample MLA", email: "", phone: "94000-00000" } },
      { role: "ward_office", fallback: { role: "commissioner", label: "Municipal Commissioner", org: "Hazaribag Municipal Corporation", person: "Sample Commissioner", email: "commissioner-hmc@example.gov.in", phone: "06546-000300" } },
    ],
    candidates: {
      legislative: [
        entry("ward_councillor", "Ward councillor", { person: "Sample Councillor", phone: "94000-11111", sources: ["https://example-news.in/hazaribagh-ward-results"], method: "crowd", confidence: 0.3, hints: 2 }),
      ],
      executive: [
        entry("ward_office", "Ward office", { email: "ward12-hmc@example.gov.in", sources: [], method: "crowd", confidence: 0.3, hints: 1 }),
      ],
    },
  },
  G930101: {
    rural: true,
    legislative: legislators,
    executive: [
      entry("bdo", "Block Development Officer (BDO)", { org: "Sadar block office (sample), Hazaribagh", email: "bdo-sadar-hzb@example.gov.in", phone: "06546-000400", sources: ["https://example-directory.in/hazaribagh-offices"], method: "directory", confidence: 0.6 }),
      entry("ceo_zp", "Zila Parishad CEO", { org: "Zila Parishad, Hazaribagh", email: "ceo-zp-hzb@example.gov.in", sources: ["https://hazaribag.nic.in/"] }),
      ...upper,
    ],
    judiciary,
    missing: [
      "sarpanch",
      { role: "gp_secretary", fallback: { role: "bdo", label: "Block Development Officer (BDO)", org: "Sadar block office (sample), Hazaribagh", person: "", email: "bdo-sadar-hzb@example.gov.in", phone: "06546-000400" } },
    ],
  },
};

const WORKS = {
  U802: [
    { title: "Khan Road strengthening and drain, 1.2 km", status: "Sanctioned", amount: 18500000, date: "2026-08-14", source: "https://hazaribag.nic.in/tender/" },
    { title: "Street lights on municipal roads, phase 2", status: "Ongoing", amount: 6200000, date: "2026-05-02", source: "https://jharkhandtenders.gov.in/" },
  ],
  G930101: [
    { title: "PMGSY link road to Bahadko Kalan", status: "Ongoing", amount: 34000000, date: "2025-11-20", source: "https://omms.nic.in/" },
    { title: "MGNREGA pond renovation", status: "Completed", amount: 950000, date: "2026-03-31", source: "https://nrega.nic.in/" },
  ],
};

// Department officers for Hazaribagh district (samples), one chain per topic.
const dept = (cat, label, entries, missing = []) => ({ cat, label, entries, missing });
const DEPARTMENTS = [
  dept("police", "Police", [
    entry("sp", "Superintendent of Police", { org: "Hazaribagh Police", person: "Sample SP", email: "sp-hzb@example.gov.in", phone: "06546-000500", portal: "https://hazaribagpolice.example.gov.in/", sources: ["https://hazaribag.nic.in/police/"] }),
  ], ["sho"]),
  dept("health", "Health", [
    entry("civil_surgeon", "Civil Surgeon", { org: "Sadar Hospital, Hazaribagh", person: "Sample Civil Surgeon", email: "cs-hzb@example.gov.in", phone: "06546-000600", sources: ["https://hazaribag.nic.in/health/"] }),
  ]),
  dept("education", "Education", [
    entry("deo", "District Education Officer", { org: "Education Department, Hazaribagh", email: "deo-hzb@example.gov.in", sources: ["https://hazaribag.nic.in/education/"], method: "directory", confidence: 0.6 }),
  ], ["beo"]),
  dept("electricity", "Electricity", [
    entry("ee_electricity", "Executive Engineer (Electric Supply Division)", { org: "Jharkhand Bijli Vitran Nigam, Hazaribagh", phone: "06546-000700", sources: ["https://jbvnl.example.gov.in/"] }),
  ]),
  dept("water", "Water & drainage", [], [{ role: "ee_phed", label: "Executive Engineer (PHED, water)" }]),
  dept("roads", "Roads & transport", [
    entry("ee_pwd", "Executive Engineer (Road Construction)", { org: "Road Construction Department, Hazaribagh", person: "Sample EE", email: "ee-rcd-hzb@example.gov.in", phone: "06546-000800", sources: ["https://rcd.example.gov.in/"] }),
  ]),
];
const DEPT_FALLBACKS = {
  ee_phed: { role: "collector", label: "Deputy Commissioner (District Collector)", org: "District Administration, Hazaribagh", person: "Sample Officer (DC)", email: "dc-hzb@example.gov.in", phone: "06546-000200" },
  sho: { role: "sp", label: "Superintendent of Police", org: "Hazaribagh Police", person: "Sample SP", email: "sp-hzb@example.gov.in", phone: "06546-000500" },
};

export function directory(unit) {
  const d = DIRECTORY[unit] || DIRECTORY[unit?.startsWith("G") || unit?.startsWith("V") || unit?.startsWith("B") ? "G930101" : "U802"];
  const p = PLACES.find((x) => x.unit === unit);
  return {
    unit,
    place: p?.name || unit,
    rural: d.rural,
    branches: { legislative: d.legislative, executive: d.executive, judiciary: d.judiciary },
    missing: d.missing,
    candidates: d.candidates || {},
    departments: DEPARTMENTS,
    fallbacks: DEPT_FALLBACKS,
  };
}

export function explore(unit, road, posts) {
  const p = PLACES.find((x) => x.unit === unit) || { unit, name: unit, label: "", path: ["India"] };
  const { words, ...place } = p;
  return {
    place: { ...place, road: road || null },
    directory: directory(unit),
    works: WORKS[unit] || [],
    stats: { open: posts.filter((x) => x.status !== "closed").length, closed: posts.filter((x) => x.status === "closed").length },
    posts: posts.slice(0, 6),
    news: [
      { title: "Municipal corporation approves road repair plan for the monsoon", url: "https://example.com/news/roads", source: "Sample Times", at: now - 2 * day },
      { title: "District administration holds grievance camp this week", url: "https://example.com/news/camp", source: "Sample Express", at: now - 4 * day },
    ],
  };
}
