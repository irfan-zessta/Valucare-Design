// ===========================================================================
// A small spreadsheet formula engine — enough for an "integrated Excel workbook"
// with the basic features: numbers, text, cell references (A1), cross-sheet
// references (Sheet!A1), ranges (A1:B3), the arithmetic/comparison operators and
// a core function set (SUM, AVERAGE, MIN, MAX, ROUND, IF, AND, OR, NOT, ABS,
// PRODUCT, COUNT, SUMPRODUCT). Cells beginning with "=" are formulas; everything
// else is a literal number or string. Circular references resolve to #CIRC.
// ===========================================================================

export interface WorkbookSheet {
  name: string
  rows: number
  cols: number
  cells: Record<string, string> // A1 -> raw
}

export type CellValue = number | string | boolean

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
  const m = /^([A-Za-z]+)(\d+)$/.exec(addr.trim())
  if (!m) return null
  return { col: colToNum(m[1]), row: Number(m[2]) }
}
export function makeAddr(col: number, row: number): string {
  return `${numToCol(col)}${row}`
}

// --- Tokenizer --------------------------------------------------------------
type Tok =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'ref'; sheet?: string; addr: string }
  | { t: 'op'; v: string }
  | { t: 'fn'; v: string }
  | { t: 'lp' } | { t: 'rp' } | { t: 'comma' } | { t: 'colon' }

export function tokenize(src: string): Tok[] {
  const toks: Tok[] = []
  let i = 0
  const s = src
  // Supports $-absolute refs ($A$12) and quoted / unquoted sheet names.
  const refRe = /^(?:'([^']+)'|([A-Za-z_][A-Za-z0-9_ ]*))!(\$?[A-Za-z]+\$?\d+)|^(\$?[A-Za-z]+\$?\d+)/
  const noDollar = (a: string) => a.replace(/\$/g, '')
  while (i < s.length) {
    const ch = s[i]
    if (ch === ' ') { i++; continue }
    if (ch === '"') {
      let j = i + 1; let str = ''
      while (j < s.length && s[j] !== '"') { str += s[j]; j++ }
      toks.push({ t: 'str', v: str }); i = j + 1; continue
    }
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(s[i + 1] ?? ''))) {
      const m = /^\d*\.?\d+(?:[eE][+-]?\d+)?/.exec(s.slice(i))!
      toks.push({ t: 'num', v: Number(m[0]) }); i += m[0].length; continue
    }
    // Function name followed by "(" ; or a cell/sheet reference.
    if (/[A-Za-z_'$]/.test(ch)) {
      // Try a reference (possibly Sheet!A1 or 'Sheet Name'!A1) first.
      const rest = s.slice(i)
      const rm = refRe.exec(rest)
      if (rm && rm.index === 0) {
        if (rm[4]) { toks.push({ t: 'ref', addr: noDollar(rm[4]) }); i += rm[4].length; continue }
        const sheet = rm[1] ?? rm[2]
        const addr = noDollar(rm[3])
        toks.push({ t: 'ref', sheet: sheet?.trim(), addr }); i += rm[0].length; continue
      }
      // Otherwise a function name.
      const fm = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest)
      if (fm) { toks.push({ t: 'fn', v: fm[0].toUpperCase() }); i += fm[0].length; continue }
      i++; continue // lone '$' or stray symbol
    }
    if (ch === '(') { toks.push({ t: 'lp' }); i++; continue }
    if (ch === ')') { toks.push({ t: 'rp' }); i++; continue }
    if (ch === ',') { toks.push({ t: 'comma' }); i++; continue }
    if (ch === ':') { toks.push({ t: 'colon' }); i++; continue }
    const two = s.slice(i, i + 2)
    if (['<=', '>=', '<>'].includes(two)) { toks.push({ t: 'op', v: two }); i += 2; continue }
    if ('+-*/^%=<>&'.includes(ch)) { toks.push({ t: 'op', v: ch }); i++; continue }
    i++ // skip unknown
  }
  return toks
}

// --- Parser (recursive descent) → AST ---------------------------------------
export type FormulaNode = Node
type Node =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'ref'; sheet?: string; addr: string }
  | { k: 'range'; sheet?: string; a: string; b: string }
  | { k: 'bin'; op: string; l: Node; r: Node }
  | { k: 'un'; op: string; e: Node }
  | { k: 'fn'; name: string; args: Node[] }

