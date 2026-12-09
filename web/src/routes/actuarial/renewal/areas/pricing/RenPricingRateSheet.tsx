// ===========================================================================
// Renewal Work Area 3 — Pricing & Rate Sheet (guided workbook).
//
// Mirrors the New Business guided pricing pattern, but EXPERIENCE-based. The
// analyst walks a 5-step flow over one live calculation model
// (rn.actuarial.pricing):
//   1 Member data & experience → 2 Working assumptions → 3 Benefit costing &
//   calculation → 4 Renewal options & proposed rates → 5 Create draft rate sheet.
// "Open full workbook / Back to guided view" toggles the same model as a live
// spreadsheet. Submitting the draft advances to Review & Approval.
// ===========================================================================
import { useEffect, useState } from 'react'
import {
  App, Alert, Button, Collapse, Descriptions, Input, InputNumber, Modal, Radio, Result, Select, Space, Switch, Table, Tag, Typography,
} from 'antd'
import {
  CheckCircleOutlined, EyeOutlined, FileAddOutlined, SaveOutlined, SendOutlined, TableOutlined, UnorderedListOutlined,
} from '@ant-design/icons'
import { FormSection } from '../../../../../components/ui/FormSection'
import { canActuarial } from '../../../../../domain/access'
import { formatDate } from '../../../../../lib/format'
import { blankRenActuarialWork, ensureRenActuarial, renLog } from '../../../../../domain/renewalActuarial'
import {
  REN_PRICING_STEPS, appendRenVersion, applyRenAssumptionEdit, buildRenDraft, computeRenPricing,
  ensureRenPricing, renPricingSignature,
  type RenDraftRateSheet, type RenOptionId, type RenPricingStepId,
} from '../../../../../domain/renewalActuarialPricing'
import type { RenActuarialProps } from '../../shared'
import {
  RenKeyTerms, RenPricingSubStepper, editableRenAssumption, parseRenAssumption, peso, pct, signedPct,
  type RenPricingStepProps,
} from '../../pricing/renPricingShared'
import { RenPricingWorkbookGrid } from './RenPricingWorkbookGrid'

const { Text, Paragraph, Title } = Typography
const now = () => new Date().toISOString()

