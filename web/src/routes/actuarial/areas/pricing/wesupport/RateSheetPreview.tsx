// ===========================================================================
// RateSheetPreview — renders the selected version/side exactly from its print
// range (Q1:Y… as defined in the source workbook) so the Sales-facing rate sheet
// always reflects the live workbook rather than any independently stored values.
// Read-only; internal working columns (A:P, R:X) are intentionally excluded.
// ===========================================================================
import type { WsEngine } from '../../../../../domain/wesupport/engine'
import { numToCol, parseRange, type WsSheet, type WsWorkbook } from '../../../../../domain/wesupport/model'

interface Props {
  engine: WsEngine
  wb: WsWorkbook
  sheet: WsSheet
  versionLabel: string
  sideLabel: string
}

export function RateSheetPreview({ engine, wb, sheet, versionLabel, sideLabel }: Props) {
  const area = wb.meta.printAreas[sheet.name]
  const range = area ? parseRange(area) : null
  if (!range) return <div style={{ padding: 24, color: '#8c93a0' }}>No rate-sheet print layout is defined for this sheet.</div>

  const { c1, c2, r1, r2 } = range
  const rows: number[] = []
  for (let r = r1; r <= r2; r++) rows.push(r)
  const cols: number[] = []
  for (let c = c1; c <= c2; c++) cols.push(c)

  return (
    <div style={{ background: '#f4f6f8', padding: 20, borderRadius: 8, overflow: 'auto', maxHeight: 620 }}>
      <div style={{ background: '#fff', maxWidth: 760, margin: '0 auto', boxShadow: '0 1px 4px rgba(0,0,0,0.08)', padding: '28px 32px' }}>
        <div style={{ borderBottom: '2px solid var(--vc-red, #c8102e)', paddingBottom: 10, marginBottom: 14 }}>
          <div style={{ fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', color: '#c8102e', fontWeight: 700 }}>ValuCare · Quotation / Rate Sheet</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: '#111827', marginTop: 2 }}>{sideLabel} — {versionLabel}</div>
          <div style={{ fontSize: 11, color: '#8c93a0', marginTop: 2 }}>Rendered live from {sheet.name.trim()} · print area {area}</div>
        </div>
        <table style={{ borderCollapse: 'collapse', width: '100%', tableLayout: 'fixed' }}>
          <tbody>
            {rows.map((r) => {
              const cells = cols.map((c) => ({ addr: `${numToCol(c)}${r}`, c }))
              const anyContent = cells.some((x) => engine.display(x.addr) !== '')
              return (
                <tr key={r} style={{ height: anyContent ? undefined : 6 }}>
                  {cells.map(({ addr, c }) => {
                    const cell = engine.cell(addr)
                    const text = engine.display(addr)
                    const isNum = typeof cell?.v === 'number' && cell.nf !== 'date'
                    const isHeader = typeof cell?.v === 'string' && text.length > 0 && c === c1
                    return (
                      <td key={addr}
                        style={{
                          fontSize: 11.5, padding: '2px 6px', verticalAlign: 'top',
                          textAlign: isNum ? 'right' : 'left', fontVariantNumeric: 'tabular-nums',
                          color: '#1f2937', fontWeight: isHeader ? 600 : 400,
                          whiteSpace: 'normal', wordBreak: 'break-word',
                        }}>
                        {text}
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
