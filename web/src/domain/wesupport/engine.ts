// ===========================================================================
// WsEngine — reads the embedded WeSupport workbook.
//
// Because the source workbook is in MANUAL calculation mode (with two missing
// external links), the CACHED value Excel last saved is authoritative — that is
// what `value()`/`display()` return, with any case-level manual override on top.
// `recompute()` is a *bounded, single-cell* fresh evaluation: it resolves each
// referenced cell to its cached value (one hop, no dependency graph) so the
// analyst can compare the saved value with a fresh recalculation and spot drift.
// Formulas that reach an external workbook are reported as external rather than
// silently collapsed to zero. (Full workbook-wide live recalc is a later pass.)
// ===========================================================================
import { tokenize, parse, type FormulaNode } from '../../components/spreadsheet/formula'
import type { CellValue } from '../../components/spreadsheet/formula'
import {
  type WsWorkbook, type WsSheet, type WsCell,
  formatValue, numToCol, parseRange, isExternalFormula, externalTags,
} from './model'

export interface RecomputeResult {
  status: 'ok' | 'external' | 'error' | 'novalue'
  value: CellValue | null
  display: string
  matchesCached: boolean | null
  externalTags: string[]
}

export class WsEngine {
  private wb: WsWorkbook
  sheet: WsSheet
  private overrides: Record<string, string>
  constructor(wb: WsWorkbook, sheet: WsSheet, overrides: Record<string, string> = {}) {
    this.wb = wb
    this.sheet = sheet
    this.overrides = overrides
  }

  cell(addr: string): WsCell | undefined { return this.sheet.cells[addr.toUpperCase()] }
  private overrideRaw(addr: string): string | undefined { return this.overrides[`${this.sheet.name}!${addr.toUpperCase()}`] }
  isOverridden(addr: string): boolean { return this.overrideRaw(addr) !== undefined }

  private parseMaybeNum(raw: string): CellValue {
    const n = Number(raw.replace(/[₱,%\s]/g, ''))
    return raw.trim() !== '' && Number.isFinite(n) && /\d/.test(raw) ? n : raw
  }

  /** Authoritative value: manual override if present, else the cached value. */
  value(addr: string): CellValue {
    const o = this.overrideRaw(addr)
    if (o !== undefined) return this.parseMaybeNum(o)
    const c = this.cell(addr)
    return c ? c.v : ''
  }

  /** Formatted display string for the grid / preview. */
  display(addr: string): string {
    const o = this.overrideRaw(addr)
    const c = this.cell(addr)
    if (o !== undefined) return formatValue(this.parseMaybeNum(o), c?.nf, false)
    if (!c) return ''
    return formatValue(c.v, c.nf, c.t === 'e')
  }

  // --- Bounded fresh recompute ---------------------------------------------
  recompute(addr: string): RecomputeResult {
    const c = this.cell(addr)
    if (!c || !c.f) return { status: 'novalue', value: c ? c.v : null, display: this.display(addr), matchesCached: null, externalTags: [] }
    const tags = externalTags(c.f)
    if (isExternalFormula(c.f)) return { status: 'external', value: null, display: '—', matchesCached: null, externalTags: tags }
    try {
      const v = this.evalNode(parse(tokenize(c.f)), this.sheet)
      if (typeof v === 'string' && v.startsWith('#')) return { status: 'error', value: v, display: v, matchesCached: false, externalTags: tags }
      const cachedNum = typeof c.v === 'number' ? c.v : Number(c.v)
      const freshNum = typeof v === 'number' ? v : Number(v)
      const matches = Number.isFinite(cachedNum) && Number.isFinite(freshNum)
        ? Math.abs(cachedNum - freshNum) < 0.005
        : String(v) === String(c.v)
      return { status: 'ok', value: v, display: formatValue(v, c.nf), matchesCached: matches, externalTags: tags }
    } catch {
      return { status: 'error', value: '#ERR', display: '#ERR', matchesCached: false, externalTags: tags }
    }
  }

  // --- Evaluator (references resolve to cached values; no recursion) --------
  private resolveSheet(name?: string): WsSheet {
    if (!name) return this.sheet
    return this.wb.sheets.find((s) => s.name === name || s.name.trim() === name.trim()) ?? this.sheet
  }
  private refValue(sheetName: string | undefined, addr: string): CellValue {
    const sh = this.resolveSheet(sheetName)
    const key = `${sh.name}!${addr.toUpperCase()}`
    const o = this.overrides[key]
    if (o !== undefined) return this.parseMaybeNum(o)
    const cell = sh.cells[addr.toUpperCase()]
    return cell ? cell.v : ''
  }
  private num(v: CellValue): number {
    if (typeof v === 'number') return v
    if (typeof v === 'boolean') return v ? 1 : 0
    const n = Number(String(v).replace(/[₱,%\s]/g, ''))
    return Number.isNaN(n) ? 0 : n
  }
  private toStr(v: CellValue): string {
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
    if (v === '' || v == null) return ''
    return String(v)
  }
  private truthy(v: CellValue): boolean {
    if (typeof v === 'boolean') return v
    if (typeof v === 'number') return v !== 0
    return v !== '' && String(v).toUpperCase() !== 'FALSE'
  }

