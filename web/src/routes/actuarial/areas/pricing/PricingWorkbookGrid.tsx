// ===========================================================================
// Pricing — full workbook (Excel-style) view.
// The same live calculation model as the guided flow, presented as a tabbed
// spreadsheet: Proposed rates (the full per-plan build-up, every column),
// Assumptions, Client experience, Benefits & riders, Member Data, Reference
// rates. Editable cells (assumptions working values + client-experience inputs)
// write back to the same record and recalculate — so flipping between this and
// the guided view never loses data.
// ===========================================================================
import { useState, type CSSProperties, type ReactNode } from 'react'
import { Input, Tabs, Typography } from 'antd'
import { FormSection } from '../../../../components/ui/FormSection'
import { actuarialInputs } from '../../../../domain/actuarial'
import {
  applyAssumptionEdit, pricingBenefits, type PricedRow, type PricingAssumption,
} from '../../../../domain/actuarialPricing'
import {
  editableAssumption, formatAssumption, parseAssumption, peso, peso2, pct, type PricingStepProps,
} from './pricingShared'

const { Text } = Typography

// Spreadsheet-ish cell helpers.
const headCell: CSSProperties = { background: '#f4f6f8', fontWeight: 600, fontSize: 12, padding: '6px 10px', borderBottom: '1px solid #d9d9d9', borderRight: '1px solid #ececec', position: 'sticky', top: 0, textAlign: 'right', whiteSpace: 'nowrap' }
const headCellL: CSSProperties = { ...headCell, textAlign: 'left' }
const cell: CSSProperties = { padding: '5px 10px', borderBottom: '1px solid #f0f0f0', borderRight: '1px solid #f5f5f5', fontSize: 13, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }
const cellL: CSSProperties = { ...cell, textAlign: 'left' }
const groupRow: CSSProperties = { background: '#fafafa', fontWeight: 600, fontSize: 12 }

function Sheet({ children }: { children: ReactNode }) {
  return (
    <div style={{ overflow: 'auto', maxHeight: 520, border: '1px solid #e2e2e2', borderRadius: 6 }}>
      <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 640 }}>{children}</table>
    </div>
  )
}

