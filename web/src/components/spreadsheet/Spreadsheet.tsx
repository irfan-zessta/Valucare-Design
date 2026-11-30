// ===========================================================================
// Spreadsheet — a lightweight Excel-style grid with the basic features:
//   • column (A, B, …) + row (1, 2, …) headers, frozen on scroll;
//   • click to select a cell, double-click or type to edit;
//   • a formula bar bound to the active cell;
//   • Enter / Tab / arrow-key navigation, Esc to cancel;
//   • multiple sheets via tabs.
// Formulas are evaluated by WorkbookEngine. Which cells are editable and how
// numbers display are controlled by the host via props.
// ===========================================================================
import { useMemo, useRef, useState } from 'react'
import { WorkbookEngine, makeAddr, numToCol, type WorkbookSheet } from './formula'

export type ColFormat = 'currency' | 'percent' | 'number' | 'int' | 'text'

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
  const [sel, setSel] = useState<{ col: number; row: number }>({ col: 1, row: 1 })
  const [editing, setEditing] = useState(false)
  const [editText, setEditText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const sheet = sheets.find((s) => s.name === activeSheet) ?? sheets[0]
  const engine = useMemo(() => new WorkbookEngine(sheets), [sheets])

  if (!sheet) return null

  const canEdit = (col: number, row: number) => {
    if (readOnly) return false
    const addr = makeAddr(col, row)
    return isEditable ? isEditable(sheet.name, addr) : true
  }

  const rawOf = (col: number, row: number) => sheet.cells[makeAddr(col, row)] ?? ''

  const displayOf = (col: number, row: number) => {
    const v = engine.value(sheet.name, makeAddr(col, row))
    if (typeof v === 'number') return v === 0 && rawOf(col, row) === '' ? '' : fmt(v, colFormat?.(sheet.name, col) ?? 'number')
    return String(v)
  }

  const startEdit = (col: number, row: number, seed?: string) => {
    if (!canEdit(col, row)) return
    setSel({ col, row })
    setEditing(true)
    setEditText(seed ?? rawOf(col, row))
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  const commit = (move?: 'down' | 'right') => {
    if (editing) onCellChange(sheet.name, makeAddr(sel.col, sel.row), editText)
    setEditing(false)
    if (move === 'down') setSel((s) => ({ ...s, row: Math.min(sheet.rows, s.row + 1) }))
    if (move === 'right') setSel((s) => ({ ...s, col: Math.min(sheet.cols, s.col + 1) }))
  }

  const onGridKey = (e: React.KeyboardEvent) => {
    if (editing) {
      if (e.key === 'Enter') { e.preventDefault(); commit('down') }
      else if (e.key === 'Tab') { e.preventDefault(); commit('right') }
      else if (e.key === 'Escape') { e.preventDefault(); setEditing(false) }
      return
    }
    if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); startEdit(sel.col, sel.row) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => ({ ...s, row: Math.max(1, s.row - 1) })) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => ({ ...s, row: Math.min(sheet.rows, s.row + 1) })) }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); setSel((s) => ({ ...s, col: Math.max(1, s.col - 1) })) }
    else if (e.key === 'ArrowRight' || e.key === 'Tab') { e.preventDefault(); setSel((s) => ({ ...s, col: Math.min(sheet.cols, s.col + 1) })) }
    else if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); if (canEdit(sel.col, sel.row)) onCellChange(sheet.name, makeAddr(sel.col, sel.row), '') }
    else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) { startEdit(sel.col, sel.row, e.key) }
  }

  const selAddr = makeAddr(sel.col, sel.row)
  const selEditable = canEdit(sel.col, sel.row)

  const th: React.CSSProperties = { background: '#f4f6f8', border: '1px solid #d9d9d9', fontSize: 11, color: '#666', fontWeight: 600, textAlign: 'center', padding: '2px 6px', position: 'sticky', zIndex: 2 }
  const rowHead: React.CSSProperties = { ...th, left: 0, zIndex: 3, minWidth: 36 }

  return (
    <div>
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

      {/* Sheet tabs */}
      {sheets.length > 1 && (
        <div style={{ display: 'flex', gap: 2, marginBottom: 6 }}>
          {sheets.map((s) => (
            <button key={s.name} type="button" onClick={() => { setActiveSheet(s.name); setSel({ col: 1, row: 1 }); setEditing(false) }}
              style={{
                padding: '4px 12px', fontSize: 12, border: '1px solid #e2e2e2', borderBottom: 'none',
                borderRadius: '6px 6px 0 0', cursor: 'pointer',
                background: s.name === activeSheet ? '#fff' : '#f2f3f5',
                fontWeight: s.name === activeSheet ? 600 : 500,
                color: s.name === activeSheet ? '#1a4e8a' : '#555',
              }}>
              {s.name}
            </button>
          ))}
        </div>
      )}

      {/* Grid */}
      <div tabIndex={0} onKeyDown={onGridKey}
        style={{ overflow: 'auto', maxHeight: height, border: '1px solid #d9d9d9', borderRadius: 6, outline: 'none' }}>
        <table style={{ borderCollapse: 'separate', borderSpacing: 0 }}>
          <thead>
            <tr>
              <th style={{ ...rowHead, top: 0, zIndex: 4 }} />
              {Array.from({ length: sheet.cols }, (_, i) => (
                <th key={i} style={{ ...th, top: 0, minWidth: 110 }}>{numToCol(i + 1)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: sheet.rows }, (_, r) => {
              const row = r + 1
              return (
                <tr key={row}>
                  <th style={rowHead}>{row}</th>
                  {Array.from({ length: sheet.cols }, (_, c) => {
                    const col = c + 1
                    const isSel = sel.col === col && sel.row === row
                    const isEditing = isSel && editing
                    const editableHere = canEdit(col, row)
                    const v = engine.value(sheet.name, makeAddr(col, row))
                    const isNum = typeof v === 'number'
                    return (
                      <td key={col}
                        onClick={() => { setSel({ col, row }); if (editing) commit() }}
                        onDoubleClick={() => startEdit(col, row)}
                        style={{
                          border: isSel ? '2px solid #2b6cb0' : '1px solid #eee',
                          padding: isEditing ? 0 : '3px 8px',
                          fontSize: 13, minWidth: 110, height: 26, cursor: 'cell',
                          textAlign: isNum ? 'right' : 'left',
                          fontVariantNumeric: 'tabular-nums',
                          background: editableHere ? '#fff' : '#fbfbfb',
                          color: editableHere ? '#1f1f1f' : '#333',
                          whiteSpace: 'nowrap',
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
