// ===========================================================================
// CellInspector — the "make calculations understandable" panel.
//
// For the selected cell it shows the value, the formula, a plain-English
// explanation, the cells/sheets it references (each a jump link), any external-
// workbook/missing-reference flags, a bounded fresh recompute (saved vs fresh),
// and a controlled manual override with an audit trail + restore.
// ===========================================================================
import { useState } from 'react'
import { Alert, Button, Input, Tag, Tooltip } from 'antd'
import { CheckCircleTwoTone, WarningTwoTone, LinkOutlined, RedoOutlined, UndoOutlined } from '@ant-design/icons'
import type { WsEngine } from '../../../../../domain/wesupport/engine'
import {
  cellKind, extractRefs, EXTERNAL_SOURCES, KIND_META, externalTags,
  type WsWorkbook, type CellRef,
} from '../../../../../domain/wesupport/model'
import type { WorkbookOverride } from '../../../../../domain/actuarialPricing'

const { TextArea } = Input

function explain(formula: string | undefined, isLinked: boolean): string {
  if (!formula) return 'A directly entered input value.'
  const f = formula.toUpperCase()
  if (f.includes('VLOOKUP')) return 'Looks up the applicable base rate from the rate catalogue (A12:G1312) by room category + MBL, then applies the discount (P6), Rider 1 (P9), the utilization adjustment (P12), Rider 2 (P15) and the final factor (P3), and rounds.'
  if (/\*0\.12\b/.test(f)) return '12% EVAT charged on the membership fee before EVAT.'
  if (/\*0?\.53\b/.test(f)) return 'Semi-annual rate: the annual rate × 0.53 (not a simple half).'
  if (/\*0?\.28\b/.test(f)) return 'Quarterly rate: the annual rate × 0.28 (not a simple quarter).'
  if (/365\s*-/.test(f)) return 'Remaining number of days in the annual period.'
  if (/\/\s*\(\s*1\s*-/.test(f)) return 'Grosses the value up for commission and margin — divides by (1 − commission − margin).'
  if (/\*\s*1\.15\b/.test(f)) return 'Adds a 15% loading (e.g. IBNR) to the annualized utilization.'
  if (/\*\s*0\.15\b/.test(f)) return '15% of the referenced value (e.g. the medical-cost increase).'
  if (/\*\s*0\.9\b/.test(f) || /\*\s*90%/.test(f)) return 'Applies to 90% of the headcount — the loading population used to spread rider costs.'
  if (/^[A-Z]+\d+\s*-\s*[A-Z]+\d+$/.test(formula.trim())) return 'The difference between two cells (e.g. elapsed days = later date − earlier date).'
  if (f.startsWith('SUM(')) return 'Totals the referenced range.'
  if (f.startsWith('AVERAGE(')) return 'Averages the referenced range.'
  if (f.startsWith('ROUND(')) return 'Rounds the computed value to the specified number of decimals.'
  if (isLinked) return 'Pulls a value from another sheet (or an external workbook) in the model.'
  return 'Computed from the referenced cells shown below.'
}

interface Props {
  engine: WsEngine
  wb: WsWorkbook
  addr: string
  readOnly: boolean
  override?: WorkbookOverride
  onJump: (sheetName: string | undefined, addr: string) => void
  onSetOverride: (addr: string, value: string, reason: string) => void
  onClearOverride: (addr: string) => void
}

export function CellInspector({ engine, wb, addr, readOnly, override, onJump, onSetOverride, onClearOverride }: Props) {
  const cell = engine.cell(addr)
  const kind = cellKind(cell, override)
  const km = kind === 'label' || kind === 'empty' ? null : KIND_META[kind]
  const refs = extractRefs(cell?.f)
  const [recomp, setRecomp] = useState<ReturnType<WsEngine['recompute']> | null>(null)
  const [ovOpen, setOvOpen] = useState(false)
  const [ovValue, setOvValue] = useState('')
  const [ovReason, setOvReason] = useState('')

  const extTags = externalTags(cell?.f)
  const label: React.CSSProperties = { fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.4, color: '#8c93a0', fontWeight: 600, margin: '12px 0 4px' }
  const refExists = (r: CellRef) => !r.external && (r.sheet ? wb.sheets.some((s) => s.name === r.sheet || s.name.trim() === r.sheet!.trim()) : true)

  return (
    <div style={{ fontSize: 13, color: '#374151' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: 15 }}>{addr}</span>
        {km && <Tag style={{ background: km.tint, borderColor: 'transparent' }}>{km.mark} {km.label}</Tag>}
      </div>

      <div style={label}>Value</div>
      <div style={{ fontSize: 18, fontWeight: 600, color: '#111827' }}>{engine.display(addr) || <span style={{ color: '#aab' }}>empty</span>}</div>

      {cell?.f && (
        <>
          <div style={label}>Formula</div>
          <code style={{ display: 'block', background: '#f7f8fa', border: '1px solid #eef0f2', borderRadius: 6, padding: '6px 8px', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>={cell.f}</code>
          <div style={label}>What it does</div>
          <div style={{ color: '#4b5563' }}>{explain(cell.f, kind === 'linked')}</div>
        </>
      )}

      {override && (
        <Alert type="warning" showIcon style={{ marginTop: 12 }}
          message="Manual override in effect"
          description={<div style={{ fontSize: 12 }}>
            <div>Was: <code>{override.original}</code></div>
            <div style={{ marginTop: 2 }}>Reason: {override.reason || <em>none given</em>}</div>
            <div style={{ color: '#8c93a0', marginTop: 2 }}>{override.user} · {new Date(override.at).toLocaleString()}</div>
          </div>} />
      )}

      {extTags.length > 0 && (
        <Alert type="info" showIcon style={{ marginTop: 12 }}
          message="Links to an external workbook"
          description={<div style={{ fontSize: 12 }}>
            This cell references {extTags.map((t) => EXTERNAL_SOURCES[t] ?? t).join(', ')}, which is not available here. The saved (cached) value is shown — it is not a live link.
          </div>} />
      )}

      {refs.length > 0 && (
        <>
          <div style={label}>Referenced cells</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {refs.map((r) => {
              const missing = !refExists(r)
              const lbl = `${r.external ? (EXTERNAL_SOURCES[r.external] ? '↗ ' : r.external) : ''}${r.sheet ? r.sheet.trim() + '!' : ''}${r.addr}${r.endAddr ? ':' + r.endAddr : ''}`
              return (
                <Tooltip key={r.raw} title={r.external ? 'External workbook — unavailable' : missing ? 'Reference not found' : `Go to ${r.sheet ? r.sheet.trim() + '!' : ''}${r.addr}`}>
                  <Button size="small" type={missing || r.external ? 'default' : 'dashed'} danger={missing}
                    disabled={!!r.external}
                    icon={<LinkOutlined />}
                    onClick={() => !r.external && onJump(r.sheet, r.addr)}
                    style={{ fontFamily: 'monospace', fontSize: 11 }}>
                    {lbl}
                  </Button>
                </Tooltip>
              )
            })}
          </div>
        </>
      )}

      {cell?.f && (
        <>
          <div style={label}>Recalculation <span style={{ textTransform: 'none', fontWeight: 400, color: '#aab' }}>(source is manual-calc; saved value is authoritative)</span></div>
          <Button size="small" icon={<RedoOutlined />} onClick={() => setRecomp(engine.recompute(addr))}>Recalculate this cell</Button>
          {recomp && (
            <div style={{ marginTop: 8 }}>
              {recomp.status === 'external' && <Alert type="info" showIcon message="Cannot recalculate — external reference" description="The source value is in a workbook that isn't available here, so the saved value is retained." />}
              {recomp.status === 'ok' && recomp.matchesCached && <Alert type="success" showIcon icon={<CheckCircleTwoTone twoToneColor="#52c41a" />} message="Fresh recalculation matches the saved value." />}
              {recomp.status === 'ok' && !recomp.matchesCached && <Alert type="warning" showIcon icon={<WarningTwoTone twoToneColor="#faad14" />} message="Fresh recalculation differs from the saved value" description={<span>Saved: <b>{engine.display(addr)}</b> · Fresh: <b>{recomp.display}</b>. This is expected where the source used manual mode or external inputs — review before relying on it.</span>} />}
              {recomp.status === 'error' && <Alert type="warning" showIcon message={`Fresh recalculation returns ${recomp.display}`} description="The saved (cached) value is retained — it is not converted to zero." />}
            </div>
          )}
        </>
      )}

      {!readOnly && kind !== 'empty' && (
        <>
          <div style={label}>Manual override</div>
          {override ? (
            <Button size="small" danger icon={<UndoOutlined />} onClick={() => onClearOverride(addr)}>Restore original</Button>
          ) : ovOpen ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <Input size="small" placeholder="Override value" value={ovValue} onChange={(e) => setOvValue(e.target.value)} />
              <TextArea size="small" rows={2} placeholder="Reason for override (required)" value={ovReason} onChange={(e) => setOvReason(e.target.value)} />
              <div style={{ display: 'flex', gap: 6 }}>
                <Button size="small" type="primary" disabled={!ovValue.trim() || !ovReason.trim()}
                  onClick={() => { onSetOverride(addr, ovValue.trim(), ovReason.trim()); setOvOpen(false); setOvValue(''); setOvReason('') }}>Save override</Button>
                <Button size="small" onClick={() => setOvOpen(false)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <Button size="small" onClick={() => { setOvOpen(true); setOvValue(String(engine.value(addr))) }}>Override this value…</Button>
          )}
          <div style={{ fontSize: 11, color: '#aab', marginTop: 4 }}>Overrides are recorded with your name, the time, the original value and your reason.</div>
        </>
      )}
    </div>
  )
}
