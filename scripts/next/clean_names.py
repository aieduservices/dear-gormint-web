"""Make ward and town names readable. Runs after build_units.py on the staged files; running it twice changes nothing.

"Kanpur (m Corp.) - Ward No.46" -> "Ward 46"; "Sadar Bazar" (ward 12) -> "Ward 12, Sadar Bazar"; "Kolkata (m Corp.)" -> "Kolkata".

Usage: python clean_names.py --out <staging folder with d/ and search.json>
"""
import argparse
import json
import re
from pathlib import Path

BODY = re.compile(r"\s*\((?:m\.?\s*corp\.?|m\s*cl?|mci|m\s*ci|mc|np|npp|nac|tp|m|og|ct|gba)\.?(?:\s*\+\s*og)?\)", re.I)
NUMBERED = re.compile(r"(?:^|.*?[\s\-.(])w(?:ard)?\s*(?:no|number)?\s*[.\-:]*\s*0*(\d+)\s*$", re.I)


def ward(name, unit_id):
    number = unit_id.rsplit("-", 1)[-1].lstrip("0") or "0"
    name = name.strip(" -,.")
    if re.match(r"Ward \d+(, |$)", name):
        return name
    if NUMBERED.match(name) or re.fullmatch(r"\D{0,4}\d+", name):
        return "Ward " + number
    return f"Ward {number}, {BODY.sub('', name).strip()}" if name else "Ward " + number


def town(name):
    return re.sub(r"\s{2,}", " ", BODY.sub("", name)).strip(" -,") or name


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--out", type=Path, required=True)
    out = parser.parse_args().out
    changed = 0
    for path in sorted((out / "d").glob("D*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        before = [u[1] for u in data["units"]]
        for u in data["units"]:
            if u[0][0] == "W":
                u[1] = ward(u[1], u[0])
            elif u[0][0] == "U":
                u[1] = town(u[1])
        if before != [u[1] for u in data["units"]]:
            changed += 1
            save(path, data)
    search = json.loads((out / "search.json").read_text(encoding="utf-8"))
    for row in search:
        if row[0][0] == "U":
            row[1] = town(row[1])
    save(out / "search.json", search)
    print("district files changed:", changed)


if __name__ == "__main__":
    main()
