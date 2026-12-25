const source = {
  id: "lgd",
  name: "Local Government Directory",
  url: "https://lgdirectory.gov.in/",
  licence: "Government open data",
  asOf: "2024-12-31",
};
const t = "2026-12-20T10:00:00Z";
const levels = [
  ["nation", "IN", "India", "India", []],
  ["state", "S", "State", "States", []],
  ["district", "D", "District", "Districts", []],
  ["subdistrict", "T", "Sub-district", "Sub-districts", ["tehsil", "taluk", "taluka", "mandal", "circle"]],
  ["block", "B", "Block", "Blocks", ["panchayat samiti", "mandal parishad"]],
  ["panchayat", "G", "Panchayat", "Panchayats", ["gaon panchayat", "village council"]],
  ["village", "V", "Village", "Villages", []],
  ["urban", "U", "Urban local body", "Urban local bodies", ["municipality", "city council"]],
  ["ward", "W", "Ward", "Wards", ["division", "prabhag"]],
  ["pc", "P", "Parliament seat", "Parliament seats", []],
  ["ac", "A", "Assembly seat", "Assembly seats", []],
].map(([key, prefix, name, plural, synonyms]) => ({
  key,
  prefix,
  name,
  plural,
  synonyms,
  stateNames: key === "subdistrict" ? { S29: "Taluk" } : {},
}));
const states = [
  ["S29", "Karnataka", 14.6, 76.1, { bbox: [74, 11.5, 78.6, 18.5] }],
  ["S32", "Tamil Nadu", 10.8, 78.6, { bbox: [76.2, 8, 80.4, 13.6] }],
  ["S27", "Maharashtra", 19.5, 75.5, { bbox: [72.6, 15.6, 80.9, 22] }],
  ["S7", "Delhi", 28.6, 77.2, { ut: true, bbox: [76.8, 28.4, 77.4, 28.9] }],
  ["S10", "Goa", 15.3, 74, { bbox: [73.6, 14.9, 74.4, 15.8] }],
  ["S18", "Kerala", 10.3, 76.5, { bbox: [74.8, 8.2, 77.4, 12.8] }],
  ["S36", "West Bengal", 23, 87.8, { bbox: [85.8, 21.5, 89.9, 27.3] }],
  ["S9", "Gujarat", 22.5, 71.7, { bbox: [68, 20, 74.5, 24.7] }],
];
const districts = [
  ["D549", "Bengaluru Urban", "S29", 12.97, 77.59, [77.2, 12.65, 77.95, 13.3]],
  ["D550", "Bengaluru Rural", "S29", 13.28, 77.6, [77.1, 12.9, 78.1, 13.8]],
  ["D551", "Mysuru", "S29", 12.3, 76.6, [75.8, 11.6, 77.3, 13]],
  ["D552", "Dakshina Kannada", "S29", 12.9, 75, [74.6, 12.4, 75.6, 13.5]],
  ["D560", "Chennai", "S32", 13.08, 80.27, [80.1, 12.8, 80.4, 13.3]],
  ["D561", "Pune", "S27", 18.52, 73.86, [73.4, 18.2, 74.4, 19.2]],
  ["D562", "New Delhi", "S7", 28.61, 77.2, [77, 28.4, 77.4, 28.8]],
  ["D563", "North Goa", "S10", 15.5, 73.9, [73.6, 15.2, 74.3, 15.8]],
];
const index = {
  asOf: "2024-12-31",
  levels,
  states,
  districts,
  pcs: [
    ["P2914", "Bangalore Central", "S29"],
    ["P2915", "Bangalore South", "S29"],
  ],
  sources: [source],
};
const d = {
  D549: {
    id: "D549",
    name: "Bengaluru Urban",
    state: "S29",
    units: [
      ["T5626", "Bengaluru East", "D549", 13.03, 77.7],
      ["T5627", "Bengaluru North", "D549", 13.15, 77.6],
      ["T5628", "Bengaluru South", "D549", 12.87, 77.55],
      ["B5940", "Bengaluru East block", "T5626", 13.02, 77.73],
      ["G254543", "Kannamangala", "B5940", 13.01, 77.74, { b: "B5940", syn: ["Kannamangala village council"] }],
      ["V123", "Kannamangala village", "G254543", 13.015, 77.745],
      ["U252071", "Bengaluru", "D549", 12.97, 77.59],
      ["W252071-29", "Ward 29", "U252071", 12.98, 77.6, { syn: ["Ward 29, Bengaluru"] }],
    ],
    acs: [["A30032", "Mahadevapura", "P2914"]],
  },
  D550: {
    id: "D550",
    name: "Bengaluru Rural",
    state: "S29",
    units: [
      ["T5700", "Devanahalli", "D550", 13.25, 77.7],
      ["G254550", "Devanahalli panchayat", "T5700", 13.25, 77.7],
    ],
    acs: [],
  },
  D551: { id: "D551", name: "Mysuru", state: "S29", units: [["T5800", "Mysuru", "D551", 12.3, 76.6]], acs: [] },
  D552: { id: "D552", name: "Dakshina Kannada", state: "S29", units: [], acs: [] },
};
const search = [
  ...states.map((x) => [x[0], x[1], "State / India"]),
  ...districts.map((x) => [x[0], x[1], "District / " + states.find((s) => s[0] === x[2])?.[1]]),
  ...Object.values(d).flatMap((x) =>
    x.units.filter((u) => ["T", "B", "U"].includes(u[0][0])).map((u) => [u[0], u[1], x.name + " / Karnataka"]),
  ),
  ...index.pcs.map((x) => [x[0], x[1], "Parliament / Karnataka"]),
];
const cats = [
  ["roads", "Roads & transport", "road", "Roads and transport", "road"],
  ["water", "Water & drainage", "water", "Water and sanitation", "water"],
  ["waste", "Waste & cleanliness", "waste", "Waste and cleanliness", "waste"],
  ["power", "Power & lighting", "power", "Power and lighting", "power"],
  ["health", "Health & safety", "health", "Public health", "health"],
  ["other", "Other", "other", "Other", "issue"],
].map(([id, name, icon, dept, sub]) => ({
  id,
  name,
  icon,
  ministry: "Local government",
  ministryUrl: "https://lgdirectory.gov.in/",
  levels: ["nation", "state", "district", "subdistrict", "block", "panchayat", "village", "urban", "ward"],
  dept,
  subs: [
    { id: sub, name: name.split(" & ")[0], keywords: [] },
    { id: "other", name: "Other", keywords: [] },
  ],
}));
const issues = [
  {
    id: "NX1001",
    title: "Drain blocked outside the primary school",
    text:
      "The drain outside the primary school has been blocked for several days. " +
      "Water collects across the entrance after rain and children have to step into the road.",
    cat: "water",
    sub: "water",
    unit: "G254543",
    path: ["IN", "S29", "D549", "T5626", "B5940", "G254543"],
    unitName: "Kannamangala",
    place: "Kannamangala, Bengaluru Urban, Karnataka",
    tags: ["u:G254543", "c:water", "d:water"],
    author: { handle: "sample-person", name: "Sample Person" },
    at: t,
    status: "open",
    closeVotes: 0,
    reopenVotes: 0,
    up: 24,
    down: 1,
    score: 23,
    comments: 3,
    followers: 5,
    post: true,
    agent: { state: "drafted", at: Date.parse("2026-12-21T09:00:00Z"), priority: 41 },
    media: [{ id: "M1", kind: "photo", url: "/v2/media/M1" }],
    geo: { address: "Near the primary school, Kannamangala", point: [13.01, 77.74] },
    severity: 2,
    responsible: {
      person: { role: "Panchayat secretary" },
      org: { name: "Kannamangala Gram Panchayat" },
      basis: "Local body responsibility",
      url: "https://lgdirectory.gov.in/",
    },
    my: { vote: 0, close: null, following: false },
  },
  {
    id: "NX1002",
    title: "Street lights not working near the market",
    text: "Three street lights near the market entrance have not worked for a week.",
    cat: "electricity",
    sub: "outage",
    unit: "G254543",
    path: ["IN", "S29", "D549", "T5626", "B5940", "G254543"],
    unitName: "Kannamangala",
    place: "Kannamangala, Bengaluru Urban, Karnataka",
    tags: ["u:G254543", "c:electricity", "d:electricity"],
    author: { handle: "sample-person", name: "Sample Person" },
    at: "2026-12-19T10:00:00Z",
    status: "open",
    closeVotes: 0,
    reopenVotes: 0,
    up: 12,
    down: 0,
    score: 12,
    comments: 3,
    followers: 2,
    post: true,
    agent: { state: "asking", at: Date.parse("2026-12-20T12:00:00Z"), priority: 18 },
    media: [],
    severity: 1,
    responsible: {
      org: { name: "Kannamangala Gram Panchayat" },
      basis: "Local body responsibility",
      url: "https://lgdirectory.gov.in/",
    },
  },
];
issues.push({
  id: "NX1004",
  title: "Deep potholes on Khan Road near the bus stand",
  text: "Khan Road near the bus stand has deep potholes. Two-wheelers fall here every evening.",
  cat: "roads",
  sub: "potholes",
  unit: "U802",
  district: "D335",
  path: ["IN", "S20", "D335", "U802"],
  unitName: "Hazaribag Municipal Corporation",
  place: "Khan Road, Hazaribagh, Jharkhand",
  tags: ["u:U802", "c:roads"],
  author: { handle: "", name: "Anonymous citizen" },
  guest: true,
  at: "2026-12-22T08:00:00Z",
  status: "open",
  closeVotes: 0,
  reopenVotes: 0,
  up: 31,
  down: 0,
  score: 31,
  comments: 1,
  followers: 4,
  post: true,
  agent: { state: "drafted", at: Date.parse("2026-12-22T09:00:00Z"), priority: 52 },
  media: [],
  severity: 3,
});
const comments = [
  {
    id: "C1",
    text: "I live nearby and have seen water collecting here after rain.",
    author: { handle: "sample-person", name: "Sample Person" },
    at: t,
    local: 1,
    localLabel: "Lives here",
    up: 3,
    my: 0,
  },
  {
    id: "C2",
    parent: "C1",
    text: "Thank you for sharing. It is also affecting the footpath.",
    author: { handle: "sample-person-2", name: "Sample Person" },
    at: t,
    local: 2,
    localLabel: "Lives nearby",
    up: 1,
    my: 0,
  },
];
// The resolution assistant: a question on NX1002, an email draft on NX1001 and a draft without To on NX1004.
const assistant = { handle: "", name: "Dear Gormint Assistant" };
comments.push(
  {
    id: "A3",
    issue: "NX1004",
    agent: true,
    ask: "",
    text: "This road is looked after by the ward office of Hazaribag Municipal Corporation. No working email or phone is published for it, so this draft goes to the Municipal Commissioner, the nearest office we can reach, and asks them to act or forward it. Please call the numbers below too.",
    author: assistant,
    at: "2026-12-22T09:00:00Z",
    up: 0,
    my: 0,
    draft: {
      to: ["commissioner-hmc@example.gov.in"],
      cc: ["sample.mp@example.sansad.nic.in"],
      subject: "Deep potholes on Khan Road near the bus stand, Hazaribagh",
      intended: { role: "ward_office", label: "Ward office", org: "Hazaribag Municipal Corporation", person: "", reason: "No working email or phone is published for this office." },
      body: "Dear Sir or Madam,\n\nThis concerns the ward office of Hazaribag Municipal Corporation. We could not reach them; no working email or phone is published. As the nearest responsible office, we request you to act or forward this to them.\n\nKhan Road near the bus stand in Hazaribagh has deep potholes. Two-wheelers fall here every evening.\n\nPublic report: https://deargormint.com/next#/i/NX1004\n\nPlease repair the road.\n\nThank you.",
      levels: [
        { role: "commissioner", label: "Municipal Commissioner", email: "commissioner-hmc@example.gov.in", cc: false },
        { role: "mp", label: "MP, Hazaribagh", email: "sample.mp@example.sansad.nic.in", cc: true },
      ],
      calls: [{ role: "mla", label: "MLA, Hazaribagh", org: "Jharkhand Legislative Assembly", person: "Sample MLA", phone: "94000-00000" }],
      authority: { org: "Hazaribag Municipal Corporation", role: "Ward office", sources: ["https://hazaribag.nic.in/"], verifiedAt: Date.parse("2026-12-20T00:00:00Z") },
    },
  },
  {
    id: "A1",
    issue: "NX1002",
    agent: true,
    ask: "location",
    text: "Thank you for reporting this. Which street or landmark is the market near? With the exact place I can find the office responsible and draft an email to them.",
    author: assistant,
    at: "2026-12-20T12:00:00Z",
    up: 0,
    my: 0,
  },
  {
    id: "A2",
    issue: "NX1001",
    agent: true,
    ask: "",
    text: "This drain is the responsibility of Kannamangala Gram Panchayat. Here is a short email you can send from your own address. Please reply here once you have sent it.",
    author: assistant,
    at: "2026-12-21T09:00:00Z",
    up: 2,
    my: 0,
    draft: {
      to: ["pdo.kannamangala@example.gov.in"],
      cc: ["ceo.zp.bengaluru@example.gov.in", "dc.bengaluru-urban@example.gov.in", "sample.mla@example.gov.in"],
      levels: [
        { role: "gp_secretary", label: "Panchayat secretary (PDO)", email: "pdo.kannamangala@example.gov.in", cc: false },
        { role: "ceo_zp", label: "Zila Panchayat CEO", email: "ceo.zp.bengaluru@example.gov.in", cc: true },
        { role: "collector", label: "Deputy Commissioner", email: "dc.bengaluru-urban@example.gov.in", cc: true },
        { role: "mla", label: "MLA", email: "sample.mla@example.gov.in", cc: true },
      ],
      calls: [
        { role: "gp_secretary", label: "Panchayat secretary (PDO)", org: "Kannamangala Gram Panchayat", person: "", phone: "080-0000-0000" },
        { role: "bdo", label: "Executive Officer, Taluk Panchayat", org: "Taluk Panchayat (sample)", person: "Sample Officer", phone: "080-0000-0101" },
        { role: "collector", label: "Deputy Commissioner", org: "Bengaluru Urban district", person: "", phone: "080-0000-0202" },
      ],
      subject: "Blocked drain outside the primary school, Kannamangala",
      body:
        "Dear Panchayat Development Officer,\n\nThe drain outside the primary school in Kannamangala has been blocked for several days. " +
        "After rain, water collects across the school entrance and children have to step into the road.\n\n" +
        "Photos and the public report: https://deargormint.com/next#/i/NX1001\n\nPlease arrange for the drain to be cleared.\n\nThank you.",
      authority: {
        org: "Kannamangala Gram Panchayat",
        person: "",
        role: "Panchayat Development Officer",
        email: "pdo.kannamangala@example.gov.in",
        phone: "080-0000-0000",
        portal: "https://panchatantra.kar.gov.in/",
        sources: ["https://lgdirectory.gov.in/", "https://panchatantra.kar.gov.in/"],
        verifiedAt: Date.parse("2026-12-15T00:00:00Z"),
      },
    },
  },
);
const works = {
  D549: {
    asOf: "2024-12-31",
    source: { name: "eGramSwaraj", url: "https://egramswaraj.gov.in/" },
    total: { n: 124, cost: 82700000, done: 86 },
    byUnit: {
      G254543: {
        n: 18,
        cost: 12600000,
        done: 14,
        top: [
          ["Community hall renovation", 3200000, "Completed", "2024-11-12"],
          ["Village road improvement", 4500000, "In progress", "2024-10-08"],
        ],
      },
    },
  },
};
const office = (role, branch) => ({
  role,
  branch,
  body: "Public office",
  contact: { url: "https://lgdirectory.gov.in/" },
  source: { name: "Local Government Directory", url: "https://lgdirectory.gov.in/" },
  asOf: "2024-12-31",
});
const offices = {
  offices: [
    office("Panchayat secretary", "administrative"),
    office("Gram Panchayat president", "executive"),
    office("Gram Panchayat members", "legislative"),
  ],
};
const gov = {
  IN: {
    offices: [
      {
        role: "President of India",
        branch: "executive",
        person: { name: "Sample Person", party: "Sample party", since: "2022" },
        record: [{ label: "Public questions", value: 42, avg: 31, unit: "questions", note: "Sample comparison" }],
        source: { name: "Official public records", url: "https://www.india.gov.in/" },
        asOf: "2024-12-31",
      },
      office("Prime Minister", "executive"),
      office("Parliament", "legislative"),
      office("Supreme Court", "judiciary"),
    ],
  },
  S29: {
    offices: [
      office("Governor", "executive"),
      office("Chief Minister", "executive"),
      office("State legislature", "legislative"),
      office("High Court", "judiciary"),
    ],
  },
  D549: { offices: [office("District Collector / Deputy Commissioner", "administrative")] },
  G254543: offices,
};
export const data = {
  "index.json": index,
  "search.json": search,
  "taxonomy.json": { version: "1", categories: cats, departments: cats.map((x) => ({ id: x.id, name: x.dept })) },
  "responsible.json": [
    {
      cat: "water",
      org: "Kannamangala Gram Panchayat",
      person: "Panchayat secretary",
      basis: "Local body responsibility",
      url: "https://lgdirectory.gov.in/",
    },
    {
      cat: "roads",
      org: "Local public works department",
      basis: "Public works responsibility",
      url: "https://lgdirectory.gov.in/",
    },
  ],
  "charter.json": {
    water: [
      {
        service: "Report a blocked drain",
        who: "Local body water department",
        timeline: "No open data yet",
        escalate: ["Local body grievance officer"],
        basis: "Local body public service",
        url: "https://lgdirectory.gov.in/",
        scope: "IN",
      },
    ],
  },
  "procure.json": {
    IN: [
      {
        name: "Central Public Procurement Portal",
        url: "https://eprocure.gov.in/",
        covers: "Central government tenders",
      },
    ],
    S29: [
      {
        name: "Karnataka Public Procurement Portal",
        url: "https://eproc.karnataka.gov.in/",
        covers: "Karnataka tenders",
      },
    ],
  },
  "works/index.json": {
    states: { S29: { n: 124, cost: 82700000, done: 86 } },
    districts: { D549: { n: 124, cost: 82700000, done: 86 } },
  },
  "gov/IN.json": { IN: gov.IN },
  "gov/S29.json": { S29: gov.S29, D549: gov.D549, G254543: gov.G254543 },
  "gov/pc.json": {},
  "gov/ac.json": {},
  "gov/templates.json": {},
  "tiles.json": {
    states: {
      file: "states/LGD_States.pmtiles",
      sourceLayer: "LGD_States",
      minzoom: 0,
      maxzoom: 10,
      idProp: "State_LGD",
      nameProp: "STNAME",
    },
    districts: {
      file: "districts/LGD_Districts.pmtiles",
      sourceLayer: "LGD_Districts",
      minzoom: 0,
      maxzoom: 10,
      idProp: "dist_lgd",
      nameProp: "dtname",
    },
    subdistricts: {
      file: "subdistricts/LGD_Subdistricts.pmtiles",
      sourceLayer: "LGD_Subdistricts",
      minzoom: 5,
      maxzoom: 10,
      idProp: "subdt_lgd",
      nameProp: "sdtname",
    },
    panchayats: {
      file: "panchayats/LGD_Panchayats.pmtiles",
      sourceLayer: "LGD_Panchayats",
      minzoom: 5,
      maxzoom: 10,
      idProp: "gp_code",
      nameProp: "gpname",
    },
  },
};
for (const [k, v] of Object.entries(d)) data["d/" + k + ".json"] = v;
for (const [k, v] of Object.entries(works)) data["works/" + k + ".json"] = v;
export { issues, comments, t };
