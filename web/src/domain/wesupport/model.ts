// ===========================================================================
// WeSupport workbook — data model, loader and presentation helpers.
//
// The real WeSupport Inc._'26 (PRG).xlsx workbook is embedded verbatim as
// `workbookData.json` (every sheet's cached value + formula + number format).
// The source file uses MANUAL calculation mode and links to two external
// workbooks that are not available here, so the *cached* values are the
// authoritative reference — we display those and surface the formula + its
// freshly-recomputed value separately (see engine.ts). Nothing here mutates the
// workbook; edits live as overrides on the case (see WesupportWorkbookState).
// ===========================================================================
import type { CellValue } from '../../components/spreadsheet/formula'

export type NumFmt = 'cur' | 'int' | 'num1' | 'num2' | 'num3' | 'pct0' | 'pct2' | 'date' | 'hidden' | 'g'

export interface WsCell {
  v: CellValue
  f?: string // formula without the leading "="
  nf?: NumFmt
  t?: 'e' | 's' // 'e' = Excel error value, 's' = string
}

export interface WsSheet {
  name: string
  state: 'visible' | 'hidden'
  version: 'initial' | 'r1' | null
  side: 'P' | 'D' | null
  rows: number
  cols: number
  cells: Record<string, WsCell>
}

export interface WsWorkbook {
  meta: {
    source: string
    calcMode: string
    externalLinks: string[]
    printAreas: Record<string, string>
  }
  sheets: WsSheet[]
}

// --- Lazy loader (keeps the 3.5 MB asset out of the main bundle) ------------
let cache: Promise<WsWorkbook> | null = null
export function loadWesupportWorkbook(): Promise<WsWorkbook> {
  if (!cache) cache = import('./workbookData.json').then((m) => m.default as unknown as WsWorkbook)
  return cache
}

// --- Version / side navigation ---------------------------------------------
export type VersionId = 'initial' | 'r1'
export type SideId = 'P' | 'D'

export const VERSIONS: { id: VersionId; label: string; date: string }[] = [
  { id: 'initial', label: 'Initial', date: '17 Sep 2026' },
  { id: 'r1', label: 'Revision 1', date: '25 Sep 2026' },
]
export const SIDES: { id: SideId; label: string }[] = [
  { id: 'P', label: 'Principal' },
  { id: 'D', label: 'Dependent' },
]

export function findSheet(wb: WsWorkbook, version: VersionId, side: SideId): WsSheet | undefined {
  return wb.sheets.find((s) => s.version === version && s.side === side)
}
export function referenceSheets(wb: WsWorkbook): WsSheet[] {
  return wb.sheets.filter((s) => s.state === 'hidden')
}

// --- External-link source labels (for "missing external reference" copy) ----
export const EXTERNAL_SOURCES: Record<string, string> = {
  '[1]': 'REVISED SME Rates 5-3-23.xlsx',
  '[2]': "National Security Council Provident Fund_'2024 (IJR).xlsx",
}

// --- Cell classification (drives the legend; not colour-only) ---------------
export type CellKind = 'input' | 'calc' | 'linked' | 'override' | 'label' | 'empty'

export function isExternalFormula(f?: string): boolean {
  return !!f && /\[\d+\]/.test(f)
}
export function isCrossSheetFormula(f?: string): boolean {
  return !!f && f.includes('!')
}
/** External workbook tags referenced by a formula, e.g. ['[1]']. */
export function externalTags(f?: string): string[] {
  if (!f) return []
  return [...new Set([...f.matchAll(/\[\d+\]/g)].map((m) => m[0]))]
}

export function cellKind(cell: WsCell | undefined, override?: { isInput?: boolean } | null): CellKind {
  if (override) return override.isInput ? 'input' : 'override'
  if (!cell || cell.v === '' || cell.v == null) return 'empty'
  if (cell.f) return isExternalFormula(cell.f) || isCrossSheetFormula(cell.f) ? 'linked' : 'calc'
  if (typeof cell.v === 'number') return 'input'
  return 'label'
}

