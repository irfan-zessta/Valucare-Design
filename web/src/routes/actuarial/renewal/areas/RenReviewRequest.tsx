// ===========================================================================
// Renewal Work Area 1 — Review Request.
//
// The analyst reviews the renewal endorsement carried from the Sales renewal
// record: the existing account + references, current vs proposed renewal period,
// current plans / payment mode / intermediary / commission, the requested benefit
// changes and target rates, included affiliates and current member counts — with
// CURRENT arrangements clearly distinguished from REQUESTED renewal changes.
//
// A compact renewal input-pack checklist shows each required input's source,
// period, as-of date and version. The Supervisor assigns the request; the analyst
// validates the pack, raises clarifications to Sales (kept on the same request),
// and continues to Inputs & Benefits.
// ===========================================================================
import { useState } from 'react'
import { App, Alert, Button, Descriptions, Form, Modal, Select, Space, Table, Tabs, Tag, Typography } from 'antd'
import { CheckCircleOutlined, CloseCircleOutlined, QuestionCircleOutlined, UserAddOutlined } from '@ant-design/icons'
import { FormSection } from '../../../../components/ui/FormSection'
import { RemarksField } from '../../../../components/comments/RemarksField'
import { useRemarkComment } from '../../../../components/comments/useRemarkComment'
import { canActuarial } from '../../../../domain/access'
import { DEMO_USERS } from '../../../../domain/demoRoster'
import { formatDate } from '../../../../lib/format'
import {
  blankRenActuarialWork, ensureRenActuarial, renInputPack, renLog,
  type RenInputPackItem,
} from '../../../../domain/renewalActuarial'
import type { RenActuarialProps } from '../shared'

const { Text } = Typography
const now = () => new Date().toISOString()
const ANALYSTS = DEMO_USERS.filter((u) => u.role === 'actuarial-analyst')

function daysSince(iso?: string): number {
  if (!iso) return 0
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000))
}

