// ===========================================================================
// Spreadsheet — a lightweight Excel-style grid with the basic features:
//   • column (A, B, …) + row (1, 2, …) headers, frozen on scroll;
//   • click to select a cell, double-click or type to edit;
//   • a formula bar bound to the active cell;
//   • Enter / Tab / arrow-key navigation, Esc to cancel;
//   • multiple sheets via tabs;
//   • a toolbar to add / remove rows & columns and format the selected cell
//     (bold, text colour, fill colour).
// Formulas are evaluated by WorkbookEngine. Which cells are editable and how
// numbers display are controlled by the host via props.
//
// NOTE on structure & formatting: the host sheets are a live projection of a
// domain record and their formulas reference fixed cells, so deleting a computed
// row/column would break the calculation. Added rows/columns are therefore
// appended as free (scratch) cells beyond the computed area, and "remove" pops
// the last appended one. Cell formatting and appended-cell content are kept as a
// local overlay on top of the projection — they live for as long as the workbook
// is open.
// ===========================================================================
import { useMemo, useRef, useState } from 'react'
import { Button, Tooltip } from 'antd'
import {
  BoldOutlined, ClearOutlined, DeleteColumnOutlined, DeleteRowOutlined,
  InsertRowBelowOutlined, InsertRowRightOutlined,
} from '@ant-design/icons'
import { WorkbookEngine, makeAddr, numToCol, type WorkbookSheet } from './formula'

export type ColFormat = 'currency' | 'percent' | 'number' | 'int' | 'text'

interface CellFmt { bold?: boolean; color?: string; bg?: string }

interface Props {
  sheets: WorkbookSheet[]
  onCellChange: (sheet: string, addr: string, raw: string) => void
  readOnly?: boolean
  /** Whether a given cell may be edited (default: any cell when not readOnly). */
  isEditable?: (sheet: string, addr: string) => boolean
  /** Display format for a column of a sheet (applied to numeric values). */
  colFormat?: (sheet: string, col: number) => ColFormat
  height?: number
}