/** Only numeric literals (no formula) are directly editable in the grid. */
export function isEditableKind(k: CellKind): boolean {
  return k === 'input' || k === 'override'
}

export const KIND_META: Record<Exclude<CellKind, 'label' | 'empty'>, { label: string; tint: string; mark: string; markLabel: string }> = {
  input: { label: 'Editable input', tint: '#fffbe6', mark: '✎', markLabel: 'pencil' },
  calc: { label: 'Calculated value', tint: '#f0f5ff', mark: 'ƒ', markLabel: 'function' },
  linked: { label: 'Linked reference', tint: '#f6ffed', mark: '↗', markLabel: 'link arrow' },
  override: { label: 'Manual override', tint: '#fff1f0', mark: '●', markLabel: 'dot' },
}

// --- Address helpers --------------------------------------------------------
export function colToNum(letters: string): number {
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n
}
export function numToCol(n: number): string {
  let s = ''
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26) }
  return s
}
export function parseAddr(addr: string): { col: number; row: number } | null {
  const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(addr.trim())
  if (!m) return null
  return { col: colToNum(m[1]), row: Number(m[2]) }
}
export function parseRange(range: string): { c1: number; r1: number; c2: number; r2: number } | null {
  const [a, b] = range.split(':')
  const pa = parseAddr(a); const pb = parseAddr(b ?? a)
  if (!pa || !pb) return null
  return { c1: Math.min(pa.col, pb.col), r1: Math.min(pa.row, pb.row), c2: Math.max(pa.col, pb.col), r2: Math.max(pa.row, pb.row) }
}

// --- Reference extraction (for the inspector's "referenced cells") ----------
export interface CellRef { raw: string; sheet?: string; addr: string; endAddr?: string; external?: string }

const REF_RE = /(\[\d+\])?((?:'[^']+'|[A-Za-z][\w. ]*)!)?\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?/g

export function extractRefs(f: string | undefined): CellRef[] {
  if (!f) return []
  const out: CellRef[] = []
  const seen = new Set<string>()
  for (const m of f.matchAll(REF_RE)) {
    const external = m[1] || undefined
    let sheet = m[2] ? m[2].slice(0, -1) : undefined // drop trailing "!"
    if (sheet && sheet.startsWith("'") && sheet.endsWith("'")) sheet = sheet.slice(1, -1)
    const addr = `${m[3]}${m[4]}`
    const endAddr = m[5] ? `${m[5]}${m[6]}` : undefined
    const raw = m[0]
    if (seen.has(raw)) continue
    seen.add(raw)
    out.push({ raw, sheet, addr, endAddr, external })
  }
  return out
}

// --- Value formatting -------------------------------------------------------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function excelSerialToDate(serial: number): Date {
  // Excel 1900 date system (serial 25569 === 1970-01-01).
  return new Date(Math.round((serial - 25569) * 86400000))
}
function num(v: CellValue, digits: number, thousands = true): string {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return String(v)
  return n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: thousands })
}

/** Display string for a value given its number format. */
export function formatValue(v: CellValue, nf: NumFmt | undefined, isError = false): string {
  if (isError) return String(v)
  if (nf === 'hidden') return ''
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (v === '' || v == null) return ''
  switch (nf) {
    case 'cur': return `₱${num(v, 2)}`
    case 'int': return num(v, 0)
    case 'num1': return num(v, 1)
    case 'num2': return num(v, 2)
    case 'num3': return num(v, 3)
    case 'pct0':
    case 'pct2': {
      const n = typeof v === 'number' ? v : Number(v)
      if (!Number.isFinite(n)) return typeof v === 'string' ? v : ''
      return `${num(n * 100, nf === 'pct2' ? 2 : 0, false)}%`
    }
    case 'date': {
      const n = typeof v === 'number' ? v : Number(v)
      if (!Number.isFinite(n)) return String(v)
      const d = excelSerialToDate(n)
      return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
    }
    default:
      return typeof v === 'number' ? num(v, Number.isInteger(v) ? 0 : 2) : String(v)
  }
}