export function parse(toks: Tok[]): Node {
  let p = 0
  const peek = () => toks[p]
  const next = () => toks[p++]

  function parseExpr(): Node { return parseCompare() }
  function parseCompare(): Node {
    let l = parseAdd()
    while (peek()?.t === 'op' && ['=', '<', '>', '<=', '>=', '<>'].includes((peek() as { v: string }).v)) {
      const op = (next() as { v: string }).v; l = { k: 'bin', op, l, r: parseAdd() }
    }
    return l
  }
  function parseAdd(): Node {
    let l = parseMul()
    while (peek()?.t === 'op' && ['+', '-', '&'].includes((peek() as { v: string }).v)) {
      const op = (next() as { v: string }).v; l = { k: 'bin', op, l, r: parseMul() }
    }
    return l
  }
  function parseMul(): Node {
    let l = parsePow()
    while (peek()?.t === 'op' && ['*', '/'].includes((peek() as { v: string }).v)) {
      const op = (next() as { v: string }).v; l = { k: 'bin', op, l, r: parsePow() }
    }
    return l
  }
  function parsePow(): Node {
    let l = parseUnary()
    while (peek()?.t === 'op' && (peek() as { v: string }).v === '^') { next(); l = { k: 'bin', op: '^', l, r: parseUnary() } }
    return l
  }
  function parseUnary(): Node {
    if (peek()?.t === 'op' && ['-', '+'].includes((peek() as { v: string }).v)) {
      const op = (next() as { v: string }).v; return { k: 'un', op, e: parseUnary() }
    }
    return parsePrimary()
  }
  function parsePrimary(): Node {
    const tk = next()
    if (!tk) throw new Error('unexpected end')
    if (tk.t === 'num') return { k: 'num', v: tk.v }
    if (tk.t === 'str') return { k: 'str', v: tk.v }
    if (tk.t === 'lp') { const e = parseExpr(); if (peek()?.t === 'rp') next(); return e }
    if (tk.t === 'ref') {
      if (peek()?.t === 'colon') {
        next(); const b = next()
        if (b?.t === 'ref') return { k: 'range', sheet: tk.sheet, a: tk.addr, b: b.addr }
      }
      return { k: 'ref', sheet: tk.sheet, addr: tk.addr }
    }
    if (tk.t === 'fn') {
      if (peek()?.t === 'lp') {
        next(); const args: Node[] = []
        // Drop empty argument slots (e.g. the omitted 4th VLOOKUP arg in "…,5,)").
        if (peek()?.t !== 'rp') {
          if (peek()?.t !== 'comma') args.push(parseExpr())
          while (peek()?.t === 'comma') { next(); if (peek()?.t !== 'comma' && peek()?.t !== 'rp') args.push(parseExpr()) }
        }
        if (peek()?.t === 'rp') next()
        return { k: 'fn', name: tk.v, args }
      }
      // Bare name (e.g. TRUE/FALSE) — treat as string literal.
      if (tk.v === 'TRUE') return { k: 'num', v: 1 }
      if (tk.v === 'FALSE') return { k: 'num', v: 0 }
      return { k: 'str', v: tk.v }
    }
    throw new Error('parse error')
  }
  return parseExpr()
}

// --- Evaluation -------------------------------------------------------------
export class WorkbookEngine {
  private sheets = new Map<string, WorkbookSheet>()
  private cache = new Map<string, CellValue>()
  private visiting = new Set<string>()

  constructor(sheets: WorkbookSheet[]) {
    for (const s of sheets) this.sheets.set(s.name, s)
  }

  private raw(sheet: string, addr: string): string {
    return this.sheets.get(sheet)?.cells[addr.toUpperCase()] ?? ''
  }

  /** Evaluated value of a cell (number, string or boolean). */
  value(sheet: string, addr: string): CellValue {
    const key = `${sheet}!${addr.toUpperCase()}`
    if (this.cache.has(key)) return this.cache.get(key)!
    if (this.visiting.has(key)) return '#CIRC'
    this.visiting.add(key)
    let out: CellValue
    try {
      const raw = this.raw(sheet, addr)
      if (raw.startsWith('=')) {
        out = this.evalNode(parse(tokenize(raw.slice(1))), sheet)
      } else if (raw.trim() === '') {
        out = 0
      } else if (!Number.isNaN(Number(raw)) && raw.trim() !== '') {
        out = Number(raw)
      } else {
        out = raw
      }
    } catch {
      out = '#ERR'
    }
    this.visiting.delete(key)
    this.cache.set(key, out)
    return out
  }

