// ===========================================================================
// Pricing step 1 — Check source data.
// Confirm the member data, requested benefits and utilization the pricing is
// built on. Member data + benefits are read-only (carried from Inputs &
// Benefits); the client-experience figures are editable here and recalculate
// the whole workbook live.
// ===========================================================================
import { InputNumber, Radio, Statistic, Table, Typography } from 'antd'
import { FormSection } from '../../../../components/ui/FormSection'
import { actuarialInputs } from '../../../../domain/actuarial'
import { pricingBenefits, type PricedRow } from '../../../../domain/actuarialPricing'
import { peso, type PricingStepProps } from './pricingShared'

const { Text } = Typography

interface PlanHead { planId: string; plan: string; roomBoard: string; mbl: number; members: number }

export function StepSourceData({ c, pricing, result, readOnly, setPricing }: PricingStepProps) {
  const inputs = actuarialInputs(c)

  // Headcount by plan, aggregated from the priced member groups.
  const byPlan = new Map<string, PlanHead>()
  for (const r of result.rows as PricedRow[]) {
    const cur = byPlan.get(r.planId) ?? { planId: r.planId, plan: r.plan, roomBoard: r.roomBoard, mbl: r.mbl, members: 0 }
    cur.members += r.count
    byPlan.set(r.planId, cur)
  }
  const planHeads = [...byPlan.values()]

  return (
    <>
      <FormSection wide title="Member Data"
        description="Carried from Inputs & Benefits — the member counts and demographic basis this pricing is built on. Nothing here needs re-entering later.">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 16, marginBottom: 16 }}>
          <Statistic title="Principals" value={inputs.principals} />
          <Statistic title="Dependents" value={inputs.dependents} />
          <Statistic title="Total members" value={inputs.principals + inputs.dependents} />
          <Statistic title="Average age" value={inputs.averageAge ?? 0} suffix="yrs" />
          <Statistic title="Female ratio" value={inputs.femaleRatio ?? 0} suffix="%" />
        </div>
        <Text strong style={{ fontSize: 13 }}>Headcount by plan (room plan · MBL · network)</Text>
        <Table<PlanHead>
          rowKey="planId"
          size="small"
          style={{ marginTop: 8 }}
          pagination={false}
          dataSource={planHeads}
          columns={[
            { title: 'Plan', dataIndex: 'plan' },
            { title: 'Room plan', dataIndex: 'roomBoard', render: (v: string) => v || '—' },
            { title: 'MBL', dataIndex: 'mbl', render: (v: number) => peso(v) },
            { title: 'Members', dataIndex: 'members', align: 'right' },
          ]}
          summary={() => (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} colSpan={3}><Text strong>Total</Text></Table.Summary.Cell>
              <Table.Summary.Cell index={3} align="right"><Text strong>{result.totalMembers}</Text></Table.Summary.Cell>
            </Table.Summary.Row>
          )}
        />
      </FormSection>

      <FormSection wide title="Requested benefits"
        description="The authoritative benefit records priced throughout — the same set appears on the draft Schedule of Benefits.">
        <Table
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={pricingBenefits()}
          columns={[
            { title: 'ID', dataIndex: 'id', width: 60 },
            { title: 'Benefit', dataIndex: 'name' },
            { title: 'Requested', dataIndex: 'requested' },
            { title: 'Pricing treatment', dataIndex: 'treatment' },
          ]}
        />
      </FormSection>

      <FormSection wide title="Utilization (client experience)"
        description="The observed paid utilization and the observation window. These annualize to the client-experience figure the pricing is credibility-blended against.">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16 }}>
          <Field label="Observed paid utilization" readOnly={readOnly} value={pricing.observedUtil} currency
            onChange={(v) => setPricing((p) => ({ ...p, observedUtil: v }))} />
          <Field label="Observation window" suffix="days" readOnly={readOnly} value={pricing.observedDays}
            onChange={(v) => setPricing((p) => ({ ...p, observedDays: v }))} />
          <Field label="Remaining days in period" suffix="days" readOnly={readOnly} value={pricing.remainingDays}
            onChange={(v) => setPricing((p) => ({ ...p, remainingDays: v }))} />
          <div>
            <div style={{ marginBottom: 4 }}><Text strong style={{ fontSize: 13 }}>Annualized utilization</Text></div>
            <Text>{peso(result.annualized)}</Text>
          </div>
        </div>
        <div style={{ marginTop: 16 }}>
          <div style={{ marginBottom: 8 }}><Text strong style={{ fontSize: 13 }}>Business type</Text></div>
          <Radio.Group
            value={pricing.businessType}
            disabled={readOnly}
            onChange={(e) => setPricing((p) => ({ ...p, businessType: e.target.value }))}
            options={[
              { value: 'Direct', label: 'Direct (no commission)' },
              { value: 'Intermediary', label: 'Intermediary (commission applies)' },
            ]}
          />
        </div>
      </FormSection>
    </>
  )
}

function Field({
  label, value, onChange, readOnly, suffix, currency,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  readOnly?: boolean
  suffix?: string
  currency?: boolean
}) {
  return (
    <div>
      <div style={{ marginBottom: 4 }}><Text strong style={{ fontSize: 13 }}>{label}</Text></div>
      {readOnly ? (
        <Text>{currency ? peso(value) : `${value.toLocaleString()}${suffix ? ` ${suffix}` : ''}`}</Text>
      ) : (
        <InputNumber<number>
          value={value}
          min={0}
          style={{ width: '100%' }}
          suffix={suffix}
          formatter={currency ? (val) => `₱ ${val}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : undefined}
          parser={currency ? (val) => Number((val ?? '').replace(/[₱\s,]/g, '')) || 0 : undefined}
          onChange={(v) => onChange(v ?? 0)}
        />
      )}
    </div>
  )
}
