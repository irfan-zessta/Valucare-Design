// ===========================================================================
// Import an .xlsx / .csv file into the spreadsheet's WorkbookSheet model.
//
// Used by the Pricing full workbook so an analyst who built a rate sheet in
// another app (Excel, Google Sheets, a prior tool) can bring that file in and
// fetch the data here. We import the *values* a cell shows — not its original
// formulas — because a foreign formula would reference cells/sheets that don't
// exist in our model and resolve to errors. Numbers come in as raw numbers so
// our own formula engine can still reference them.
// ===========================================================================
import * as XLSX from 'xlsx'
import type { WorkbookSheet } from './formula'

/** Parse a spreadsheet file (.xlsx/.xls/.csv) into our sheet model. */
export async function parseWorkbookFile(file: File): Promise<WorkbookSheet[]> {
  const data = await file.arrayBuffer()
  const wb = XLSX.read(data, { type: 'array' })

  const sheets: WorkbookSheet[] = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name]
    const cells: Record<string, string> = {}
    const range = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } }

    for (let r = range.s.r; r <= range.e.r; r++) {
      for (let col = range.s.c; col <= range.e.c; col++) {
        const addr = XLSX.utils.encode_cell({ r, c: col }) // A1-style, matches our engine
        const cell = ws[addr]
        if (!cell || cell.v == null) continue
        // Raw numbers stay numeric so formulas can reference them; everything
        // else comes in as the displayed text (cell.w) or the raw value.
        cells[addr] = typeof cell.v === 'number' ? String(cell.v) : String(cell.w ?? cell.v)
      }
    }

    return {
      name: name || 'Sheet 1',
      rows: Math.max(range.e.r + 1, 24),
      cols: Math.max(range.e.c + 1, 8),
      cells,
    }
  })

  // Guard against a workbook with no readable sheets.
  return sheets.length ? sheets : [{ name: 'Sheet 1', rows: 24, cols: 8, cells: {} }]
}
