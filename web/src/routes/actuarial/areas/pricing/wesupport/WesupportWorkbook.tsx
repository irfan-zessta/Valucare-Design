// ===========================================================================
// WesupportWorkbook — the full interactive workbook for Pricing & Rate Sheet.
//
// Embeds the real WeSupport Inc._'26 (PRG) workbook: pick the version
// (Initial · 17 Sep / Revision 1 · 25 Sep) and side (Principal / Dependent),
// work the sheet in a windowed Excel-style grid with a cell inspector, open the
// hidden reference/model sheets (Actuarial only), and preview the Sales-facing
// rate sheet straight from the sheet's print range. All edits live as audited
// overrides on the case — the source sheets are never mutated — and a released
// request is read-only.
// ===========================================================================
import { useEffect, useMemo, useState } from 'react'
import { Alert, App, Button, Collapse, Dropdown, Segmented, Space, Spin, Tag, Tooltip } from 'antd'
import {
  DownloadOutlined, EllipsisOutlined, EyeOutlined, InfoCircleOutlined, LockOutlined,
  SaveOutlined, TableOutlined, UploadOutlined,
} from '@ant-design/icons'
import { WsEngine } from '../../../../../domain/wesupport/engine'
import {
  findSheet, KIND_META, loadWesupportWorkbook, numToCol, referenceSheets,
  SIDES, VERSIONS, type SideId, type VersionId, type WsWorkbook,
} from '../../../../../domain/wesupport/model'
import {
  ensurePricing, ensureWorkbookState,
  type ActuarialPricing, type WorkbookOverride,
} from '../../../../../domain/actuarialPricing'
import { canActuarial, type RoleKey } from '../../../../../domain/access'
import type { DemoUser } from '../../../../../domain/demoRoster'
import type { ActuarialStatus, Case } from '../../../../../domain/types'
import { WorkbookGrid } from '../../../../../components/spreadsheet/WorkbookGrid'
import { CellInspector } from './CellInspector'
import { RateSheetPreview } from './RateSheetPreview'

interface Props {
  c: Case
  readOnly: boolean
  role: RoleKey
  user: DemoUser
  status: ActuarialStatus
  setPricing: (recipe: (p: ActuarialPricing) => ActuarialPricing) => void
}

function lifecycleLabel(status: ActuarialStatus, clientAccepted?: boolean): { label: string; color: string } {
  if (clientAccepted) return { label: 'Client accepted', color: 'green' }
  switch (status) {
    case 'released': return { label: 'Released', color: 'blue' }
    case 'approved': return { label: 'Approved', color: 'cyan' }
    case 'for-approval': return { label: 'Working draft · submitted for review', color: 'gold' }
    default: return { label: 'Working draft', color: 'default' }
  }
}

