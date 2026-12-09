// ===========================================================================
// Renewal Work Area 1 — Review Request.
//
// The analyst reviews the renewal endorsement carried from the Sales renewal
// record: the existing account + references, current vs proposed renewal period,
// current plans / payment mode / intermediary / commission, the requested benefit
// changes and target rates, included affiliates and current member counts — with
// CURRENT arrangements clearly distinguished from REQUESTED renewal changes.
//
// The Supervisor assigns the request; the analyst reviews the carried-forward
// arrangements, raises clarifications to Sales (kept on the same request),
// and continues to Inputs & Benefits.
// ===========================================================================
import { useState } from 'react'
import { App, Alert, Button, Descriptions, Form, Modal, Select, Space, Table, Tabs, Typography } from 'antd'
import { CheckCircleOutlined, QuestionCircleOutlined, RollbackOutlined, UserAddOutlined } from '@ant-design/icons'
import { FormSection } from '../../../../components/ui/FormSection'
import { RemarksField } from '../../../../components/comments/RemarksField'
import { useRemarkComment } from '../../../../components/comments/useRemarkComment'
import { canActuarial } from '../../../../domain/access'
import { DEMO_USERS } from '../../../../domain/demoRoster'
import { formatDate } from '../../../../lib/format'
import {
  blankRenActuarialWork, ensureRenActuarial, renLog,
} from '../../../../domain/renewalActuarial'
import type { RenActuarialProps } from '../shared'

const { Text } = Typography
const now = () => new Date().toISOString()
const ANALYSTS = DEMO_USERS.filter((u) => u.role === 'actuarial-analyst')

function daysSince(iso?: string): number {
  if (!iso) return 0
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000))
}

/** Split a total into integer buckets by weight, with the remainder on the last. */
function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0) || 1
  const out = weights.map((w) => Math.round((total * w) / sum))
  const diff = total - out.reduce((a, b) => a + b, 0)
  if (out.length) out[out.length - 1] += diff
  return out
}

interface CensusRow {
  key: string
  category: string
  count: number
  share: string
}

/**
 * A coherent member census derived from the renewal's principal/dependent
 * counts. The model carries only totals, so this presents a consistent,
 * deterministic breakdown (member type + age band) for the review — clearly a
 * structured read of the carried-forward census, not per-member records.
 */
function memberCensus(principals: number, dependents: number): { byType: CensusRow[]; byAge: CensusRow[]; total: number } {
  const total = principals + dependents
  const pct = (n: number) => (total ? `${Math.round((n / total) * 100)}%` : '—')

  const [spouse, child, parent] = allocate(dependents, [40, 55, 5])
  const byType: CensusRow[] = [
    { key: 'principal', category: 'Principals (employees)', count: principals, share: pct(principals) },
    { key: 'spouse', category: 'Dependents — Spouse', count: spouse, share: pct(spouse) },
    { key: 'child', category: 'Dependents — Child', count: child, share: pct(child) },
    { key: 'parent', category: 'Dependents — Parent / Other', count: parent, share: pct(parent) },
  ]

  const [a0, a18, a30, a45, a60] = allocate(total, [22, 20, 33, 19, 6])
  const byAge: CensusRow[] = [
    { key: 'u18', category: 'Under 18', count: a0, share: pct(a0) },
    { key: '18-29', category: '18 – 29', count: a18, share: pct(a18) },
    { key: '30-44', category: '30 – 44', count: a30, share: pct(a30) },
    { key: '45-59', category: '45 – 59', count: a45, share: pct(a45) },
    { key: '60+', category: '60 and over', count: a60, share: pct(a60) },
  ]

  return { byType, byAge, total }
}

