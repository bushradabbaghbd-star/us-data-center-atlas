# U.S. Data Center Atlas

Interactive maps of operating U.S. data centers and the local moratoria, bans and zoning rules that govern them. Built for a data visualization course.

- `index.html`, `css/`, `js/`: the site (no build step; open `index.html` or use any web server)
- `data/`, `charts/`: cleaned data used by the site and the two published charts
- `scripts/build_data.py`: cleans the source files; `scripts/verify.py`: recalculates the published figures
- `docs/`: data audit, corrections, link check and chart instructions

The original source files are not in this repository. To rebuild, download them and save them in `data/raw/` under the names given at the top of `scripts/build_data.py`.

**Sources.** Data provided by FracTracker Alliance (2026), accessed via https://www.fractracker.org/data-centers/. FracTracker retains all rights in its data, and its terms apply to reuse. Bridges, Lauren, et al. 2026. *The Data Center Policy Database*. https://doi.org/10.17613/PVSTG-4A775. County outlines: us-atlas (U.S. Census Bureau). Libraries: D3 and TopoJSON (ISC license).
