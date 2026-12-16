#!/usr/bin/env python3
"""Reconciliation and packaging checks for the static atlas."""

from __future__ import annotations

import csv
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
PROCESSED = ROOT / "data" / "processed"


def rows(path: Path):
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def main() -> None:
    required = [
        SITE / "index.html",
        SITE / "styles.css",
        SITE / "app.js",
        SITE / "assets" / "counties-10m.json",
        SITE / "assets" / "d3.min.js",
        SITE / "assets" / "topojson-client.min.js",
        SITE / "data" / "operating_facilities.json",
        SITE / "data" / "local_policies.json",
        SITE / "data" / "datawrapper_local_actions_by_year.csv",
        SITE / "data" / "flourish_local_actions_treemap.csv",
    ]
    missing = [str(path.relative_to(ROOT)) for path in required if not path.exists()]
    assert not missing, f"Missing required files: {missing}"

    facilities = json.loads((PROCESSED / "operating_facilities.json").read_text())
    policies = json.loads((PROCESSED / "local_policies.json").read_text())
    report = json.loads((PROCESSED / "validation_report.json").read_text())
    operating_states = rows(PROCESSED / "operating_state_summary.csv")
    policy_states = rows(PROCESSED / "policy_state_summary.csv")
    line = rows(PROCESSED / "datawrapper_local_actions_by_year.csv")
    treemap = rows(PROCESSED / "flourish_local_actions_treemap.csv")

    assert len(facilities) == 536
    assert len(policies) == 469
    assert sum(int(row["facilities"]) for row in operating_states) == len(facilities)
    assert sum(int(row["policies"]) for row in policy_states) == len(policies)
    assert sum(int(row["Total"]) for row in line) == 468
    assert sum(int(row["Count"]) for row in treemap) == len(policies)
    assert sum(1 for row in policies if not row["action_date"]) == 1
    assert sum(1 for row in policies if not row["source_url"]) == 4
    assert all(row["county_fips"] for row in policies)
    assert {row["policy_type"] for row in policies} <= {"Ban", "Moratorium", "Zoning & siting", "Other local action"}
    assert report["fractracker"]["exact_duplicate_rows"] == 0
    assert report["policy_database"]["exact_duplicate_rows"] == 0
    assert report["policy_database"]["county_unmatched_after_corrections"] == 0

    expected_mw = round(sum(row["mw_single_value"] for row in facilities if row["mw_single_value"] is not None), 1)
    summarized_mw = round(sum(float(row["reported_mw"]) for row in operating_states), 1)
    assert expected_mw == summarized_mw, (expected_mw, summarized_mw)

    html = (SITE / "index.html").read_text(encoding="utf-8")
    javascript = (SITE / "app.js").read_text(encoding="utf-8")
    for section in ("operating", "restrictions", "methodology"):
        assert f'id="{section}"' in html
        assert f'data-route="{section}"' in html
    assert "personal AI disclosure statement" in html
    assert "TODO" not in html + javascript
    assert "Data Center Policy Database" in html and "FracTracker Alliance" in html

    print("PASS: 536 operating facilities reconcile across map and state table")
    print("PASS: 469 selected local policies reconcile across map, state table and treemap")
    print("PASS: 468 dated policies reconcile to the Datawrapper input")
    print(f"PASS: reported MW reconciles at {expected_mw:,.1f}")
    print("PASS: all policy records match at least one Census county after documented corrections")
    print("PASS: required sections, sources and packaged assets are present")


if __name__ == "__main__":
    main()