export function PricingWorkbookGrid({ c, pricing, result, readOnly, setPricing }: PricingStepProps) {
  const inputs = actuarialInputs(c)
  const [edit, setEdit] = useState<Record<string, string>>({})
  const rows = result.rows as PricedRow[]

  const commitAssum = (a: PricingAssumption, text: string) => {
    setEdit((e) => { const n = { ...e }; delete n[a.key]; return n })
    const parsed = parseAssumption(text, a.unit)
    if (parsed == null) return
    setPricing((p) => applyAssumptionEdit(p, a.key, parsed))
  }

  const AssumInput = ({ a }: { a: PricingAssumption }) =>
    readOnly || !a.editable ? (
      <>{formatAssumption(a.value, a.unit)}{!a.editable && <Text type="secondary"> (auto)</Text>}</>
    ) : (
      <Input size="small" style={{ maxWidth: 120 }}
        value={edit[a.key] ?? editableAssumption(a.value, a.unit)}
        suffix={a.unit === 'percent' ? '%' : a.unit === 'currency' ? '₱' : undefined}
        onChange={(e) => setEdit((s) => ({ ...s, [a.key]: e.target.value }))}
        onPressEnter={(e) => (e.target as HTMLInputElement).blur()}
        onBlur={(e) => commitAssum(a, e.target.value)} />
    )

  const ExpInput = ({ value, onChange, currency }: { value: number; onChange: (v: number) => void; currency?: boolean }) =>
    readOnly ? (
      <>{currency ? peso(value) : value.toLocaleString()}</>
    ) : (
      <Input size="small" style={{ maxWidth: 140 }} value={String(value)}
        onChange={(e) => { const n = Number(e.target.value.replace(/[₱,\s]/g, '')); if (Number.isFinite(n)) onChange(n) }} />
    )

  // Group assumptions by category.
  const assumGroups: { category: string; rows: PricingAssumption[] }[] = []
  for (const a of pricing.assumptions) {
    const g = assumGroups.find((x) => x.category === a.category)
    if (g) g.rows.push(a); else assumGroups.push({ category: a.category, rows: [a] })
  }

  // --- Sheet: Proposed rates (full build-up) --------------------------------
  const ratesSheet = (
    <Sheet>
      <thead>
        <tr>
          <th style={headCellL}>Plan</th>
          <th style={headCellL}>Type</th>
          <th style={headCellL}>Age cat</th>
          <th style={headCell}>Heads (F)</th>
          <th style={headCell}>Ref rate (G)</th>
          <th style={headCell}>Age adj (H)</th>
          <th style={headCell}>Base+R1 (I)</th>
          <th style={headCell}>Cred adj (K)</th>
          <th style={headCell}>After cred (L)</th>
          <th style={headCell}>Rider 2 (M)</th>
          <th style={headCell}>Annual b/VAT (O)</th>
          <th style={headCell}>VAT (P)</th>
          <th style={headCell}>Annual +VAT (Q)</th>
          <th style={headCell}>Group value (R)</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            <td style={cellL}>{r.plan}</td>
            <td style={cellL}>{r.type}</td>
            <td style={cellL}>{r.ageCat}</td>
            <td style={cell}>{r.count}</td>
            <td style={cell}>{r.rateAvailable ? peso(r.refRate) : <Text type="danger">n/a</Text>}</td>
            <td style={cell}>{pct(r.ageAdj)}</td>
            <td style={cell}>{peso2(r.baseRider1)}</td>
            <td style={cell}>{pct(result.utilAdjEffective)}</td>
            <td style={cell}>{peso2(r.afterCred)}</td>
            <td style={cell}>{peso2(r.rider2PerMember)}</td>
            <td style={cell}>{peso2(r.annualBeforeVat)}</td>
            <td style={cell}>{peso2(r.vat)}</td>
            <td style={cell}>{peso2(r.annualInclVat)}</td>
            <td style={cell}>{peso(r.groupValue)}</td>
          </tr>
        ))}
        <tr style={groupRow}>
          <td style={cellL} colSpan={3}>Total</td>
          <td style={cell}>{result.totalHeadcount}</td>
          <td style={cell} colSpan={9} />
          <td style={cell}>{peso(result.totalCV)}</td>
        </tr>
      </tbody>
    </Sheet>
  )

  // --- Sheet: Assumptions ---------------------------------------------------
  const assumSheet = (
    <Sheet>
      <thead>
        <tr>
          <th style={headCellL}>Assumption</th>
          <th style={headCellL}>Working value</th>
          <th style={headCellL}>Unit</th>
          <th style={headCellL}>Applies to</th>
          <th style={headCellL}>Source / basis</th>
          <th style={headCellL}>Original</th>
        </tr>
      </thead>
      <tbody>
        {assumGroups.map((g) => (
          <>
            <tr key={g.category} style={groupRow}><td style={cellL} colSpan={6}>{g.category}</td></tr>
            {g.rows.map((a) => (
              <tr key={a.key}>
                <td style={cellL}>{a.name}</td>
                <td style={cellL}><AssumInput a={a} /></td>
                <td style={cellL}>{a.unit}</td>
                <td style={cellL}>{a.appliesTo}</td>
                <td style={cellL}>{a.basis}</td>
                <td style={cellL}>{formatAssumption(a.original, a.unit)}</td>
              </tr>
            ))}
          </>
        ))}
      </tbody>
    </Sheet>
  )

  // --- Sheet: Client experience ---------------------------------------------
  const expSheet = (
    <Sheet>
      <thead><tr><th style={headCellL}>Line</th><th style={headCell}>Value</th><th style={headCellL}>Basis</th></tr></thead>
      <tbody>
        <ExpRow label="Observed paid utilization" basis="input" value={<ExpInput value={pricing.observedUtil} currency onChange={(v) => setPricing((p) => ({ ...p, observedUtil: v }))} />} />
        <ExpRow label="Observation window (days)" basis="input" value={<ExpInput value={pricing.observedDays} onChange={(v) => setPricing((p) => ({ ...p, observedDays: v }))} />} />
        <ExpRow label="Remaining days in period" basis="input" value={<ExpInput value={pricing.remainingDays} onChange={(v) => setPricing((p) => ({ ...p, remainingDays: v }))} />} />
        <ExpRow label="Projected remaining utilization" basis="observed ÷ days × remaining" value={peso(result.projectedRemaining)} />
        <ExpRow label="Annualized utilization" basis="observed + projected remaining" value={peso(result.annualized)} />
        <ExpRow label="Utilization incl. IBNR" basis="annualized × (1 + IBNR)" value={peso(result.utilInclIBNR)} />
        <ExpRow label="Projected utilization (after inflation)" basis="× (1 + medical inflation)" value={peso(result.projectedUtil)} />
        <ExpRow label="Rating headcount" basis="total members × participation" value={String(result.ratingHeadcount)} />
        <ExpRow label="Required contract value (group)" basis="projected ÷ (1 − commission − margin)" value={peso(result.requiredCV)} />
        <ExpRow label="Required value per member" basis="required ÷ rating headcount" value={peso2(result.requiredPerMember)} />
      </tbody>
    </Sheet>
  )

  // --- Sheet: Benefits & riders ---------------------------------------------
  const benSheet = (
    <Sheet>
      <thead><tr><th style={headCellL}>Benefit / line</th><th style={headCellL}>Treatment</th><th style={headCell}>Value</th></tr></thead>
      <tbody>
        {pricingBenefits().map((b) => (
          <tr key={b.id}><td style={cellL}>{b.name}</td><td style={cellL}>{b.treatment}</td><td style={cell}>—</td></tr>
        ))}
        <tr style={groupRow}><td style={cellL} colSpan={3}>Rider 1 — Maternity (no credibility weighting)</td></tr>
        <BenRow label="Gross cost" value={peso(result.rider1Gross)} />
        <BenRow label="Loaded cost" value={peso(result.rider1Loaded)} />
        <BenRow label="Per principal (spread over all principals)" value={peso2(result.rider1PerPrincipal)} />
        <tr style={groupRow}><td style={cellL} colSpan={3}>Rider 2 — Dental (separately applied)</td></tr>
        <BenRow label="Per member" value={peso(result.rider2PerMember)} />
      </tbody>
    </Sheet>
  )

  // --- Sheet: Member Data ---------------------------------------------------
  const memberSheet = (
    <Sheet>
      <thead>
        <tr>
          <th style={headCellL}>Plan</th><th style={headCellL}>Room plan</th><th style={headCell}>MBL</th>
          <th style={headCellL}>Type</th><th style={headCellL}>Age cat</th><th style={headCell}>Members</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            <td style={cellL}>{r.plan}</td><td style={cellL}>{r.roomBoard || '—'}</td><td style={cell}>{peso(r.mbl)}</td>
            <td style={cellL}>{r.type}</td><td style={cellL}>{r.ageCat}</td><td style={cell}>{r.count}</td>
          </tr>
        ))}
        <tr style={groupRow}><td style={cellL} colSpan={5}>Total members</td><td style={cell}>{result.totalMembers}</td></tr>
      </tbody>
    </Sheet>
  )

  // --- Sheet: Reference rates -----------------------------------------------
  const refRows = inputs.plans.map((p) => ({ plan: p.name, roomBoard: p.roomBoard, mbl: p.mbl, rate: result.rows.find((r) => r.planId === p.id)?.refRate ?? 0 }))
  const refSheet = (
    <Sheet>
      <thead><tr><th style={headCellL}>Plan</th><th style={headCellL}>Room plan</th><th style={headCell}>MBL</th><th style={headCell}>Reference annual rate</th></tr></thead>
      <tbody>
        {refRows.map((r, i) => (
          <tr key={i}>
            <td style={cellL}>{r.plan}</td><td style={cellL}>{r.roomBoard || '—'}</td><td style={cell}>{peso(r.mbl)}</td>
            <td style={cell}>{r.rate ? peso(r.rate) : <Text type="danger">not available</Text>}</td>
          </tr>
        ))}
      </tbody>
    </Sheet>
  )

  return (
    <FormSection wide title="Full workbook"
      description="The complete calculation as a spreadsheet — every sheet and the full per-plan build-up. Editing an assumption or a client-experience figure here updates the same record as the guided view.">
      <Tabs
        items={[
          { key: 'rates', label: 'Proposed rates', children: ratesSheet },
          { key: 'assum', label: 'Assumptions', children: assumSheet },
          { key: 'exp', label: 'Client experience', children: expSheet },
          { key: 'ben', label: 'Benefits & riders', children: benSheet },
          { key: 'members', label: 'Member Data', children: memberSheet },
          { key: 'ref', label: 'Reference rates', children: refSheet },
        ]}
      />
    </FormSection>
  )
}

function ExpRow({ label, value, basis }: { label: string; value: ReactNode; basis: string }) {
  return <tr><td style={cellL}>{label}</td><td style={cell}>{value}</td><td style={cellL}><Text type="secondary" style={{ fontSize: 12 }}>{basis}</Text></td></tr>
}
function BenRow({ label, value }: { label: string; value: ReactNode }) {
  return <tr><td style={cellL} colSpan={2}>{label}</td><td style={cell}>{value}</td></tr>
}
