// ===========================================================================
// Pricing step 4 — Review proposed rates.
// The headline proposed rates by plan, plus the contract-value reconciliation
// (client-experience required value vs the estimated value from the per-plan
// rates). The two need not match exactly — the per-plan build-up is blended with
// the reference at the credibility stage.
// ===========================================================================
import { Alert, Statistic, Table, Typography } from 'antd'
import { FormSection } from '../../../../components/ui/FormSection'
import type { PricedRow } from '../../../../domain/actuarialPricing'
import { KeyTerms, peso, peso2, type PricingStepProps } from './pricingShared'

const { Text, Paragraph } = Typography

export function StepReview({ result }: PricingStepProps) {
  const r = result
  const rows = (r.rows as PricedRow[]).filter((row) => row.count > 0)
  const diffColor = r.diff < 0 ? '#c0392b' : '#237804'
  const diffText = `${r.diff >= 0 ? '+' : ''}${peso(r.diff)} (${r.diffPct >= 0 ? '+' : ''}${r.diffPct}%)`

  return (
    <>
      <FormSection wide title="Proposed rates by plan"
        description="The headline columns. The full per-plan build-up (reference rate, age adjustment, riders, credibility) is in the calculation step.">
        {r.errors > 0 && (
          <Alert type="warning" showIcon style={{ marginBottom: 12 }}
            message={`${r.errors} plan row(s) have no reference rate available`}
            description="A plan's MBL has no reference rate. Check the plan's MBL in Inputs & Benefits — these rows are not priced." />
        )}
        <Table<PricedRow>
          rowKey={(row) => `${row.planId}-${row.type}-${row.ageCat}`}
          size="small"
          pagination={false}
          dataSource={rows}
          columns={[
            { title: 'Plan', dataIndex: 'plan' },
            { title: 'Member type', render: (_: unknown, row) => row.type === 'Principal' ? `Principal · ${row.ageCat}` : 'Dependent' },
            { title: 'Headcount', dataIndex: 'count', align: 'right' },
            { title: 'Annual before VAT', align: 'right', render: (_: unknown, row) => row.rateAvailable ? peso2(row.annualBeforeVat) : <Text type="danger">n/a</Text> },
            { title: 'VAT', align: 'right', render: (_: unknown, row) => peso2(row.vat) },
            { title: 'Annual incl VAT', align: 'right', render: (_: unknown, row) => peso2(row.annualInclVat) },
            { title: 'Group total', align: 'right', render: (_: unknown, row) => peso(row.groupValue) },
          ]}
          summary={() => (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} colSpan={2}><Text strong>Total</Text></Table.Summary.Cell>
              <Table.Summary.Cell index={2} align="right"><Text strong>{r.totalHeadcount}</Text></Table.Summary.Cell>
              <Table.Summary.Cell index={3} colSpan={3} />
              <Table.Summary.Cell index={6} align="right"><Text strong>{peso(r.totalCV)}</Text></Table.Summary.Cell>
            </Table.Summary.Row>
          )}
        />
      </FormSection>

      <FormSection wide title="Contract-value reconciliation"
        description="Both figures are before VAT; VAT is shown separately in each plan row and applied at output.">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16 }}>
          <Statistic title="Client-experience required value" value={peso(r.requiredCV)} />
          <Statistic title="Estimated from proposed rates" value={peso(r.totalCV)} />
          <div>
            <div style={{ color: 'rgba(0,0,0,.45)', fontSize: 14, marginBottom: 4 }}>Difference</div>
            <div style={{ fontSize: 24, color: diffColor }}>{diffText}</div>
          </div>
        </div>
        <Paragraph type="secondary" style={{ fontSize: 13, marginTop: 16, marginBottom: 0 }}>
          The required value (from client experience) and the estimated value (from the per-plan rates) need
          not match exactly — the per-plan build-up uses reference rates and riders, blended with client
          experience at the credibility stage.
        </Paragraph>
        <KeyTerms terms={['Required contract value', 'Estimated contract value', 'Credibility']} />
      </FormSection>
    </>
  )
}