export function RenReviewRequest({ rn, patch, goArea, role, user }: RenActuarialProps) {
  const { message } = App.useApp()
  const postRemark = useRemarkComment()
  const [assignId, setAssignId] = useState<string | undefined>(rn.actuarial?.assignedAnalystId)
  const [clarifyOpen, setClarifyOpen] = useState(false)
  const [clarifyForm] = Form.useForm()

  const a = ensureRenActuarial(rn)
  const clarifications = a.clarifications ?? []
  const lastClar = clarifications[clarifications.length - 1]
  const awaiting = a.status === 'awaiting-sales'
  const answered = !!lastClar?.answer

  const mine = rn.actuarial?.assignedAnalystId === user.id
  const canAssign = canActuarial(role, 'assign')
  const canWork = canActuarial(role, 'work') && mine
  const canClarify = canActuarial(role, 'clarify') && (mine || canAssign)

  // ---- Actions -------------------------------------------------------------
  function assign() {
    const analyst = ANALYSTS.find((u) => u.id === assignId)
    if (!analyst) return
    patch((d) => {
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      d.actuarial = {
        ...cur,
        status: cur.status === 'unassigned' ? 'assigned' : cur.status,
        assignedAnalystId: analyst.id,
        assignedAnalystName: analyst.name,
        assignedById: user.id,
        assignedAt: now(),
      }
      renLog(d, `Assigned the renewal request to ${analyst.name}.`)
    })
    message.success(`Assigned to ${analyst.name}.`)
  }

  function submitClarification() {
    clarifyForm.validateFields().then((v: { field: string; question: string }) => {
      patch((d) => {
        const cur = d.actuarial ?? blankRenActuarialWork(d)
        d.actuarial = {
          ...cur,
          status: 'awaiting-sales',
          awaitingSalesSince: now(),
          clarifications: [...(cur.clarifications ?? []), { field: v.field, question: v.question, askedAt: now(), raisedBy: 'Actuarial' }],
        }
        renLog(d, `Raised a clarification to Sales on "${v.field}".`)
      })
      // Mirror the clarification into the case Comments thread (and notify anyone
      // @mentioned) — the same convention every other remarks field in the app follows.
      const tagged = postRemark(
        { caseId: rn.id, caseName: rn.name, label: `Clarification to Sales — ${v.field}` },
        v.question,
      )
      const who = tagged.length ? ` — ${tagged.map((t) => `@${t.name}`).join(', ')} notified` : ''
      message.success(`Clarification sent to Sales.${who}`)
      clarifyForm.resetFields()
      setClarifyOpen(false)
    })
  }

  // Demo convenience — simulate the Sales answer so the loop is walkable.
  function simulateSalesAnswer() {
    patch((d) => {
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      const cls = (cur.clarifications ?? []).map((cl, i, arr) =>
        i === arr.length - 1 && !cl.answer
          ? { ...cl, answer: 'Confirmed — corrected information attached. Please proceed.', answeredAt: now() }
          : cl,
      )
      d.actuarial = { ...cur, clarifications: cls }
      renLog(d, 'Sales responded to the clarification (simulated).')
    })
    message.success('Sales response recorded (simulated).')
  }

  function resumeReview() {
    patch((d) => {
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      d.actuarial = { ...cur, status: 'in-review', awaitingSalesSince: undefined }
      renLog(d, 'Resumed review after the Sales response.')
    })
    message.success('Review resumed.')
  }

  function continueToInputs() {
    patch((d) => {
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      const completedAreas = cur.completedAreas.includes('review') ? cur.completedAreas : [...cur.completedAreas, 'review' as const]
      d.actuarial = {
        ...cur,
        status: cur.status === 'assigned' ? 'in-review' : cur.status,
        currentArea: 'inputs',
        completedAreas,
        startedReviewAt: cur.startedReviewAt ?? now(),
        assessment: { ...cur.assessment, decision: 'complete', by: user.name, at: now() },
      }
      renLog(d, 'Completed Review Request — continued to Inputs & Benefits.')
    })
    goArea('inputs')
  }

  // ---- Derived read-only content ------------------------------------------
  const pack = renInputPack(rn)
  const intermediary = rn.channel === 'Direct'
    ? 'Direct (no intermediary)'
    : `${rn.channel} — ${rn.intermediary ?? '—'}`
  const counts = `${rn.members.principal.toLocaleString()} principals · ${rn.members.dependent.toLocaleString()} dependents`

  const packCols = [
    { title: 'Input', dataIndex: 'label', key: 'label' },
    { title: 'Source', dataIndex: 'source', key: 'source', width: 170 },
    { title: 'Period', dataIndex: 'period', key: 'period', width: 190 },
    { title: 'As of', key: 'asOf', width: 120, render: (_: unknown, r: RenInputPackItem) => formatDate(r.asOf) },
    { title: 'Version', dataIndex: 'version', key: 'version', width: 120 },
    {
      title: 'Status', key: 'ready', width: 110,
      render: (_: unknown, r: RenInputPackItem) => r.ready
        ? <Tag color="green" icon={<CheckCircleOutlined />}>Ready</Tag>
        : <Tag color="gold" icon={<CloseCircleOutlined />}>Pending</Tag>,
    },
  ]

  return (
    <>
      {awaiting && (
        <Alert type="info" showIcon style={{ marginBottom: 16 }}
          message={`Awaiting Sales response${a.awaitingSalesSince ? ` · ${daysSince(a.awaitingSalesSince)} day(s)` : ''}`}
          description={answered ? 'Sales has responded — review the answer below and resume.' : 'The clarification is with Sales. Processing time is paused while awaiting their response.'} />
      )}

      {/* 1 · Renewal endorsement — current vs requested changes */}
      <FormSection wide title="Renewal endorsement"
        description="Carried from the Sales renewal record. Current arrangements and the requested renewal changes are shown side by side — Actuarial never creates a new account.">
        <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered
          items={[
            { key: 'acct', label: 'Existing account', children: <span style={{ fontFamily: 'monospace' }}>{rn.code}</span> },
            { key: 'ref', label: 'Renewal request', children: a.requestRef },
            { key: 'cur', label: 'Current coverage period', children: `${formatDate(rn.currentContract.from)} – ${formatDate(rn.currentContract.to)}` },
            { key: 'ren', label: 'Proposed renewal period', children: `${formatDate(rn.renewal.from)} – ${formatDate(rn.renewal.to)}` },
            { key: 'type', label: 'Request type', children: a.revision === 0 ? 'Initial renewal quotation' : `Revision ${a.revision}` },
            { key: 'sob', label: 'Current plan / SOB', children: `${rn.currentSob} · MBL ₱${rn.mbl.toLocaleString()}` },
            { key: 'pay', label: 'Current payment mode', children: rn.planCodes[0]?.mode ?? 'Annual' },
            { key: 'int', label: 'Current intermediary / commission', children: intermediary },
            { key: 'members', label: 'Current principal / dependent', children: counts },
            { key: 'aff', label: 'Included affiliates', children: rn.affiliates.length ? rn.affiliates.join(', ') : 'None' },
          ]} />

        <Descriptions size="small" column={1} bordered style={{ marginTop: 16 }} title="Requested renewal changes"
          items={[
            { key: 'bchg', label: 'Requested benefit changes', children: rn.proposal.edits.benefitNote || 'Status quo — no benefit changes requested (renewal rates may still change).' },
            { key: 'target', label: 'Target rates / negotiation instructions', children: 'Within the configured renewal guidance; escalate increases above the prior released offer.' },
          ]} />
      </FormSection>

      {/* 2 · Renewal input pack */}
      <FormSection wide title="Renewal input pack"
        description="The inputs required to price the renewal. Each item shows its source, coverage period, as-of date and version.">
        <Table<RenInputPackItem> rowKey="key" size="small" pagination={false} dataSource={pack} columns={packCols} />
        {pack.some((p) => !p.ready) && (
          <Alert type="warning" showIcon style={{ marginTop: 12 }}
            message="Some inputs are still pending"
            description="Load the renewal data extracts on the Sales renewal (or raise a clarification) so the full experience is available before pricing." />
        )}
      </FormSection>

      {/* 3 · Current benefits + member data */}
      <FormSection wide title="Current benefits & member data"
        description="The current plan codes carried forward and the submitted member census.">
        <Tabs
          defaultActiveKey="plans"
          items={[
            {
              key: 'plans', label: 'Current plan codes',
              children: (
                <Table size="small" pagination={false} rowKey="code" dataSource={rn.planCodes}
                  columns={[
                    { title: 'Plan code', dataIndex: 'code' },
                    { title: 'Member', dataIndex: 'member', width: 110 },
                    { title: 'Room', dataIndex: 'room', width: 130 },
                    { title: 'MBL', dataIndex: 'mbl', align: 'right', width: 130, render: (v: number) => `₱${v.toLocaleString()}` },
                    { title: 'Current premium', dataIndex: 'premium', align: 'right', width: 150, render: (v: number) => `₱${v.toLocaleString()}` },
                    { title: 'Mode', dataIndex: 'mode', width: 120 },
                  ]} />
              ),
            },
            {
              key: 'members', label: 'Member data',
              children: (
                <Descriptions size="small" column={3} bordered
                  items={[
                    { key: 'p', label: 'Principals', children: rn.members.principal.toLocaleString() },
                    { key: 'd', label: 'Dependents', children: rn.members.dependent.toLocaleString() },
                    { key: 't', label: 'Total lives', children: (rn.members.principal + rn.members.dependent).toLocaleString() },
                  ]} />
              ),
            },
          ]} />
      </FormSection>

      {/* Action bar */}
      <div className="app-form-floatbar">
        <Text type="secondary">
          {a.status === 'unassigned' ? 'Assign an analyst to begin.'
            : awaiting ? 'The request is paused with Sales.'
              : 'Validate the input pack, then continue to Inputs & Benefits.'}
        </Text>
        <div className="app-form-floatbar__actions">
          {canClarify && (a.status === 'in-review' || a.status === 'assigned') && (
            <Button icon={<QuestionCircleOutlined />} onClick={() => setClarifyOpen(true)}>Request clarification</Button>
          )}
          {canAssign && (a.status === 'unassigned' || a.status === 'assigned') && (
            <Space.Compact>
              <Select placeholder="Select analyst" style={{ width: 180 }} value={assignId} onChange={setAssignId}
                options={ANALYSTS.map((u) => ({ value: u.id, label: u.name }))} />
              <Button icon={<UserAddOutlined />} onClick={assign} disabled={!assignId}>
                {a.status === 'unassigned' ? 'Assign' : 'Reassign'}
              </Button>
            </Space.Compact>
          )}
          {awaiting && !answered && canClarify && (
            <Button onClick={simulateSalesAnswer}>Simulate Sales response</Button>
          )}
          {canWork && awaiting && (
            <Button type="primary" disabled={!answered} onClick={resumeReview}>
              {answered ? 'Resume review' : 'Awaiting Sales'}
            </Button>
          )}
          {canWork && (a.status === 'assigned' || a.status === 'in-review') && (
            <Button type="primary" icon={<CheckCircleOutlined />} onClick={continueToInputs}>
              Continue to Inputs &amp; Benefits ›
            </Button>
          )}
        </div>
      </div>

      <Modal title="Request clarification from Sales" open={clarifyOpen} okText="Send to Sales"
        onCancel={() => setClarifyOpen(false)} onOk={submitClarification}>
        <Form form={clarifyForm} layout="vertical">
          <Form.Item name="field" label="Affected input or document" rules={[{ required: true, message: 'Select what the question is about.' }]}>
            <Select placeholder="What is unclear?"
              options={['Member Data', 'Current SOB & rates', 'Net claims utilization', 'CCD availments', 'APE utilization', 'Commission information', 'Requested benefit changes', 'Other'].map((o) => ({ value: o, label: o }))} />
          </Form.Item>
          <Form.Item name="question" label="Question" rules={[{ required: true, message: 'Enter your question.' }]}>
            <RemarksField value="" onChange={() => {}} ariaLabel="Clarification question"
              placeholder="Describe exactly what Sales needs to clarify or correct… type @ to mention a teammate." />
          </Form.Item>
        </Form>
      </Modal>
    </>
  )
}
