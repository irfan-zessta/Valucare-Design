// ===========================================================================
// Work Area 5 — Release & Tracking.
//
// Once the rate sheet is approved (status 'approved'), it is released to Sales:
// a received rate-sheet version is pushed onto the shared case (quotation),
// which is exactly what the Sales "Clarifications & rate sheets" tab reads. Both
// the Actuarial Supervisor (release capability) AND the assigned Analyst can
// release — either can send the approved package to Sales.
//
// After release, this area tracks what Sales does with it: still reviewing,
// a version selected (proposal in progress), or returned for clarification. When
// Sales returns the sheet, both the Supervisor and the assigned Analyst are
// notified (see domain/notifications.ts) and can revise & re-release from here.
// ===========================================================================
import { useState } from 'react'
import { Alert, Button, Descriptions, Modal, Result, Typography } from 'antd'
import { CheckCircleFilled, CheckCircleOutlined, RocketOutlined, SendOutlined } from '@ant-design/icons'
import { FormSection } from '../../../components/ui/FormSection'
import { withEvent } from '../../../domain/caseHistory'
import { canActuarial, roleLabel } from '../../../domain/access'
import { ensureActuarial } from '../../../domain/actuarial'
import { ensurePricing } from '../../../domain/actuarialPricing'
import { uid } from '../../../domain/ids'
import { ACTUARIAL_AREA_LABELS, type RateSheet } from '../../../domain/types'
import { sampleRateSchedule } from '../../workareas/ProposalRateSchedule'
import type { ActuarialRequestProps } from '../shared'
import { peso } from './pricing/pricingShared'

const now = () => new Date().toISOString()