  private flatten(node: FormulaNode, sheet: WsSheet): CellValue[] {
    if (node.k === 'range') {
      const r = parseRange(`${node.a}:${node.b}`)
      if (!r) return ['#REF']
      const sh = node.sheet ? node.sheet : sheet.name
      const out: CellValue[] = []
      for (let row = r.r1; row <= r.r2; row++)
        for (let col = r.c1; col <= r.c2; col++)
          out.push(this.refValue(sh, numToCol(col) + row))
      return out
    }
    return [this.evalNode(node, sheet)]
  }

  private evalNode(node: FormulaNode, sheet: WsSheet): CellValue {
    switch (node.k) {
      case 'num': return node.v
      case 'str': return node.v
      case 'ref': return this.refValue(node.sheet ?? sheet.name, node.addr)
      case 'range': return this.refValue(node.sheet ?? sheet.name, node.a)
      case 'un': { const e = this.num(this.evalNode(node.e, sheet)); return node.op === '-' ? -e : e }
      case 'bin': return this.evalBin(node, sheet)
      case 'fn': return this.evalFn(node, sheet)
    }
  }

  private evalBin(node: Extract<FormulaNode, { k: 'bin' }>, sheet: WsSheet): CellValue {
    const op = node.op
    const lv = this.evalNode(node.l, sheet)
    const rv = this.evalNode(node.r, sheet)
    if (op === '&') return `${this.toStr(lv)}${this.toStr(rv)}`
    if (['=', '<>', '<', '>', '<=', '>='].includes(op)) {
      const asStr = typeof lv === 'string' || typeof rv === 'string'
      const a = asStr ? this.toStr(lv) : this.num(lv)
      const b = asStr ? this.toStr(rv) : this.num(rv)
      switch (op) {
        case '=': return a === b
        case '<>': return a !== b
        case '<': return a < b
        case '>': return a > b
        case '<=': return a <= b
        case '>=': return a >= b
      }
    }
    const a = this.num(lv); const b = this.num(rv)
    switch (op) {
      case '+': return a + b
      case '-': return a - b
      case '*': return a * b
      case '/': return b === 0 ? '#DIV/0' : a / b
      case '^': return Math.pow(a, b)
    }
    return '#ERR'
  }

  private evalFn(node: Extract<FormulaNode, { k: 'fn' }>, sheet: WsSheet): CellValue {
    const args = node.args
    const nums = () => args.flatMap((a) => this.flatten(a, sheet)).map((v) => this.num(v))
    const first = () => this.evalNode(args[0], sheet)
    const arg = (i: number) => this.num(this.evalNode(args[i], sheet))
    switch (node.name) {
      case 'SUM': return nums().reduce((a, b) => a + b, 0)
      case 'PRODUCT': return nums().reduce((a, b) => a * b, 1)
      case 'AVERAGE': { const n = nums(); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : 0 }
      case 'COUNT': return args.flatMap((a) => this.flatten(a, sheet)).filter((v) => typeof v === 'number').length
      case 'MIN': return Math.min(...nums())
      case 'MAX': return Math.max(...nums())
      case 'ABS': return Math.abs(this.num(first()))
      case 'ROUND': { const f = 10 ** arg(1); return Math.round(this.num(first()) * f) / f }
      case 'ROUNDUP': { const f = 10 ** arg(1); return Math.ceil(this.num(first()) * f) / f }
      case 'ROUNDDOWN': { const f = 10 ** arg(1); return Math.floor(this.num(first()) * f) / f }
      case 'IF': return this.truthy(first()) ? this.evalNode(args[1], sheet) : (args[2] ? this.evalNode(args[2], sheet) : false)
      case 'AND': return args.every((a) => this.truthy(this.evalNode(a, sheet)))
      case 'OR': return args.some((a) => this.truthy(this.evalNode(a, sheet)))
      case 'NOT': return !this.truthy(first())
      case 'IFERROR': { const v = first(); return typeof v === 'string' && v.startsWith('#') ? this.evalNode(args[1], sheet) : v }
      case 'VLOOKUP': return this.vlookup(node, sheet)
    }
    return '#NAME?'
  }

  private vlookup(node: Extract<FormulaNode, { k: 'fn' }>, sheet: WsSheet): CellValue {
    const [keyNode, rangeNode, colNode, exactNode] = node.args
    if (!rangeNode || rangeNode.k !== 'range') return '#REF'
    const r = parseRange(`${rangeNode.a}:${rangeNode.b}`)
    if (!r) return '#REF'
    const shName = rangeNode.sheet ?? sheet.name
    const key = this.evalNode(keyNode, sheet)
    const colIdx = this.num(this.evalNode(colNode, sheet))
    const approx = exactNode ? this.truthy(this.evalNode(exactNode, sheet)) : true
    const keyIsNum = typeof key === 'number'
    let best: number | null = null
    for (let row = r.r1; row <= r.r2; row++) {
      const cell = this.refValue(shName, numToCol(r.c1) + row)
      if (cell === '' || cell == null) continue
      if (approx) {
        const a = keyIsNum ? this.num(cell) : this.toStr(cell)
        const b = keyIsNum ? this.num(key) : this.toStr(key)
        if (a <= b) best = row; else if (best != null) break
      } else {
        const same = keyIsNum ? this.num(cell) === this.num(key) : this.toStr(cell) === this.toStr(key)
        if (same) { best = row; break }
      }
    }
    if (best == null) return '#N/A'
    return this.refValue(shName, numToCol(r.c1 + colIdx - 1) + best)
  }
}