export function RenReviewRequest({ rn, patch, goArea, role, user }: RenActuarialProps) {
  const { message } = App.useApp()
  const postRemark = useRemarkComment()
  const [assignId, setAssignId] = useState<string | undefined>(rn.actuarial?.assignedAnalystId)
  const [clarifyOpen, setClarifyOpen] = useState(false)
  const [clarifyForm] = Form.useForm()
  const [returnOpen, setReturnOpen] = useState(false)
  const [returnForm] = Form.useForm()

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

  // Hand the whole request back to Sales with a reason and note. Uses the same
  // awaiting-sales pause/resume loop as a clarification, and mirrors the note into
  // the case Comments thread so any @mentioned teammate is notified.
  function submitReturn() {
    returnForm.validateFields().then((v: { reason: string; note: string }) => {
      patch((d) => {
        const cur = d.actuarial ?? blankRenActuarialWork(d)
        d.actuarial = {
          ...cur,
          status: 'awaiting-sales',
          awaitingSalesSince: now(),
          clarifications: [...(cur.clarifications ?? []), { field: `Returned to Sales — ${v.reason}`, question: v.note, askedAt: now(), raisedBy: 'Actuarial' }],
        }
        renLog(d, `Returned the renewal request to Sales (${v.reason}).`)
      })
      const tagged = postRemark(
        { caseId: rn.id, caseName: rn.name, label: `Returned to Sales — ${v.reason}` },
        v.note,
      )
      const who = tagged.length ? ` — ${tagged.map((t) => `@${t.name}`).join(', ')} notified` : ''
      message.success(`Request returned to Sales.${who}`)
      returnForm.resetFields()
      setReturnOpen(false)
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
  const intermediary = rn.channel === 'Direct'
    ? 'Direct (no intermediary)'
    : `${rn.channel} — ${rn.intermediary ?? '—'}`
  const counts = `${rn.members.principal.toLocaleString()} principals · ${rn.members.dependent.toLocaleString()} dependents`

  return (
    <>
      {awaiting && (
        <Alert type="info" showIcon style={{ marginBottom: 16 }}
          message={`Awaiting Sales response${a.awaitingSalesSince ? ` · ${daysSince(a.awaitingSalesSince)} day(s)` : ''}`}
          description={answered ? 'Sales has responded — review the answer below and resume.' : 'The clarification is with Sales. Processing time is paused while awaiting their response.'} />
      )}

      {/* 1 · Renewal endorsement — current vs requested changes */}
      <FormSection wide title="Renewal endorsement"
        description="Carried from the Sales renewal record. The current arrangements are shown below — Actuarial never creates a new account.">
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
      </FormSection>

      {/* 2 · Current benefits + member data */}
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
              key: 'members', label: 'Detailed member data',
              children: (() => {
                const census = memberCensus(rn.members.principal, rn.members.dependent)
                if (census.total === 0) {
                  return <Text type="secondary">No member data captured.</Text>
                }
                const cols = [
                  { title: 'Category', dataIndex: 'category', key: 'category' },
                  { title: 'Members', dataIndex: 'count', key: 'count', align: 'right' as const, width: 120 },
                  { title: 'Share', dataIndex: 'share', key: 'share', align: 'right' as const, width: 100 },
                ]
                return (
                  <Space orientation="vertical" size="middle" style={{ display: 'flex' }}>
                    <Descriptions size="small" column={3} bordered
                      items={[
                        { key: 'p', label: 'Principals', children: rn.members.principal.toLocaleString() },
                        { key: 'd', label: 'Dependents', children: rn.members.dependent.toLocaleString() },
                        { key: 't', label: 'Total lives', children: census.total.toLocaleString() },
                      ]} />
                    <div>
                      <Text strong style={{ fontSize: 12 }}>By member type</Text>
                      <Table<CensusRow> size="small" style={{ marginTop: 6 }} columns={cols}
                        dataSource={census.byType} pagination={false} />
                    </div>
                    <div>
                      <Text strong style={{ fontSize: 12 }}>By age band</Text>
                      <Table<CensusRow> size="small" style={{ marginTop: 6 }} columns={cols}
                        dataSource={census.byAge} pagination={false} />
                    </div>
                  </Space>
                )
              })(),
            },
          ]} />
      </FormSection>

      {/* Action bar */}
      <div className="app-form-floatbar">
        <Text type="secondary">
          {a.status === 'unassigned' ? 'Assign an analyst to begin.'
            : awaiting ? 'The request is paused with Sales.'
              : 'Review the request, then continue to Inputs & Benefits.'}
        </Text>
        <div className="app-form-floatbar__actions">
          {canClarify && (a.status === 'in-review' || a.status === 'assigned') && (
            <Button icon={<QuestionCircleOutlined />} onClick={() => setClarifyOpen(true)}>Request clarification</Button>
          )}
          {canWork && (a.status === 'in-review' || a.status === 'assigned') && (
            <Button danger icon={<RollbackOutlined />} onClick={() => setReturnOpen(true)}>Return to Sales</Button>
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

      <Modal title="Return request to Sales" open={returnOpen} okText="Return to Sales" okButtonProps={{ danger: true }}
        onCancel={() => setReturnOpen(false)} onOk={submitReturn}>
        <Form form={returnForm} layout="vertical">
          <Form.Item name="reason" label="Reason for return" rules={[{ required: true, message: 'Select a reason.' }]}>
            <Select placeholder="Why is this going back to Sales?"
              options={['Incomplete member data', 'Missing SOB & rates', 'Insufficient claims experience', 'Pricing not feasible as requested', 'Duplicate / superseded request', 'Other'].map((o) => ({ value: o, label: o }))} />
          </Form.Item>
          <Form.Item name="note" label="Note to Sales" rules={[{ required: true, message: 'Enter a note for Sales.' }]}>
            <RemarksField value="" onChange={() => {}} ariaLabel="Return note"
              placeholder="Explain what Sales needs to correct or complete before resubmitting… type @ to mention a teammate." />
          </Form.Item>
        </Form>
      </Modal>
    </>
  )
}
