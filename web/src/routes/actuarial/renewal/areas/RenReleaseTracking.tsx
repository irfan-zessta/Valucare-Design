// ===========================================================================
// Renewal Work Area 5 — Release & Tracking.
//
// Releases the exact approved package to Sales: a RateResponse is pushed onto the
// shared Sales renewal record (rn.rates), which the Sales renewal proposal screen
// reads — so Sales can prepare the proposal. Releasing does NOT renew coverage or
// activate the account. The area then tracks the renewal lifecycle (Released →
// Client accepted → Setup → Coverage active), supports a negotiated revision
// loop, and shows the post-acceptance SOB review as a linked follow-up task.
// ===========================================================================
import { useState } from 'react'
import { Alert, Button, Descriptions, Modal, Result, Steps, Tag, Typography } from 'antd'
import { CheckCircleFilled, EditOutlined, RocketOutlined, SendOutlined } from '@ant-design/icons'
import { FormSection } from '../../../../components/ui/FormSection'
import { canActuarial, roleLabel } from '../../../../domain/access'
import {
  blankRenActuarialWork, ensureRenActuarial, pushReleasedRateSheet, renLog,
} from '../../../../domain/renewalActuarial'
import { computeRenPricing, ensureRenPricing } from '../../../../domain/renewalActuarialPricing'
import type { RenActuarialProps } from '../shared'
import { peso, signedPct } from '../pricing/renPricingShared'

const { Text, Paragraph } = Typography
const now = () => new Date().toISOString()

