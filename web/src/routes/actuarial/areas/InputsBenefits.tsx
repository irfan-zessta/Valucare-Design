// ===========================================================================
// Work Area 2 — Inputs & Benefits.
//
// The analyst turns the Sales rate request into the structured pricing inputs
// that feed Pricing & Rate Sheet: the benefit plans to be priced (seeded from
// the request), the confirmed member census + demographics, the prior-experience
// basis, and the pricing assumptions / loadings. Saving persists the inputs on
// the shared case; continuing marks the area complete and advances to Pricing.
// ===========================================================================
import { useState } from 'react'
import {
  App, Alert, Button, Descriptions, Divider, Input, InputNumber, Radio, Space, Table, Tag, Typography,
} from 'antd'
import { CheckCircleOutlined, DeleteOutlined, ExperimentOutlined, PlusOutlined, ReloadOutlined, SaveOutlined } from '@ant-design/icons'
import { FormSection } from '../../../components/ui/FormSection'
import { withEvent } from '../../../domain/caseHistory'
import { canActuarial } from '../../../domain/access'
import {
  actuarialInputs, defaultActuarialInputs, ensureActuarial, plansFromRateRequest, sampleActuarialInputs,
} from '../../../domain/actuarial'
import { ACTUARIAL_AREA_LABELS, type BenefitPlanInput } from '../../../domain/types'
import { formatDateTime } from '../../../lib/format'
import type { ActuarialRequestProps } from '../shared'

const { Text } = Typography
const now = () => new Date().toISOString()

const peso = (n: number) => `₱${(n || 0).toLocaleString()}`
let seq = 0
const newPlanId = () => `plan-new-${Date.now()}-${seq++}`

