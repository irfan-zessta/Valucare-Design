// ===========================================================================
// Work Area 4 — Review & Approval.
//
// Once the analyst submits the rate sheet (status 'for-approval'), the reviewer
// (Supervisor / FA — anyone with the 'approve' capability, and not the maker)
// sees the submitted package read-only and either Approves it (→ 'approved',
// advances to Release & Tracking) or Returns it for correction with a reason
// (→ back to the analyst's Pricing & Rate Sheet). Decisions are stamped with the
// actor + time and recorded on the request. The analyst who prepared it can't
// approve their own work (maker-checker).
// ===========================================================================
import { useState } from 'react'
import { Alert, App, Button, Descriptions, Modal, Result, Table, Tag, Timeline, Typography } from 'antd'
import { AuditOutlined, CheckCircleOutlined, RollbackOutlined } from '@ant-design/icons'
import { FormSection } from '../../../components/ui/FormSection'
import { RemarksField } from '../../../components/comments/RemarksField'
import { useRemarkComment } from '../../../components/comments/useRemarkComment'
import { withEvent } from '../../../domain/caseHistory'
import { canActuarial, roleLabel } from '../../../domain/access'
import { ensureActuarial } from '../../../domain/actuarial'
import { computePricing, ensurePricing, type DraftRateSheetRow } from '../../../domain/actuarialPricing'
import { ACTUARIAL_AREA_LABELS } from '../../../domain/types'
import type { ActuarialRequestProps } from '../shared'
import { peso, peso2 } from './pricing/pricingShared'

const { Text, Paragraph } = Typography
const now = () => new Date().toISOString()
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : '—')

