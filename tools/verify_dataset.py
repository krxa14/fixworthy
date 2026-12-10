#!/usr/bin/env python3
"""Check data/products.v1.json against the upstream Boavizta CSV.
Usage: python3 tools/verify_dataset.py [path/to/boavizta-data-us.csv]
Without an argument it downloads the current upstream file."""
import csv, io, json, sys, urllib.request, re, os
URL = "https://raw.githubusercontent.com/Boavizta/environmental-footprint-data/main/boavizta-data-us.csv"
here = os.path.dirname(os.path.abspath(__file__))
data = json.load(open(os.path.join(here, "..", "data", "products.v1.json")))
raw = open(sys.argv[1], encoding="utf-8").read() if len(sys.argv) > 1 else urllib.request.urlopen(URL).read().decode("utf-8")
rows = list(csv.DictReader(io.StringIO(raw)))
norm = lambda s: re.sub(r"\s+", " ", s.replace("\xa0", " ")).strip().lower()
idx = {}
for r in rows:
    idx.setdefault((norm(r["manufacturer"]), norm(r["name"])), r)
f = lambda x: float(x) if x not in ("", None) else None
exact = ws_only = missing = 0
diffs = []
for m in data["models"]:
    r = idx.get((norm(m["maker"]), norm(m["name"])))
    if not r:
        missing += 1; diffs.append((m["name"], "not in upstream")); continue
    bad = []
    tot, ur, lt, w = f(r["gwp_total"]), f(r["gwp_use_ratio"]), f(r["lifetime"]), f(r["weight"])
    if tot is None or abs(tot - m["total"]) > 0.5: bad.append("total")
    if ur is None or abs(ur - m["use_ratio"]) > 0.01: bad.append("use_ratio")
    if (lt or None) != (m["life"] or None): bad.append("lifetime")
    if r["sources"].strip() != (m["url"] or ""): bad.append("url")
    if m["kg"] is not None and (w is None or abs(w - m["kg"]) > 0.05): bad.append("weight")
    if bad: diffs.append((m["name"], ",".join(bad)))
    elif (m["maker"] + m["name"]) != (r["manufacturer"] + r["name"]): ws_only += 1
    else: exact += 1
weight_omitted = sum(1 for m in data["models"] if m["kg"] is None and f(idx[(norm(m["maker"]), norm(m["name"]))]["weight"]) is not None) if not missing else None
print(f"dataset records: {len(data['models'])}; upstream rows: {len(rows)}")
print(f"identical name+total+use share+lifetime+url: {exact}")
print(f"same values, name differs only in whitespace: {ws_only}")
print(f"not found upstream: {missing}")
print(f"records with a differing field: {len([d for d in diffs if d[1] != 'not in upstream'])}")
print(f"records where our file omits a weight upstream has: {weight_omitted}")
for d in diffs: print("  DIFF", d)
sys.exit(1 if diffs else 0)
