// ===========================================================================
// Renewal Work Area 4 — Review & Approval.
//
// Two-level quotation approvals (configurable approver assignments): Level 1 by
// the Actuarial Supervisor, Level 2 by the FA. Both required before release. The
// preparer can't approve their own work; a return requires a reason, preserves
// the analyst's work and (because it affects pricing) invalidates the affected
// approvals. Decisions are recorded against the exact quotation version. Kept
// separate from the earlier Supervisor decking.
// ===========================================================================
import { useState } from 'react'
import { Alert, App, Button, Descriptions, Modal, Result, Table, Tag, Typography } from 'antd'
import { AuditOutlined, CheckCircleOutlined, RollbackOutlined } from '@ant-design/icons'
import { FormSection } from '../../../../components/ui/FormSection'
import { RemarksField } from '../../../../components/comments/RemarksField'
import { canActuarial, roleLabel, type RoleKey } from '../../../../domain/access'
import { blankRenActuarialWork, ensureRenActuarial, renLatestReleasedVersion, renLog } from '../../../../domain/renewalActuarial'
import { computeRenPricing, ensureRenPricing } from '../../../../domain/renewalActuarialPricing'
import type { RenActuarialProps } from '../shared'
import { peso, signedPct, pct } from '../pricing/renPricingShared'

const { Text, Paragraph } = Typography
const now = () => new Date().toISOString()

// Configurable approver assignment for each required level.
const LEVEL_ROLE: Record<1 | 2, RoleKey> = { 1: 'actuarial-supervisor', 2: 'actuarial-fa' }
const LEVEL_LABEL: Record<1 | 2, string> = { 1: 'Level 1 — Supervisor', 2: 'Level 2 — FA' }

