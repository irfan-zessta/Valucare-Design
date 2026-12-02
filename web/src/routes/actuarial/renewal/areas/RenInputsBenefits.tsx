// ===========================================================================
// Renewal Work Area 2 — Inputs & Benefits.
//
// Renewal-specific sections built on the carried-forward account + loaded
// experience:
//   A. Current membership & plans (principals/dependents separately, affiliates,
//      plan/room/MBL, current rate & mode, headcount, demographics, over-age flag)
//   B. Current benefits vs requested renewal benefits (change + pricing treatment)
//   C. Experience & premium validation (net claims / CCD / APE / prior year;
//      billed vs collected vs estimated; Principal / Dependent / Combined views)
//   D. Claims-vs-CCD reconciliation (never summed; APE kept separate)
//   E. Supervisor decking — a readiness review BEFORE pricing, distinct from the
//      later quotation approvals.
// ===========================================================================
import { useState, type ReactNode } from 'react'
import {
  App, Alert, Button, Descriptions, Modal, Segmented, Table, Tag, Typography,
} from 'antd'
import { CheckCircleOutlined, RollbackOutlined, SendOutlined } from '@ant-design/icons'
import { FormSection } from '../../../../components/ui/FormSection'
import { RemarksField } from '../../../../components/comments/RemarksField'
import { canActuarial, roleLabel } from '../../../../domain/access'
import { formatDate } from '../../../../lib/format'
import {
  blankRenActuarialWork, ensureRenActuarial, renLog,
} from '../../../../domain/renewalActuarial'
import { seedRenExperience } from '../../../../domain/renewalActuarialPricing'
import { reportsReady } from '../../../../domain/renewal'
import { RenewalExtractsBody } from '../../../renewals/shared'
import type { RenActuarialProps } from '../shared'
import { peso, pct } from '../pricing/renPricingShared'

const { Text } = Typography
const now = () => new Date().toISOString()

interface BenefitRow {
  key: string
  benefit: string
  current: string
  renewal: string
  change: string
  treatment: string
}