export function ReleaseTracking({ c, patch, goArea, role, user }: ActuarialRequestProps) {
  // Milestone-complete overlay shown right after a release (mirrors the Sales
  // "Account activated" celebration). Carries the version just sent.
  const [sentVersion, setSentVersion] = useState<number | null>(null)
  const a = ensureActuarial(c)
  const pricing = ensurePricing(c)
  const draft = pricing.draft

  const released = a.status === 'released'
  const approved = a.status === 'approved'

  // Who may release: a Supervisor/FA with the release capability, OR the analyst
  // this request is assigned to. Either can send the approved package to Sales.
  const isAssignedAnalyst = canActuarial(role, 'work') && a.assignedAnalystId === user.id
  const canRelease = canActuarial(role, 'release') || isAssignedAnalyst

  // ---- Nothing to release yet ---------------------------------------------
  if (!approved && !released) {
    return (
      <FormSection wide title="Release & Tracking">
        <Result
          icon={<RocketOutlined style={{ color: '#8c93a0' }} />}
          title="Nothing to release yet"
          subTitle="The rate sheet must be approved in Review & Approval before it can be released to Sales."
          extra={<Button onClick={() => goArea('approval')}>Go to Review &amp; Approval</Button>}
        />
      </FormSection>
    )
  }

  // Sales returned the released sheet for clarification (drives the re-release bar).
  const clarifications = c.quotation.clarifications ?? []
  const lastClarification = clarifications.at(-1)
  const returnedBySales =
    c.quotation.status === 'clarification' && lastClarification?.raisedBy === 'Sales'
  const releasedVersion = a.releasedVersion ?? draft?.revision

  // ---- Release action ------------------------------------------------------
  const onRelease = () => {
    const version = (c.quotation.rateSheets?.length ?? 0) + 1
    patch((prev) => {
      const cur = ensureActuarial(prev)
      const sheet: RateSheet = {
        id: uid('rs'),
        version,
        status: 'received',
        receivedAt: now(),
        preparedBy: cur.assignedAnalystName || 'Actuarial',
        note: draft
          ? `${draft.headcount.toLocaleString()} heads · ${peso(draft.total)} before VAT`
          : undefined,
        schedule: sampleRateSchedule(),
      }
      const completedAreas = cur.completedAreas.includes('release')
        ? cur.completedAreas
        : [...cur.completedAreas, 'release' as const]
      return withEvent(
        {
          ...prev,
          quotation: {
            ...prev.quotation,
            status: 'responded',
            rateSheets: [...(prev.quotation.rateSheets ?? []), sheet],
          },
          actuarial: {
            ...cur,
            status: 'released',
            currentArea: 'release',
            completedAreas,
            releasedVersion: draft?.revision ?? version,
            approvals: [
              ...(cur.approvals ?? []),
              { decision: 'released', by: user.name, role: roleLabel(role), at: now(), revision: cur.revision, rateSheetVersion: version },
            ],
          },
        },
        user,
        { action: `Released rate sheet v${version} to Sales`, area: ACTUARIAL_AREA_LABELS.release },
      )
    })
    setSentVersion(version)
  }

  // ---- Re-release after a Sales return ------------------------------------
  const onReRelease = () => {
    const version = (c.quotation.rateSheets?.length ?? 0) + 1
    patch((prev) => {
      const cur = ensureActuarial(prev)
      const sheet: RateSheet = {
        id: uid('rs'),
        version,
        status: 'received',
        receivedAt: now(),
        preparedBy: cur.assignedAnalystName || 'Actuarial',
        note: draft
          ? `${draft.headcount.toLocaleString()} heads · ${peso(draft.total)} before VAT`
          : undefined,
        schedule: sampleRateSchedule(),
      }
      return withEvent(
        {
          ...prev,
          quotation: {
            ...prev.quotation,
            status: 'responded',
            rateSheets: [...(prev.quotation.rateSheets ?? []), sheet],
            clarifications: (prev.quotation.clarifications ?? []).map((cl, i, arr) =>
              i === arr.length - 1 && cl.raisedBy === 'Sales' && !cl.answeredAt
                ? { ...cl, answeredAt: now(), answer: `Revised rate sheet v${version} released.` }
                : cl,
            ),
          },
          actuarial: {
            ...cur,
            status: 'released',
            releasedVersion: draft?.revision ?? version,
            approvals: [
              ...(cur.approvals ?? []),
              { decision: 'released', by: user.name, role: roleLabel(role), at: now(), revision: cur.revision, rateSheetVersion: version },
            ],
          },
        },
        user,
        { action: `Re-released revised rate sheet v${version} to Sales`, area: ACTUARIAL_AREA_LABELS.release },
      )
    })
    setSentVersion(version)
  }

  return (
    <>
      <FormSection wide title="Release & Tracking"
        description="Release the approved rate sheet to Sales, then track what Sales does with it.">

        {/* Package summary */}
        <Descriptions size="small" column={2} bordered style={{ marginBottom: 16 }}
          items={[
            { key: 'ref', label: 'Request', children: `${c.id}${c.quotation.requestRef ? ` · ${c.quotation.requestRef}` : ''}` },
            { key: 'rs', label: 'Rate sheet', children: releasedVersion != null ? `rev ${releasedVersion}` : '—' },
            { key: 'prep', label: 'Prepared by', children: `${a.assignedAnalystName || '—'} · Actuarial Analyst` },
            { key: 'heads', label: 'Group headcount', children: draft ? draft.headcount.toLocaleString() : '—' },
            { key: 'total', label: 'Annual contract value (before VAT)', children: draft ? peso(draft.total) : '—', span: 2 },
          ]} />

        {/* ---- Approved, not yet released ------------------------------------ */}
        {approved && (
          canRelease ? (
            <Alert type="info" showIcon
              message="Approved — ready to release"
              description="Send the approved rate sheet to Sales. It appears in their Clarifications & rate sheets tab as a received version." />
          ) : (
            <Alert type="info" showIcon
              message="Awaiting release"
              description="This rate sheet is approved. The Actuarial Supervisor or the assigned analyst releases it to Sales." />
          )
        )}

        {/* Released status + Sales tracking are recorded in the Decision history
            timeline on the Rate sheet & versions card below, not duplicated here. */}
      </FormSection>

      {/* ---- Release action — on the floating action bar ---------------------- */}
      {approved && canRelease && (
        <div className="app-form-floatbar">
          <span style={{ fontSize: 13, fontWeight: 600, color: '#4b5563' }}>Release the approved package</span>
          <div className="app-form-floatbar__actions">
            <Button type="primary" icon={<SendOutlined />} onClick={onRelease}>Release to Sales</Button>
          </div>
        </div>
      )}

      {/* ---- Re-release after a Sales return ---------------------------------- */}
      {released && returnedBySales && canRelease && (
        <div className="app-form-floatbar">
          <span style={{ fontSize: 13, fontWeight: 600, color: '#4b5563' }}>Sales returned this rate sheet</span>
          <div className="app-form-floatbar__actions">
            <Button icon={<CheckCircleOutlined />} onClick={() => goArea('pricing')}>Revise in Pricing</Button>
            <Button type="primary" icon={<SendOutlined />} onClick={onReRelease}>Re-release to Sales</Button>
          </div>
        </div>
      )}

      {/* ---- Milestone-complete overlay (animated check + ring) --------------- */}
      <Modal open={sentVersion !== null} footer={null} centered width={440} onCancel={() => setSentVersion(null)}>
        <div style={{ textAlign: 'center', padding: '12px 8px 4px' }}>
          <div className="activate-success">
            <span className="activate-success__ring" />
            <CheckCircleFilled className="activate-success__check" />
          </div>
          <Typography.Title level={4} style={{ marginBottom: 4 }}>
            Successfully sent to Sales 🎉
          </Typography.Title>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 16 }}>
            Rate sheet v{sentVersion} for {c.company.name} has been released — it now appears in Sales’ rate sheets for review.
          </Typography.Paragraph>
          <Button type="primary" onClick={() => setSentVersion(null)}>Done</Button>
        </div>
      </Modal>
    </>
  )
}
