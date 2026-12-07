// ===========================================================================
// Renewal Work Area 2 — Inputs & Benefits.
//
// The analyst turns the carried-forward account + loaded experience into the
// structured renewal inputs that feed Pricing & Rate Sheet. Sections:
//   A. Current membership & plans (carried forward, read-only — Actuarial does
//      not re-key member counts on a renewal).
//   B. Current benefits vs requested renewal benefits — EDITABLE: the analyst
//      adds / edits / removes the requested renewal benefits (incl. enhancement
//      options) and the pricing treatment for each.
//   C. Experience & premium validation — EDITABLE: the analyst validates and, if
//      needed, corrects the premium / net claims / CCD figures, the claims basis
//      and the historical-weighting choice. These write through to the shared
//      pricing experience so Pricing is built on exactly what is validated here.
//   D. Claims-vs-CCD reconciliation (derived from the validated figures above;
//      never summed, APE kept separate).
//   E. Supervisor decking — a readiness review BEFORE pricing, distinct from the
//      later quotation approvals.
// ===========================================================================
import { useState, type ReactNode } from 'react'
import {
  App, Alert, Button, Checkbox, Descriptions, Input, InputNumber, Modal,
  Segmented, Select, Space, Table, Tag, Typography,
} from 'antd'
import {
  CheckCircleOutlined, DeleteOutlined, PlusOutlined, ReloadOutlined,
  RollbackOutlined, SaveOutlined,
} from '@ant-design/icons'
import { FormSection } from '../../../../components/ui/FormSection'
import { RemarksField } from '../../../../components/comments/RemarksField'
import { canActuarial, roleLabel } from '../../../../domain/access'
import { formatDate, formatDateTime } from '../../../../lib/format'
import {
  blankRenActuarialWork, defaultRenBenefits, ensureRenActuarial, ensureRenInputs,
  newRenBenefitId, renLog, type RenBenefitInput,
} from '../../../../domain/renewalActuarial'
import {
  ensureRenPricing, seedRenExperience, type RenExperience,
} from '../../../../domain/renewalActuarialPricing'
import { reportsReady } from '../../../../domain/renewal'
import { RenewalExtractsBody } from '../../../renewals/shared'
import type { RenActuarialProps } from '../shared'
import { peso, pct } from '../pricing/renPricingShared'

const { Text } = Typography
const now = () => new Date().toISOString()

const CHANGE_OPTIONS: RenBenefitInput['change'][] = ['Unchanged', 'Enhanced', 'Reduced', 'Added', 'Removed']

