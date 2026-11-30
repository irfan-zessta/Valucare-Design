// ===========================================================================
// Pricing step 2 — Set assumptions.
// The editable assumptions table (grouped by category). Each committed change
// recalculates the pricing live. The reference credibility weight is derived
// (100% − client weight) and is not separately editable.
// ===========================================================================
import { useState } from 'react'
import { Alert, Button, Input, Table, Tag, Typography } from 'antd'
import { FormSection } from '../../../../components/ui/FormSection'
import { defaultAssumptions, type PricingAssumption } from '../../../../domain/actuarialPricing'
import {
  KeyTerms, editableAssumption, formatAssumption, parseAssumption, type PricingStepProps,
} from './pricingShared'

const { Text } = Typography

export function StepAssumptions({ pricing, result, readOnly, setPricing }: PricingStepProps) {
  // Local text per row so typing doesn't recalc until commit (Enter / blur).
  const [edit, setEdit] = useState<Record<string, string>>({})

  const commit = (a: PricingAssumption, text: string) => {
    const parsed = parseAssumption(text, a.unit)
    setEdit((e) => { const n = { ...e }; delete n[a.key]; return n })
    if (parsed == null) return
    setPricing((p) => {
      const assumptions = p.assumptions.map((x) => {
        if (x.key !== a.key) return x
        return { ...x, value: parsed }
      })
      // Keep the derived reference weight in sync with the client weight.
      if (a.key === 'clientWeight') {
        return {
          ...p,
          assumptions: assumptions.map((x) => x.key === 'refWeight' ? { ...x, value: 1 - parsed } : x),
        }
      }
      return { ...p, assumptions }
    })
  }

  const restore = () => {
    const orig = new Map(defaultAssumptions().map((a) => [a.key, a.value]))
    setPricing((p) => ({ ...p, assumptions: p.assumptions.map((a) => ({ ...a, value: orig.get(a.key) ?? a.value })) }))
    setEdit({})
  }

  // Group rows by category, preserving order.
  const groups: { category: string; rows: PricingAssumption[] }[] = []
  for (const a of pricing.assumptions) {
    const g = groups.find((x) => x.category === a.category)
    if (g) g.rows.push(a); else groups.push({ category: a.category, rows: [a] })
  }
  const flat = groups.flatMap((g) => [{ _group: g.category } as const, ...g.rows])

  const changed = pricing.assumptions.some((a) => Math.abs(a.value - a.original) > 1e-9)

  return (
    <FormSection wide title="Working assumptions"
      description="Set the assumptions that drive the calculation — each committed change recalculates the pricing live. The sample set is pre-loaded; adjust only what this case needs."
      extra={!readOnly && changed && <Button size="small" onClick={restore}>Restore original values</Button>}>
      {result.weightsValid ? (
        <Alert type="success" showIcon style={{ marginBottom: 12 }}
          message={`Valid — credibility weights total 100% (client ${(result.wClient * 100).toFixed(0)}% · reference ${(result.wRef * 100).toFixed(0)}%)`} />
      ) : (
        <Alert type="error" showIcon style={{ marginBottom: 12 }}
          message="Invalid — client credibility weight must be between 0% and 100%" />
      )}

      <Table
        rowKey={(r) => '_group' in r ? `g-${r._group}` : (r as PricingAssumption).key}
        size="small"
        pagination={false}
        dataSource={flat as (PricingAssumption | { _group: string })[]}
        columns={[
          {
            title: 'Assumption', dataIndex: 'name',
            onCell: (r) => ('_group' in r ? { colSpan: 5 } : {}),
            render: (_: unknown, r) => '_group' in r
              ? <Text strong>{r._group}</Text>
              : (r as PricingAssumption).name,
          },
          {
            title: 'Working value', width: 170,
            onCell: (r) => ('_group' in r ? { colSpan: 0 } : {}),
            render: (_: unknown, r) => {
              if ('_group' in r) return null
              const a = r as PricingAssumption
              if (readOnly || !a.editable) {
                return <>{formatAssumption(a.value, a.unit)}{!a.editable && <Text type="secondary"> (auto)</Text>}</>
              }
              const key = a.key
              return (
                <Input
                  size="small"
                  value={edit[key] ?? editableAssumption(a.value, a.unit)}
                  suffix={a.unit === 'percent' ? '%' : a.unit === 'currency' ? '₱' : undefined}
                  onChange={(e) => setEdit((s) => ({ ...s, [key]: e.target.value }))}
                  onPressEnter={(e) => (e.target as HTMLInputElement).blur()}
                  onBlur={(e) => commit(a, e.target.value)}
                />
              )
            },
          },
          {
            title: 'Applies to', dataIndex: 'appliesTo',
            onCell: (r) => ('_group' in r ? { colSpan: 0 } : {}),
            render: (_: unknown, r) => '_group' in r ? null : (r as PricingAssumption).appliesTo,
          },
          {
            title: 'Source / basis', dataIndex: 'basis',
            onCell: (r) => ('_group' in r ? { colSpan: 0 } : {}),
            render: (_: unknown, r) => '_group' in r ? null : (r as PricingAssumption).basis,
          },
          {
            title: 'Changed from', width: 150,
            onCell: (r) => ('_group' in r ? { colSpan: 0 } : {}),
            render: (_: unknown, r) => {
              if ('_group' in r) return null
              const a = r as PricingAssumption
              if (Math.abs(a.value - a.original) < 1e-9) return <Text type="secondary">—</Text>
              return <><Tag color="gold">Changed</Tag><Text type="secondary" style={{ fontSize: 12 }}>was {formatAssumption(a.original, a.unit)}</Text></>
            },
          },
        ]}
      />
      <Text type="secondary" style={{ display: 'block', marginTop: 12, fontSize: 13 }}>
        Edit a working value and press Enter — the figure feeds the calculation immediately. The reference
        credibility weight is computed as 100% − the client weight, so the two always total 100%.
      </Text>
      <KeyTerms terms={['IBNR', 'Credibility']} />
    </FormSection>
  )
}
