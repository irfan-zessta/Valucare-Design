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
import { App, Alert, Button, Descriptions, Result, Typography } from 'antd'
import { CheckCircleOutlined, RocketOutlined, SendOutlined } from '@ant-design/icons'
import { FormSection } from '../../../components/ui/FormSection'
import { formatDateTime } from '../../../lib/format'
import { withEvent } from '../../../domain/caseHistory'
import { canActuarial } from '../../../domain/access'
import { ensureActuarial } from '../../../domain/actuarial'
import { ensurePricing } from '../../../domain/actuarialPricing'
import { uid } from '../../../domain/ids'
import { ACTUARIAL_AREA_LABELS, type RateSheet } from '../../../domain/types'
import { sampleRateSchedule } from '../../workareas/ProposalRateSchedule'
import type { ActuarialRequestProps } from '../shared'
import { peso } from './pricing/pricingShared'

const { Text, Paragraph } = Typography
const now = () => new Date().toISOString()

export function ReleaseTracking({ c, patch, goArea, role, user }: ActuarialRequestProps) {
  const { message } = App.useApp()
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

  // ---- What Sales has done with the released sheet -------------------------
  const sheets = c.quotation.rateSheets ?? []
  const selectedSheet = sheets.find((s) => s.status === 'selected')
  const clarifications = c.quotation.clarifications ?? []
  const lastClarification = clarifications.at(-1)
  const returnedBySales =
    c.quotation.status === 'clarification' && lastClarification?.raisedBy === 'Sales'
  const releasedVersion = a.releasedVersion ?? draft?.revision
  const releasedSheet = sheets.at(-1)

  // ---- Release action ------------------------------------------------------
  const onRelease = () => {
    patch((prev) => {
      const cur = ensureActuarial(prev)
      const version = (prev.quotation.rateSheets?.length ?? 0) + 1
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
          },
        },
        user,
        { action: `Released rate sheet v${version} to Sales`, area: ACTUARIAL_AREA_LABELS.release },
      )
    })
    message.success('Rate sheet released to Sales.')
  }

  // ---- Re-release after a Sales return ------------------------------------
  const onReRelease = () => {
    patch((prev) => {
      const cur = ensureActuarial(prev)
      const version = (prev.quotation.rateSheets?.length ?? 0) + 1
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
          actuarial: { ...cur, status: 'released', releasedVersion: draft?.revision ?? version },
        },
        user,
        { action: `Re-released revised rate sheet v${version} to Sales`, area: ACTUARIAL_AREA_LABELS.release },
      )
    })
    message.success('Revised rate sheet released to Sales.')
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

        {/* ---- Released: tracking -------------------------------------------- */}
        {released && (
          <>
            <Alert type="success" showIcon style={{ marginBottom: 16 }}
              message={`Released to Sales${releasedSheet ? ` · v${releasedSheet.version}` : ''}`}
              description={releasedSheet ? `Sent ${formatDateTime(releasedSheet.receivedAt)} by ${releasedSheet.preparedBy}.` : 'The rate sheet has been released to Sales.'} />

            <Text strong style={{ display: 'block', marginBottom: 8 }}>Sales tracking</Text>
            {returnedBySales ? (
              <Alert type="warning" showIcon
                message="Sales returned the rate sheet for clarification"
                description={
                  <>
                    <Paragraph style={{ marginBottom: 8 }}>{lastClarification?.question}</Paragraph>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      Returned {lastClarification?.askedAt ? formatDateTime(lastClarification.askedAt) : '—'}. The Supervisor and the assigned analyst were notified.
                    </Text>
                  </>
                } />
            ) : selectedSheet ? (
              <Alert type="success" showIcon
                message={`Sales selected rate sheet v${selectedSheet.version}`}
                description="Sales picked this version and is preparing the proposal." />
            ) : (
              <Alert type="info" showIcon
                message="Awaiting Sales review"
                description="Sales has received the rate sheet and will select a version or return it for clarification." />
            )}
          </>
        )}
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
    </>
  )
}