export function WesupportWorkbook({ c, readOnly, role, user, status, setPricing }: Props) {
  const { message } = App.useApp()
  const [wb, setWb] = useState<WsWorkbook | null>(null)
  useEffect(() => { let on = true; loadWesupportWorkbook().then((w) => { if (on) setWb(w) }); return () => { on = false } }, [])

  const pricing = ensurePricing(c)
  const wbState = ensureWorkbookState(pricing)
  const canViewRef = canActuarial(role, 'view')

  const [version, setVersion] = useState<VersionId>(wbState.version)
  const [side, setSide] = useState<SideId>(wbState.side)
  const [activeName, setActiveName] = useState<string | null>(null)
  const [selected, setSelected] = useState('A1')
  const [view, setView] = useState<'work' | 'preview' | 'split'>('work')

  const quotationSheet = wb ? findSheet(wb, version, side) : undefined
  // Following the version/side selector returns the grid to that quotation sheet.
  useEffect(() => { if (quotationSheet) { setActiveName(quotationSheet.name); setSelected('A1') } }, [version, side, quotationSheet?.name])

  // Overrides are stored globally (keyed "SheetName!ADDR"); derive the raw map the engine needs.
  const rawOverrides = useMemo(() => {
    const m: Record<string, string> = {}
    for (const [k, o] of Object.entries(wbState.overrides)) m[k] = o.value
    return m
  }, [wbState.overrides])

  const activeSheet = wb ? (wb.sheets.find((s) => s.name === activeName) ?? quotationSheet) : undefined
  const engine = useMemo(() => (wb && activeSheet ? new WsEngine(wb, activeSheet, rawOverrides) : null), [wb, activeSheet, rawOverrides])

  if (!wb || !activeSheet || !engine) {
    return <div style={{ padding: 48, textAlign: 'center' }}><Spin tip="Loading the WeSupport workbook…"><div style={{ height: 80 }} /></Spin></div>
  }

  const overrideKey = (addr: string) => `${activeSheet.name}!${addr.toUpperCase()}`
  const overrideOf = (addr: string): WorkbookOverride | undefined => wbState.overrides[overrideKey(addr)]
  const isRef = activeSheet.state === 'hidden'

  // --- Persistence ----------------------------------------------------------
  const putOverride = (addr: string, o: WorkbookOverride | null) => {
    setPricing((p) => {
      const st = ensureWorkbookState(p)
      const overrides = { ...st.overrides }
      const key = `${activeSheet.name}!${addr.toUpperCase()}`
      if (o) overrides[key] = o; else delete overrides[key]
      return { ...p, workbook: { ...st, overrides } }
    })
  }
  const onEditInput = (addr: string, raw: string) => {
    if (readOnly) return
    if (raw.trim() === '') { putOverride(addr, null); return }
    const cell = engine.cell(addr)
    putOverride(addr, { value: raw, reason: 'Input edited', user: user.name, at: new Date().toISOString(), original: String(cell?.v ?? ''), isInput: true })
  }
  const onSetOverride = (addr: string, value: string, reason: string) => {
    if (readOnly) return
    const cell = engine.cell(addr)
    putOverride(addr, { value, reason, user: user.name, at: new Date().toISOString(), original: cell?.f ? `=${cell.f}` : String(cell?.v ?? ''), isInput: false })
    message.success(`Override saved on ${addr}.`)
  }
  const onClearOverride = (addr: string) => { if (!readOnly) { putOverride(addr, null); message.info(`Restored original value of ${addr}.`) } }

  const saveDraft = () => {
    if (readOnly) return
    setPricing((p) => ({ ...p, workbook: { ...ensureWorkbookState(p), version, side, savedAt: new Date().toISOString() } }))
    message.success('Workbook draft saved.')
  }

  const jump = (sheetName: string | undefined, addr: string) => {
    if (sheetName && sheetName.trim() !== activeSheet.name.trim()) {
      const target = wb.sheets.find((s) => s.name === sheetName || s.name.trim() === sheetName.trim())
      if (target) setActiveName(target.name)
    }
    setSelected(addr.replace(/\$/g, '').toUpperCase())
  }

  const exportCsv = () => {
    const maxR = activeSheet.rows, maxC = activeSheet.cols
    const lines: string[] = []
    for (let r = 1; r <= maxR; r++) {
      const row: string[] = []
      for (let col = 1; col <= maxC; col++) {
        const t = engine.display(`${numToCol(col)}${r}`).replace(/"/g, '""')
        row.push(/[",\n]/.test(t) ? `"${t}"` : t)
      }
      if (row.some((x) => x !== '')) lines.push(row.join(','))
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `${activeSheet.name.trim()}.csv`; a.click()
    URL.revokeObjectURL(url)
    message.success('Exported the current sheet as CSV. (Full .xlsx round-trip lands in the next pass.)')
  }

  const life = lifecycleLabel(status, wbState.clientAccepted)
  const overrideCount = Object.keys(wbState.overrides).length
  // The rate-sheet preview always reflects the selected version/side quotation
  // sheet (never a reference sheet shown in the grid).
  const previewSheet = quotationSheet ?? activeSheet
  const previewEngine = new WsEngine(wb, previewSheet, rawOverrides)
  const versionLabel = VERSIONS.find((v) => v.id === version)!.label
  const sideLabel = SIDES.find((s) => s.id === side)!.label

  return (
    <div>
      {/* Header row: version / side + status */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 10 }}>
        <div>
          <div style={{ fontSize: 11, color: '#8c93a0', fontWeight: 600, marginBottom: 2 }}>VERSION</div>
          <Segmented value={version} onChange={(v) => setVersion(v as VersionId)}
            options={VERSIONS.map((v) => ({ label: `${v.label} · ${v.date}`, value: v.id }))} />
        </div>
        <div>
          <div style={{ fontSize: 11, color: '#8c93a0', fontWeight: 600, marginBottom: 2 }}>MEMBER DATA</div>
          <Segmented value={side} onChange={(v) => setSide(v as SideId)}
            options={SIDES.map((s) => ({ label: s.label, value: s.id }))} />
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
          {readOnly && <Tag icon={<LockOutlined />} color="default">Read-only</Tag>}
          <Tag color={life.color}>{life.label}</Tag>
        </div>
      </div>

      {/* Toolbar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <Button icon={<SaveOutlined />} disabled={readOnly} onClick={saveDraft}>Save draft</Button>
        <Tooltip title="Excel import lands in the next pass — this workbook already IS the real WeSupport file.">
          <Button icon={<UploadOutlined />} onClick={() => message.info('Excel import preview is planned for the next pass. The source file is already embedded here.')}>Import Excel</Button>
        </Tooltip>
        <Button icon={<DownloadOutlined />} onClick={exportCsv}>Export</Button>
        <Segmented value={view} onChange={(v) => setView(v as typeof view)}
          options={[
            { label: 'Working workbook', value: 'work', icon: <TableOutlined /> },
            { label: 'Rate-sheet preview', value: 'preview', icon: <EyeOutlined /> },
            { label: 'Side by side', value: 'split' },
          ]} />
        <Dropdown menu={{ items: [
          { key: 'info', icon: <InfoCircleOutlined />, label: `Source: ${wb.meta.source} · manual calc · ${overrideCount} override${overrideCount === 1 ? '' : 's'}` },
        ] }}>
          <Button icon={<EllipsisOutlined />} />
        </Dropdown>
        <span style={{ marginLeft: 'auto', fontSize: 12, color: '#8c93a0' }}>
          {activeSheet.name.trim()} · {activeSheet.rows.toLocaleString()} rows
        </span>
      </div>

      {/* Manual-calc notice */}
      <Alert type="info" showIcon style={{ marginBottom: 10 }} banner
        message="This workbook was saved in Excel's manual-calculation mode and links to two external rate workbooks that aren't available here. Saved (cached) values are shown and are authoritative; use a cell's Recalculate to compare a fresh value." />

      {/* Legend */}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 10, fontSize: 12, color: '#4b5563' }}>
        {(['input', 'calc', 'linked', 'override'] as const).map((k) => (
          <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 14, height: 14, borderRadius: 3, background: KIND_META[k].tint, border: '1px solid #e2e5e9', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, color: '#6b7280' }}>{KIND_META[k].mark}</span>
            {KIND_META[k].label}
          </span>
        ))}
      </div>

      {isRef && (
        <Alert type="warning" showIcon style={{ marginBottom: 10 }}
          message={`Reference / model sheet: "${activeSheet.name.trim()}"`}
          description="A hidden supporting sheet from the source workbook (kept for traceability). Many of its cells pull from external workbooks that aren't available here."
          action={quotationSheet && <Button size="small" onClick={() => { setActiveName(quotationSheet.name); setSelected('A1') }}>Back to quotation</Button>} />
      )}

      {/* Body */}
      {view === 'preview' ? (
        <RateSheetPreview engine={previewEngine} wb={wb} sheet={previewSheet} versionLabel={versionLabel} sideLabel={sideLabel} />
      ) : view === 'split' ? (
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <WorkbookGrid sheet={activeSheet} engine={engine} overrideOf={overrideOf} readOnly={readOnly} selected={selected} onSelect={setSelected} onEditInput={onEditInput} frozenCols={1} height={560} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <RateSheetPreview engine={previewEngine} wb={wb} sheet={previewSheet} versionLabel={versionLabel} sideLabel={sideLabel} />
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <WorkbookGrid sheet={activeSheet} engine={engine} overrideOf={overrideOf} readOnly={readOnly} selected={selected} onSelect={setSelected} onEditInput={onEditInput} frozenCols={1} height={560} />
          </div>
          <div style={{ width: 330, flexShrink: 0, border: '1px solid #e2e5e9', borderRadius: 8, padding: 14, maxHeight: 596, overflow: 'auto', background: '#fff' }}>
            <CellInspector engine={engine} wb={wb} addr={selected} readOnly={readOnly}
              override={overrideOf(selected)} onJump={jump} onSetOverride={onSetOverride} onClearOverride={onClearOverride} />
          </div>
        </div>
      )}

      {/* Reference sheets (Actuarial only) */}
      {canViewRef && (
        <Collapse ghost style={{ marginTop: 12 }}
          items={[{
            key: 'ref',
            label: <span style={{ fontWeight: 600 }}>Reference sheets <Tag>{referenceSheets(wb).length}</Tag> <span style={{ fontWeight: 400, color: '#8c93a0', fontSize: 12 }}>— hidden model sheets (Actuarial)</span></span>,
            children: (
              <Space wrap>
                {referenceSheets(wb).map((s) => (
                  <Button key={s.name} size="small" type={activeName === s.name ? 'primary' : 'default'}
                    onClick={() => { setActiveName(s.name); setSelected('A1') }}
                    style={{ fontFamily: 'monospace', fontSize: 12 }}>
                    {s.name.trim()}
                  </Button>
                ))}
              </Space>
            ),
          }]} />
      )}
    </div>
  )
}