  /** Display string for a cell (used by the grid). */
  display(sheet: string, addr: string): string {
    const v = this.value(sheet, addr)
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '#NUM'
    return v
  }

  private num(v: CellValue): number {
    if (typeof v === 'number') return v
    if (typeof v === 'boolean') return v ? 1 : 0
    const n = Number(v); return Number.isNaN(n) ? 0 : n
  }

  private flatten(node: Node, sheet: string): CellValue[] {
    if (node.k === 'range') {
      const sh = node.sheet ?? sheet
      const a = parseAddr(node.a); const b = parseAddr(node.b)
      if (!a || !b) return ['#REF']
      const out: CellValue[] = []
      for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r++)
        for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c++)
          out.push(this.value(sh, makeAddr(c, r)))
      return out
    }
    return [this.evalNode(node, sheet)]
  }

  private evalNode(node: Node, sheet: string): CellValue {
    switch (node.k) {
      case 'num': return node.v
      case 'str': return node.v
      case 'ref': return this.value(node.sheet ?? sheet, node.addr)
      case 'range': return this.value(node.sheet ?? sheet, node.a) // scalar context: first cell
      case 'un': { const e = this.num(this.evalNode(node.e, sheet)); return node.op === '-' ? -e : e }
      case 'bin': return this.evalBin(node, sheet)
      case 'fn': return this.evalFn(node, sheet)
    }
  }

  private evalBin(node: Extract<Node, { k: 'bin' }>, sheet: string): CellValue {
    const op = node.op
    const lv = this.evalNode(node.l, sheet)
    const rv = this.evalNode(node.r, sheet)
    if (op === '&') return `${this.toStr(lv)}${this.toStr(rv)}`
    if (['=', '<>', '<', '>', '<=', '>='].includes(op)) {
      const a = typeof lv === 'string' || typeof rv === 'string' ? this.toStr(lv) : this.num(lv)
      const b = typeof lv === 'string' || typeof rv === 'string' ? this.toStr(rv) : this.num(rv)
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

  private toStr(v: CellValue): string {
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
    return String(v)
  }

  private evalFn(node: Extract<Node, { k: 'fn' }>, sheet: string): CellValue {
    const name = node.name
    const nums = () => node.args.flatMap((a) => this.flatten(a, sheet)).map((v) => this.num(v))
    const first = () => this.evalNode(node.args[0], sheet)
    switch (name) {
      case 'SUM': return nums().reduce((a, b) => a + b, 0)
      case 'PRODUCT': return nums().reduce((a, b) => a * b, 1)
      case 'AVERAGE': { const n = nums(); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : 0 }
      case 'COUNT': return node.args.flatMap((a) => this.flatten(a, sheet)).filter((v) => typeof v === 'number').length
      case 'MIN': return Math.min(...nums())
      case 'MAX': return Math.max(...nums())
      case 'ABS': return Math.abs(this.num(first()))
      case 'ROUND': { const x = this.num(first()); const d = this.num(this.evalNode(node.args[1], sheet)); const f = 10 ** d; return Math.round(x * f) / f }
      case 'ROUNDUP': { const x = this.num(first()); const d = this.num(this.evalNode(node.args[1], sheet)); const f = 10 ** d; return Math.ceil(x * f) / f }
      case 'ROUNDDOWN': { const x = this.num(first()); const d = this.num(this.evalNode(node.args[1], sheet)); const f = 10 ** d; return Math.floor(x * f) / f }
      case 'IF': return this.truthy(first()) ? this.evalNode(node.args[1], sheet) : (node.args[2] ? this.evalNode(node.args[2], sheet) : false)
      case 'AND': return node.args.every((a) => this.truthy(this.evalNode(a, sheet)))
      case 'OR': return node.args.some((a) => this.truthy(this.evalNode(a, sheet)))
      case 'NOT': return !this.truthy(first())
      case 'SUMPRODUCT': {
        const cols = node.args.map((a) => this.flatten(a, sheet).map((v) => this.num(v)))
        const len = Math.min(...cols.map((c) => c.length))
        let total = 0
        for (let i = 0; i < len; i++) total += cols.reduce((p, c) => p * c[i], 1)
        return total
      }
      case 'IFERROR': { const v = first(); return typeof v === 'string' && v.startsWith('#') ? this.evalNode(node.args[1], sheet) : v }
    }
    return '#NAME?'
  }

  private truthy(v: CellValue): boolean {
    if (typeof v === 'boolean') return v
    if (typeof v === 'number') return v !== 0
    return v !== '' && v.toUpperCase() !== 'FALSE'
  }
}
