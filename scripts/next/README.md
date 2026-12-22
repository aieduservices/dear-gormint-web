# Next static data

Python 3.12; requires `duckdb`, `pyarrow`, `requests`, `beautifulsoup4`, `pmtiles`, `mapbox-vector-tile`, and `pypdf`. The `gh` command is used only to read release metadata. DuckDB's spatial extension is installed automatically if needed. No cloud writes occur. Run from any directory; every script takes `--raw` and `--out`, and optionally `--as-of YYYY-MM-DD`.

```powershell
$raw = '<raw directory>'
$out = '<output v1 directory>'
$s = '<scripts directory>'
python "$s\download.py" --raw $raw --out $out
python "$s\build_units.py" --raw $raw --out $out
python "$s\build_gov.py" --raw $raw --out $out
python "$s\build_works.py" --raw $raw --out $out
python "$s\build_tiles.py" --raw $raw --out $out
python "$s\clean_names.py" --out $out
python "$s\rewrite_wards.py" --raw $raw --out $out
python "$s\check_wards.py" --raw $raw --out $out
python "$s\check.py" --raw $raw --out $out
```

All output is UTF-8 minified JSON (plus binary PMTiles). Downloads are cached and resumable. Government HTML, source listings and minister PDF are cached in `raw/http`; PRS requests are serialized at approximately 1.8 per second. Output files are atomically replaced. The source lists and asset dates are retained in `raw/metadata`.

## Data decisions

- The place tree uses LGD directory IDs and canonical district joins for duplicate boundary subdistricts/blocks. Boundary district code zero is not an official district ID (the two source rows are Muzaffarabad and Mirpur); both are excluded and reported by the checker. Assembly IDs with blank names are not emitted; source rows can repeat an assembly across districts.
- Villages use the LGD village directory, with `gp_mapping` and `tlb_villages` to choose G when present, otherwise T. GP IDs are deduplicated globally; a boundary GP is used when its ID exists, and directory GPs without geometry are retained without invented centroids. Urban bodies can repeat across districts; their wards repeat with the same stable body/ward ID. Census `900xxx` IDs that are absent from LGD are not guessed. The `units-report.json` file contains unmatched codes and ambiguous mappings.
- The ward tile is rewritten to carry ready `uid` and `name`. Reviewed exact-name/district mappings are in `curated/urban_name_matches.json`; major-city aliases and fallback layers are in `curated/urban_aliases.json`. Living Atlas supplies Kolkata, Mumbai, Visakhapatnam and Delhi geometry. Jaipur is shown as one city because its wards were renumbered after the open maps were drawn. Bengaluru's five LGD corporations retain their directory ward counts and `wardsNotMapped:true`; the 369-ward OpenCity download was blocked and no geometry is invented. Unmatched source bodies are left out of the tile. `check_wards.py` compares random wards with the source polygons.
- eGramSwaraj is explicitly `asOf: 2024`; it is not current. Activity Code is deduplicated by latest upload, then name. GP IDs, not district-panchayat `dp_code`, determine district rollups. Costs must be numeric and between 0 and 100,000,000 rupees; invalid/missing costs are counted as zero, while the work remains in the count. Completed includes `Completion of work`, `Completed`, `100%`, `100` and `End`. This convention is reported in `works/index.json`.
- PRS member statistics are credited CC BY 4.0. Sansad payloads are cached raw but only explicitly selected public fields are emitted: name, party and photo. No personal phone, address or date of birth is emitted. State office names are not invented; offices remain unfilled where not cross-checked. The government report lists unmatched seats and missing state offices.
- Punjab's official notified-services table, Haryana's notified-services PDF, Maharashtra's service pages, Goa's official service timeline, Himachal Pradesh's urban notification, Gujarat's Social Justice notification and Uttarakhand's General Administration notification are opened and cached. National timelines are verified in official RTI, electricity, passport, CPGRAMS and EPFO documents. CPGRAMS uses the guideline maximum of 30 days, not an average. The rural guarantee is VB-G RAM G Act 2025 (effective 1 July 2026), replacing MGNREGA; PIB verifies 15 days for employment and weekly/15-day wage payment. `charter-report.json` reports state coverage; states without verified service timelines are not guessed.
- State heads are cross-checked against Deshneta and Nagarik for governors, Wikipedia for UT heads, Lotus Arise and India Elections for chief ministers, and LawInC's Department of Justice compilation plus Wikipedia for all 25 High Courts. Dates are ISO `YYYY-MM-DD`. UTs without legislatures have no Chief Minister office. `gov/report.json` groups unmatched MLA rows by state and retains reasons. `works/index.json` labels `years` as upload years.