export function RenReleaseTracking({ rn, patch, goArea, role, user }: RenActuarialProps) {
  const [sentVersion, setSentVersion] = useState<number | null>(null)
  const a = ensureRenActuarial(rn)
  const pricing = ensureRenPricing(rn)
  const draft = pricing.draft
  const result = computeRenPricing(rn)

  const released = a.status === 'released'
  const approved = a.status === 'approved'

  const isAssignedAnalyst = canActuarial(role, 'work') && a.assignedAnalystId === user.id
  const canRelease = canActuarial(role, 'release')

  if (!approved && !released) {
    return (
      <FormSection wide title="Release & Tracking">
        <Result icon={<RocketOutlined style={{ color: '#8c93a0' }} />} title="Nothing to release yet"
          subTitle="The renewal rate sheet must be approved by the Supervisor in Review & Approval before it can be released to Sales."
          extra={<Button onClick={() => goArea('approval')}>Go to Review &amp; Approval</Button>} />
      </FormSection>
    )
  }

  const releasedVersion = a.releasedVersion ?? draft?.revision

  // ---- Release / re-release ------------------------------------------------
  const doRelease = (reRelease: boolean) => {
    if (!draft) return
    let version = 0
    patch((d) => {
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      const r = computeRenPricing(d)
      version = pushReleasedRateSheet(d, {
        principalCurrent: draft.principalCurrent,
        principalRecommended: draft.principalProposed,
        dependentCurrent: draft.dependentCurrent,
        dependentRecommended: draft.dependentProposed,
        pct: Math.round(r.selected.overallPct * 1000) / 10,
        note: `${draft.optionName} renewal. ${signedPct(draft.overallPct)} overall. MBL unchanged; benefits per the marked renewal SOB.`,
      })
      d.actuarial = {
        ...cur,
        status: 'released',
        currentArea: 'release',
        completedAreas: cur.completedAreas.includes('release') ? cur.completedAreas : [...cur.completedAreas, 'release' as const],
        releasedVersion: version,
        approvals: [...(cur.approvals ?? []), { decision: 'released', by: user.name, role: roleLabel(role), at: now(), revision: cur.revision, rateSheetVersion: version }],
      }
      d.documents.push({ name: `Released renewal rate sheet v${version}`, kind: 'Rate sheet', at: now(), sample: true })
      renLog(d, `${reRelease ? 'Re-released' : 'Released'} renewal rate sheet v${version} to Sales.`)
    })
    setSentVersion(version)
  }

  // ---- Start a negotiated revision -----------------------------------------
  const onRevise = () => {
    patch((d) => {
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      d.actuarial = {
        ...cur,
        status: 'revision',
        revision: cur.revision + 1,
        currentArea: 'pricing',
      }
      renLog(d, `Started renewal revision ${cur.revision + 1} (negotiated change requested by Sales).`)
    })
    goArea('pricing')
  }

  // ---- Lifecycle tracking --------------------------------------------------
  const clientAccepted = rn.proposal.decision === 'accepted'
  const setupInProgress = clientAccepted && (rn.setup.sobStatus !== 'Not started' || !!rn.setup.memberData)
  const coverageActive = !!rn.activation?.accountActivated
  const trackStep = coverageActive ? 4 : setupInProgress ? 3 : clientAccepted ? 2 : released ? 1 : 0

  return (
    <>
      <FormSection wide title="Release & Tracking"
        description="Release the exact approved package to Sales, then track the renewal. Releasing does not renew coverage or activate the account.">
        <Descriptions size="small" column={2} bordered style={{ marginBottom: 16 }}
          items={[
            { key: 'ref', label: 'Request', children: `${rn.code} · ${a.requestRef}` },
            { key: 'rs', label: 'Rate sheet', children: releasedVersion != null ? `rev ${releasedVersion}` : '—' },
            { key: 'opt', label: 'Option', children: draft?.optionName ?? '—' },
            { key: 'prep', label: 'Prepared by', children: `${a.assignedAnalystName || '—'} · Actuarial Analyst` },
            { key: 'pct', label: 'Overall change', children: draft ? signedPct(draft.overallPct) : '—' },
            { key: 'total', label: 'Proposed account value (before VAT)', children: draft ? peso(draft.total) : '—' },
          ]} />

        <Text strong>Renewal lifecycle</Text>
        <Steps size="small" current={trackStep} style={{ marginTop: 12 }}
          items={[
            { title: 'Approved' },
            { title: 'Released to Sales' },
            { title: 'Client accepted' },
            { title: 'Renewal setup' },
            { title: 'Coverage active' },
          ]} />
        <Paragraph type="secondary" style={{ fontSize: 12, marginTop: 8 }}>
          Plan-code creation, contracting, member renewal and activation stay with their existing downstream owners (Sales / Account Services / MDA).
        </Paragraph>
      </FormSection>

      {/* Post-acceptance SOB review (linked follow-up) */}
      {clientAccepted && (
        <FormSection wide title="Post-acceptance SOB review"
          description="Where Sales / AMT returns the final onboarding SOB for Actuarial review, compare it against the accepted quotation and approved benefits.">
          <Alert type="info" showIcon
            message="Follow-up task"
            description="Review outcomes: Signed / reviewed copy · SOB with rates · SOB without rates. The rate-bearing version is restricted — only Actuarial and authorized roles may view rates." />
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <Tag>Signed / reviewed copy</Tag>
            <Tag color="blue">SOB with rates (restricted)</Tag>
            <Tag>SOB without rates</Tag>
          </div>
        </FormSection>
      )}

      {/* Release action */}
      {approved && canRelease && (
        <div className="app-form-floatbar">
          <span style={{ fontSize: 13, fontWeight: 600, color: '#4b5563' }}>Release the approved package</span>
          <div className="app-form-floatbar__actions">
            <Button type="primary" icon={<SendOutlined />} onClick={() => doRelease(false)}>Release to Sales</Button>
          </div>
        </div>
      )}

      {approved && !canRelease && isAssignedAnalyst && (
        <div className="app-form-floatbar">
          <Text type="secondary" style={{ fontSize: 13 }}>Approved — your part is done. A Supervisor / FA sends the rate sheet to Sales from here.</Text>
        </div>
      )}

      {/* Revision loop after release */}
      {released && (canRelease || isAssignedAnalyst) && (
        <div className="app-form-floatbar">
          <span style={{ fontSize: 13, fontWeight: 600, color: '#4b5563' }}>Released to Sales</span>
          <div className="app-form-floatbar__actions">
            <Button icon={<EditOutlined />} onClick={onRevise}>Start a negotiated revision</Button>
          </div>
        </div>
      )}

      {/* Re-release after a revision was re-approved */}
      {released && result.errors > 0 && (
        <Alert type="warning" showIcon style={{ marginTop: 8 }} message="Pricing errors present — re-check before any re-release." />
      )}

      {/* Milestone-complete overlay */}
      <Modal open={sentVersion !== null} footer={null} centered width={440} onCancel={() => setSentVersion(null)}>
        <div style={{ textAlign: 'center', padding: '12px 8px 4px' }}>
          <div className="activate-success">
            <span className="activate-success__ring" />
            <CheckCircleFilled className="activate-success__check" />
          </div>
          <Typography.Title level={4} style={{ marginBottom: 4 }}>Successfully sent to Sales 🎉</Typography.Title>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
            Renewal rate sheet v{sentVersion} for {rn.name} has been released — it now appears on the Sales renewal (Renewal Data &amp; Pricing → Renewal rates) for the proposal.
          </Typography.Paragraph>
          <Button type="primary" onClick={() => setSentVersion(null)}>Done</Button>
        </div>
      </Modal>
    </>
  )
}