export function RenPricingRateSheet({ rn, patch, goArea, role, user }: RenActuarialProps) {
  const { message } = App.useApp()
  const a = ensureRenActuarial(rn)
  const pricing = ensureRenPricing(rn)
  const result = computeRenPricing(rn)

  const mine = rn.actuarial?.assignedAnalystId === user.id
  const canWork = canActuarial(role, 'work') && mine
  const protectedStatus = ['for-approval', 'approved', 'released'].includes(a.status)
  const readOnly = !canWork || protectedStatus

  const preparedBy = rn.actuarial?.assignedAnalystName ?? user.name

  const [fullWorkbook, setFullWorkbook] = useState(false)
  const [step, setStep] = useState<RenPricingStepId>(pricing.step ?? 'experience')
  const stepIdx = REN_PRICING_STEPS.findIndex((s) => s.id === step)
  const stepMeta = REN_PRICING_STEPS[stepIdx]

  const [wording, setWording] = useState<RenDraftRateSheet['wording']>(
    pricing.draft?.wording ?? { coverage: '', validity: '', conditions: '', remarks: '' },
  )
  const [preview, setPreview] = useState(false)
  useEffect(() => { if (pricing.draft) setWording(pricing.draft.wording) }, [pricing.draft?.revision, pricing.draft?.rsId]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Persistence (field edits only; no-op when read-only) ----------------
  const setPricing: RenPricingStepProps['setPricing'] = (recipe) => {
    if (readOnly) return
    patch((d) => { d.actuarial = { ...(d.actuarial ?? blankRenActuarialWork(d)), pricing: recipe(ensureRenPricing(d)) } })
  }

  const goStep = (s: RenPricingStepId) => setStep(s)
  const advance = () => {
    const next = REN_PRICING_STEPS[stepIdx + 1]
    if (next) setStep(next.id)
  }

  // ---- Draft lifecycle -----------------------------------------------------
  const onCreate = () => {
    if (result.errors > 0) { message.error('Resolve pricing errors before creating a draft.'); return }
    patch((d) => {
      const p = ensureRenPricing(d)
      const draft = buildRenDraft(d, computeRenPricing(d), preparedBy, null)
      d.actuarial = { ...(d.actuarial ?? blankRenActuarialWork(d)), pricing: { ...p, draft, step: 'draft', versions: appendRenVersion(p.versions, draft) } }
      renLog(d, `Created draft renewal rate sheet (${draft.optionName}, ${signedPct(draft.overallPct)}).`)
      d.documents.push({ name: `Renewal rate sheet ${draft.rsId} v${draft.revision}`, kind: 'Rate sheet', at: now(), sample: true })
      d.documents.push({ name: `Marked renewal SOB — ${draft.optionName}`, kind: 'SOB', at: now(), sample: true })
    })
    setStep('draft')
    message.success('Draft rate sheet + marked SOB created.')
  }

  const onUpdateFromPricing = () => {
    patch((d) => {
      const p = ensureRenPricing(d)
      const history = p.versions?.length ? p.versions : (p.draft ? appendRenVersion(undefined, p.draft) : [])
      const draft = buildRenDraft(d, computeRenPricing(d), preparedBy, p.draft)
      d.actuarial = { ...(d.actuarial ?? blankRenActuarialWork(d)), pricing: { ...p, draft, versions: appendRenVersion(history, draft) } }
      renLog(d, `Updated draft renewal rate sheet to match current pricing (${signedPct(draft.overallPct)}).`)
    })
    message.success('Draft updated to match current pricing.')
  }

  const onSaveWording = () => {
    setPricing((p) => (p.draft ? { ...p, draft: { ...p.draft, wording, updatedAt: now() } } : p))
    message.success('Draft saved.')
  }

  const onSubmit = () => {
    if (result.errors > 0) { message.error('Resolve pricing errors before submitting for review.'); return }
    patch((d) => {
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      const p = ensureRenPricing(d)
      const draft = p.draft ? { ...p.draft, wording, updatedAt: now() } : p.draft
      const completedAreas = cur.completedAreas.includes('pricing') ? cur.completedAreas : [...cur.completedAreas, 'pricing' as const]
      d.actuarial = { ...cur, status: 'for-approval', currentArea: 'approval', completedAreas, pricing: { ...p, draft } }
      renLog(d, 'Submitted renewal rate sheet for review.')
    })
    message.success('Rate sheet submitted for review.')
    goArea('approval')
  }

  // ---- Guard: pricing is unlocked once the Supervisor decks the input pack --
  const deckingCleared = a.decking?.status === 'cleared' || protectedStatus || !!pricing.draft || a.status === 'pricing' || a.status === 'revision'
  if (!deckingCleared) {
    return (
      <FormSection wide title="Pricing & Rate Sheet">
        <Alert type="warning" showIcon
          message="Pricing is locked until Supervisor decking"
          description="The renewal input pack must be validated and cleared by the Supervisor (Inputs & Benefits → Supervisor decking) before pricing begins."
          action={<Button onClick={() => goArea('inputs')}>Go to Inputs &amp; Benefits</Button>} />
      </FormSection>
    )
  }

  const stepProps: RenPricingStepProps = { rn, pricing, result, readOnly, setPricing, goStep }

  if (fullWorkbook) {
    return (
      <>
        <RenPricingWorkbookGrid {...stepProps} />
        <div className="app-form-floatbar">
          <div className="app-form-floatbar__actions">
            <Button icon={<UnorderedListOutlined />} onClick={() => setFullWorkbook(false)}>Back to guided view</Button>
            {!readOnly && (pricing.draft ? (
              <Button type="primary" icon={<SendOutlined />} disabled={result.errors > 0} onClick={onSubmit}>Submit for approval</Button>
            ) : (
              <Button type="primary" icon={<FileAddOutlined />} disabled={result.errors > 0} onClick={() => { onCreate(); setFullWorkbook(false) }}>Create draft rate sheet</Button>
            ))}
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      <RenPricingSubStepper current={step} furthest={pricing.draft ? 'draft' : step} onSelect={goStep} />

      {step === 'experience' && <StepExperience {...stepProps} />}
      {step === 'assumptions' && <StepAssumptions {...stepProps} />}
      {step === 'calculate' && <StepCalculate {...stepProps} />}
      {step === 'options' && <StepOptions {...stepProps} />}
      {step === 'draft' && (
        <StepDraft {...stepProps} preparedBy={preparedBy} onCreate={onCreate} onUpdateFromPricing={onUpdateFromPricing}
          wording={wording} setWording={setWording} preview={preview} setPreview={setPreview} />
      )}

      <div className="app-form-floatbar">
        <Button icon={<TableOutlined />} onClick={() => setFullWorkbook(true)}>Open full workbook</Button>
        <div className="app-form-floatbar__actions">
          {step !== 'draft' && (
            <Button type="primary" icon={<CheckCircleOutlined />} onClick={advance}>{stepMeta.primary}</Button>
          )}
          {step === 'draft' && pricing.draft && !readOnly && (
            <>
              <Button icon={<EyeOutlined />} onClick={() => setPreview(true)}>Preview</Button>
              <Button icon={<SaveOutlined />} onClick={onSaveWording}>Save draft</Button>
              <Button type="primary" icon={<SendOutlined />} disabled={result.errors > 0} onClick={onSubmit}>Submit for review</Button>
            </>
          )}
        </div>
      </div>
    </>
  )
}

// --- Step 1 · Member data & experience --------------------------------------
function StepExperience({ rn, pricing, result, readOnly, setPricing }: RenPricingStepProps) {
  const e = pricing.experience
  const totalDays = e.observedDays + e.remainingDays
  const setExp = (patchExp: Partial<typeof e>) => setPricing((p) => ({ ...p, experience: { ...p.experience, ...patchExp } }))
  const num = (value: number, onChange: (v: number) => void, prefix?: string) =>
    readOnly ? <Text>{prefix ?? ''}{value.toLocaleString()}</Text> : (
      <InputNumber<number> value={value} style={{ width: 160 }} min={0}
        formatter={(v) => `${prefix ?? ''}${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
        parser={(v) => Number((v ?? '').replace(/[₱,\s]/g, '')) || 0}
        onChange={(v) => onChange(v ?? 0)} />
    )

  return (
    <FormSection wide title="Member data & experience"
      description="The validated membership and the account's own renewal experience — carried in, not re-entered. Figures recalculate live as you adjust them.">
      <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered
        items={[
          { key: 'cd', label: 'Current policy dates', children: `${formatDate(rn.currentContract.from)} – ${formatDate(rn.currentContract.to)}` },
          { key: 'as', label: 'Evaluation / as-of date', children: formatDate(rn.reports.cutoff ?? rn.currentContract.to) },
          { key: 'obs', label: 'Observation period', children: `${e.observedDays} days observed · ${e.remainingDays} remaining (of ${totalDays})` },
          { key: 'split', label: 'Principal / dependent split', children: `${rn.members.principal.toLocaleString()} / ${rn.members.dependent.toLocaleString()}` },
          { key: 'nc', label: 'Net claims (billed)', children: num(e.netClaims, (v) => setExp({ netClaims: v }), '₱ ') },
          { key: 'ccd', label: 'CCD availments (estimate)', children: num(e.ccd, (v) => setExp({ ccd: v }), '₱ ') },
          { key: 'prem', label: 'Validated membership fees / premium', children: num(e.premium, (v) => setExp({ premium: v }), '₱ ') },
          { key: 'ape', label: 'APE (accounted separately)', children: peso(result.apeTotal) },
          { key: 'od', label: 'Observed days', children: num(e.observedDays, (v) => setExp({ observedDays: Math.max(1, v) })) },
          { key: 'rd', label: 'Remaining days', children: num(e.remainingDays, (v) => setExp({ remainingDays: v })) },
          { key: 'basis', label: 'Premium basis / modal factor', children: 'Annual basis · modal factors applied at output' },
          { key: 'claims', label: 'Claims basis', children: (
            readOnly ? <Text>{e.claimsBasis === 'net' ? 'Net (billed) claims' : 'Incurred claims'}</Text> : (
              <Radio.Group value={e.claimsBasis} onChange={(ev) => setExp({ claimsBasis: ev.target.value })}
                options={[{ value: 'net', label: 'Net (billed)' }, { value: 'incurred', label: 'Incurred' }]} />
            )
          ) },
        ]} />

      <div style={{ marginTop: 16, padding: 12, border: '1px solid #f0f0f0', borderRadius: 8 }}>
        <Text strong>Historical experience</Text>
        <Paragraph type="secondary" style={{ fontSize: 13, margin: '4px 0 8px' }}>
          Blend the prior policy year with the current year (weighted averaging). Actual historical results are kept separate from the projected current year.
        </Paragraph>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <Switch checked={e.useHistorical} disabled={readOnly} onChange={(v) => setExp({ useHistorical: v })} />
          <Text>Use weighted historical averaging</Text>
          {e.useHistorical && (
            <Select style={{ width: 220 }} disabled={readOnly}
              value={pricing.assumptions.find((x) => x.key === 'historicalWeight')?.value}
              onChange={(v) => setPricing((p) => applyRenAssumptionEdit(p, 'historicalWeight', v))}
              options={[0.2, 0.3, 0.4, 0.5].map((w) => ({ value: w, label: `Prior year ${Math.round(w * 100)}% · current ${Math.round((1 - w) * 100)}%` }))} />
          )}
          <Text type="secondary" style={{ fontSize: 13 }}>Prior-year loss ratio {pct(e.priorYearLossRatio)}</Text>
        </div>
      </div>

      <Descriptions size="small" column={{ xs: 1, sm: 3 }} bordered style={{ marginTop: 16 }}
        items={[
          { key: 'lr', label: 'Loss ratio (combined)', children: pct(result.lossRatio) },
          { key: 'pu', label: 'Principal utilization', children: pct(e.principalUtil) },
          { key: 'du', label: 'Dependent utilization', children: pct(e.dependentUtil) },
        ]} />

      <RenKeyTerms terms={['Net claims', 'APE', 'Credibility']} />
    </FormSection>
  )
}

// --- Step 2 · Working assumptions -------------------------------------------
function StepAssumptions({ pricing, result, readOnly, setPricing }: RenPricingStepProps) {
  const rows = pricing.assumptions
  const setVal = (key: string, value: number) => setPricing((p) => applyRenAssumptionEdit(p, key, value))

  return (
    <FormSection wide title="Working assumptions"
      description="Account-specific, versioned assumptions — not copied sample percentages. Each quotation version retains its own assumption snapshot.">
      <Alert type="info" showIcon style={{ marginBottom: 12 }}
        message="IBNR context"
        description={`The CCD-versus-net-claims gap (${peso(result.reconDiff)}) is supporting information for assessing IBNR — it is not itself the reserve or an approved IBNR percentage.`} />
      <Table size="small" pagination={false} rowKey="key" dataSource={rows}
        columns={[
          { title: 'Assumption', dataIndex: 'name' },
          { title: 'Category', dataIndex: 'category', width: 120, render: (v: string) => <Tag>{v}</Tag> },
          {
            title: 'Working value', key: 'value', width: 180,
            render: (_: unknown, r) => readOnly || !r.editable
              ? <Text>{r.unit === 'percent' ? `${(r.value * 100).toFixed(2).replace(/\.00$/, '')}%` : r.unit === 'currency' ? peso(r.value) : r.value}</Text>
              : (
                <Input defaultValue={editableRenAssumption(r.value, r.unit)} style={{ width: 150 }}
                  suffix={r.unit === 'percent' ? '%' : r.unit === 'currency' ? '₱' : ''}
                  onBlur={(ev) => { const n = parseRenAssumption(ev.target.value, r.unit); if (n != null) setVal(r.key, n) }}
                  onPressEnter={(ev) => { const n = parseRenAssumption((ev.target as HTMLInputElement).value, r.unit); if (n != null) setVal(r.key, n) }} />
              ),
          },
          {
            title: 'Change', key: 'chg', width: 100,
            render: (_: unknown, r) => r.value === r.original ? <Text type="secondary">—</Text>
              : <Tag color={r.value > r.original ? 'red' : 'green'}>{r.value > r.original ? '↑' : '↓'}</Tag>,
          },
          { title: 'Source / basis', dataIndex: 'basis' },
        ]} />
      <RenKeyTerms terms={['IBNR', 'Credibility']} />
    </FormSection>
  )
}

// --- Step 3 · Benefit costing & calculation ---------------------------------
function StepCalculate({ result }: RenPricingStepProps) {
  const stages: { n: number; label: string; value: string; detail: string }[] = [
    { n: 1, label: 'Annualized net claims', value: peso(result.annualizedClaims), detail: 'Current net claims projected to a full year (net claims ÷ observed days × full year).' },
    { n: 2, label: 'Blended with history', value: peso(result.blendedClaims), detail: 'Weighted with the prior policy year where historical averaging is on; otherwise equals annualized.' },
    { n: 3, label: 'Credibility blend (applied once)', value: peso(result.blendedRequired), detail: `Account experience ${pct(result.wClient)} vs actuarial reference ${pct(result.wRef)} (reference = current premium × 0.80).` },
    { n: 4, label: '+ IBNR', value: peso(result.claimsInclIBNR), detail: 'Incurred-but-not-reported allowance applied to the blended claims.' },
    { n: 5, label: '+ Medical inflation', value: peso(result.projectedClaims), detail: `Trend applied (${peso(result.inflationAmount)} inflation amount).` },
    { n: 6, label: '+ APE (separate)', value: peso(result.apeTotal), detail: 'Annual physical exam costed per member and added once — never folded into net claims.' },
    { n: 7, label: '+ Direct costs', value: peso(result.directCosts), detail: 'Retainer / physician / nurse or other direct costs, where applicable.' },
    { n: 8, label: '÷ (1 − commission − margin − risk)', value: peso(result.requiredPremium), detail: `Gross-up for loadings → required group premium. Commission effective ${pct(result.commissionEff)}.` },
    { n: 9, label: 'Required overall uplift', value: signedPct(result.requiredUplift), detail: `Required premium ${peso(result.requiredPremium)} ÷ current premium ${peso(result.currentPremium)} − 1.` },
  ]
  return (
    <FormSection wide title="Benefit costing & calculation"
      description="The renewal build-up, stage by stage. Credibility is applied exactly once; APE is accounted separately; no rider or direct expense is loaded twice.">
      <Collapse accordion items={stages.map((s) => ({
        key: String(s.n),
        label: (
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <span><Tag color="blue">{s.n}</Tag>{s.label}</span>
            <Text strong>{s.value}</Text>
          </div>
        ),
        children: <Text type="secondary" style={{ fontSize: 13 }}>{s.detail}</Text>,
      }))} />
      <RenKeyTerms terms={['IBNR', 'APE', 'Credibility', 'Required premium']} />
    </FormSection>
  )
}

// --- Step 4 · Renewal options & proposed rates ------------------------------
function StepOptions({ rn, pricing, result, readOnly, setPricing }: RenPricingStepProps) {
  const setOption = (id: RenOptionId) => setPricing((p) => ({ ...p, selectedOptionId: id }))
  const selected = pricing.selectedOptionId

  return (
    <FormSection wide title="Renewal options & proposed rates"
      description="Status quo keeps the benefit package unchanged (rates may still change); the enhancement option adds the requested benefit. Different treatment by population is allowed.">
      <Radio.Group value={selected} disabled={readOnly} onChange={(e) => setOption(e.target.value)} style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {result.options.map((o) => (
          <Radio.Button key={o.id} value={o.id} style={{ height: 'auto', padding: '8px 14px' }}>
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontWeight: 600 }}>{o.name} · {signedPct(o.overallPct)}</div>
              <div style={{ fontSize: 12, color: '#8c93a0' }}>{peso(o.proposedValue)} account value</div>
            </div>
          </Radio.Button>
        ))}
      </Radio.Group>

      {result.options.filter((o) => o.id === selected).map((o) => (
        <div key={o.id}>
          <Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 13 }}>{o.benefitNote}</Text>
          <Table size="small" pagination={false} rowKey="memberType" dataSource={o.rates}
            columns={[
              { title: 'Member type', dataIndex: 'memberType' },
              { title: 'Headcount', dataIndex: 'headcount', align: 'right', render: (v: number) => v.toLocaleString() },
              { title: 'Current rate', dataIndex: 'currentRate', align: 'right', render: (v: number) => peso(v) },
              { title: 'Proposed rate', dataIndex: 'proposedRate', align: 'right', render: (v: number) => peso(v) },
              { title: 'Change', dataIndex: 'changeAmt', align: 'right', render: (v: number) => peso(v) },
              { title: 'Change %', dataIndex: 'changePct', align: 'right', render: (v: number) => signedPct(v) },
              { title: 'Proposed value', dataIndex: 'proposedValue', align: 'right', render: (v: number) => peso(v) },
            ]}
            summary={() => (
              <Table.Summary.Row>
                <Table.Summary.Cell index={0} colSpan={2}><Text strong>Group (before VAT)</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={2} align="right"><Text strong>{peso(o.currentValue)}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={3} align="right" />
                <Table.Summary.Cell index={4} align="right" />
                <Table.Summary.Cell index={5} align="right"><Text strong>{signedPct(o.overallPct)}</Text></Table.Summary.Cell>
                <Table.Summary.Cell index={6} align="right"><Text strong>{peso(o.proposedValue)}</Text></Table.Summary.Cell>
              </Table.Summary.Row>
            )} />

          <Text strong style={{ display: 'block', margin: '16px 0 8px' }}>Per-plan comparison</Text>
          <Table size="small" pagination={false} rowKey="code"
            dataSource={rn.planCodes.map((pc) => {
              const rate = o.rates.find((r) => r.memberType === pc.member)
              const proposed = Math.round(pc.premium * (1 + (rate?.changePct ?? 0)))
              return { code: pc.code, member: pc.member, room: pc.room, current: pc.premium, proposed, changePct: pc.premium ? proposed / pc.premium - 1 : 0, value: proposed * (pc.member === 'Principal' ? rn.members.principal : rn.members.dependent) }
            })}
            columns={[
              { title: 'Plan / member type', key: 'pm', render: (_: unknown, r) => `${r.code} · ${r.member}` },
              { title: 'Current rate', dataIndex: 'current', align: 'right', render: (v: number) => peso(v) },
              { title: 'Proposed rate', dataIndex: 'proposed', align: 'right', render: (v: number) => peso(v) },
              { title: 'Change %', dataIndex: 'changePct', align: 'right', render: (v: number) => signedPct(v) },
              { title: 'Proposed account value', dataIndex: 'value', align: 'right', render: (v: number) => peso(v) },
            ]} />
        </div>
      ))}
      <Text type="secondary" style={{ display: 'block', marginTop: 12, fontSize: 12 }}>
        An option is a pricing alternative; a revision (version) is a later offer. Both account values use a consistent before-VAT, annual-mode basis.
      </Text>
    </FormSection>
  )
}

// --- Step 5 · Create draft rate sheet ---------------------------------------
function StepDraft({
  rn, pricing, result, readOnly, preparedBy, onCreate, onUpdateFromPricing, wording, setWording, preview, setPreview,
}: RenPricingStepProps & {
  preparedBy: string
  onCreate: () => void
  onUpdateFromPricing: () => void
  wording: RenDraftRateSheet['wording']
  setWording: (w: RenDraftRateSheet['wording']) => void
  preview: boolean
  setPreview: (v: boolean) => void
}) {
  const draft = pricing.draft
  // Stale detection: does the current pricing differ from the stored draft?
  const freshDraft = !!draft && draft.signature !== renPricingSignature(result, result.selected.id)

  if (!draft) {
    return (
      <FormSection wide title="Create draft rate sheet"
        description="Create the draft rate sheet from the current pricing. This saves a real draft version — a document you can edit, preview and submit for review.">
        {result.errors > 0 && (
          <Alert type="error" showIcon style={{ marginBottom: 16 }}
            message="Resolve pricing errors first"
            description={`The pricing has ${result.errors} plan row(s) with no reference rate. Fix the plan details in Inputs & Benefits before creating a draft rate sheet.`} />
        )}
        <Result
          icon={<FileAddOutlined style={{ color: '#2b6cb0' }} />}
          title="No draft rate sheet yet"
          subTitle="A draft captures a rate-sheet reference + revision, the source pricing version, editable quotation wording, and a matching marked renewal SOB. It is distinct from a preview."
          extra={!readOnly && (
            <Button type="primary" icon={<FileAddOutlined />} disabled={result.errors > 0} onClick={onCreate}>
              Create draft rate sheet
            </Button>
          )}
        />
      </FormSection>
    )
  }

  return (
    <FormSection wide title="Draft rate sheet"
      description="This is the saved draft rate sheet. Edit the wording, preview it, save your changes, and submit it for review when ready.">
      {freshDraft && !readOnly && (
        <Alert type="warning" showIcon style={{ marginBottom: 16 }}
          message="Pricing changed since this draft was prepared"
          description={
            <Space direction="vertical">
              <span>The draft below still shows the figures captured at revision {draft.revision}. Update it to match the current workbook, or submit the draft as prepared.</span>
              <Button size="small" onClick={onUpdateFromPricing}>Update draft from current pricing</Button>
            </Space>
          } />
      )}

      {/* Document header */}
      <div style={{ paddingBottom: 12, borderBottom: '1px solid #f0f0f0', marginBottom: 16 }}>
        <Title level={5} style={{ margin: 0 }}>Rate sheet · {draft.rsId}</Title>
        <Text type="secondary">Revision {draft.revision}</Text>
      </div>

      {/* Editable wording */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, marginBottom: 20 }}>
        <WordingField label="Coverage" value={wording.coverage} disabled={readOnly}
          onChange={(v) => setWording({ ...wording, coverage: v })} />
        <WordingField label="Validity" value={wording.validity} disabled={readOnly}
          onChange={(v) => setWording({ ...wording, validity: v })} />
      </div>

      <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered
        items={[
          { key: 'rs', label: 'Rate sheet', children: `${draft.rsId} · rev ${draft.revision}` },
          { key: 'opt', label: 'Selected option', children: draft.optionName },
          { key: 'acct', label: 'Account / renewal', children: `${rn.code} · ${formatDate(draft.renewalPeriod.from)} – ${formatDate(draft.renewalPeriod.to)}` },
          { key: 'prep', label: 'Prepared by', children: `${preparedBy} · Actuarial Analyst` },
          { key: 'prin', label: 'Principal rate', children: `${peso(draft.principalCurrent)} → ${peso(draft.principalProposed)}` },
          { key: 'dep', label: 'Dependent rate', children: `${peso(draft.dependentCurrent)} → ${peso(draft.dependentProposed)}` },
          { key: 'pct', label: 'Overall change', children: signedPct(draft.overallPct) },
          { key: 'total', label: 'Proposed account value (before VAT)', children: peso(draft.total) },
        ]} />

      <Text strong style={{ display: 'block', margin: '16px 0 8px' }}>Payment modes (total group, before VAT)</Text>
      <Table size="small" pagination={false} rowKey="mode" style={{ maxWidth: 420 }}
        dataSource={[
          { mode: 'Annual', amt: draft.paymentModes.annual },
          { mode: 'Semi-annual', amt: draft.paymentModes.semiAnnual },
          { mode: 'Quarterly', amt: draft.paymentModes.quarterly },
        ]}
        columns={[{ title: 'Mode', dataIndex: 'mode' }, { title: 'Per payment', dataIndex: 'amt', align: 'right', render: (v: number) => peso(v) }]} />
      <Paragraph type="secondary" style={{ fontSize: 12, marginTop: 8 }}>
        VAT is applied separately at output; payment-mode factors are explicit, not a division of the annual total.
      </Paragraph>

      {/* Benefits & conditions */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, margin: '8px 0 20px' }}>
        <WordingField label="Benefits & conditions" value={wording.conditions} disabled={readOnly}
          onChange={(v) => setWording({ ...wording, conditions: v })} />
        <WordingField label="Exclusions & remarks" value={wording.remarks} disabled={readOnly}
          onChange={(v) => setWording({ ...wording, remarks: v })} />
      </div>

      {/* Linked marked renewal SOB */}
      <Text strong>Linked marked renewal SOB (rev {draft.revision} — same authoritative records)</Text>
      <Table size="small" pagination={false} rowKey="benefit" style={{ marginTop: 8 }} dataSource={draft.sob}
        columns={[
          { title: 'Benefit', dataIndex: 'benefit' },
          { title: 'Current', dataIndex: 'current', width: 160 },
          { title: 'Renewal', dataIndex: 'renewal', width: 160 },
          { title: 'Change', dataIndex: 'change', width: 120, render: (v: string) => <Tag color={v === 'Unchanged' ? 'default' : 'blue'}>{v}</Tag> },
        ]} />

      {/* Signature */}
      <div style={{ marginTop: 20, display: 'flex', gap: 48, flexWrap: 'wrap' }}>
        <div><Text type="secondary" style={{ fontSize: 12 }}>Prepared by</Text><div>{preparedBy} · Actuarial Analyst</div></div>
        <div><Text type="secondary" style={{ fontSize: 12 }}>Approval</Text><div>Actuarial Supervisor · on submission for review</div></div>
      </div>

      {readOnly && (
        <Alert style={{ marginTop: 20 }} type="info" showIcon message="This version is protected — it has been submitted or beyond." />
      )}

      <RenDraftPreview open={preview} onClose={() => setPreview(false)} rn={rn} draft={draft} wording={wording} />
    </FormSection>
  )
}

function WordingField({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <div>
      <div style={{ marginBottom: 4 }}><Text strong style={{ fontSize: 13 }}>{label}</Text></div>
      <Input.TextArea rows={3} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

function RenDraftPreview({ open, onClose, rn, draft, wording }: {
  open: boolean; onClose: () => void; rn: import('../../../../../domain/renewal').RenewalCase
  draft: RenDraftRateSheet; wording: RenDraftRateSheet['wording']
}) {
  const { Paragraph: P } = Typography
  return (
    <Modal open={open} width={680} title={`Draft renewal rate sheet ${draft.rsId} v${draft.revision}`} onCancel={onClose}
      footer={[<Button key="x" onClick={onClose}>Close</Button>]}>
      <div className="rnw-doc">
        <div className="rnw-doc-ribbon">DRAFT — demo only, not a released rate sheet</div>
        <div style={{ padding: 8 }}>
          <P style={{ marginBottom: 4 }}><b>{rn.name}</b> ({rn.code})</P>
          <P style={{ marginBottom: 4 }}>Renewal period {formatDate(draft.renewalPeriod.from)} – {formatDate(draft.renewalPeriod.to)} · {draft.optionName} · {signedPct(draft.overallPct)}</P>
          <P style={{ marginBottom: 4 }}>Principal {peso(draft.principalCurrent)} → {peso(draft.principalProposed)} · Dependent {peso(draft.dependentCurrent)} → {peso(draft.dependentProposed)}</P>
          <P style={{ marginBottom: 4 }}>Proposed account value (before VAT): {peso(draft.total)}</P>
          <P type="secondary" style={{ fontSize: 13 }}>{wording.coverage}</P>
          <P type="secondary" style={{ fontSize: 13 }}>{wording.validity}</P>
          <P type="secondary" style={{ fontSize: 13 }}>{wording.conditions}</P>
          {wording.remarks && <P type="secondary" style={{ fontSize: 13 }}>Remarks: {wording.remarks}</P>}
        </div>
      </div>
    </Modal>
  )
}
