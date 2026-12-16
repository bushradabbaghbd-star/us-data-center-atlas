#!/usr/bin/env python3
"""Prepare source-backed data files for the U.S. Data Center Atlas.

Uses only the Python standard library so the processing can be reproduced
without installing packages. The script never overwrites the raw downloads.
"""

from __future__ import annotations

import collections
import csv
import datetime as dt
import json
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
PROCESSED = ROOT / "data" / "processed"
SITE_DATA = ROOT / "site" / "data"
COUNTIES_TOPO = ROOT / "site" / "assets" / "counties-10m.json"
ACCESS_DATE = dt.date(2026, 12, 16)


POLICY_CORRECTIONS = {
    # Confirmed against the source link and the instructor's reliability note.
    "78029": {"state": "South Carolina", "county": "Laurens", "reason": "Source record filed Laurens County under Alabama."},
    # Spelling/standard-name corrections required to match Census county names.
    "78160": {"county": "Dubuque", "reason": "Source locality spells Dubuque as Dubeque."},
    "78193": {"state": "Louisiana", "county": "Orleans", "reason": "Source state spells Louisiana as Lousiana; New Orleans maps to Orleans Parish."},
    "78259": {"county": "Nicollet", "reason": "Source locality spells Nicollet as Nicolett."},
    "78438": {"county": "Windsor", "reason": "Source locality spells Windsor as Winsdor."},
}


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return [{k: (v or "").strip() for k, v in row.items()} for row in csv.DictReader(handle)]


