// ===========================================================================
// Shared building blocks for the Pricing & Rate Sheet guided workbook:
//   • PricingStepProps — the context each step panel receives;
//   • PricingSubStepper — the 5-step pill navigator (Check source data …);
//   • KeyTerms — the in-context "Key terms" collapsible glossary;
//   • formatting + assumption parse/format helpers.
// ===========================================================================
import { Collapse, Tag, Typography } from 'antd'
import type { Case } from '../../../../domain/types'
import {
  PRICING_STEPS, PRICING_TERMS,
  type ActuarialPricing, type AssumptionUnit, type PricingResult, type PricingStepId,
} from '../../../../domain/actuarialPricing'

const { Text } = Typography

export interface PricingStepProps {
  c: Case
  pricing: ActuarialPricing
  result: PricingResult
  readOnly: boolean
  /** Patch the pricing record without a history event (field edits). */
  setPricing: (recipe: (p: ActuarialPricing) => ActuarialPricing) => void
  goStep: (s: PricingStepId) => void
}

// --- Formatting -------------------------------------------------------------
export const peso = (n: number) => `₱${Math.round(n || 0).toLocaleString()}`
export const peso2 = (n: number) =>
  `₱${(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const pct = (frac: number) => `${((frac || 0) * 100).toFixed(1)}%`

/** Display an assumption's working value for its unit. */
export function formatAssumption(value: number, unit: AssumptionUnit): string {
  switch (unit) {
    case 'percent': return `${(value * 100).toFixed(2).replace(/\.00$/, '')}%`
    case 'currency': return peso(value)
    case 'factor': return value.toFixed(3).replace(/\.?0+$/, '')
    case 'count':
    case 'int': return String(Math.round(value))
  }
}

/** The raw, editable text for an assumption value (no currency symbol). */
export function editableAssumption(value: number, unit: AssumptionUnit): string {
  switch (unit) {
    case 'percent': return String(+(value * 100).toFixed(4))
    case 'currency':
    case 'count':
    case 'int': return String(Math.round(value))
    case 'factor': return String(value)
  }
}

/** Parse edited text back to the stored numeric value for its unit. */
export function parseAssumption(text: string, unit: AssumptionUnit): number | null {
  const n = Number(text.replace(/[₱,\s%]/g, ''))
  if (!Number.isFinite(n)) return null
  switch (unit) {
    case 'percent': return n / 100
    case 'count':
    case 'int': return Math.round(n)
    default: return n
  }
}

// --- Sub-stepper ------------------------------------------------------------
export function PricingSubStepper({
  current, furthest, onSelect,
}: {
  current: PricingStepId
  furthest: PricingStepId
  onSelect: (s: PricingStepId) => void
}) {
  const curIdx = PRICING_STEPS.findIndex((s) => s.id === current)
  const reachIdx = Math.max(curIdx, PRICING_STEPS.findIndex((s) => s.id === furthest))
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
      {PRICING_STEPS.map((s, i) => {
        const active = s.id === current
        const reached = i <= reachIdx
        const done = i < curIdx
        return (
          <button
            key={s.id}
            type="button"
            disabled={!reached}
            onClick={() => reached && onSelect(s.id)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 8,
              padding: '6px 14px', borderRadius: 999,
              border: active ? '1px solid #2b6cb0' : '1px solid #e2e2e2',
              background: active ? '#eef4fc' : '#fff',
              color: reached ? (active ? '#1a4e8a' : '#1f1f1f') : '#bbb',
              fontWeight: active ? 600 : 500, fontSize: 13,
              cursor: reached ? 'pointer' : 'default', whiteSpace: 'nowrap',
            }}
          >
            <span
              style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 20, height: 20, borderRadius: '50%', fontSize: 12,
                background: active ? '#2b6cb0' : done ? '#52a955' : '#efefef',
                color: active || done ? '#fff' : '#888',
              }}
            >
              {done ? '✓' : i + 1}
            </span>
            {s.label}
          </button>
        )
      })}
    </div>
  )
}

// --- Key terms --------------------------------------------------------------
export function KeyTerms({ terms }: { terms: string[] }) {
  return (
    <Collapse
      ghost
      size="small"
      style={{ marginTop: 12 }}
      items={[{
        key: 'kt',
        label: <Text type="secondary" style={{ fontSize: 13 }}>Key terms</Text>,
        children: (
          <dl style={{ margin: 0 }}>
            {terms.map((t) => (
              <div key={t} style={{ marginBottom: 8 }}>
                <dt><Text strong style={{ fontSize: 13 }}>{t}</Text></dt>
                <dd style={{ margin: '2px 0 0', fontSize: 13, color: '#595959' }}>{PRICING_TERMS[t]}</dd>
              </div>
            ))}
          </dl>
        ),
      }]}
    />
  )
}

// --- Illustrative-figures footer note --------------------------------------
export function IllustrativeNote() {
  return (
    <Tag color="default" style={{ fontSize: 11 }}>
      Illustrative synthetic figures — not approved production actuarial policy.
    </Tag>
  )
}