export function RenReviewApproval({ rn, patch, goArea, role, user }: RenActuarialProps) {
  const { message } = App.useApp()
  const a = ensureRenActuarial(rn)
  const pricing = ensureRenPricing(rn)
  const draft = pricing.draft
  const result = computeRenPricing(rn)

  const [reason, setReason] = useState('')
  const [returning, setReturning] = useState(false)

  const submitted = ['for-approval', 'approved', 'released'].includes(a.status)

  if (!submitted || !draft) {
    return (
      <FormSection wide title="Review & Approval">
        <Result icon={<AuditOutlined style={{ color: '#8c93a0' }} />} title="Nothing to review yet"
          subTitle="The analyst hasn't submitted a renewal rate sheet for approval. Once Pricing & Rate Sheet is submitted, the package appears here."
          extra={<Button onClick={() => goArea('pricing')}>Go to Pricing &amp; Rate Sheet</Button>} />
      </FormSection>
    )
  }

  // ---- Two-level approval state (for the current revision) ------------------
  const approvals = a.approvals ?? []
  const revApproved = approvals.filter((ap) => ap.decision === 'approved' && ap.revision === a.revision)
  const l1 = revApproved.some((ap) => ap.level === 1)
  const l2 = revApproved.some((ap) => ap.level === 2)
  const nextLevel: 1 | 2 | null = !l1 ? 1 : !l2 ? 2 : null
  const bothApproved = l1 && l2

  const isMaker = a.assignedAnalystId === user.id
  const canApprove = canActuarial(role, 'approve')
  const pending = a.status === 'for-approval'
  const canApproveNow = pending && nextLevel != null && canApprove && !isMaker && role === LEVEL_ROLE[nextLevel]

  // Difference from the previous released offer (for the exception policy).
  const prevReleased = renLatestReleasedVersion(rn) != null
    ? rn.rates.history.find((h) => h.version === renLatestReleasedVersion(rn))
    : undefined
  const prevAccountValue = prevReleased
    ? prevReleased.principalRecommended * rn.members.principal + prevReleased.dependentRecommended * rn.members.dependent
    : undefined
  const abovePrior = prevAccountValue != null && draft.total > prevAccountValue

  // ---- Decisions -----------------------------------------------------------
  const onApprove = () => {
    if (nextLevel == null) return
    const lvl = nextLevel
    patch((d) => {
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      const nextApprovals = [...(cur.approvals ?? []), { decision: 'approved' as const, level: lvl, by: user.name, role: roleLabel(role), at: now(), revision: cur.revision }]
      const nowL1 = nextApprovals.some((ap) => ap.decision === 'approved' && ap.revision === cur.revision && ap.level === 1)
      const nowL2 = nextApprovals.some((ap) => ap.decision === 'approved' && ap.revision === cur.revision && ap.level === 2)
      const complete = nowL1 && nowL2
      const completedAreas = complete && !cur.completedAreas.includes('approval') ? [...cur.completedAreas, 'approval' as const] : cur.completedAreas
      d.actuarial = {
        ...cur,
        status: complete ? 'approved' : 'for-approval',
        currentArea: complete ? 'release' : cur.currentArea,
        completedAreas,
        approvals: nextApprovals,
      }
      renLog(d, `${LEVEL_LABEL[lvl]} approved the renewal rate sheet${complete ? ' — all approvals complete' : ''}.`)
    })
    if (l1 && lvl === 2) {
      message.success('Second-level approval recorded — moving to Release & Tracking.')
      goArea('release')
    } else {
      message.success('First-level approval recorded — awaiting Level 2 (FA).')
    }
  }

  const onReturn = () => {
    if (!reason.trim()) { message.error('Add a reason so the analyst knows what to correct.'); return }
    patch((d) => {
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      // Returning invalidates the affected (current-revision) approvals.
      const kept = (cur.approvals ?? []).filter((ap) => !(ap.decision === 'approved' && ap.revision === cur.revision))
      d.actuarial = {
        ...cur,
        status: 'pricing',
        currentArea: 'pricing',
        approvals: [...kept, { decision: 'returned', level: nextLevel ?? undefined, by: user.name, role: roleLabel(role), at: now(), revision: cur.revision, reason: reason.trim() }],
      }
      renLog(d, `Returned the renewal rate sheet for correction: ${reason.trim()}`)
    })
    setReturning(false)
    setReason('')
    message.warning('Returned to the analyst for correction.')
    goArea('pricing')
  }

  const opt = result.selected

  return (
    <>
      <FormSection wide title="Review & Approval"
        description="Review the submitted renewal rate-sheet package and take the two-level quotation decision, or return it for correction.">
        <Descriptions size="small" column={2} bordered style={{ marginBottom: 16 }}
          items={[
            { key: 'ref', label: 'Request', children: `${rn.code} · ${a.requestRef}` },
            { key: 'rev', label: 'Revision', children: a.revision === 0 ? 'Initial' : `Revision ${a.revision}` },
            { key: 'rs', label: 'Rate sheet', children: `${draft.rsId} · rev ${draft.revision}` },
            { key: 'opt', label: 'Selected option', children: draft.optionName },
            { key: 'prep', label: 'Prepared by', children: `${draft.preparedBy || a.assignedAnalystName || '—'} · Actuarial Analyst` },
            { key: 'heads', label: 'Group headcount', children: draft.headcount.toLocaleString() },
            { key: 'pct', label: 'Overall change', children: signedPct(draft.overallPct) },
            { key: 'total', label: 'Proposed account value (before VAT)', children: peso(draft.total) },
          ]} />

        {/* Renewal review info */}
        <Text strong>Current vs proposed rates</Text>
        <Table size="small" pagination={false} rowKey="memberType" style={{ margin: '8px 0 16px' }} dataSource={opt.rates}
          columns={[
            { title: 'Member type', dataIndex: 'memberType' },
            { title: 'Heads', dataIndex: 'headcount', align: 'right', render: (v: number) => v.toLocaleString() },
            { title: 'Current', dataIndex: 'currentRate', align: 'right', render: (v: number) => peso(v) },
            { title: 'Proposed', dataIndex: 'proposedRate', align: 'right', render: (v: number) => peso(v) },
            { title: 'Change %', dataIndex: 'changePct', align: 'right', render: (v: number) => signedPct(v) },
          ]} />

        <Descriptions size="small" column={2} bordered
          items={[
            { key: 'hist', label: 'Historical experience basis', children: pricing.experience.useHistorical ? `Weighted (prior-year LR ${pct(pricing.experience.priorYearLossRatio)})` : 'Current year only' },
            { key: 'recon', label: 'Claims / CCD reconciliation', children: `${peso(result.claimsTotal)} vs ${peso(result.ccdTotal)} (diff ${peso(result.reconDiff)})` },
            { key: 'prem', label: 'Premium basis', children: `${pricing.experience.claimsBasis === 'net' ? 'Net claims' : 'Incurred'} · loss ratio ${pct(result.lossRatio)}` },
            { key: 'impact', label: 'Account-value impact', children: `${peso(opt.currentValue)} → ${peso(opt.proposedValue)}` },
            { key: 'diff', label: 'Vs previous released offer', children: prevAccountValue != null ? `${peso(prevAccountValue)} → ${peso(draft.total)}` : 'No prior released offer' },
          ]} />

        {abovePrior && (
          <Alert type="warning" showIcon style={{ marginTop: 12 }}
            message="Increase above the previously released offer"
            description="This proposed account value exceeds the last released offer. The configured exception policy applies — an exception approval is required before release." />
        )}

        {/* Approval progress */}
        <div style={{ marginTop: 16 }}>
          <Text strong>Required approvals</Text>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <Tag color={l1 ? 'green' : 'default'} icon={l1 ? <CheckCircleOutlined /> : undefined}>{LEVEL_LABEL[1]} {l1 ? '· approved' : '· pending'}</Tag>
            <Tag color={l2 ? 'green' : 'default'} icon={l2 ? <CheckCircleOutlined /> : undefined}>{LEVEL_LABEL[2]} {l2 ? '· approved' : '· pending'}</Tag>
          </div>
          <Paragraph type="secondary" style={{ fontSize: 12, marginTop: 8 }}>
            Both levels must be approved before release. The preparer cannot approve their own version.
          </Paragraph>
        </div>

        {result.errors > 0 && (
          <Alert type="error" showIcon style={{ marginTop: 12 }} message="The pricing has unresolved errors." description="Consider returning the package for correction." />
        )}

        {pending && !canApproveNow && !isMaker && (
          <Alert type="info" showIcon style={{ marginTop: 16 }}
            message={nextLevel != null ? `Awaiting ${LEVEL_LABEL[nextLevel]} approval` : 'Awaiting review'}
            description={nextLevel != null ? `The ${LEVEL_ROLE[nextLevel] === 'actuarial-supervisor' ? 'Actuarial Supervisor' : 'FA'} takes this decision. The ${roleLabel(role)} role can view the package.` : undefined} />
        )}
      </FormSection>

      {pending && isMaker && (
        <div className="app-form-floatbar">
          <Text type="secondary" style={{ fontSize: 13 }}>
            Awaiting review — you prepared this rate sheet. The Supervisor (L1) and FA (L2) review and approve it; you can’t approve your own work.
          </Text>
        </div>
      )}

      {canApproveNow && nextLevel != null && (
        <div className="app-form-floatbar">
          <span style={{ fontSize: 13, fontWeight: 600, color: '#4b5563' }}>Your decision · {LEVEL_LABEL[nextLevel]}</span>
          <div className="app-form-floatbar__actions">
            <Button danger icon={<RollbackOutlined />} onClick={() => setReturning(true)}>Return for correction</Button>
            <Button type="primary" icon={<CheckCircleOutlined />} onClick={onApprove}>Approve ({LEVEL_LABEL[nextLevel]})</Button>
          </div>
        </div>
      )}

      {bothApproved && a.status === 'approved' && (
        <div className="app-form-floatbar">
          <Text type="secondary" style={{ fontSize: 13 }}>All approvals complete.</Text>
          <div className="app-form-floatbar__actions">
            <Button type="primary" onClick={() => goArea('release')}>Go to Release &amp; Tracking ›</Button>
          </div>
        </div>
      )}

      <Modal open={returning} title="Return for correction" okText="Confirm return"
        okButtonProps={{ danger: true, disabled: !reason.trim() }}
        onOk={onReturn} onCancel={() => { setReturning(false); setReason('') }}>
        <p style={{ marginTop: 0 }}>Tell the analyst what to correct — this sends the rate sheet back to Pricing &amp; Rate Sheet and clears the current approvals.</p>
        <RemarksField value={reason} onChange={setReason} placeholder="Reason for returning — type @ to mention a teammate" ariaLabel="Reason for returning" />
      </Modal>
    </>
  )
}