export function ReviewApproval({ c, patch, goArea, role, user }: ActuarialRequestProps) {
  const { message } = App.useApp()
  const postRemark = useRemarkComment()
  const a = ensureActuarial(c)
  const pricing = ensurePricing(c)
  const draft = pricing.draft
  const result = computePricing(c)
  const approvals = a.approvals ?? []

  const [reason, setReason] = useState('')
  const [returning, setReturning] = useState(false)

  const submitted = ['for-approval', 'approved', 'released'].includes(a.status)
  const decided = ['approved', 'released'].includes(a.status)
  const canApprove = canActuarial(role, 'approve')
  const isMaker = a.assignedAnalystId === user.id
  const pending = a.status === 'for-approval'

  // ---- Not yet submitted ---------------------------------------------------
  if (!submitted || !draft) {
    return (
      <FormSection wide title="Review & Approval">
        <Result
          icon={<AuditOutlined style={{ color: '#8c93a0' }} />}
          title="Nothing to review yet"
          subTitle="The analyst hasn't submitted a rate sheet for approval. Once Pricing & Rate Sheet is submitted, the package appears here for review."
          extra={<Button onClick={() => goArea('pricing')}>Go to Pricing &amp; Rate Sheet</Button>}
        />
      </FormSection>
    )
  }

  const planCols = [
    { title: 'Type', dataIndex: 'type', width: 100 },
    { title: 'Plan', render: (_: unknown, r: DraftRateSheetRow) => (r.type === 'Principal' ? `${r.plan} · ${r.ageCat}` : r.plan) },
    { title: 'Heads', dataIndex: 'count', align: 'right' as const, width: 90 },
    { title: 'Annual before VAT', align: 'right' as const, render: (_: unknown, r: DraftRateSheetRow) => peso2(r.annualBeforeVat) },
    { title: 'Annual incl VAT', align: 'right' as const, render: (_: unknown, r: DraftRateSheetRow) => peso2(r.annualInclVat) },
  ]

  // ---- Decisions -----------------------------------------------------------
  const dedupeApproval = (areas: typeof a.completedAreas) =>
    areas.includes('approval') ? areas : [...areas, 'approval' as const]

  const onApprove = () => {
    patch((prev) => {
      const cur = ensureActuarial(prev)
      return withEvent(
        {
          ...prev,
          actuarial: {
            ...cur,
            status: 'approved',
            currentArea: 'release',
            completedAreas: dedupeApproval(cur.completedAreas),
            approvals: [...(cur.approvals ?? []), { decision: 'approved', by: user.name, role: roleLabel(role), at: now(), revision: cur.revision }],
          },
        },
        user,
        { action: 'Approved rate sheet', area: ACTUARIAL_AREA_LABELS.approval, to: ACTUARIAL_AREA_LABELS.release },
      )
    })
    message.success('Rate sheet approved — ready for release.')
  }

  const onReturn = () => {
    if (!reason.trim()) { message.error('Add a reason so the analyst knows what to correct.'); return }
    patch((prev) => {
      const cur = ensureActuarial(prev)
      return withEvent(
        {
          ...prev,
          actuarial: {
            ...cur,
            status: 'pricing',
            currentArea: 'pricing',
            approvals: [...(cur.approvals ?? []), { decision: 'returned', by: user.name, role: roleLabel(role), at: now(), revision: cur.revision, reason: reason.trim() }],
          },
        },
        user,
        { action: `Returned rate sheet for correction — ${reason.trim()}`, area: ACTUARIAL_AREA_LABELS.approval, to: ACTUARIAL_AREA_LABELS.pricing },
      )
    })
    // Mirror the reason into the case Comments thread and notify anyone @mentioned —
    // the same convention every other remarks field in the app follows.
    const tagged = postRemark({ caseId: c.id, caseName: c.company.name, label: 'Returned for correction' }, reason)
    const who = tagged.length ? ` — ${tagged.map((t) => `@${t.name}`).join(', ')} notified` : ''
    setReturning(false)
    setReason('')
    message.warning(`Returned to the analyst for correction.${who}`)
    goArea('pricing')
  }

  return (
    <>
    <FormSection wide title="Review & Approval"
      description="Review the submitted rate-sheet package and either approve it for release or return it to the analyst for correction.">

      {decided && (
        <Alert type={a.status === 'released' ? 'success' : 'info'} showIcon style={{ marginBottom: 16 }}
          message={a.status === 'released' ? 'This package has been released to Sales.' : 'This rate sheet is approved and ready for release.'}
          description={<Button size="small" type="primary" onClick={() => goArea('release')}>Go to Release &amp; Tracking</Button>} />
      )}

      {/* Package summary */}
      <Descriptions size="small" column={2} bordered style={{ marginBottom: 16 }}
        items={[
          { key: 'ref', label: 'Request', children: `${c.id}${c.quotation.requestRef ? ` · ${c.quotation.requestRef}` : ''}` },
          { key: 'rev', label: 'Revision', children: a.revision === 0 ? 'Initial' : `Revision ${a.revision}` },
          { key: 'rs', label: 'Rate sheet', children: `${draft.rsId} · rev ${draft.revision}` },
          { key: 'prep', label: 'Prepared by', children: `${draft.preparedBy || a.assignedAnalystName || '—'} · Actuarial Analyst` },
          { key: 'heads', label: 'Group headcount', children: draft.headcount.toLocaleString() },
          { key: 'total', label: 'Annual contract value (before VAT)', children: peso(draft.total) },
        ]} />

      {result.errors > 0 && (
        <Alert type="error" showIcon style={{ marginBottom: 16 }}
          message={`The pricing has ${result.errors} unresolved error(s).`}
          description="These should be fixed before approval — consider returning the package for correction." />
      )}

      {/* Plan rows */}
      <Text strong>Proposed rates</Text>
      <Table<DraftRateSheetRow> rowKey={(r) => `${r.type}-${r.plan}-${r.ageCat}`} size="small" pagination={false}
        style={{ margin: '8px 0 16px' }} dataSource={draft.rows} columns={planCols}
        summary={() => (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0} colSpan={2}><Text strong>Group total (before VAT)</Text></Table.Summary.Cell>
            <Table.Summary.Cell index={2} align="right"><Text strong>{draft.headcount}</Text></Table.Summary.Cell>
            <Table.Summary.Cell index={3} align="right"><Text strong>{peso(draft.total)}</Text></Table.Summary.Cell>
            <Table.Summary.Cell index={4} />
          </Table.Summary.Row>
        )} />

      {/* Payment modes */}
      <Text strong>Payment modes (total group, before VAT)</Text>
      <Table rowKey="mode" size="small" pagination={false} style={{ margin: '8px 0 16px', maxWidth: 420 }}
        dataSource={[
          { mode: 'Annual', amt: draft.paymentModes.annual },
          { mode: 'Semi-annual', amt: draft.paymentModes.semiAnnual },
          { mode: 'Quarterly', amt: draft.paymentModes.quarterly },
        ]}
        columns={[{ title: 'Mode', dataIndex: 'mode' }, { title: 'Per payment', dataIndex: 'amt', align: 'right', render: (v: number) => peso(v) }]} />

      {/* Linked SOB */}
      <Paragraph type="secondary" style={{ fontSize: 12 }}>
        Linked Schedule of Benefits: {draft.sob.length} benefit line(s) · rev {draft.revision}.
      </Paragraph>

      {/* Decision history */}
      {approvals.length > 0 && (
        <>
          <Text strong>Decision history</Text>
          <Timeline style={{ marginTop: 12 }}
            items={approvals.map((ap) => ({
              color: ap.decision === 'approved' ? 'green' : 'orange',
              children: (
                <div>
                  <Tag color={ap.decision === 'approved' ? 'green' : 'orange'}>{ap.decision === 'approved' ? 'Approved' : 'Returned'}</Tag>
                  <Text>{ap.by} · {ap.role}</Text>
                  <div style={{ fontSize: 12, color: '#8c93a0' }}>{when(ap.at)} · rev {ap.revision}</div>
                  {ap.reason && <div style={{ fontSize: 13, marginTop: 2 }}>Reason: {ap.reason}</div>}
                </div>
              ),
            }))} />
        </>
      )}

      {/* Informational states — the decision actions live on the floating bar */}
      {pending && isMaker && (
        <Alert type="info" showIcon style={{ marginTop: 20 }}
          message="Awaiting review"
          description="You prepared this rate sheet. A Supervisor or FA reviews and approves it — you can't approve your own work." />
      )}
      {pending && !isMaker && !canApprove && (
        <Alert type="info" showIcon style={{ marginTop: 20 }}
          message="Awaiting review by a Supervisor / FA"
          description={`The ${roleLabel(role)} role can view this package but can't approve it.`} />
      )}
    </FormSection>

    {/* Decision actions — on the floating action bar */}
    {pending && canApprove && !isMaker && (
      <div className="app-form-floatbar">
        <span style={{ fontSize: 13, fontWeight: 600, color: '#4b5563' }}>Your decision</span>
        <div className="app-form-floatbar__actions">
          <Button danger icon={<RollbackOutlined />} onClick={() => setReturning(true)}>Return for correction</Button>
          <Button type="primary" icon={<CheckCircleOutlined />} onClick={onApprove}>Approve</Button>
        </div>
      </div>
    )}

    {/* Return-for-correction reason */}
    <Modal open={returning} title="Return for correction" okText="Confirm return"
      okButtonProps={{ danger: true, disabled: !reason.trim() }}
      onOk={onReturn} onCancel={() => { setReturning(false); setReason('') }}>
      <p style={{ marginTop: 0 }}>Tell the analyst what to correct — this sends the rate sheet back to Pricing &amp; Rate Sheet, and posts to the request’s Comments thread.</p>
      <RemarksField value={reason} onChange={setReason}
        placeholder="Reason for returning — type @ to mention a teammate"
        ariaLabel="Reason for returning" />
    </Modal>
    </>
  )
}
