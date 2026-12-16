# Data validation and limitations

Data accessed: 2026-12-16

## FracTracker Alliance

- Raw records: 1,733. Operating records used on the map: 536.
- Missing or invalid coordinates among operating records: 0.
- Exact duplicate rows: 0. There are 39 repeated facility-name/state groups; these were retained because phases, buildings and campuses can share a name.
- Megawatt values are missing for 328 operating records. State totals include only 189 single numeric values. 19 ranges are excluded rather than converted to midpoints.
- FracTracker describes the tracker as incomplete. Counts show reported facilities, not a complete census, and status can change.
- `date_created` and `date_updated` describe the tracker record, not when a facility opened. They are not used as opening dates.

## Data Center Policy Database

- Raw records: 1,876. Local records: 506. Passed or signed/enacted local actions used: 469.
- Exact duplicate rows and duplicate IDs: 0. Four Aurora ordinances share a date and locality but have distinct bill codes and provisions, so all are retained.
- One selected policy (Prince William County, Virginia, ID 78475) has no action date. It appears on the map and state table but is omitted from the year chart.
- Four selected policies have no source URL in the export (IDs 78200, 78201, 78278 and 78348). The site labels them as unavailable instead of inventing a link.
- Five documented state/county spelling corrections were needed to match Census county boundaries. The raw records remain unchanged; corrections are listed in `policy_corrections.csv`.
- Town and multi-county actions are drawn on named counties. County shading enlarges rural areas and does not show the exact jurisdiction boundary.
- Moratoria are marked expired only when an end date is present and earlier than 2026-12-16. A missing end date is not treated as expired.
- Policy categories are derived from `key_mechanism`: Ban, Moratorium, Zoning & siting, or Other local action. This simplifies multi-mechanism records and is documented in the methodology page.
- The database changes over time and does not guarantee completeness. This is not legal advice.
