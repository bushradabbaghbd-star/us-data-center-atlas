# U.S. Data Center Atlas

An independent static website for the Harvard Kennedy School Data Visualization midterm. It maps operating data centers reported by FracTracker Alliance and passed or enacted local actions from the Data Center Policy Database.

## Rebuild the data

Download the public source CSVs to `data/raw/fractracker.csv` and `data/raw/policies.csv`, then run:

```bash
python3 scripts/build_data.py
python3 scripts/test_site.py
node --check site/app.js
```

The build preserves the raw files and writes cleaned outputs to `data/processed/` and browser-ready copies to `site/data/`.

## Preview locally

```bash
python3 -m http.server 4173 --directory site
```

Open `http://127.0.0.1:4173/`.

## Sources

- [FracTracker Alliance Open U.S. Data Centers Tracker](https://www.fractracker.org/data-centers/)
- [FracTracker public Google Sheet](https://docs.google.com/spreadsheets/d/1JJ6kcVo-NjlAYtznwHOki2DVl4WWV6lhy-eXhFCdKKU/edit?gid=386766486)
- [Data Center Policy Database](https://www.datacenterpolicy.com/)
- [Data Center Policy Database DOI](https://doi.org/10.17613/PVSTG-4A775)
- [us-atlas](https://github.com/topojson/us-atlas)

See `docs/DATA_VALIDATION.md` for missing values, corrections, duplicate checks and analytical limitations.