export function RenInputsBenefits({ rn, patch, goArea, role, user }: RenActuarialProps) {
  const { message } = App.useApp()
  const a = ensureRenActuarial(rn)
  const e = rn.actuarial?.pricing?.experience ?? seedRenExperience(rn)

  const mine = rn.actuarial?.assignedAnalystId === user.id
  const canWork = canActuarial(role, 'work') && mine
  const canDeck = canActuarial(role, 'assign') // Supervisor owns decking

  const [memberView, setMemberView] = useState<'Principal' | 'Dependent' | 'Combined'>('Combined')
  const [returning, setReturning] = useState(false)
  const [reason, setReason] = useState('')

  const decking = a.decking
  const inDecking = a.status === 'decking'

  // ---- Over-age / exceptional population (illustrative, deterministic) ------
  const overAge = Math.round(rn.members.principal * 0.04)

  // ---- Decking actions -----------------------------------------------------
  function submitForDecking() {
    patch((d) => {
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      d.actuarial = { ...cur, status: 'decking', decking: { status: 'pending' } }
      renLog(d, 'Analyst submitted the validated input pack for Supervisor decking.')
    })
    message.success('Input pack submitted for Supervisor decking.')
  }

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

  // ---- Section data --------------------------------------------------------
  const benefits: BenefitRow[] = [
    { key: 'rb', benefit: 'Room & board', current: rn.planCodes[0]?.room ?? 'Per plan', renewal: rn.planCodes[0]?.room ?? 'Per plan', change: 'Unchanged', treatment: 'Carried forward — in reference rate' },
    { key: 'mbl', benefit: 'Maximum Benefit Limit', current: peso(rn.mbl), renewal: peso(rn.mbl), change: 'Unchanged', treatment: 'Carried forward' },
    { key: 'op', benefit: 'Outpatient consultations', current: 'Covered', renewal: 'Covered', change: 'Unchanged', treatment: 'Carried forward' },
    { key: 'ape', benefit: 'Annual physical exam (APE)', current: 'Covered', renewal: 'Covered', change: 'Unchanged', treatment: 'Costed separately (not in net claims)' },
    { key: 'em', benefit: 'Emergency care', current: 'Up to MBL', renewal: 'Up to MBL', change: 'Unchanged', treatment: 'Carried forward' },
    { key: 'dental', benefit: 'Dental (requested)', current: 'Not covered', renewal: '₱12,000 benefit', change: 'Added (option)', treatment: 'Incremental cost — enhancement option only' },
  ]

  const util = memberView === 'Principal' ? e.principalUtil : memberView === 'Dependent' ? e.dependentUtil : (e.principalUtil + e.dependentUtil) / 2
  const claimsTotal = e.observedDays ? Math.round(e.netClaims * ((e.observedDays + e.remainingDays) / e.observedDays)) : e.netClaims
  const reconDiff = claimsTotal - e.ccd
  const apeTotal = 350 * (rn.members.principal + rn.members.dependent)

  return (
    <>
      {/* Renewal data extracts — the source experience pulled from MDA, Claims
          and CCD. Same figures Sales sees on the renewal record; read-only here. */}
      {reportsReady(rn) && (
        <FormSection wide title="Renewal data extracts"
          description="The Member Data, claims and CCD extracts pulled from MDA, Claims and CCD — the experience this renewal quotation is priced on. Received with the request; no manual spreadsheet assembly."
          extra={<Tag color="green" icon={<CheckCircleOutlined />}>All extracts received</Tag>}>
          <RenewalExtractsBody rn={rn} />
        </FormSection>
      )}

      {/* A · Current membership & plans */}
      <FormSection wide title="Current membership & plans"
        description="Principals and dependents shown separately, with the carried-forward plans and demographics. Member Data is used throughout.">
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

      {/* B · Current vs requested benefits */}
      <FormSection wide title="Current benefits vs requested renewal benefits"
        description="Unchanged benefits are carried forward; only incremental enhancements are costed. A status-quo option keeps the package unchanged — its renewal rates may still change.">
        <Table<BenefitRow> size="small" pagination={false} rowKey="key" dataSource={benefits}
          columns={[
            { title: 'Benefit', dataIndex: 'benefit' },
            { title: 'Current coverage', dataIndex: 'current', width: 170 },
            { title: 'Requested renewal', dataIndex: 'renewal', width: 170 },
            { title: 'Change', dataIndex: 'change', width: 130, render: (v: string) => <Tag color={v.startsWith('Unchanged') ? 'default' : 'blue'}>{v}</Tag> },
            { title: 'Pricing treatment', dataIndex: 'treatment' },
          ]} />
      </FormSection>

      {/* C · Experience & premium validation */}
      <FormSection wide title="Experience & premium validation"
        description="Current policy-year experience. Billed, collected and estimated figures are kept distinct; the analyst selects the pricing basis.">
        <Segmented value={memberView} onChange={(v) => setMemberView(v as typeof memberView)}
          options={['Principal', 'Dependent', 'Combined']} style={{ marginBottom: 12 }} />
        <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered
          items={[
            { key: 'claims', label: 'Current-year net claims (billed)', children: peso(e.netClaims) },
            { key: 'prem', label: 'Validated premium (collected)', children: peso(e.premium) },
            { key: 'ccd', label: 'CCD availments (estimated)', children: `${peso(e.ccd)}${e.ccdUnbilled ? ` · incl. ${peso(e.ccdUnbilled)} unbilled` : ''}` },
            { key: 'ape', label: 'APE utilization (separate)', children: peso(apeTotal) },
            { key: 'lr', label: `Loss ratio (${memberView.toLowerCase()})`, children: pct(util) },
            { key: 'prior', label: 'Prior policy-year experience', children: `Loss ratio ${pct(e.priorYearLossRatio)} (available for weighting in Pricing)` },
            { key: 'commission', label: 'Commission', children: rn.channel === 'Direct' ? 'Direct — none' : `${rn.channel} · ${rn.intermediary}` },
            { key: 'basis', label: 'Selected claims basis', children: `${e.claimsBasis === 'net' ? 'Net (billed) claims' : 'Incurred claims'} — chosen because it reflects settled cost` },
          ]} />
        <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
          Estimated figures (CCD) are shown separately from billed claims so an estimate is never mistaken for a settled amount. APE is kept separately identifiable and is not folded into net claims.
        </Text>
      </FormSection>

      {/* D · Claims vs CCD reconciliation */}
      <FormSection wide title="Claims-versus-CCD reconciliation"
        description="Claims and CCD are compared, never summed as independent expenses.">
        <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered
          items={[
            { key: 'ct', label: 'Net claims total (annualized)', children: peso(claimsTotal) },
            { key: 'cc', label: 'CCD total (estimate)', children: peso(e.ccd) },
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
            : canWork ? 'Validate the input pack, then submit it for Supervisor decking.'
              : 'Read-only — you’re not the assigned analyst or the Supervisor.'}
        </Text>
        <div className="app-form-floatbar__actions">
          <Button onClick={() => goArea('review')}>Back to Review Request</Button>
          {canWork && !inDecking && (decking?.status !== 'cleared') && (
            <Button type="primary" icon={<SendOutlined />} onClick={submitForDecking}>Submit for decking ›</Button>
          )}
          {canWork && decking?.status === 'cleared' && (
            <Button type="primary" icon={<CheckCircleOutlined />} onClick={() => goArea('pricing')}>Continue to Pricing ›</Button>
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