def write_csv(path: Path, rows: list[dict], fields: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")


def parse_float(value: str):
    try:
        return float(value.replace(",", ""))
    except (TypeError, ValueError):
        return None


def parse_iso(value: str):
    try:
        return dt.date.fromisoformat(value[:10])
    except (TypeError, ValueError):
        return None


def parse_us_date(value: str):
    try:
        return dt.datetime.strptime(value, "%m/%d/%Y").date()
    except (TypeError, ValueError):
        return None


def single_mw(value: str):
    cleaned = value.strip().replace(",", "")
    if re.fullmatch(r"\d+(?:\.\d+)?", cleaned):
        return float(cleaned)
    return None


def source_links(row: dict[str, str], fields: list[str]) -> list[str]:
    links = []
    for field in fields:
        value = row.get(field, "").strip()
        if value.startswith(("http://", "https://")) and value not in links:
            links.append(value)
    return links


def size_group(value: str) -> str:
    lower = value.lower()
    if "mega" in lower:
        return "Mega campus"
    if "hyperscale" in lower:
        return "Hyperscale"
    if "medium" in lower:
        return "Medium"
    if "small" in lower:
        return "Small"
    return "Unclassified"


def policy_type(value: str) -> str:
    lower = value.lower()
    if "ban" in lower:
        return "Ban"
    if "moratorium" in lower:
        return "Moratorium"
    if any(term in lower for term in ("zoning", "land use", "siting")):
        return "Zoning & siting"
    return "Other local action"


def main() -> None:
    PROCESSED.mkdir(parents=True, exist_ok=True)
    SITE_DATA.mkdir(parents=True, exist_ok=True)

    facilities = read_csv(RAW / "fractracker.csv")
    policies = read_csv(RAW / "policies.csv")
    topology = json.loads(COUNTIES_TOPO.read_text(encoding="utf-8"))

    state_fips = {
        geometry["properties"]["name"]: str(geometry["id"]).zfill(2)
        for geometry in topology["objects"]["states"]["geometries"]
    }
    counties_by_state: dict[str, list[tuple[str, str]]] = collections.defaultdict(list)
    county_name_by_fips = {}
    for geometry in topology["objects"]["counties"]["geometries"]:
        fips = str(geometry["id"]).zfill(5)
        name = geometry["properties"]["name"]
        counties_by_state[fips[:2]].append((name, fips))
        county_name_by_fips[fips] = name

    operating_raw = [row for row in facilities if row["status"].lower() == "operating"]
    operating = []
    invalid_coordinates = []
    for index, row in enumerate(operating_raw, start=2):
        latitude = parse_float(row["lat"])
        longitude = parse_float(row["long"])
        if latitude is None or longitude is None or not (-180 <= longitude <= -60 and 15 <= latitude <= 72):
            invalid_coordinates.append({"row": index, "facility_name": row["facility_name"], "lat": row["lat"], "long": row["long"]})
            continue
        numeric_mw = single_mw(row["mw"])
        operating.append({
            "id": f"facility-{index}",
            "facility_name": row["facility_name"],
            "city": row["city"],
            "county": row["county"],
            "state": row["state"],
            "latitude": latitude,
            "longitude": longitude,
            "location_confidence": row["location_confidence"] or "Unknown",
            "purpose": row["purpose"],
            "operator": row["operator_name"],
            "tenant": row["tenant"],
            "mw_reported": row["mw"],
            "mw_single_value": numeric_mw,
            "size_class": row["sizerank"],
            "size_group": size_group(row["sizerank"]),
            "community_pushback": row["community_pushback"] or "Unknown",
            "advocacy_information": row["advocacy_information"],
            "resistance_status": row["resistance_status"],
            "community_links": source_links(row, ["community_group_website_1", "community_group_website_2", "petition_url"]),
            "source_links": source_links(row, [f"info_source_{i}" for i in range(1, 9)]),
            "date_created": row["date_created"],
            "date_updated": row["date_updated"],
        })

    operating_by_state = collections.defaultdict(list)
    for row in operating:
        operating_by_state[row["state"]].append(row)
    operating_state_rows = []
    for state, rows in sorted(operating_by_state.items()):
        operators = collections.Counter(row["operator"] for row in rows if row["operator"])
        top_operator = sorted(operators.items(), key=lambda item: (-item[1], item[0]))[0][0] if operators else "Not reported"
        numeric_rows = [row for row in rows if row["mw_single_value"] is not None]
        operating_state_rows.append({
            "state": state,
            "facilities": len(rows),
            "hyperscale_or_mega": sum(row["size_group"] in {"Hyperscale", "Mega campus"} for row in rows),
            "with_reported_mw": len(numeric_rows),
            "reported_mw": round(sum(row["mw_single_value"] for row in numeric_rows), 2),
            "top_operator": top_operator,
        })

    selected_raw = [
        row for row in policies
        if row["level_of_government"].lower() == "local"
        and row["status"].lower() in {"passed", "signed/enacted"}
    ]
    cleaned_policies = []
    correction_rows = []
    unmatched_policies = []
    for row in selected_raw:
        state = row["state"]
        locality = row["locality"]
        correction = POLICY_CORRECTIONS.get(row["id"], {})
        state = correction.get("state", state)
        explicit_county = correction.get("county")
        if correction:
            correction_rows.append({
                "id": row["id"],
                "original_state": row["state"],
                "original_locality": row["locality"],
                "corrected_state": state,
                "corrected_county": explicit_county or "",
                "reason": correction["reason"],
                "source": row["source_info"],
            })
        fips_prefix = state_fips.get(state)
        matches = []
        if fips_prefix:
            if explicit_county:
                matches = [
                    fips for county, fips in counties_by_state[fips_prefix]
                    if county.lower() == explicit_county.lower()
                ]
            else:
                locality_lower = locality.lower()
                for county, fips in counties_by_state[fips_prefix]:
                    pattern = rf"(?<![a-z]){re.escape(county.lower())}(?: county| parish| borough| census area| municipality| city and borough)?(?![a-z])"
                    if re.search(pattern, locality_lower):
                        matches.append(fips)
        matches = sorted(set(matches))
        if not matches:
            unmatched_policies.append({"id": row["id"], "locality": locality, "state": state, "source": row["source_info"]})

        action_date = parse_iso(row["last_action_date"])
        end_date = parse_iso(row["end_date_moratorium"])
        category = policy_type(row["key_mechanism"])
        cleaned_policies.append({
            "id": row["id"],
            "locality": locality,
            "state": state,
            "county_fips": matches,
            "county_names": [county_name_by_fips[fips] for fips in matches],
            "name": row["name"],
            "status": row["status"],
            "action_date": row["last_action_date"],
            "end_date_moratorium": row["end_date_moratorium"],
            "policy_type": category,
            "key_mechanism": row["key_mechanism"],
            "description": row["description"],
            "source_url": row["source_info"],
            "expired": bool(category == "Moratorium" and end_date and end_date < ACCESS_DATE),
            "expiration_known": bool(end_date),
            "year": action_date.year if action_date else None,
        })

    policy_by_state = collections.defaultdict(list)
    for row in cleaned_policies:
        policy_by_state[row["state"]].append(row)
    policy_state_rows = []
    categories = ["Ban", "Moratorium", "Zoning & siting", "Other local action"]
    for state, rows in sorted(policy_by_state.items()):
        counts = collections.Counter(row["policy_type"] for row in rows)
        active_types = sum(counts[category] > 0 for category in categories)
        policy_state_rows.append({
            "state": state,
            "policies": len(rows),
            "moratoria": counts["Moratorium"],
            "bans": counts["Ban"],
            "zoning_and_siting": counts["Zoning & siting"],
            "other_local_actions": counts["Other local action"],
            "mix": "Mixed" if active_types > 1 else next((category for category in categories if counts[category]), "None"),
        })

    dated_policies = [row for row in cleaned_policies if row["year"]]
    years = sorted(set(row["year"] for row in dated_policies))
    line_rows = []
    for year in years:
        rows = [row for row in dated_policies if row["year"] == year]
        counts = collections.Counter(row["policy_type"] for row in rows)
        line_rows.append({
            "Year": year,
            "Ban": counts["Ban"],
            "Moratorium": counts["Moratorium"],
            "Zoning & siting": counts["Zoning & siting"],
            "Other local action": counts["Other local action"],
            "Total": len(rows),
        })

    treemap_rows = []
    for state_row in policy_state_rows:
        state = state_row["state"]
        rows = policy_by_state[state]
        counts = collections.Counter(row["policy_type"] for row in rows)
        for category in categories:
            if counts[category]:
                treemap_rows.append({
                    "State": state,
                    "Type": category,
                    "Count": counts[category],
                    "State total": len(rows),
                    "Label": f"{state}: {category}",
                })

    facility_status_counts = collections.Counter(row["status"] or "(missing)" for row in facilities)
    policy_status_counts = collections.Counter(row["status"] or "(missing)" for row in policies)
    local_status_counts = collections.Counter(
        row["status"] or "(missing)" for row in policies if row["level_of_government"].lower() == "local"
    )
    facility_duplicate_keys = collections.Counter((row["facility_name"].lower(), row["state"].upper()) for row in facilities)
    exact_facilities = [tuple(sorted(row.items())) for row in facilities]
    exact_policies = [tuple(sorted(row.items())) for row in policies]
    numeric_mw_count = sum(row["mw_single_value"] is not None for row in operating)
    range_mw_count = sum(bool(re.search(r"[-–—]|\bto\b", row["mw_reported"], re.I)) for row in operating if row["mw_reported"])
    most_recent_facility = max((parse_us_date(row["date_updated"]) for row in facilities if parse_us_date(row["date_updated"])), default=None)
    most_recent_policy = max((parse_iso(row["action_date"]) for row in cleaned_policies if parse_iso(row["action_date"])), default=None)

    report = {
        "data_access_date": ACCESS_DATE.isoformat(),
        "fractracker": {
            "raw_records": len(facilities),
            "status_counts": dict(facility_status_counts),
            "operating_records": len(operating_raw),
            "operating_records_mapped": len(operating),
            "operating_missing_coordinates": sum(not row["lat"] or not row["long"] for row in operating_raw),
            "operating_invalid_coordinates": len(invalid_coordinates),
            "operating_missing_date_created": sum(not row["date_created"] for row in operating_raw),
            "operating_missing_mw": sum(not row["mw"] for row in operating_raw),
            "operating_single_numeric_mw": numeric_mw_count,
            "operating_range_mw_excluded_from_sum": range_mw_count,
            "exact_duplicate_rows": len(exact_facilities) - len(set(exact_facilities)),
            "repeated_facility_name_state_groups": sum(count > 1 for count in facility_duplicate_keys.values()),
            "most_recent_date_updated": most_recent_facility.isoformat() if most_recent_facility else None,
        },
        "policy_database": {
            "raw_records": len(policies),
            "status_counts": dict(policy_status_counts),
            "local_records": sum(row["level_of_government"].lower() == "local" for row in policies),
            "local_status_counts": dict(local_status_counts),
            "selected_passed_or_enacted_local_records": len(cleaned_policies),
            "selected_missing_action_date": sum(not row["action_date"] for row in cleaned_policies),
            "selected_missing_source_url": sum(not row["source_url"] for row in cleaned_policies),
            "exact_duplicate_rows": len(exact_policies) - len(set(exact_policies)),
            "duplicate_ids": len(policies) - len({row["id"] for row in policies}),
            "documented_location_corrections": len(correction_rows),
            "county_unmatched_after_corrections": len(unmatched_policies),
            "most_recent_selected_action_date": most_recent_policy.isoformat() if most_recent_policy else None,
            "line_chart_records_with_dates": len(dated_policies),
        },
    }

    meta = {
        "page_last_updated": ACCESS_DATE.isoformat(),
        "data_access_date": ACCESS_DATE.isoformat(),
        "fractracker_most_recent_record": report["fractracker"]["most_recent_date_updated"],
        "policy_most_recent_selected_action": report["policy_database"]["most_recent_selected_action_date"],
        "source_urls": {
            "fractracker": "https://www.fractracker.org/data-centers/",
            "fractracker_sheet": "https://docs.google.com/spreadsheets/d/1JJ6kcVo-NjlAYtznwHOki2DVl4WWV6lhy-eXhFCdKKU/edit?gid=386766486",
            "policy_database": "https://www.datacenterpolicy.com/",
            "policy_doi": "https://doi.org/10.17613/PVSTG-4A775",
        },
    }

    write_json(PROCESSED / "operating_facilities.json", operating)
    write_json(PROCESSED / "local_policies.json", cleaned_policies)
    write_json(PROCESSED / "validation_report.json", report)
    write_json(PROCESSED / "data_meta.json", meta)
    write_csv(PROCESSED / "operating_state_summary.csv", operating_state_rows, list(operating_state_rows[0]))
    write_csv(PROCESSED / "policy_state_summary.csv", policy_state_rows, list(policy_state_rows[0]))
    write_csv(PROCESSED / "datawrapper_local_actions_by_year.csv", line_rows, ["Year", *categories, "Total"])
    write_csv(PROCESSED / "flourish_local_actions_treemap.csv", treemap_rows, ["State", "Type", "Count", "State total", "Label"])
    write_csv(PROCESSED / "policy_corrections.csv", correction_rows, ["id", "original_state", "original_locality", "corrected_state", "corrected_county", "reason", "source"])
    write_json(PROCESSED / "unmatched_policies.json", unmatched_policies)

    for name in ("operating_facilities.json", "local_policies.json", "validation_report.json", "data_meta.json"):
        (SITE_DATA / name).write_bytes((PROCESSED / name).read_bytes())
    for name in ("operating_state_summary.csv", "policy_state_summary.csv", "datawrapper_local_actions_by_year.csv", "flourish_local_actions_treemap.csv"):
        (SITE_DATA / name).write_bytes((PROCESSED / name).read_bytes())

    report_md = f"""# Data validation and limitations

Data accessed: {ACCESS_DATE.isoformat()}

## FracTracker Alliance

- Raw records: {len(facilities):,}. Operating records used on the map: {len(operating):,}.
- Missing or invalid coordinates among operating records: {len(invalid_coordinates)}.
- Exact duplicate rows: {report['fractracker']['exact_duplicate_rows']}. There are {report['fractracker']['repeated_facility_name_state_groups']} repeated facility-name/state groups; these were retained because phases, buildings and campuses can share a name.
- Megawatt values are missing for {report['fractracker']['operating_missing_mw']} operating records. State totals include only {numeric_mw_count} single numeric values. {range_mw_count} ranges are excluded rather than converted to midpoints.
- FracTracker describes the tracker as incomplete. Counts show reported facilities, not a complete census, and status can change.
- `date_created` and `date_updated` describe the tracker record, not when a facility opened. They are not used as opening dates.

## Data Center Policy Database

- Raw records: {len(policies):,}. Local records: {report['policy_database']['local_records']:,}. Passed or signed/enacted local actions used: {len(cleaned_policies):,}.
- Exact duplicate rows and duplicate IDs: 0. Four Aurora ordinances share a date and locality but have distinct bill codes and provisions, so all are retained.
- One selected policy (Prince William County, Virginia, ID 78475) has no action date. It appears on the map and state table but is omitted from the year chart.
- Four selected policies have no source URL in the export (IDs 78200, 78201, 78278 and 78348). The site labels them as unavailable instead of inventing a link.
- Five documented state/county spelling corrections were needed to match Census county boundaries. The raw records remain unchanged; corrections are listed in `policy_corrections.csv`.
- Town and multi-county actions are drawn on named counties. County shading enlarges rural areas and does not show the exact jurisdiction boundary.
- Moratoria are marked expired only when an end date is present and earlier than {ACCESS_DATE.isoformat()}. A missing end date is not treated as expired.
- Policy categories are derived from `key_mechanism`: Ban, Moratorium, Zoning & siting, or Other local action. This simplifies multi-mechanism records and is documented in the methodology page.
- The database changes over time and does not guarantee completeness. This is not legal advice.
"""
    (ROOT / "docs" / "DATA_VALIDATION.md").write_text(report_md, encoding="utf-8")

    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