function fmt(value: number, f: ColFormat): string {
  switch (f) {
    case 'currency': return `₱${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    case 'percent': return `${(value * 100).toFixed(1)}%`
    case 'int': return Math.round(value).toLocaleString()
    case 'number': return value.toLocaleString(undefined, { maximumFractionDigits: 2 })
    case 'text': return String(value)
  }
}

export function Spreadsheet({ sheets, onCellChange, readOnly, isEditable, colFormat, height = 460 }: Props) {
  const [activeSheet, setActiveSheet] = useState(sheets[0]?.name ?? '')
  const [sel, setSel] = useState<{ col: number; row: number }>({ col: 1, row: 1 })       // anchor / active cell
  const [selEnd, setSelEnd] = useState<{ col: number; row: number }>({ col: 1, row: 1 }) // other corner of the range
  const [editing, setEditing] = useState(false)
  const [editText, setEditText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const draggingRef = useRef(false)

  // ---- Overlay state (presentation only; not written to the domain record) ---
  const [fmtMap, setFmtMap] = useState<Record<string, CellFmt>>({})      // "Sheet!A1" -> format
  const [extraRows, setExtraRows] = useState<Record<string, number>>({}) // appended rows per sheet
  const [extraCols, setExtraCols] = useState<Record<string, number>>({}) // appended cols per sheet
  const [extraCells, setExtraCells] = useState<Record<string, string>>({}) // "Sheet!A1" -> raw (appended region)
  const [colW, setColW] = useState<Record<string, number>>({})           // "Sheet!col" -> width px
  const [rowH, setRowH] = useState<Record<string, number>>({})           // "Sheet!row" -> height px
  const resizeRef = useRef<{ type: 'col' | 'row'; idx: number; start: number; startSize: number } | null>(null)

  // Added (free-form) pages + display-name overrides. Built-in sheets keep their
  // real name (formulas reference it) and only get a display label.
  const [extraSheets, setExtraSheets] = useState<WorkbookSheet[]>([])
  const [labels, setLabels] = useState<Record<string, string>>({})       // realName -> display label
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')

  const allSheets = useMemo(() => [...sheets, ...extraSheets], [sheets, extraSheets])
  const sheet = allSheets.find((s) => s.name === activeSheet) ?? allSheets[0]
  const engine = useMemo(() => new WorkbookEngine(allSheets), [allSheets])

  if (!sheet) return null

  const isCustomSheet = extraSheets.some((s) => s.name === sheet.name)
  const labelOf = (name: string) => labels[name] ?? name

  const addedRows = extraRows[sheet.name] ?? 0
  const addedCols = extraCols[sheet.name] ?? 0
  const totalRows = sheet.rows + addedRows
  const totalCols = sheet.cols + addedCols

  const isExtra = (col: number, row: number) => col > sheet.cols || row > sheet.rows
  const keyOf = (col: number, row: number) => `${sheet.name}!${makeAddr(col, row)}`

  const DEFAULT_W = 110
  const DEFAULT_H = 26
  const colWidth = (col: number) => colW[`${sheet.name}!${col}`] ?? DEFAULT_W
  const rowHeight = (row: number) => rowH[`${sheet.name}!${row}`] ?? DEFAULT_H

  // ---- Column / row resizing (drag the header border) ----------------------
  const onResizeMove = (e: MouseEvent) => {
    const r = resizeRef.current
    if (!r) return
    if (r.type === 'col') {
      const w = Math.max(40, r.startSize + (e.clientX - r.start))
      setColW((m) => ({ ...m, [`${sheet.name}!${r.idx}`]: w }))
    } else {
      const h = Math.max(20, r.startSize + (e.clientY - r.start))
      setRowH((m) => ({ ...m, [`${sheet.name}!${r.idx}`]: h }))
    }
  }
  const onResizeUp = () => {
    resizeRef.current = null
    window.removeEventListener('mousemove', onResizeMove)
    window.removeEventListener('mouseup', onResizeUp)
  }
  const startResize = (e: React.MouseEvent, type: 'col' | 'row', idx: number) => {
    e.preventDefault(); e.stopPropagation()
    resizeRef.current = { type, idx, start: type === 'col' ? e.clientX : e.clientY, startSize: type === 'col' ? colWidth(idx) : rowHeight(idx) }
    window.addEventListener('mousemove', onResizeMove)
    window.addEventListener('mouseup', onResizeUp)
  }

  const canEdit = (col: number, row: number) => {
    if (readOnly) return false
    if (isCustomSheet) return true // added pages are entirely free-form
    if (isExtra(col, row)) return true // appended scratch cells are freely editable
    const addr = makeAddr(col, row)
    return isEditable ? isEditable(sheet.name, addr) : true
  }

  const rawOf = (col: number, row: number) => {
    if (isCustomSheet) return sheet.cells[makeAddr(col, row)] ?? ''
    return isExtra(col, row) ? (extraCells[keyOf(col, row)] ?? '') : (sheet.cells[makeAddr(col, row)] ?? '')
  }

  const displayOf = (col: number, row: number) => {
    if (!isCustomSheet && isExtra(col, row)) return extraCells[keyOf(col, row)] ?? ''
    const v = engine.value(sheet.name, makeAddr(col, row))
    if (typeof v === 'number') return v === 0 && rawOf(col, row) === '' ? '' : fmt(v, colFormat?.(sheet.name, col) ?? 'number')
    return String(v)
  }

  const startEdit = (col: number, row: number, seed?: string) => {
    if (!canEdit(col, row)) return
    setSel({ col, row })
    setSelEnd({ col, row })
    setEditing(true)
    setEditText(seed ?? rawOf(col, row))
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  const writeCell = (col: number, row: number, raw: string) => {
    const addr = makeAddr(col, row)
    if (isCustomSheet) setExtraSheets((xs) => xs.map((s) => s.name === sheet.name ? { ...s, cells: { ...s.cells, [addr]: raw } } : s))
    else if (isExtra(col, row)) setExtraCells((m) => ({ ...m, [keyOf(col, row)]: raw }))
    else onCellChange(sheet.name, addr, raw)
  }

  const commit = (move?: 'down' | 'right') => {
    if (editing) writeCell(sel.col, sel.row, editText)
    setEditing(false)
    if (move === 'down') { const n = { col: sel.col, row: Math.min(totalRows, sel.row + 1) }; setSel(n); setSelEnd(n) }
    if (move === 'right') { const n = { col: Math.min(totalCols, sel.col + 1), row: sel.row }; setSel(n); setSelEnd(n) }
  }

  // ---- Range selection + clipboard -----------------------------------------
  const range = {
    c1: Math.min(sel.col, selEnd.col), c2: Math.max(sel.col, selEnd.col),
    r1: Math.min(sel.row, selEnd.row), r2: Math.max(sel.row, selEnd.row),
  }
  const inRange = (col: number, row: number) => col >= range.c1 && col <= range.c2 && row >= range.r1 && row <= range.r2
  const hasRange = range.c1 !== range.c2 || range.r1 !== range.r2
  const clampC = (c: number) => Math.max(1, Math.min(totalCols, c))
  const clampR = (r: number) => Math.max(1, Math.min(totalRows, r))
  const moveSel = (dc: number, dr: number, extend: boolean) => {
    if (extend) setSelEnd({ col: clampC(selEnd.col + dc), row: clampR(selEnd.row + dr) })
    else { const n = { col: clampC(sel.col + dc), row: clampR(sel.row + dr) }; setSel(n); setSelEnd(n) }
  }
  // Begin a mouse drag-selection (or shift-click to extend from the anchor).
  const beginDrag = (col: number, row: number, shift: boolean) => {
    if (editing) commit()
    if (shift) setSelEnd({ col, row })
    else { setSel({ col, row }); setSelEnd({ col, row }) }
    draggingRef.current = true
    const up = () => { draggingRef.current = false; window.removeEventListener('mouseup', up) }
    window.addEventListener('mouseup', up)
  }

  // Raw value for the clipboard — the typed value / formula when present, else
  // the displayed (computed) value so numbers copy out as readable text.
  const clipText = (col: number, row: number) => { const raw = rawOf(col, row); return raw !== '' ? raw : displayOf(col, row) }
  const copyRange = () => {
    const lines: string[] = []
    for (let row = range.r1; row <= range.r2; row++) {
      const cols: string[] = []
      for (let col = range.c1; col <= range.c2; col++) cols.push(clipText(col, row))
      lines.push(cols.join('\t'))
    }
    navigator.clipboard?.writeText(lines.join('\n')).catch(() => {})
  }
  const pasteRange = async () => {
    if (readOnly) return
    let text = ''
    try { text = await navigator.clipboard.readText() } catch { return }
    if (!text) return
    const rows = text.replace(/\r\n?/g, '\n').split('\n')
    if (rows.length > 1 && rows[rows.length - 1] === '') rows.pop()
    rows.forEach((line, dr) => line.split('\t').forEach((val, dc) => {
      const col = sel.col + dc, row = sel.row + dr
      if (col <= totalCols && row <= totalRows && canEdit(col, row)) writeCell(col, row, val)
    }))
  }
  const clearRange = () => {
    for (let row = range.r1; row <= range.r2; row++)
      for (let col = range.c1; col <= range.c2; col++)
        if (canEdit(col, row)) writeCell(col, row, '')
  }

  const onGridKey = (e: React.KeyboardEvent) => {
    if (editing) {
      if (e.key === 'Enter') { e.preventDefault(); commit('down') }
      else if (e.key === 'Tab') { e.preventDefault(); commit('right') }
      else if (e.key === 'Escape') { e.preventDefault(); setEditing(false) }
      return
    }
    const mod = e.metaKey || e.ctrlKey
    if (mod && (e.key === 'c' || e.key === 'C')) { e.preventDefault(); copyRange() }
    else if (mod && (e.key === 'v' || e.key === 'V')) { e.preventDefault(); void pasteRange() }
    else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); startEdit(sel.col, sel.row) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSel(0, -1, e.shiftKey) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); moveSel(0, 1, e.shiftKey) }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); moveSel(-1, 0, e.shiftKey) }
    else if (e.key === 'ArrowRight') { e.preventDefault(); moveSel(1, 0, e.shiftKey) }
    else if (e.key === 'Tab') { e.preventDefault(); moveSel(1, 0, false) }
    else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); clearRange() }
    else if (e.key.length === 1 && !mod) { startEdit(sel.col, sel.row, e.key) }
  }

  // ---- Structure + formatting actions (operate on the active sheet / cell) ---
  const bump = (set: React.Dispatch<React.SetStateAction<Record<string, number>>>, delta: number) =>
    set((m) => ({ ...m, [sheet.name]: Math.max(0, (m[sheet.name] ?? 0) + delta) }))
  const addRow = () => bump(setExtraRows, +1)
  const removeRow = () => bump(setExtraRows, -1)
  const addCol = () => bump(setExtraCols, +1)
  const removeCol = () => bump(setExtraCols, -1)

  // ---- Pages (tabs): add a new free-form page, rename any page -------------
  const addSheet = () => {
    const taken = new Set(allSheets.map((s) => s.name))
    let n = extraSheets.length + 1
    let name = `Page ${n}`
    while (taken.has(name)) { n++; name = `Page ${n}` }
    setExtraSheets((xs) => [...xs, { name, rows: 20, cols: 8, cells: {} }])
    setActiveSheet(name); setSel({ col: 1, row: 1 }); setEditing(false)
  }
  const sheetIsCustom = (name: string) => extraSheets.some((s) => s.name === name)
  const stripSheet = <T,>(m: Record<string, T>, name: string): Record<string, T> =>
    Object.fromEntries(Object.entries(m).filter(([k]) => !k.startsWith(`${name}!`)))
  const deleteSheet = (name: string) => {
    setExtraSheets((xs) => xs.filter((s) => s.name !== name))
    setFmtMap((m) => stripSheet(m, name)); setExtraCells((m) => stripSheet(m, name))
    setColW((m) => stripSheet(m, name)); setRowH((m) => stripSheet(m, name))
    setExtraRows((m) => { const n = { ...m }; delete n[name]; return n })
    setExtraCols((m) => { const n = { ...m }; delete n[name]; return n })
    setLabels((m) => { const n = { ...m }; delete n[name]; return n })
    if (activeSheet === name) { setActiveSheet(sheets[0]?.name ?? ''); setSel({ col: 1, row: 1 }); setEditing(false) }
  }
  const startRename = (name: string) => { setRenaming(name); setRenameText(labelOf(name)) }
  const commitRename = () => {
    if (renaming) {
      const label = renameText.trim()
      setLabels((m) => { const n = { ...m }; if (!label || label === renaming) delete n[renaming]; else n[renaming] = label; return n })
    }
    setRenaming(null)
  }

  const curKey = keyOf(sel.col, sel.row)
  const curFmt = fmtMap[curKey] ?? {}
  const patchFmt = (patch: CellFmt) => setFmtMap((m) => ({ ...m, [curKey]: { ...(m[curKey] ?? {}), ...patch } }))
  const clearFmt = () => setFmtMap((m) => { const n = { ...m }; delete n[curKey]; return n })

  const selAddr = makeAddr(sel.col, sel.row)
  const selLabel = hasRange ? `${makeAddr(range.c1, range.r1)}:${makeAddr(range.c2, range.r2)}` : selAddr
  const selEditable = canEdit(sel.col, sel.row)

  const ROW_HEAD_W = 40
  const tableWidth = ROW_HEAD_W + Array.from({ length: totalCols }, (_, i) => colWidth(i + 1)).reduce((a, b) => a + b, 0)
  const resizeHandle: React.CSSProperties = { position: 'absolute', userSelect: 'none', zIndex: 5 }

  const th: React.CSSProperties = { background: '#f4f6f8', border: '1px solid #d9d9d9', fontSize: 11, color: '#666', fontWeight: 600, textAlign: 'center', padding: '2px 6px', position: 'sticky', zIndex: 2 }
  const rowHead: React.CSSProperties = { ...th, left: 0, zIndex: 3, width: ROW_HEAD_W, minWidth: ROW_HEAD_W }
  const divider: React.CSSProperties = { width: 1, height: 20, background: '#e2e2e2', margin: '0 2px' }
  const swatch: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: '#555' }
  const colorInput: React.CSSProperties = { width: 24, height: 24, padding: 0, border: '1px solid #d9d9d9', borderRadius: 4, cursor: 'pointer', background: 'none' }

  return (
    <div>
      {/* Toolbar: structure + formatting */}
      {!readOnly && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
          <Tooltip title="Add row below"><Button size="small" icon={<InsertRowBelowOutlined />} onClick={addRow} /></Tooltip>
          <Tooltip title="Remove last added row"><Button size="small" icon={<DeleteRowOutlined />} disabled={addedRows === 0} onClick={removeRow} /></Tooltip>
          <Tooltip title="Add column"><Button size="small" icon={<InsertRowRightOutlined />} onClick={addCol} /></Tooltip>
          <Tooltip title="Remove last added column"><Button size="small" icon={<DeleteColumnOutlined />} disabled={addedCols === 0} onClick={removeCol} /></Tooltip>
          <span style={divider} />
          <Tooltip title="Bold">
            <Button size="small" type={curFmt.bold ? 'primary' : 'default'} icon={<BoldOutlined />} onClick={() => patchFmt({ bold: !curFmt.bold })} />
          </Tooltip>
          <label style={swatch}>
            <span>Text</span>
            <input type="color" style={colorInput} value={curFmt.color ?? '#1f1f1f'} onChange={(e) => patchFmt({ color: e.target.value })} />
          </label>
          <label style={swatch}>
            <span>Fill</span>
            <input type="color" style={colorInput} value={curFmt.bg ?? '#ffffff'} onChange={(e) => patchFmt({ bg: e.target.value })} />
          </label>
          <Tooltip title="Clear formatting on this cell"><Button size="small" icon={<ClearOutlined />} onClick={clearFmt} /></Tooltip>
          <span style={{ marginLeft: 'auto', fontSize: 12, color: '#999' }}>
            Selected {selLabel} · drag to select a range · ⌘/Ctrl+C / ⌘/Ctrl+V to copy &amp; paste
          </span>
        </div>
      )}

      {/* Formula bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ minWidth: 48, fontWeight: 600, fontSize: 13, fontFamily: 'monospace', color: '#555' }}>{selAddr}</span>
        <span style={{ color: '#bbb' }}>ƒx</span>
        <input
          value={editing ? editText : rawOf(sel.col, sel.row)}
          readOnly={!selEditable}
          placeholder={selEditable ? 'Enter a value or =formula' : 'Computed cell (read-only)'}
          onChange={(e) => { if (!editing) { setEditing(true) } setEditText(e.target.value) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit('down') } else if (e.key === 'Escape') setEditing(false) }}
          onBlur={() => editing && commit()}
          style={{ flex: 1, border: '1px solid #d9d9d9', borderRadius: 4, padding: '4px 8px', fontSize: 13, fontFamily: 'monospace', background: selEditable ? '#fff' : '#fafafa' }}
        />
      </div>

      {/* Sheet tabs — click to switch, double-click to rename, + to add a page */}
      <div style={{ display: 'flex', gap: 2, marginBottom: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        {allSheets.map((s) => renaming === s.name ? (
          <input key={s.name} autoFocus value={renameText}
            onChange={(e) => setRenameText(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitRename() } else if (e.key === 'Escape') setRenaming(null) }}
            style={{ padding: '4px 8px', fontSize: 12, border: '1px solid #1a4e8a', borderRadius: '6px 6px 0 0', width: 120, outline: 'none' }} />
        ) : (
          <button key={s.name} type="button"
            onClick={() => { setActiveSheet(s.name); setSel({ col: 1, row: 1 }); setEditing(false) }}
            onDoubleClick={() => { if (!readOnly) startRename(s.name) }}
            title={readOnly ? undefined : 'Double-click to rename'}
            style={{
              padding: '4px 12px', fontSize: 12, border: '1px solid #e2e2e2', borderBottom: 'none',
              borderRadius: '6px 6px 0 0', cursor: 'pointer',
              background: s.name === activeSheet ? '#fff' : '#f2f3f5',
              fontWeight: s.name === activeSheet ? 600 : 500,
              color: s.name === activeSheet ? '#1a4e8a' : '#555',
            }}>
            {labelOf(s.name)}
            {!readOnly && sheetIsCustom(s.name) && (
              <span role="button" aria-label={`Delete ${labelOf(s.name)}`} title="Delete page"
                onClick={(e) => { e.stopPropagation(); deleteSheet(s.name) }}
                style={{ marginLeft: 8, color: '#b0b4ba', fontWeight: 700, cursor: 'pointer' }}>×</span>
            )}
          </button>
        ))}
        {!readOnly && (
          <Tooltip title="Add page">
            <button type="button" onClick={addSheet} aria-label="Add page"
              style={{
                padding: '4px 11px', fontSize: 15, lineHeight: 1, border: '1px dashed #cfd4da', borderBottom: 'none',
                borderRadius: '6px 6px 0 0', cursor: 'pointer', background: '#fafbfc', color: '#1a4e8a',
              }}>
              +
            </button>
          </Tooltip>
        )}
      </div>

      {/* Grid */}
      <div tabIndex={0} onKeyDown={onGridKey}
        style={{ overflow: 'auto', maxHeight: height, border: '1px solid #d9d9d9', borderRadius: 6, outline: 'none' }}>
        <table style={{ borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed', width: tableWidth }}>
          <thead>
            <tr>
              <th style={{ ...rowHead, top: 0, zIndex: 4 }} />
              {Array.from({ length: totalCols }, (_, i) => {
                const col = i + 1
                return (
                  <th key={i} style={{ ...th, top: 0, width: colWidth(col), color: col > sheet.cols ? '#9aa' : '#666' }}>
                    {numToCol(col)}
                    <div onMouseDown={(e) => startResize(e, 'col', col)}
                      style={{ ...resizeHandle, top: 0, right: 0, width: 6, height: '100%', cursor: 'col-resize' }} />
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: totalRows }, (_, r) => {
              const row = r + 1
              return (
                <tr key={row}>
                  <th style={{ ...rowHead, height: rowHeight(row), color: row > sheet.rows ? '#9aa' : '#666' }}>
                    {row}
                    <div onMouseDown={(e) => startResize(e, 'row', row)}
                      style={{ ...resizeHandle, left: 0, bottom: 0, height: 6, width: '100%', cursor: 'row-resize' }} />
                  </th>
                  {Array.from({ length: totalCols }, (_, c) => {
                    const col = c + 1
                    const active = sel.col === col && sel.row === row
                    const isEditing = active && editing
                    const selected = inRange(col, row)
                    const editableHere = canEdit(col, row)
                    const extra = isExtra(col, row)
                    const numVal = extra ? null : engine.value(sheet.name, makeAddr(col, row))
                    const isNum = typeof numVal === 'number'
                    const cf = fmtMap[keyOf(col, row)] ?? {}
                    const baseBg = extra ? '#fcfcfd' : (editableHere ? '#fff' : '#fbfbfb')
                    const baseColor = editableHere ? '#1f1f1f' : '#333'
                    const rangeBg = selected && !active && !cf.bg ? '#e8f1fb' : undefined
                    return (
                      <td key={col}
                        onMouseDown={(e) => beginDrag(col, row, e.shiftKey)}
                        onMouseEnter={() => { if (draggingRef.current) setSelEnd({ col, row }) }}
                        onDoubleClick={() => startEdit(col, row)}
                        style={{
                          border: active ? '2px solid #2b6cb0' : (selected ? '1px solid #93b4d8' : '1px solid #eee'),
                          padding: isEditing ? 0 : '3px 8px',
                          fontSize: 13, width: colWidth(col), height: rowHeight(row), cursor: 'cell',
                          textAlign: isNum ? 'right' : 'left',
                          fontVariantNumeric: 'tabular-nums',
                          userSelect: 'none',
                          fontWeight: cf.bold ? 700 : undefined,
                          background: cf.bg ?? rangeBg ?? baseBg,
                          color: cf.color ?? baseColor,
                          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                        }}>
                        {isEditing ? (
                          <input ref={inputRef} value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                            onBlur={() => commit()}
                            style={{ width: '100%', border: 'none', outline: 'none', padding: '3px 8px', fontSize: 13, fontFamily: 'monospace' }} />
                        ) : (
                          displayOf(col, row)
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
