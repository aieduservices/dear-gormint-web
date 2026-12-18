"""Validate data/authorities.json: schema, email format, and that every email has an official source."""
import json
import re
import sys

EMAIL = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
d = json.load(open("data/authorities.json", encoding="utf-8"))
errors = []


def check(path, e):
    for k in ("name", "to", "cc", "portal", "source"):
        if k not in e:
            errors.append(f"{path}: missing '{k}'")
    for em in list(e.get("to") or []) + list(e.get("cc") or []):
        if not EMAIL.match(em):
            errors.append(f"{path}: bad email {em!r}")
    if (e.get("to") or e.get("cc")) and not e.get("source"):
        errors.append(f"{path}: emails without an official source URL")


check("default", d["default"])
for k, v in d["national"].items():
    check(f"national.{k}", v)
for s, v in d["states"].items():
    for kind in ("pwd", "urban", "rural", "grievance"):
        check(f"states.{s}.{kind}", v[kind])
for c, v in d["cities"].items():
    check(f"cities.{c}", v)
    for i, sub in enumerate(v.get("corporations") or []):
        if sub.get("to") and not (sub.get("source") or v.get("source")):
            errors.append(f"cities.{c}.corporations[{i}]: emails without source")
for k in ("NH", "SH", "MDR", "URBAN", "RURAL", "UNKNOWN"):
    if not d["legal"].get(k):
        errors.append(f"legal.{k} missing")
print(f"{len(d['states'])} states, {len(d['cities'])} cities checked")
if errors:
    print("\n".join(errors))
    sys.exit(1)