export function RenInputsBenefits({ rn, patch, goArea, role, user }: RenActuarialProps) {
  const { message } = App.useApp()
  const a = ensureRenActuarial(rn)

  const mine = rn.actuarial?.assignedAnalystId === user.id
  const canWork = canActuarial(role, 'work') && mine
  const readOnly = !canWork
  const canDeck = canActuarial(role, 'assign') // Supervisor owns decking

  // Local, editable drafts (persisted record, else seeded defaults).
  const [benefits, setBenefits] = useState<RenBenefitInput[]>(() => ensureRenInputs(rn).benefits)
  const [basisNotes, setBasisNotes] = useState<string>(() => ensureRenInputs(rn).basisNotes ?? '')
  const [exp, setExp] = useState<RenExperience>(() => rn.actuarial?.pricing?.experience ?? seedRenExperience(rn))
  const saved = rn.actuarial?.inputs

  const [memberView, setMemberView] = useState<'Principal' | 'Dependent' | 'Combined'>('Combined')
  const [returning, setReturning] = useState(false)
  const [reason, setReason] = useState('')

  const decking = a.decking
  const inDecking = a.status === 'decking'
  // Inputs lock once the pack is with the Supervisor or cleared for pricing.
  const locked = readOnly || inDecking || decking?.status === 'cleared'

  // ---- Benefit-table editing ----------------------------------------------
  const setBenefit = (id: string, p: Partial<RenBenefitInput>) =>
    setBenefits((rows) => rows.map((r) => (r.id === id ? { ...r, ...p } : r)))
  const addBenefit = () =>
    setBenefits((rows) => [...rows, { id: newRenBenefitId(), benefit: '', current: '', renewal: '', change: 'Added', treatment: '' }])
  const removeBenefit = (id: string) =>
    setBenefits((rows) => rows.filter((r) => r.id !== id))
  const resetBenefits = () => {
    setBenefits(defaultRenBenefits(rn))
    message.info('Reset to the carried-forward benefits.')
  }
  const loadRequestedEnhancement = () => {
    setBenefits((rows) => [
      ...rows,
      { id: newRenBenefitId(), benefit: 'Dental (requested)', current: 'Not covered', renewal: '₱12,000 benefit', change: 'Added', treatment: 'Incremental cost — enhancement option only' },
    ])
    message.success('Added a requested enhancement row — edit as needed.')
  }

  // ---- Experience editing --------------------------------------------------
  const setExpField = (p: Partial<RenExperience>) => setExp((e) => ({ ...e, ...p }))
  const resetExperience = () => {
    setExp(seedRenExperience(rn))
    message.info('Reset experience to the loaded extracts.')
  }

  // ---- Validation ----------------------------------------------------------
  const benefitErrors = benefits.some((b) => !b.benefit.trim())
  const noBenefits = benefits.length === 0
  const expErrors = !exp.premium || exp.netClaims < 0 || exp.ccd < 0
  const canSave = canWork && !locked && !noBenefits && !benefitErrors && !expErrors

  // ---- Persistence ---------------------------------------------------------
  function persistInputs(d: typeof rn) {
    const cur = d.actuarial ?? blankRenActuarialWork(d)
    d.actuarial = {
      ...cur,
      inputs: { benefits, basisNotes, completedAt: saved?.completedAt, completedBy: saved?.completedBy },
      // Write the validated experience through to the shared pricing record so
      // Pricing is built on exactly these figures.
      pricing: { ...ensureRenPricing(d), experience: exp },
    }
  }

  function save() {
    if (!canSave) return
    patch((d) => {
      persistInputs(d)
      renLog(d, 'Analyst saved the renewal inputs & benefits.')
    })
    message.success('Inputs & benefits saved.')
  }

  // Save the inputs and move straight on to Pricing & Rate Sheet — no separate
  // Supervisor decking gate; entering the benefits is enough to proceed.
  function saveAndContinue() {
    if (!canSave) { message.error('Resolve the highlighted inputs before continuing.'); return }
    patch((d) => {
      persistInputs(d)
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      const completedAreas = cur.completedAreas.includes('inputs') ? cur.completedAreas : [...cur.completedAreas, 'inputs' as const]
      d.actuarial = {
        ...cur,
        inputs: { ...cur.inputs!, completedAt: now(), completedBy: user.name },
        status: 'pricing',
        currentArea: 'pricing',
        completedAreas,
      }
      renLog(d, 'Analyst completed inputs & benefits — continued to Pricing & Rate Sheet.')
    })
    message.success('Inputs & benefits saved — moving to Pricing & Rate Sheet.')
    goArea('pricing')
  }

  // ---- Decking actions -----------------------------------------------------
  function clearDecking() {
    patch((d) => {
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      const completedAreas = cur.completedAreas.includes('inputs') ? cur.completedAreas : [...cur.completedAreas, 'inputs' as const]
      d.actuarial = {
        ...cur,
        status: 'pricing',
        currentArea: 'pricing',
        completedAreas,
        decking: { status: 'cleared', by: user.name, at: now() },
        approvals: [...(cur.approvals ?? []), { decision: 'decked', by: user.name, role: roleLabel(role), at: now(), revision: cur.revision }],
      }
      renLog(d, 'Supervisor cleared the input pack for pricing (decking).')
    })
    message.success('Input pack cleared — moving to Pricing & Rate Sheet.')
    goArea('pricing')
  }

  function returnDecking() {
    if (!reason.trim()) { message.error('Add a note so the analyst knows what to revisit.'); return }
    patch((d) => {
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      d.actuarial = {
        ...cur,
        status: 'in-review',
        decking: { status: 'returned', by: user.name, at: now(), comments: reason.trim() },
        approvals: [...(cur.approvals ?? []), { decision: 'decking-returned', by: user.name, role: roleLabel(role), at: now(), revision: cur.revision, reason: reason.trim() }],
      }
      renLog(d, `Supervisor returned the input pack for clarification: ${reason.trim()}`)
    })
    setReturning(false)
    setReason('')
    message.warning('Input pack returned to the analyst.')
  }

  // ---- Derived (from the editable experience) ------------------------------
  const overAge = Math.round(rn.members.principal * 0.04)
  const util = memberView === 'Principal' ? exp.principalUtil : memberView === 'Dependent' ? exp.dependentUtil : (exp.principalUtil + exp.dependentUtil) / 2
  const claimsTotal = exp.observedDays ? Math.round(exp.netClaims * ((exp.observedDays + exp.remainingDays) / exp.observedDays)) : exp.netClaims
  const reconDiff = claimsTotal - exp.ccd
  const apeTotal = 350 * (rn.members.principal + rn.members.dependent)

  // A compact editable peso field used in the experience grid.
  const pesoInput = (value: number, onChange: (v: number) => void, status?: 'error') => (
    <InputNumber<number> value={value} min={0} style={{ width: '100%' }} disabled={locked} status={status}
      formatter={(val) => `₱ ${val}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
      parser={(val) => Number((val ?? '').replace(/[₱\s,]/g, '')) || 0}
      onChange={(v) => onChange(v ?? 0)} />
  )

  return (
    <>
      {saved?.completedAt && (
        <Alert type="success" showIcon style={{ marginBottom: 16 }}
          message={`Inputs completed by ${saved.completedBy ?? '—'} · ${formatDateTime(saved.completedAt)}`}
          description="These inputs feed Pricing & Rate Sheet. You can refine them and save again." />
      )}

      {/* Renewal data extracts — the source experience pulled from MDA, Claims
          and CCD. Same figures Sales sees on the renewal record; read-only here. */}
      {reportsReady(rn) && (
        <FormSection wide title="Renewal data extracts"
          description="The Member Data, claims and CCD extracts pulled from MDA, Claims and CCD — the experience this renewal quotation is priced on. Received with the request; no manual spreadsheet assembly."
          extra={<Tag color="green" icon={<CheckCircleOutlined />}>All extracts received</Tag>}>
          <RenewalExtractsBody rn={rn} />
        </FormSection>
      )}

      {/* A · Current membership & plans (carried forward, read-only) */}
      <FormSection wide title="Current membership & plans"
        description="Principals and dependents shown separately, with the carried-forward plans and demographics. Carried forward from the account — not re-keyed on a renewal.">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 12 }}>
          <Stat label="Principals" value={rn.members.principal.toLocaleString()} />
          <Stat label="Dependents" value={rn.members.dependent.toLocaleString()} />
          <Stat label="Total lives" value={(rn.members.principal + rn.members.dependent).toLocaleString()} />
          <Stat label="Affiliates" value={rn.affiliates.length || 'None'} />
        </div>
        <Table size="small" pagination={false} rowKey="code" dataSource={rn.planCodes}
          columns={[
            { title: 'Plan code', dataIndex: 'code' },
            { title: 'Member', dataIndex: 'member', width: 110 },
            { title: 'Room / network', dataIndex: 'room', width: 150 },
            { title: 'MBL', dataIndex: 'mbl', align: 'right', width: 130, render: (v: number) => peso(v) },
            { title: 'Current rate', dataIndex: 'premium', align: 'right', width: 140, render: (v: number) => peso(v) },
            { title: 'Mode', dataIndex: 'mode', width: 110 },
          ]} />
        {rn.affiliates.length > 0 && (
          <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 13 }}>
            Included affiliates: {rn.affiliates.join(', ')} — consolidated with the source account retained so the same record is not counted twice.
          </Text>
        )}
        {overAge > 0 && (
          <Alert type="warning" showIcon style={{ marginTop: 12 }}
            message={`${overAge.toLocaleString()} over-age / exceptional principals flagged`}
            description="Flagged for the applicable account rules and approval — not silently removed, and no single universal age concession is applied." />
        )}
      </FormSection>

      {/* B · Current vs requested benefits (EDITABLE) */}
      <FormSection wide title="Current benefits vs requested renewal benefits"
        description="Carried-forward benefits are seeded for you. Add, edit or remove the requested renewal benefits and set how Pricing should treat each. A status-quo option keeps the package unchanged — its renewal rates may still change."
        extra={
          !locked && (
            <Space>
              <Button size="small" icon={<ReloadOutlined />} onClick={resetBenefits}>Reset to carried-forward</Button>
              <Button size="small" icon={<PlusOutlined />} onClick={loadRequestedEnhancement}>Add enhancement</Button>
              <Button size="small" type="primary" icon={<PlusOutlined />} onClick={addBenefit}>Add benefit</Button>
            </Space>
          )
        }>
        {noBenefits ? (
          <Alert type="warning" showIcon message="No benefits defined yet"
            description={locked ? 'The analyst has not defined the renewal benefits.' : 'Add a benefit, or reset to the carried-forward set to get started.'} />
        ) : (
          <Table<RenBenefitInput> size="small" pagination={false} rowKey="id" dataSource={benefits}
            columns={[
              {
                title: 'Benefit', dataIndex: 'benefit',
                render: (v: string, r) => locked ? (v || '—') : (
                  <Input value={v} placeholder="e.g. Dental" status={!v.trim() ? 'error' : undefined}
                    onChange={(e) => setBenefit(r.id, { benefit: e.target.value })} />
                ),
              },
              {
                title: 'Current coverage', dataIndex: 'current', width: 190,
                render: (v: string, r) => locked ? (v || '—') : (
                  <Input value={v} placeholder="e.g. Not covered" onChange={(e) => setBenefit(r.id, { current: e.target.value })} />
                ),
              },
              {
                title: 'Requested renewal', dataIndex: 'renewal', width: 190,
                render: (v: string, r) => locked ? (v || '—') : (
                  <Input value={v} placeholder="e.g. ₱12,000 benefit" onChange={(e) => setBenefit(r.id, { renewal: e.target.value })} />
                ),
              },
              {
                title: 'Change', dataIndex: 'change', width: 140,
                render: (v: RenBenefitInput['change'], r) => locked
                  ? <Tag color={v === 'Unchanged' ? 'default' : 'blue'}>{v}</Tag>
                  : (
                    <Select<RenBenefitInput['change']> value={v} style={{ width: '100%' }}
                      options={CHANGE_OPTIONS.map((o) => ({ value: o, label: o }))}
                      onChange={(val) => setBenefit(r.id, { change: val })} />
                  ),
              },
              {
                title: 'Pricing treatment', dataIndex: 'treatment',
                render: (v: string, r) => locked ? (v || '—') : (
                  <Input value={v} placeholder="e.g. Carried forward" onChange={(e) => setBenefit(r.id, { treatment: e.target.value })} />
                ),
              },
              ...(locked ? [] : [{
                title: '', width: 48,
                render: (_: unknown, r: RenBenefitInput) => (
                  <Button type="text" size="small" danger icon={<DeleteOutlined />}
                    aria-label="Remove benefit" onClick={() => removeBenefit(r.id)} />
                ),
              }]),
            ]} />
        )}
      </FormSection>

      {/* C · Experience & premium validation (EDITABLE) */}
      <FormSection wide title="Experience & premium validation"
        description="Validate the current policy-year experience. Correct any figure if the extracts need adjusting — these values feed Pricing directly. Billed, collected and estimated figures are kept distinct."
        extra={!locked && <Button size="small" icon={<ReloadOutlined />} onClick={resetExperience}>Reset to extracts</Button>}>
        <Segmented value={memberView} onChange={(v) => setMemberView(v as typeof memberView)}
          options={['Principal', 'Dependent', 'Combined']} style={{ marginBottom: 12 }} />
        <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered
          items={[
            { key: 'claims', label: 'Current-year net claims (billed)', children: locked ? peso(exp.netClaims) : pesoInput(exp.netClaims, (v) => setExpField({ netClaims: v })) },
            { key: 'prem', label: 'Validated premium (collected)', children: locked ? peso(exp.premium) : pesoInput(exp.premium, (v) => setExpField({ premium: v }), !exp.premium ? 'error' : undefined) },
            { key: 'ccd', label: 'CCD availments (estimated)', children: locked ? `${peso(exp.ccd)}${exp.ccdUnbilled ? ` · incl. ${peso(exp.ccdUnbilled)} unbilled` : ''}` : pesoInput(exp.ccd, (v) => setExpField({ ccd: v })) },
            { key: 'ape', label: 'APE utilization (separate)', children: peso(apeTotal) },
            { key: 'lr', label: `Loss ratio (${memberView.toLowerCase()})`, children: pct(util) },
            {
              key: 'prior', label: 'Prior policy-year loss ratio',
              children: locked
                ? `${pct(exp.priorYearLossRatio)}${exp.useHistorical ? ' · weighted in Pricing' : ' · available for weighting'}`
                : (
                  <Space>
                    <InputNumber<number> value={+(exp.priorYearLossRatio * 100).toFixed(1)} min={0} max={500} suffix="%"
                      style={{ width: 110 }} onChange={(v) => setExpField({ priorYearLossRatio: (v ?? 0) / 100 })} />
                    <Checkbox checked={exp.useHistorical} onChange={(e) => setExpField({ useHistorical: e.target.checked })}>Weight in Pricing</Checkbox>
                  </Space>
                ),
            },
            { key: 'commission', label: 'Commission', children: rn.channel === 'Direct' ? 'Direct — none' : `${rn.channel} · ${rn.intermediary}` },
            {
              key: 'basis', label: 'Selected claims basis',
              children: locked
                ? `${exp.claimsBasis === 'net' ? 'Net (billed) claims' : 'Incurred claims'} — chosen because it reflects settled cost`
                : (
                  <Select<RenExperience['claimsBasis']> value={exp.claimsBasis} style={{ width: 220 }}
                    options={[{ value: 'net', label: 'Net (billed) claims' }, { value: 'incurred', label: 'Incurred claims' }]}
                    onChange={(val) => setExpField({ claimsBasis: val })} />
                ),
            },
          ]} />
        <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
          Estimated figures (CCD) are shown separately from billed claims so an estimate is never mistaken for a settled amount. APE is kept separately identifiable and is not folded into net claims.
        </Text>
        <div style={{ marginTop: 16 }}>
          <div style={{ marginBottom: 4 }}><Text strong style={{ fontSize: 13 }}>Basis notes</Text></div>
          <Input.TextArea rows={2} value={basisNotes} disabled={locked}
            placeholder="Assumptions, adjustments, or notes on how these inputs were validated."
            onChange={(e) => setBasisNotes(e.target.value)} />
        </div>
      </FormSection>

      {/* D · Claims vs CCD reconciliation (derived) */}
      <FormSection wide title="Claims-versus-CCD reconciliation"
        description="Claims and CCD are compared, never summed as independent expenses.">
        <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered
          items={[
            { key: 'ct', label: 'Net claims total (annualized)', children: peso(claimsTotal) },
            { key: 'cc', label: 'CCD total (estimate)', children: peso(exp.ccd) },
            { key: 'diff', label: 'Difference (claims − CCD)', children: <Text type={reconDiff >= 0 ? undefined : 'danger'}>{peso(reconDiff)}</Text> },
            { key: 'basis', label: 'Comparison basis & period', children: `Billed claims vs estimated CCD · ${formatDate(rn.currentContract.from)} – ${formatDate(rn.currentContract.to)}` },
          ]} />
        <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 13 }}>
          Analyst remark: the CCD-vs-claims gap is informational for IBNR assessment and does not itself set the reserve. APE is identified separately and is not included in either total.
        </Text>
      </FormSection>

      {/* E · Supervisor decking */}
      <FormSection wide title="Supervisor decking"
        description="A readiness review before pricing: the Supervisor reviews the validated input pack and clears it for pricing, or returns it for clarification. Distinct from the later quotation approvals.">
        {!decking || decking.status === 'returned' ? (
          <Alert type={decking?.status === 'returned' ? 'warning' : 'info'} showIcon
            message={decking?.status === 'returned' ? 'Returned by the Supervisor' : 'Not yet submitted for decking'}
            description={decking?.status === 'returned'
              ? `${decking.comments ?? ''} — revise the input pack and re-submit for decking.`
              : 'The analyst validates the input pack above, then submits it to the Supervisor for decking.'} />
        ) : decking.status === 'pending' ? (
          <Alert type="warning" showIcon message="Awaiting Supervisor decking"
            description="The input pack is with the Supervisor for a readiness review." />
        ) : (
          <Alert type="success" showIcon message={`Cleared for pricing by ${decking.by ?? '—'}`}
            description={`Decked ${formatDate(decking.at)}. Pricing & Rate Sheet is unlocked.`} />
        )}
      </FormSection>

      {/* Action bar */}
      <div className="app-form-floatbar">
        <Text type="secondary">
          {canDeck && inDecking ? 'Review the input pack and clear it for pricing, or return it.'
            : canWork ? 'Add the inputs & benefits, then continue to Pricing & Rate Sheet.'
              : 'Read-only — you’re not the assigned analyst or the Supervisor.'}
        </Text>
        <div className="app-form-floatbar__actions">
          {canWork && !locked && (
            <Button icon={<SaveOutlined />} disabled={!canSave} onClick={save}>Save inputs</Button>
          )}
          {canWork && !inDecking && (
            <Button type="primary" icon={<CheckCircleOutlined />} disabled={!canSave} onClick={saveAndContinue}>Next: Pricing &amp; Rate Sheet ›</Button>
          )}
          {canDeck && inDecking && (
            <>
              <Button danger icon={<RollbackOutlined />} onClick={() => setReturning(true)}>Return for clarification</Button>
              <Button type="primary" icon={<CheckCircleOutlined />} onClick={clearDecking}>Clear for pricing</Button>
            </>
          )}
        </div>
      </div>

      <Modal open={returning} title="Return input pack for clarification" okText="Confirm return"
        okButtonProps={{ danger: true, disabled: !reason.trim() }}
        onOk={returnDecking} onCancel={() => { setReturning(false); setReason('') }}>
        <p style={{ marginTop: 0 }}>Tell the analyst what to revisit before pricing.</p>
        <RemarksField value={reason} onChange={setReason} ariaLabel="Decking return note"
          placeholder="e.g. Confirm the APE basis and the affiliate consolidation before pricing." />
      </Modal>
    </>
  )
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div style={{ border: '1px solid #f0f0f0', borderRadius: 8, padding: '10px 12px' }}>
      <div style={{ fontSize: 20, fontWeight: 600 }}>{value}</div>
      <div style={{ fontSize: 12, color: '#8c93a0' }}>{label}</div>
    </div>
  )
}
