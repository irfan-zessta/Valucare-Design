// ===========================================================================
// WorkbookGrid — a windowed, Excel-style grid for the embedded WeSupport sheets.
//
// Sheets run to ~1,300 rows, so rows are virtualized (only the visible window is
// rendered); columns (≤26) are rendered in full. Features: column-letter + row-
// number headers (frozen), a frozen identifying column, single + range cell
// selection, a cell-address box, a formula bar, keyboard navigation, resizable
// columns, find-in-sheet, and per-cell kind cues (tint + a corner glyph, so the
// four cell kinds read without relying on colour alone). Only "input" cells
// (numeric literals, no formula) are editable; everything else is read-only here
// and can be changed through the inspector's controlled override.
// ===========================================================================
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Input, Tooltip } from 'antd'
import { LeftOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons'
import { WsEngine } from '../../domain/wesupport/engine'
import {
  cellKind, isEditableKind, KIND_META, numToCol, parseAddr, type WsSheet,
} from '../../domain/wesupport/model'

const ROW_H = 22
const ROW_HEAD_W = 46
const DEFAULT_COL_W = 104

interface Props {
  sheet: WsSheet
  engine: WsEngine
  /** Returns the override record for a cell on this sheet, if any. */
  overrideOf: (addr: string) => { isInput?: boolean } | undefined
  readOnly: boolean
  selected: string
  onSelect: (addr: string) => void
  onEditInput: (addr: string, raw: string) => void
  /** Frozen identifying columns (left), e.g. 1 freezes column A. */
  frozenCols?: number
  height?: number
}

export function WorkbookGrid({
  sheet, engine, overrideOf, readOnly, selected, onSelect, onEditInput, frozenCols = 1, height = 520,
}: Props) {
  const sel = parseAddr(selected) ?? { col: 1, row: 1 }
  const [anchor, setAnchor] = useState(sel) // range anchor
  const [editing, setEditing] = useState(false)
  const [editText, setEditText] = useState('')
  const [scrollTop, setScrollTop] = useState(0)
  const [viewport, setViewport] = useState(height)
  const [colW, setColW] = useState<Record<number, number>>({})
  const [find, setFind] = useState('')
  const [findIdx, setFindIdx] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const editRef = useRef<HTMLInputElement>(null)
  const resizeRef = useRef<{ col: number; startX: number; startW: number } | null>(null)

  const cols = sheet.cols
  const rows = sheet.rows
  const widthOf = (c: number) => colW[c] ?? DEFAULT_COL_W
  const colX = useMemo(() => {
    const xs = [0]
    for (let c = 1; c <= cols; c++) xs[c] = xs[c - 1] + widthOf(c)
    return xs
  }, [cols, colW]) // eslint-disable-line react-hooks/exhaustive-deps
  const bodyW = colX[cols] ?? 0
  const totalBodyH = rows * ROW_H

  // --- Virtualization window ------------------------------------------------
  const first = Math.max(1, Math.floor(scrollTop / ROW_H) - 4)
  const last = Math.min(rows, Math.ceil((scrollTop + viewport) / ROW_H) + 4)

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = () => { setScrollTop(el.scrollTop); setViewport(el.clientHeight) }
    update()
    el.addEventListener('scroll', update)
    return () => el.removeEventListener('scroll', update)
  }, [sheet.name])

  const scrollToCell = (col: number, row: number) => {
    const el = scrollRef.current
    if (!el) return
    const top = (row - 1) * ROW_H
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight
    const x = colX[col - 1]
    const frozenW = ROW_HEAD_W + (frozenCols ? colX[frozenCols] : 0)
    if (x < el.scrollLeft + frozenW) el.scrollLeft = Math.max(0, x - frozenW)
    else if (x + widthOf(col) > el.scrollLeft + el.clientWidth) el.scrollLeft = x + widthOf(col) - el.clientWidth
  }

  const select = (col: number, row: number, extend = false) => {
    const addr = `${numToCol(col)}${row}`
    onSelect(addr)
    if (!extend) setAnchor({ col, row })
    setEditing(false)
    scrollToCell(col, row)
  }

  // --- Editing --------------------------------------------------------------
  const kindAt = (col: number, row: number) => {
    const addr = `${numToCol(col)}${row}`
    return cellKind(sheet.cells[addr], overrideOf(addr))
  }
  const editableAt = (col: number, row: number) => !readOnly && isEditableKind(kindAt(col, row))

  const startEdit = (seed?: string) => {
    if (!editableAt(sel.col, sel.row)) return
    const addr = `${numToCol(sel.col)}${sel.row}`
    setEditText(seed ?? String(engine.value(addr)))
    setEditing(true)
    setTimeout(() => editRef.current?.focus(), 0)
  }
  const commitEdit = (move?: [number, number]) => {
    if (editing) onEditInput(`${numToCol(sel.col)}${sel.row}`, editText)
    setEditing(false)
    if (move) select(Math.min(cols, Math.max(1, sel.col + move[0])), Math.min(rows, Math.max(1, sel.row + move[1])))
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (editing) {
      if (e.key === 'Enter') { e.preventDefault(); commitEdit([0, 1]) }
      else if (e.key === 'Tab') { e.preventDefault(); commitEdit([1, 0]) }
      else if (e.key === 'Escape') { e.preventDefault(); setEditing(false) }
      return
    }
    const ext = e.shiftKey
    if (e.key === 'ArrowUp') { e.preventDefault(); select(sel.col, Math.max(1, sel.row - 1), ext) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); select(sel.col, Math.min(rows, sel.row + 1), ext) }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); select(Math.max(1, sel.col - 1), sel.row, ext) }
    else if (e.key === 'ArrowRight') { e.preventDefault(); select(Math.min(cols, sel.col + 1), sel.row, ext) }
    else if (e.key === 'Tab') { e.preventDefault(); select(Math.min(cols, sel.col + 1), sel.row) }
    else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); startEdit() }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && editableAt(sel.col, sel.row)) { e.preventDefault(); onEditInput(`${numToCol(sel.col)}${sel.row}`, '') }
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && editableAt(sel.col, sel.row)) startEdit(e.key)
  }

  // --- Column resize --------------------------------------------------------
  const onResizeMove = (e: MouseEvent) => {
    const r = resizeRef.current
    if (!r) return
    setColW((m) => ({ ...m, [r.col]: Math.max(44, r.startW + (e.clientX - r.startX)) }))
  }
  const onResizeUp = () => {
    resizeRef.current = null
    window.removeEventListener('mousemove', onResizeMove)
    window.removeEventListener('mouseup', onResizeUp)
  }
  const startResize = (e: React.MouseEvent, col: number) => {
    e.preventDefault(); e.stopPropagation()
    resizeRef.current = { col, startX: e.clientX, startW: widthOf(col) }
    window.addEventListener('mousemove', onResizeMove)
    window.addEventListener('mouseup', onResizeUp)
  }

  // --- Find in sheet --------------------------------------------------------
  const matches = useMemo(() => {
    const q = find.trim().toLowerCase()
    if (!q) return [] as { col: number; row: number }[]
    const out: { col: number; row: number }[] = []
    for (const [addr, cell] of Object.entries(sheet.cells)) {
      const hay = `${engine.display(addr)} ${cell.f ?? ''}`.toLowerCase()
      if (hay.includes(q)) { const p = parseAddr(addr); if (p) out.push(p) }
      if (out.length > 2000) break
    }
    out.sort((a, b) => a.row - b.row || a.col - b.col)
    return out
  }, [find, sheet.name]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setFindIdx(0) }, [find])
  const gotoMatch = (i: number) => {
    if (!matches.length) return
    const n = ((i % matches.length) + matches.length) % matches.length
    setFindIdx(n)
    const m = matches[n]
    select(m.col, m.row)
  }
  const matchSet = useMemo(() => new Set(matches.map((m) => `${m.col},${m.row}`)), [matches])

  const inRange = (col: number, row: number) => {
    const c1 = Math.min(anchor.col, sel.col); const c2 = Math.max(anchor.col, sel.col)
    const r1 = Math.min(anchor.row, sel.row); const r2 = Math.max(anchor.row, sel.row)
    return col >= c1 && col <= c2 && row >= r1 && row <= r2
  }
  const rangeLabel = (anchor.col !== sel.col || anchor.row !== sel.row)
    ? `${numToCol(Math.min(anchor.col, sel.col))}${Math.min(anchor.row, sel.row)}:${numToCol(Math.max(anchor.col, sel.col))}${Math.max(anchor.row, sel.row)}`
    : selected

  // --- Render ---------------------------------------------------------------
  const th: React.CSSProperties = { boxSizing: 'border-box', background: '#f4f6f8', borderRight: '1px solid #e2e5e9', borderBottom: '1px solid #d9dde2', fontSize: 11, color: '#6b7280', fontWeight: 600, textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }
  const selAddr = `${numToCol(sel.col)}${sel.row}`
  const selEditable = editableAt(sel.col, sel.row)
  const rawOfSel = engine.cell(selAddr)
  const formulaBarText = editing ? editText : (engine.isOverridden(selAddr) ? String(engine.value(selAddr)) : (rawOfSel?.f ? `=${rawOfSel.f}` : String(rawOfSel?.v ?? '')))

  const visRows: number[] = []
  for (let r = first; r <= last; r++) visRows.push(r)

  return (
    <div style={{ border: '1px solid #d9dde2', borderRadius: 8, overflow: 'hidden', background: '#fff' }}>
      {/* Address + formula bar + find */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', borderBottom: '1px solid #eef0f2' }}>
        <span style={{ minWidth: 72, padding: '3px 6px', fontFamily: 'monospace', fontSize: 12, fontWeight: 600, color: '#374151', background: '#f4f6f8', borderRadius: 4, textAlign: 'center' }}>{rangeLabel}</span>
        <span style={{ color: '#c0c4ca', fontStyle: 'italic' }}>ƒx</span>
        <input
          value={formulaBarText}
          readOnly={!selEditable}
          placeholder={selEditable ? 'Value' : 'Read-only (calculated / linked) — use Override to change'}
          onChange={(e) => { if (!editing) setEditing(true); setEditText(e.target.value) }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitEdit() } else if (e.key === 'Escape') setEditing(false) }}
          onBlur={() => editing && commitEdit()}
          style={{ flex: 1, border: '1px solid #e2e5e9', borderRadius: 4, padding: '4px 8px', fontSize: 12.5, fontFamily: 'monospace', background: selEditable ? '#fff' : '#fafbfc', color: '#374151' }}
        />
        <Input
          size="small" allowClear prefix={<SearchOutlined style={{ color: '#aab' }} />}
          placeholder="Find" value={find} style={{ width: 150 }}
          onChange={(e) => setFind(e.target.value)}
          onPressEnter={() => gotoMatch(findIdx + 1)}
        />
        {find.trim() && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 11, color: '#6b7280' }}>
            <span style={{ minWidth: 48, textAlign: 'center' }}>{matches.length ? `${findIdx + 1}/${matches.length}` : '0'}</span>
            <Tooltip title="Previous"><LeftOutlined onClick={() => gotoMatch(findIdx - 1)} style={{ cursor: 'pointer', padding: 2 }} /></Tooltip>
            <Tooltip title="Next"><RightOutlined onClick={() => gotoMatch(findIdx + 1)} style={{ cursor: 'pointer', padding: 2 }} /></Tooltip>
          </span>
        )}
      </div>

      {/* Scroll container */}
      <div
        ref={scrollRef} tabIndex={0} onKeyDown={onKey}
        style={{ position: 'relative', overflow: 'auto', height, outline: 'none' }}
      >
        <div style={{ width: ROW_HEAD_W + bodyW, position: 'relative' }}>
          {/* Column header (frozen top) */}
          <div style={{ display: 'flex', position: 'sticky', top: 0, zIndex: 6, height: ROW_H }}>
            <div style={{ ...th, width: ROW_HEAD_W, minWidth: ROW_HEAD_W, position: 'sticky', left: 0, zIndex: 7 }} />
            {Array.from({ length: cols }, (_, i) => {
              const col = i + 1
              const frozen = col <= frozenCols
              return (
                <div key={col} style={{ ...th, width: widthOf(col), minWidth: widthOf(col), ...(frozen ? { position: 'sticky', left: ROW_HEAD_W + colX[col - 1], zIndex: 7 } : {}) }}>
                  {numToCol(col)}
                  <div onMouseDown={(e) => startResize(e, col)}
                    style={{ position: 'absolute', top: 0, right: 0, width: 6, height: '100%', cursor: 'col-resize' }} />
                </div>
              )
            })}
          </div>

          {/* Body (virtualized rows) */}
          <div style={{ position: 'relative', height: totalBodyH }}>
            {visRows.map((row) => (
              <div key={row} style={{ position: 'absolute', top: (row - 1) * ROW_H, left: 0, height: ROW_H, display: 'flex' }}>
                {/* row number (frozen left) */}
                <div style={{ ...th, width: ROW_HEAD_W, minWidth: ROW_HEAD_W, position: 'sticky', left: 0, zIndex: 4, background: row === sel.row ? '#eef2f7' : '#f4f6f8' }}>{row}</div>
                {Array.from({ length: cols }, (_, i) => {
                  const col = i + 1
                  const addr = `${numToCol(col)}${row}`
                  const cell = sheet.cells[addr]
                  const kind = cellKind(cell, overrideOf(addr))
                  const km = kind === 'label' || kind === 'empty' ? null : KIND_META[kind]
                  const isSel = col === sel.col && row === sel.row
                  const selectedRange = !isSel && inRange(col, row)
                  const isMatch = matchSet.has(`${col},${row}`)
                  const frozen = col <= frozenCols
                  const text = engine.display(addr)
                  const isNum = typeof (cell?.v) === 'number' && kind !== 'label'
                  const editableHere = editableAt(col, row)
                  return (
                    <div key={col}
                      onMouseDown={(e) => select(col, row, e.shiftKey)}
                      onDoubleClick={() => { select(col, row); startEdit() }}
                      title={editableHere ? 'Editable input' : km?.label}
                      style={{
                        boxSizing: 'border-box', width: widthOf(col), minWidth: widthOf(col), height: ROW_H,
                        padding: '0 6px', display: 'flex', alignItems: 'center',
                        justifyContent: isNum ? 'flex-end' : 'flex-start',
                        fontSize: 12.5, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                        borderRight: '1px solid #f0f1f3', borderBottom: '1px solid #f0f1f3',
                        cursor: 'cell', position: frozen ? 'sticky' : 'relative', left: frozen ? ROW_HEAD_W + colX[col - 1] : undefined, zIndex: frozen ? 3 : 1,
                        background: isSel ? '#e8f0fe' : selectedRange ? '#eef4ff' : isMatch ? '#fff7cc' : (km?.tint ?? '#fff'),
                        outline: isSel ? '2px solid #2b6cb0' : undefined, outlineOffset: -1,
                        color: kind === 'label' ? '#4b5563' : '#1f2937', fontWeight: kind === 'label' ? 500 : 400,
                      }}>
                      {km && (
                        <span aria-hidden style={{ position: 'absolute', top: 0, left: 2, fontSize: 8, lineHeight: '10px', color: '#9aa3af', pointerEvents: 'none' }}>{km.mark}</span>
                      )}
                      {isSel && editing ? (
                        <input ref={editRef} value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          onBlur={() => commitEdit()}
                          style={{ width: '100%', border: 'none', outline: 'none', fontSize: 12.5, fontFamily: 'monospace', textAlign: isNum ? 'right' : 'left', background: 'transparent' }} />
                      ) : text}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