export function InputsBenefits({ c, patch, goArea, role, user }: ActuarialRequestProps) {
  const { message } = App.useApp()
  const a = ensureActuarial(c)

  const mine = c.actuarial?.assignedAnalystId === user.id
  const canWork = canActuarial(role, 'work') && mine
  const readOnly = !canWork

  // Local, editable copy of the inputs (persisted record, else seeded defaults).
  const [draft, setDraft] = useState(() => actuarialInputs(c))
  const saved = c.actuarial?.inputs

  const totalLives = (draft.principals || 0) + (draft.dependents || 0)

  // ---- Plan-table editing --------------------------------------------------
  const setPlan = (id: string, patchRow: Partial<BenefitPlanInput>) =>
    setDraft((d) => ({ ...d, plans: d.plans.map((p) => (p.id === id ? { ...p, ...patchRow } : p)) }))
  const addPlan = () =>
    setDraft((d) => ({
      ...d,
      plans: [...d.plans, { id: newPlanId(), name: '', roomBoard: '', mbl: 0, dependentsAllowed: undefined }],
    }))
  const removePlan = (id: string) =>
    setDraft((d) => ({ ...d, plans: d.plans.filter((p) => p.id !== id) }))
  const loadFromRequest = () =>
    setDraft((d) => ({ ...d, plans: plansFromRateRequest(c) }))
  const resetDefaults = () => {
    setDraft(defaultActuarialInputs(c))
    message.info('Reset to values seeded from the Sales request.')
  }
  const loadSampleData = () => {
    setDraft(sampleActuarialInputs(c))
    message.success('Sample inputs loaded — review, then save.')
  }

  // ---- Validation ----------------------------------------------------------
  const planErrors = draft.plans.some((p) => !p.name.trim() || !p.mbl)
  const noPlans = draft.plans.length === 0
  const canSave = canWork && !noPlans && !planErrors && totalLives > 0

  // ---- Persistence ---------------------------------------------------------
  function persist(markComplete: boolean) {
    patch((prev) => {
      const cur = ensureActuarial(prev)
      const inputs = {
        ...draft,
        completedAt: markComplete ? now() : draft.completedAt,
        completedBy: markComplete ? user.name : draft.completedBy,
      }
      if (!markComplete) {
        return withEvent(
          { ...prev, actuarial: { ...cur, inputs } },
          user,
          { action: 'Saved Inputs & Benefits', area: ACTUARIAL_AREA_LABELS.inputs },
        )
      }
      const completedAreas = cur.completedAreas.includes('inputs')
        ? cur.completedAreas
        : [...cur.completedAreas, 'inputs' as const]
      return withEvent(
        {
          ...prev,
          actuarial: {
            ...cur, inputs, status: 'pricing', currentArea: 'pricing', completedAreas,
          },
        },
        user,
        { action: 'Completed Inputs & Benefits', area: ACTUARIAL_AREA_LABELS.inputs, to: ACTUARIAL_AREA_LABELS.pricing },
      )
    })
  }

  const save = () => {
    persist(false)
    message.success('Inputs saved.')
  }
  const continueToPricing = () => {
    persist(true)
    goArea('pricing')
  }

  return (
    <>
      {saved?.completedAt && (
        <Alert type="success" showIcon style={{ marginBottom: 16 }}
          message={`Inputs completed by ${saved.completedBy ?? '—'} · ${formatDateTime(saved.completedAt)}`}
          description="These inputs feed Pricing & Rate Sheet. You can refine them and save again." />
      )}

      {/* 1 · Benefit plans to price */}
      <FormSection wide title="Benefit plans to price"
        description="The plans carried from the Sales request. Confirm the room & board basis and the Maximum Benefit Limit (MBL) for each plan — these define what Pricing will rate."
        extra={
          !readOnly && (
            <Space>
              <Button size="small" icon={<ReloadOutlined />} onClick={loadFromRequest}>Load from request</Button>
              <Button size="small" type="primary" icon={<PlusOutlined />} onClick={addPlan}>Add plan</Button>
            </Space>
          )
        }>
        {noPlans ? (
          <Alert type="warning" showIcon
            message="No plans defined yet"
            description={readOnly ? 'The analyst has not defined the plans to price.' : 'Add a plan, or load the plans from the Sales request to get started.'} />
        ) : (
          <Table<BenefitPlanInput>
            rowKey="id"
            size="small"
            pagination={false}
            dataSource={draft.plans}
            columns={[
              {
                title: 'Plan', dataIndex: 'name',
                render: (v: string, r) => readOnly ? (v || '—') : (
                  <Input value={v} placeholder="e.g. Plan A (Private)"
                    status={!v.trim() ? 'error' : undefined}
                    onChange={(e) => setPlan(r.id, { name: e.target.value })} />
                ),
              },
              {
                title: 'Room & board', dataIndex: 'roomBoard',
                render: (v: string, r) => readOnly ? (v || '—') : (
                  <Input value={v} placeholder="e.g. Private — ₱4,000/day"
                    onChange={(e) => setPlan(r.id, { roomBoard: e.target.value })} />
                ),
              },
              {
                title: 'MBL', dataIndex: 'mbl', width: 170,
                render: (v: number, r) => readOnly ? peso(v) : (
                  <InputNumber<number> value={v} min={0} style={{ width: '100%' }}
                    status={!v ? 'error' : undefined}
                    formatter={(val) => `₱ ${val}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                    parser={(val) => Number((val ?? '').replace(/[₱\s,]/g, '')) || 0}
                    onChange={(val) => setPlan(r.id, { mbl: val ?? 0 })} />
                ),
              },
              {
                title: 'Dependents / principal', dataIndex: 'dependentsAllowed', width: 150,
                render: (v: number | undefined, r) => readOnly ? (v ?? '—') : (
                  <InputNumber<number> value={v} min={0} style={{ width: '100%' }}
                    onChange={(val) => setPlan(r.id, { dependentsAllowed: val ?? undefined })} />
                ),
              },
              ...(readOnly ? [] : [{
                title: '', width: 48,
                render: (_: unknown, r: BenefitPlanInput) => (
                  <Button type="text" size="small" danger icon={<DeleteOutlined />}
                    aria-label="Remove plan" onClick={() => removePlan(r.id)} />
                ),
              }]),
            ]}
          />
        )}
      </FormSection>

      {/* 2 · Member census & demographics */}
      <FormSection wide title="Member census & demographics"
        description="Confirm the lives to be covered and the demographic basis for pricing. Seeded from the approved franchise estimates.">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16 }}>
          <LabeledNumber label="Principals" value={draft.principals} readOnly={readOnly} min={0}
            onChange={(v) => setDraft((d) => ({ ...d, principals: v }))} />
          <LabeledNumber label="Dependents" value={draft.dependents} readOnly={readOnly} min={0}
            onChange={(v) => setDraft((d) => ({ ...d, dependents: v }))} />
          <LabeledNumber label="Average age" suffix="yrs" value={draft.averageAge ?? 0} readOnly={readOnly} min={0} max={100}
            onChange={(v) => setDraft((d) => ({ ...d, averageAge: v }))} />
          <LabeledNumber label="Female ratio" suffix="%" value={draft.femaleRatio ?? 0} readOnly={readOnly} min={0} max={100}
            onChange={(v) => setDraft((d) => ({ ...d, femaleRatio: v }))} />
        </div>
        <Divider style={{ margin: '16px 0' }} />
        <Text type="secondary">Total lives to be covered: </Text>
        <Tag color={totalLives > 0 ? 'blue' : 'default'} style={{ fontSize: 13 }}>{totalLives.toLocaleString()}</Tag>
        {totalLives === 0 && <Text type="danger" style={{ marginLeft: 8 }}>Enter the member counts to continue.</Text>}
      </FormSection>

      {/* 3 · Pricing basis & assumptions */}
      <FormSection wide title="Pricing basis & assumptions"
        description="The experience basis and the loadings applied on top of expected claims. These assumptions drive the rates built in Pricing & Rate Sheet.">
        <div style={{ marginBottom: 16 }}>
          <div style={{ marginBottom: 8 }}><Text strong style={{ fontSize: 13 }}>Prior experience basis</Text></div>
          <Radio.Group
            value={draft.priorExperience}
            disabled={readOnly}
            onChange={(e) => setDraft((d) => ({ ...d, priorExperience: e.target.value }))}
            options={[
              { value: 'none', label: 'New business — no prior experience (manual rates)' },
              { value: 'available', label: 'Prior utilization available (experience-rated)' },
            ]}
          />
        </div>
        <div style={{ marginBottom: 16 }}>
          <div style={{ marginBottom: 4 }}><Text strong style={{ fontSize: 13 }}>Basis notes</Text></div>
          <Input.TextArea rows={2} value={draft.basisNotes} disabled={readOnly}
            placeholder="Assumptions, adjustments, or notes on how these inputs were derived."
            onChange={(e) => setDraft((d) => ({ ...d, basisNotes: e.target.value }))} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16 }}>
          <LabeledNumber label="Target loss ratio" suffix="%" value={draft.targetLossRatio ?? 0} readOnly={readOnly} min={0} max={100}
            onChange={(v) => setDraft((d) => ({ ...d, targetLossRatio: v }))} />
          <LabeledNumber label="Admin loading" suffix="%" value={draft.adminLoading ?? 0} readOnly={readOnly} min={0} max={100}
            onChange={(v) => setDraft((d) => ({ ...d, adminLoading: v }))} />
          <LabeledNumber label="Commission" suffix="%" value={draft.commission ?? 0} readOnly={readOnly} min={0} max={100}
            onChange={(v) => setDraft((d) => ({ ...d, commission: v }))} />
          <LabeledNumber label="Contingency" suffix="%" value={draft.contingency ?? 0} readOnly={readOnly} min={0} max={100}
            onChange={(v) => setDraft((d) => ({ ...d, contingency: v }))} />
        </div>
        <Divider style={{ margin: '16px 0' }} />
        <Descriptions size="small" column={1}>
          <Descriptions.Item label="Total loadings over expected claims">
            {((draft.adminLoading ?? 0) + (draft.commission ?? 0) + (draft.contingency ?? 0)).toFixed(1)}%
          </Descriptions.Item>
        </Descriptions>
      </FormSection>

      {/* Action bar */}
      <div className="app-form-floatbar">
        <Text type="secondary">
          {readOnly
            ? 'Read-only — this request is assigned to another analyst.'
            : noPlans || planErrors
              ? 'Define at least one plan with a name and MBL to continue.'
              : totalLives === 0
                ? 'Confirm the member counts to continue.'
                : 'Save your inputs, then continue to Pricing & Rate Sheet.'}
        </Text>
        {!readOnly && (
          <div className="app-form-floatbar__actions">
            <Button icon={<ExperimentOutlined />} onClick={loadSampleData}>Load sample data</Button>
            <Button icon={<SaveOutlined />} disabled={!canSave} onClick={save}>Save inputs</Button>
            <Button type="primary" icon={<CheckCircleOutlined />} disabled={!canSave} onClick={continueToPricing}>
              Continue to Pricing &amp; Rate Sheet ›
            </Button>
          </div>
        )}
        {readOnly && <Button onClick={() => goArea('review')}>Back to Review Request</Button>}
      </div>
    </>
  )
}

// A compact labelled number field used across the census + assumptions grids.
function LabeledNumber({
  label, value, onChange, readOnly, min, max, suffix,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  readOnly?: boolean
  min?: number
  max?: number
  suffix?: string
}) {
  return (
    <div>
      <div style={{ marginBottom: 4 }}><Text strong style={{ fontSize: 13 }}>{label}</Text></div>
      {readOnly ? (
        <Text>{value.toLocaleString()}{suffix ? ` ${suffix}` : ''}</Text>
      ) : (
        <InputNumber<number>
          value={value}
          min={min}
          max={max}
          style={{ width: '100%' }}
          suffix={suffix}
          onChange={(v) => onChange(v ?? 0)}
        />
      )}
    </div>
  )
}
