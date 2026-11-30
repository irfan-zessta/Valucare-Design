// ===========================================================================
// Pricing step 3 — Calculate benefits & rates.
// A read-through of the live calculation: how each benefit is costed and how the
// rate is built. Credibility is applied exactly once, here, at the group
// contract-value stage. Each stage has a "Show calculation" with the actual math.
// ===========================================================================
import { Collapse, Descriptions, Table, Typography } from 'antd'
import { FormSection } from '../../../../components/ui/FormSection'
import { pricingBenefits } from '../../../../domain/actuarialPricing'
import { KeyTerms, peso, peso2, pct, type PricingStepProps } from './pricingShared'

const { Text, Paragraph } = Typography

export function StepCalculate({ pricing, result }: PricingStepProps) {
  const r = result
  const commissionTxt = r.commissionEff ? pct(r.commissionEff) : '0% (direct)'

  // Benefit costing strings, derived from the live figures.
  const costing: Record<string, string> = {
    RB: 'Priced within the plan reference rate',
    MBL: 'Priced within the plan reference rate',
    OP: 'Priced within the plan reference rate',
    MAT: `Expected users ${assum(pricing, 'rider1Expected')} · unit ${peso(assum(pricing, 'rider1UnitCost'))} · spread over all principals`,
    DEN: `${peso(r.rider2PerMember)} per member, applied at its own stage`,
  }

  const stages: { label: string; value: string; calc: string }[] = [
    {
      label: 'Projected remaining utilization', value: peso(r.projectedRemaining),
      calc: `observed ${peso(pricing.observedUtil)} ÷ ${pricing.observedDays} days × ${pricing.remainingDays} remaining days`,
    },
    {
      label: 'Annualized utilization', value: peso(r.annualized),
      calc: `observed ${peso(pricing.observedUtil)} + projected remaining ${peso(r.projectedRemaining)}`,
    },
    {
      label: 'Utilization incl. IBNR', value: peso(r.utilInclIBNR),
      calc: `annualized ${peso(r.annualized)} × (1 + IBNR ${pct(assum(pricing, 'ibnr'))})`,
    },
    {
      label: 'Projected utilization (after inflation)', value: peso(r.projectedUtil),
      calc: `util incl. IBNR ${peso(r.utilInclIBNR)} × (1 + medical inflation ${pct(assum(pricing, 'inflation'))}) = +${peso(r.inflationAmount)}`,
    },
    {
      label: 'Client-experience required value (group)', value: peso(r.requiredCV),
      calc: `projected utilization ${peso(r.projectedUtil)} ÷ (1 − commission ${commissionTxt} − margin ${pct(assum(pricing, 'margin'))})`,
    },
    {
      label: 'Actuarial / reference baseline (group)', value: peso(r.actuarialBaseline),
      calc: 'Σ headcount × (reference rate + Rider 1), pre-adjustment — no credibility applied here',
    },
    {
      label: 'Credibility weight — client', value: pct(r.wClient),
      calc: 'single editable credibility weight (step 2)',
    },
    {
      label: 'Credibility weight — reference', value: pct(r.wRef),
      calc: `100% − client weight ${pct(r.wClient)}`,
    },
    {
      label: 'Blended value (group)', value: peso(r.blended),
      calc: `client ${peso(r.clientRequired)} × ${pct(r.wClient)} + reference ${peso(r.actuarialBaseline)} × ${pct(r.wRef)}`,
    },
    {
      label: 'Utilization / credibility adjustment (effective)', value: pct(r.utilAdjEffective),
      calc: pricing.utilOverride != null
        ? `manual override ${pct(r.utilAdjEffective)}`
        : `blended ${peso(r.blended)} ÷ reference ${peso(r.actuarialBaseline)} − 1`,
    },
  ]

  return (
    <>
      <FormSection wide title="Benefit costing"
        description="How each benefit is costed. The maternity and dental riders are costed separately and are NOT credibility-blended.">
        <Table
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={pricingBenefits()}
          columns={[
            { title: 'ID', dataIndex: 'id', width: 60 },
            { title: 'Benefit', dataIndex: 'name' },
            { title: 'Pricing treatment', dataIndex: 'treatment' },
            { title: 'Costing', render: (_: unknown, b) => costing[b.id] ?? '—' },
          ]}
        />
        <div style={{ marginTop: 16 }}>
          <Text strong style={{ fontSize: 13 }}>Rider 1 — Maternity (benefit costing · no credibility weighting here)</Text>
          <Descriptions size="small" column={{ xs: 1, sm: 2 }} style={{ marginTop: 8 }}
            items={[
              { key: 'el', label: 'Eligible principals (synthetic)', children: assum(pricing, 'rider1Eligible') },
              { key: 'ex', label: 'Expected users', children: assum(pricing, 'rider1Expected') },
              { key: 'al', label: 'Allocation population', children: `${r.totalPrincipals} (all principals)` },
              { key: 'uc', label: 'Unit cost per expected user', children: peso(assum(pricing, 'rider1UnitCost')) },
              { key: 'gc', label: 'Gross cost', children: peso(r.rider1Gross) },
              { key: 'lc', label: 'Loaded cost', children: peso(r.rider1Loaded) },
              { key: 'pp', label: 'Per principal', children: peso2(r.rider1PerPrincipal) },
            ]} />
        </div>
        <div style={{ marginTop: 12 }}>
          <Text strong style={{ fontSize: 13 }}>Rider 2 — Dental (separately applied)</Text>
          <Descriptions size="small" column={1} style={{ marginTop: 8 }}
            items={[{ key: 'pm', label: 'Per member', children: peso(r.rider2PerMember) }]} />
        </div>
        <Paragraph type="secondary" style={{ fontSize: 13, marginTop: 12, marginBottom: 0 }}>
          The maternity cost is deliberately spread over all principals; dental is a flat per-member expense
          applied at its own stage — neither is blended or double-counted.
        </Paragraph>
      </FormSection>

      <FormSection wide title="Pricing calculation"
        description="Credibility is applied once, here, at the contract-value stage. Use “Show calculation” on any stage to see what it means.">
        <Table
          rowKey="label"
          size="small"
          pagination={false}
          dataSource={stages}
          columns={[
            { title: 'Stage', dataIndex: 'label' },
            { title: 'Value', dataIndex: 'value', width: 170, align: 'right' },
            {
              title: '', width: 170,
              render: (_: unknown, s) => (
                <Collapse ghost size="small" items={[{
                  key: 'c', label: <Text type="secondary" style={{ fontSize: 12 }}>Show calculation</Text>,
                  children: <Text style={{ fontSize: 12 }}>{s.calc}</Text>,
                }]} />
              ),
            },
          ]}
        />
        <Paragraph type="secondary" style={{ fontSize: 13, marginTop: 12, marginBottom: 0 }}>
          Per-plan build-up order: reference rate (room · MBL · network) → age adjustment → Rider 1
          (principals only) → utilization / credibility adjustment → Rider 2 (per member) → rounding →
          VAT applied separately.
        </Paragraph>
        <KeyTerms terms={['Credibility', 'Rider 1', 'Rider 2']} />
      </FormSection>
    </>
  )
}

function assum(pricing: PricingStepProps['pricing'], key: string): number {
  return pricing.assumptions.find((a) => a.key === key)?.value ?? 0
}
