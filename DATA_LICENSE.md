# Data licence and attribution

`data/products.v1.json` is a **derived database** based on the Boavizta product environmental footprint
database (manufacturer Product Carbon Footprint sheets collected by Boavizta):
https://github.com/Boavizta/environmental-footprint-data

- Database licence: Open Database License (ODbL) 1.0.
- Contents licence: Database Contents License (DbCL) 1.0.
- Source of these terms: the upstream README. The upstream repository has no separate LICENSE file.
- **The ODbL 1.0 and DbCL 1.0 texts were not read** during this work (the host was unreachable from the build
  environment). Obligations below are taken from the upstream README and from summaries. Read the licence texts
  before relying on this.
- Attribution: Boavizta, and the manufacturers whose sheets are listed per record (each record carries its source `url`).
- Share-alike: this derived file is offered under the same ODbL 1.0 terms. Anyone may copy, adapt and
  redistribute it under ODbL 1.0 with the same attribution and this change notice.
- The application code in this repository is under the MIT License and is kept separate from the data file.

## Changes from upstream

- Subset to 1,004 records in five device types: phone, tablet, laptop, desktop, monitor.
- Fields kept: maker, name, cat, total, embodied, use_ratio, life, kg (weight, where listed), year, url.
- Per-category medians and quartiles computed from reports dated 2019 or later.
- Weights omitted for 5 large monitors where upstream lists one.
- Not used: refurbished-versus-new percentages that were in the project's original dataset.

Check against upstream with `python3 tools/verify_dataset.py <upstream-csv>`.
Result at release: 997 identical, 7 differing only in whitespace in the name, 0 not found, 0 with differing values.

## Upstream warning

Boavizta states the data should not be used for accurate impact evaluations or for comparing manufacturers.
Fixworthy shows every figure as an order of magnitude with a confidence label.

## Compliance position for public redistribution

The file is published openly, with attribution, the change list above and the same licence, which is what the
share-alike and attribution terms are summarised as requiring. If the licence text turns out to require more,
remove `data/products.v1.json` and retrieve the data from upstream instead: the app falls back to manual
footprint entry when the dataset cannot be loaded.
