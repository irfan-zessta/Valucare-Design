# WeSupport workbook (embedded)

`workbookData.json` is the real **WeSupport Inc._'26 (PRG).xlsx** actuarial pricing
workbook, extracted verbatim and embedded so the Pricing & Rate Sheet area can be worked
as the familiar spreadsheet inside the app. It is lazy-loaded (see `model.ts`
`loadWesupportWorkbook`) so it stays out of the main bundle (~3.5 MB raw / ~0.7 MB gzip).

## What's in it
All 10 sheets, each cell carrying its cached value (`v`), formula (`f`, no leading `=`)
and a number-format category (`nf`): the 4 visible quotation sheets —
`9.17.26 initial (P)`, `9.17.26 initial (D) `, `9.25.26 r1 (P)`, `9.25.26 r1 (D)` —
and the 6 hidden reference/model sheets (`c`, the three `without util …`,
`escalation for 500&up`, `financial`). Sheet metadata records `state`
(visible/hidden), `version` (`initial`/`r1`), `side` (`P`/`D`) and the print area.

## Important source facts (reflected in the UI)
- **Manual calculation mode.** The cached values are authoritative; a fresh recompute of
  a formula can legitimately differ (`engine.recompute`). Baseline checks (Rev 1
  Principal) all match the cached values: headcount 522, Semi-Private ₱50,000 annual
  11,589.00 → EVAT 1,390.68 → total 12,979.68, group CV 6,981,275.00; Dependent 119 →
  3,828,850.00.
- **Two external workbook links** (`[1]` REVISED SME Rates 5-3-23.xlsx, `[2]` NSC
  Provident Fund) are unavailable — those cells are flagged, never silently zeroed.
- The Excel "used range" reports 1,048,576 rows; the real data ends at row 1312 (the
  A:G rate catalogue). The extractor caps to the true used range.

## Regenerating the asset
The generator lives at `/tmp/wesupport_scripts/gen.js` in the session it was built; it
unzips the `.xlsx`, parses `sharedStrings`/`styles`/sheet XML (handling self-closing
cells and `$`-absolute refs) and writes this JSON. To regenerate from an updated source,
re-run that extractor against the new file and overwrite `workbookData.json`.
