#!/usr/bin/env python3
"""Build web/public/places.json: every Indian district plus the major cities, for the map's search box.

Source: Wikidata (CC0) districts of India, exported as `state|name|lat|lon` lines into data/districts-wikidata.txt,
then cleaned and patched below (official districts Wikidata lacks, non-official/duplicate entries removed, old names added
as search aliases). Run:  python scripts/build_places.py
Output rows: [name, state, lat, lon, kind, aliases]   kind: "d" district, "c" city.
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "districts-wikidata.txt"
OUT = ROOT / "web" / "public" / "places.json"

DROP = {  # (state, name): not districts (proposals, a wrong Wikidata item) or duplicates
    ("Uttar Pradesh", "Midnapore"), ("West Bengal", "Sundarbans"), ("West Bengal", "Ichamati"), ("West Bengal", "Jangipur"),
    ("West Bengal", "Bishnupur"), ("West Bengal", "Basirhat"), ("West Bengal", "Berhampore"), ("West Bengal", "Nadia Dakshin"),
}
RENAME = {  # Wikidata spelling -> current official spelling
    "Tumkur": "Tumakuru", "Shimoga": "Shivamogga", "Kalaburgi": "Kalaburagi", "Chikmagalur": "Chikkamagaluru", "Chikkaballapura": "Chikkaballapur",
    "Vijaypura": "Vijayapura", "Bengaluru South": "Bengaluru South", "YSR  Kadapa": "YSR Kadapa", "Kanpur Nagar": "Kanpur Nagar",
}
ADD = [  # official districts missing from the export: state, name, lat, lon
    ("Tamil Nadu", "Chengalpattu", 12.69, 79.98), ("Tamil Nadu", "Tenkasi", 8.96, 77.31), ("Tamil Nadu", "Tirupathur", 12.50, 78.57),
    ("Karnataka", "Bengaluru Rural", 13.25, 77.40), ("Karnataka", "Ramanagara", 12.72, 77.28), ("Karnataka", "Vijayanagara", 15.27, 76.39),
    ("Haryana", "Charkhi Dadri", 28.59, 76.27), ("Chhattisgarh", "Gaurela-Pendra-Marwahi", 22.76, 81.90),
    ("Rajasthan", "Anupgarh", 29.19, 73.21), ("Rajasthan", "Balotra", 25.83, 72.24), ("Rajasthan", "Beawar", 26.10, 74.32),
    ("Rajasthan", "Didwana-Kuchaman", 27.40, 74.57), ("Rajasthan", "Dudu", 26.65, 75.23), ("Rajasthan", "Gangapur City", 26.48, 76.72),
    ("Rajasthan", "Kekri", 26.01, 75.15), ("Rajasthan", "Neem Ka Thana", 27.74, 75.79), ("Rajasthan", "Salumbar", 24.14, 74.05),
    ("Rajasthan", "Sanchore", 24.75, 71.77), ("Rajasthan", "Shahpura", 25.63, 74.93),
    ("Arunachal Pradesh", "Lower Siang", 27.65, 94.10), ("Assam", "Bajali", 26.50, 91.19),
    ("Puducherry", "Mahe", 11.70, 75.54), ("Puducherry", "Yanam", 16.73, 82.21), ("Andhra Pradesh", "NTR", 16.52, 80.62),
    ("Delhi", "Central Delhi", 28.65, 77.22), ("Delhi", "East Delhi", 28.63, 77.30), ("Delhi", "New Delhi", 28.61, 77.21),
    ("Delhi", "North Delhi", 28.70, 77.20), ("Delhi", "North East Delhi", 28.69, 77.27), ("Delhi", "North West Delhi", 28.72, 77.10),
    ("Delhi", "Shahdara", 28.67, 77.29), ("Delhi", "South Delhi", 28.53, 77.22), ("Delhi", "South East Delhi", 28.56, 77.27),
    ("Delhi", "South West Delhi", 28.58, 77.05), ("Delhi", "West Delhi", 28.66, 77.07),
]
CITIES = [  # name, state, lat, lon (the map's original city list plus other large cities that are not district names)
    ("Bengaluru", "Karnataka", 12.9716, 77.5946), ("Mumbai", "Maharashtra", 19.076, 72.8777), ("Delhi", "Delhi", 28.6139, 77.209),
    ("Chennai", "Tamil Nadu", 13.0827, 80.2707), ("Hyderabad", "Telangana", 17.385, 78.4867), ("Kolkata", "West Bengal", 22.5726, 88.3639),
    ("Pune", "Maharashtra", 18.5204, 73.8567), ("Ahmedabad", "Gujarat", 23.0225, 72.5714), ("Jaipur", "Rajasthan", 26.9124, 75.7873),
    ("Lucknow", "Uttar Pradesh", 26.8467, 80.9462), ("Kanpur", "Uttar Pradesh", 26.4499, 80.3319), ("Nagpur", "Maharashtra", 21.1458, 79.0882),
    ("Indore", "Madhya Pradesh", 22.7196, 75.8577), ("Bhopal", "Madhya Pradesh", 23.2599, 77.4126), ("Surat", "Gujarat", 21.1702, 72.8311),
    ("Patna", "Bihar", 25.5941, 85.1376), ("Gurugram", "Haryana", 28.4595, 77.0266), ("Noida", "Uttar Pradesh", 28.5355, 77.391),
    ("Ghaziabad", "Uttar Pradesh", 28.6692, 77.4538), ("Thane", "Maharashtra", 19.2183, 72.9781), ("Navi Mumbai", "Maharashtra", 19.033, 73.0297),
    ("Visakhapatnam", "Andhra Pradesh", 17.6868, 83.2185), ("Kochi", "Kerala", 9.9312, 76.2673), ("Thiruvananthapuram", "Kerala", 8.5241, 76.9366),
    ("Coimbatore", "Tamil Nadu", 11.0168, 76.9558), ("Mysuru", "Karnataka", 12.2958, 76.6394), ("Mangaluru", "Karnataka", 12.9141, 74.856),
    ("Chandigarh", "Chandigarh", 30.7333, 76.7794), ("Bhubaneswar", "Odisha", 20.2961, 85.8245), ("Guwahati", "Assam", 26.1445, 91.7362),
    ("Vadodara", "Gujarat", 22.3072, 73.1812), ("Ludhiana", "Punjab", 30.901, 75.8573), ("Agra", "Uttar Pradesh", 27.1767, 78.0081),
    ("Varanasi", "Uttar Pradesh", 25.3176, 82.9739), ("Raipur", "Chhattisgarh", 21.2514, 81.6296), ("Ranchi", "Jharkhand", 23.3441, 85.3096),
    ("Dehradun", "Uttarakhand", 30.3165, 78.0322), ("Panaji", "Goa", 15.4909, 73.8278),
    ("Vijayawada", "Andhra Pradesh", 16.5062, 80.6480), ("Hubballi", "Karnataka", 15.3647, 75.1240), ("Secunderabad", "Telangana", 17.4399, 78.4983),
    ("Greater Noida", "Uttar Pradesh", 28.4744, 77.5040), ("Pimpri-Chinchwad", "Maharashtra", 18.6298, 73.7997), ("Kalyan-Dombivli", "Maharashtra", 19.2350, 73.1290),
    ("Vasai-Virar", "Maharashtra", 19.3919, 72.8397), ("Jamshedpur", "Jharkhand", 22.8046, 86.2029), ("Asansol", "West Bengal", 23.6739, 86.9524),
    ("Durgapur", "West Bengal", 23.5204, 87.3119), ("Siliguri", "West Bengal", 26.7271, 88.3953), ("Howrah", "West Bengal", 22.5958, 88.2636),
    ("Kozhikode", "Kerala", 11.2588, 75.7804), ("Thrissur", "Kerala", 10.5276, 76.2144), ("Madurai", "Tamil Nadu", 9.9252, 78.1198),
    ("Tiruchirappalli", "Tamil Nadu", 10.7905, 78.7047), ("Salem", "Tamil Nadu", 11.6643, 78.1460), ("Amritsar", "Punjab", 31.6340, 74.8723),
    ("Jodhpur", "Rajasthan", 26.2389, 73.0243), ("Udaipur", "Rajasthan", 24.5854, 73.7125), ("Gwalior", "Madhya Pradesh", 26.2183, 78.1828),
    ("Jabalpur", "Madhya Pradesh", 23.1815, 79.9864), ("Rajkot", "Gujarat", 22.3039, 70.8022), ("Nashik", "Maharashtra", 19.9975, 73.7898),
    ("Aurangabad", "Maharashtra", 19.8762, 75.3433), ("Prayagraj", "Uttar Pradesh", 25.4358, 81.8463), ("Meerut", "Uttar Pradesh", 28.9845, 77.7064),
    ("Faridabad", "Haryana", 28.4089, 77.3178), ("Jammu", "Jammu and Kashmir", 32.7266, 74.8570), ("Srinagar", "Jammu and Kashmir", 34.0837, 74.7973),
    ("Shimla", "Himachal Pradesh", 31.1048, 77.1734), ("Imphal", "Manipur", 24.8170, 93.9368), ("Shillong", "Meghalaya", 25.5788, 91.8933),
    ("Gangtok", "Sikkim", 27.3389, 88.6065), ("Port Blair", "Andaman and Nicobar Islands", 11.6234, 92.7265), ("Puducherry", "Puducherry", 11.9416, 79.8083),
]
ALIASES = {  # old / alternate spellings people still type
    "Bengaluru": "Bangalore", "Bengaluru Urban": "Bangalore", "Mumbai": "Bombay", "Chennai": "Madras", "Kolkata": "Calcutta",
    "Gurugram": "Gurgaon", "Mysuru": "Mysore", "Mangaluru": "Mangalore", "Kochi": "Cochin Ernakulam", "Thiruvananthapuram": "Trivandrum",
    "Prayagraj": "Allahabad", "Ayodhya": "Faizabad", "Varanasi": "Banaras Benares", "Vadodara": "Baroda", "Pune": "Poona",
    "Panaji": "Panjim", "Visakhapatnam": "Vizag Vishakhapatnam", "Kanpur": "Cawnpore", "Kanpur Nagar": "Kanpur Cawnpore",
    "Tumakuru": "Tumkur", "Shivamogga": "Shimoga", "Kalaburagi": "Gulbarga Kalburgi", "Chikkamagaluru": "Chikmagalur",
    "Vijayapura": "Bijapur Vijaypura", "Ahilyanagar": "Ahmednagar", "Dharashiv": "Osmanabad", "Aurangabad": "Chhatrapati Sambhajinagar Sambhajinagar",
    "Kanniyakumari": "Kanyakumari", "Viluppuram": "Villupuram", "Thoothukudi": "Tuticorin", "Tiruchirappalli": "Trichy Trichinopoly",
    "Puducherry": "Pondicherry", "Bhadohi": "Sant Ravidas Nagar", "Gautam Buddh Nagar": "Noida Greater Noida", "Ranga Reddy": "Rangareddy",
    "Mahabubnagar": "Mahbubnagar", "Kutch": "Kachchh Bhuj", "Sri Potti Sri Ramulu Nellore": "Nellore", "YSR Kadapa": "Cuddapah Kadapa",
    "Kamrup Metropolitan": "Guwahati", "Kozhikode": "Calicut", "Thrissur": "Trichur", "Hubballi": "Hubli Dharwad", "Coimbatore": "Kovai",
    "Shimla": "Simla", "Bhubaneswar": "Bhubaneshwar", "Jammu": "Jammu city", "Uttara Kannada": "Karwar", "Dakshina Kannada": "Mangalore",
    "Gautam Buddh Nagar ": "", "Lakhimpur Kheri": "Kheri", "Medchal-Malkajgiri": "Medchal", "Sivaganga": "Sivagangai",
    "Tiruvallur": "Thiruvallur", "Tiruppur": "Tirupur", "Tirunelveli": "Nellai", "Kanchipuram": "Kancheepuram", "Nilgiris": "Ooty Udhagamandalam",
}
INDIA = (6.0, 68.0, 37.7, 97.6)


def clean_name(n: str) -> str:
    n = re.sub(r"\s+", " ", n).strip()
    n = re.sub(r"\s+[Dd]istrict$", "", n)
    return RENAME.get(n, n)


def main() -> int:
    rows, seen = [], set()
    for line in RAW.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        state, name, lat, lon = line.split("|")
        name = clean_name(name)
        if (state, name) in DROP or (state, name) in seen:
            continue
        seen.add((state, name))
        rows.append((name, state, float(lat), float(lon), "d"))
    for state, name, lat, lon in ADD:
        if (state, name) not in seen:
            seen.add((state, name)); rows.append((name, state, lat, lon, "d"))
    city_keys = {(c[1], c[0].lower()) for c in CITIES}
    rows = [r for r in rows if not (r[4] == "d" and (r[1], r[0].lower()) in city_keys)]  # same name in the same state: keep the city pin
    for name, state, lat, lon in CITIES:
        rows.append((name, state, lat, lon, "c"))
    rows.sort(key=lambda r: (r[1], r[4] != "c", r[0]))
    out = []
    for name, state, lat, lon, kind in rows:
        if not (INDIA[0] <= lat <= INDIA[2] and INDIA[1] <= lon <= INDIA[3]):
            print("outside India:", name, state, lat, lon); return 1
        row = [name, state, round(lat, 3), round(lon, 3), kind]
        alias = ALIASES.get(name, "").strip()
        if alias:
            row.append(alias)
        out.append(row)
    OUT.write_text(json.dumps({"v": 1, "p": out}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    d = sum(1 for r in out if r[4] == "d")
    print(f"{len(out)} places ({d} districts, {len(out) - d} cities), {len({r[1] for r in out})} states/UTs -> {OUT.name} {OUT.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
