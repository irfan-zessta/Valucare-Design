// ===========================================================================
// Actuarial — Pricing & Rate Sheet calculation model.
//
// Ported from the legacy Wireframes "guided 5-step pricing workspace" (the Excel
// workbook flow in app/js/views/actdesk-*.js). The spreadsheet + formula engine
// is reproduced here as a deterministic TypeScript calc model: the sample inputs
// are fixed, so every figure is precomputed in JS and recalculates live as the
// analyst edits the assumptions.
//
// The pipeline (credibility applied EXACTLY ONCE, at the group contract-value
// stage) is:
//   client experience → IBNR → inflation → required contract value
//   reference per-plan baseline → credibility blend → one effective util adj %
//   per-plan build-up: reference rate → age adj → Rider 1 → cred adj
//                      → Rider 2 → discount → round → VAT (separate)
// ===========================================================================
import type { ActuarialInputs, BenefitPlanInput, Case } from './types'
import { actuarialInputs } from './actuarial'

// --- Steps ------------------------------------------------------------------
export type PricingStepId = 'source' | 'assumptions' | 'calculate' | 'review' | 'draft'

export const PRICING_STEPS: { id: PricingStepId; label: string; primary: string }[] = [
  { id: 'source', label: 'Check source data', primary: 'Continue to assumptions' },
  { id: 'assumptions', label: 'Set assumptions', primary: 'Continue to benefit costing' },
  { id: 'calculate', label: 'Calculate benefits & rates', primary: 'Review proposed rates' },
  { id: 'review', label: 'Review proposed rates', primary: 'Create draft rate sheet' },
  { id: 'draft', label: 'Create draft rate sheet', primary: 'Save draft' },
]

// --- Assumptions ------------------------------------------------------------
export type AssumptionUnit = 'percent' | 'currency' | 'factor' | 'count' | 'int'

export interface PricingAssumption {
  key: string
  name: string
  category: string
  value: number // working value (percentages stored as fractions, e.g. 0.15)
  original: number
  unit: AssumptionUnit
  appliesTo: string
  basis: string
  editable: boolean // the reference credibility weight is derived, not editable
}

// The sample assumption set (matches ASSUM in actdesk-workbook.js).
export function defaultAssumptions(): PricingAssumption[] {
  const A = (
    key: string, name: string, category: string, value: number, unit: AssumptionUnit,
    appliesTo: string, basis: string, editable = true,
  ): PricingAssumption => ({ key, name, category, value, original: value, unit, appliesTo, basis, editable })
  return [
    A('ageAdj40', 'Age adjustment (40 and over)', 'Rating', 0.15, 'percent', 'Principals 40+', 'Illustrative age-band loading'),
    A('ibnr', 'IBNR rate', 'Reserving', 0.05, 'percent', 'Group', 'Illustrative — new business'),
    A('inflation', 'Medical inflation', 'Trend', 0.12, 'percent', 'Group', 'Illustrative trend'),
    A('commissionBase', 'Commission (base)', 'Distribution', 0.10, 'percent', 'Intermediary', 'Standard intermediary rate'),
    A('margin', 'Margin', 'Pricing', 0.08, 'percent', 'Group', 'Target pricing margin'),
    A('clientWeight', 'Credibility weight — client experience', 'Blending', 0.60, 'percent', 'Group', 'Single editable credibility weight (0–100%)'),
    A('refWeight', 'Credibility weight — reference', 'Blending', 0.40, 'percent', 'Group', 'Auto = 100% − client weight', false),
    A('participation', 'Participation / rating-headcount factor', 'Rating', 1.00, 'factor', 'Group', 'Adjusted participation (illustrative)'),
    A('rider1UnitCost', 'Rider 1 (maternity) — unit cost', 'Benefit', 2500, 'currency', 'Maternity', 'Illustrative unit cost per expected user'),
    A('rider1Eligible', 'Rider 1 (maternity) — eligible principals', 'Benefit', 8, 'count', 'Eligible principals', 'Explicitly entered synthetic eligible count'),
    A('rider1Expected', 'Rider 1 (maternity) — expected users', 'Benefit', 3, 'count', 'Eligible principals', 'Expected claimants in the year'),
    A('rider2PerMember', 'Rider 2 (dental) — per-member adjustment', 'Benefit', 150, 'currency', 'All members', 'Separately applied expense'),
    A('vat', 'VAT rate', 'Statutory', 0.12, 'percent', 'Output', 'Applied separately at output'),
    A('payAnnual', 'Payment factor — annual', 'Billing', 1.00, 'factor', 'Billing', 'One payment'),
    A('paySemi', 'Payment factor — semi-annual', 'Billing', 0.515, 'factor', 'Billing', 'Explicit mode factor (not ÷2)'),
    A('payQuarter', 'Payment factor — quarterly', 'Billing', 0.262, 'factor', 'Billing', 'Explicit mode factor (not ÷4)'),
    A('discount', 'Discount', 'Pricing', 0.00, 'percent', 'Group', 'Optional concession'),
    A('depRatio', 'Dependent rate ratio', 'Rating', 0.82, 'factor', 'Dependents', 'Member-type adjustment: dependent vs principal'),
  ]
}

// --- Experience + working state --------------------------------------------
/** A controlled manual override of a workbook cell (audit trail kept). */
export interface WorkbookOverride {
  value: string // the raw value the analyst entered
  reason: string
  user: string
  at: string // ISO timestamp
  original: string // the original formula ("=…") or cached value it replaced
  isInput?: boolean // true when it's an inline edit of an editable input cell (not a calc override)
}

/** Analyst-side state for the embedded WeSupport workbook (the source sheets
 *  themselves are never mutated; edits live here as overrides). */
export interface WesupportWorkbookState {
  version: 'initial' | 'r1'
  side: 'P' | 'D'
  overrides: Record<string, WorkbookOverride> // key "SheetName!ADDR"
  savedAt?: string
  clientAccepted?: boolean // never auto-set; an explicit action only
}

export interface ActuarialPricing {
  step: PricingStepId
  assumptions: PricingAssumption[]
  businessType: 'Direct' | 'Intermediary'
  // Client-experience inputs (step 1).
  observedUtil: number
  observedDays: number
  remainingDays: number
  // Manual override of the credibility/utilization adjustment (step 3).
  utilOverride?: number | null
  utilOverrideReason?: string
  draft?: DraftRateSheet | null
  // Embedded WeSupport workbook working state.
  workbook?: WesupportWorkbookState | null
}

export function defaultWorkbookState(): WesupportWorkbookState {
  return { version: 'r1', side: 'P', overrides: {}, clientAccepted: false }
}
export function ensureWorkbookState(p: ActuarialPricing): WesupportWorkbookState {
  return p.workbook ?? defaultWorkbookState()
}

export function defaultPricing(totalMembers = 0): ActuarialPricing {
  // Scale the sample observed utilization with group size so the client
  // experience is comparable to the reference baseline (≈ a small credibility
  // adjustment), rather than the fixed 36-member sample figure. Per-member/period
  // basis tuned so required value ≈ reference baseline for a typical plan mix.
  const observedUtil = totalMembers > 0
    ? Math.round((totalMembers * 4700) / 1000) * 1000
    : 285000
  return {
    step: 'source',
    assumptions: defaultAssumptions(),
    businessType: 'Direct',
    observedUtil,
    observedDays: 210,
    remainingDays: 155,
    utilOverride: null,
    utilOverrideReason: '',
    draft: null,
  }
}

/** Apply an edit to one assumption, keeping the derived reference weight in sync. */
export function applyAssumptionEdit(p: ActuarialPricing, key: string, value: number): ActuarialPricing {
  const assumptions = p.assumptions.map((x) => (x.key === key ? { ...x, value } : x))
  if (key === 'clientWeight') {
    return { ...p, assumptions: assumptions.map((x) => (x.key === 'refWeight' ? { ...x, value: 1 - value } : x)) }
  }
  return { ...p, assumptions }
}

export function ensurePricing(c: Case): ActuarialPricing {
  const p = c.actuarial?.pricing
  if (!p) {
    const inputs = actuarialInputs(c)
    return defaultPricing((inputs.principals || 0) + (inputs.dependents || 0))
  }
  // Backfill any assumptions added since this record was saved.
  const defaults = defaultAssumptions()
  const byKey = new Map(p.assumptions.map((a) => [a.key, a]))
  const assumptions = defaults.map((d) => byKey.get(d.key) ?? d)
  return { ...p, assumptions }
}

// --- Authoritative benefits (NB_BENEFITS equivalent) ------------------------
export interface PricingBenefit {
  id: string
  name: string
  std: string
  requested: string
  treatment: string
  changed: boolean
}

export function pricingBenefits(): PricingBenefit[] {
  return [
    { id: 'RB', name: 'Room & board', std: 'Standard ward and above', requested: 'Per plan room tier', treatment: 'In reference rate', changed: false },
    { id: 'MBL', name: 'Maximum Benefit Limit', std: '₱200,000 standard', requested: 'By plan MBL', treatment: 'In reference rate', changed: true },
    { id: 'OP', name: 'Outpatient consultations', std: 'Covered', requested: 'Covered', treatment: 'In reference rate', changed: false },
    { id: 'MAT', name: 'Maternity', std: 'Not in standard SOB', requested: '₱60,000 benefit', treatment: 'Rider 1 — benefit costing', changed: true },
    { id: 'DEN', name: 'Dental', std: 'Not in standard SOB', requested: '₱12,000 benefit', treatment: 'Rider 2 — separately applied', changed: true },
  ]
}

// --- Key terms (TERMS, verbatim from the wireframe) -------------------------
export const PRICING_TERMS: Record<string, string> = {
  IBNR: 'Incurred But Not Reported — an allowance for claims that have happened but have not yet been filed, so the price reflects the true expected cost.',
  Credibility: "How much weight the client's own experience is given versus the actuarial reference. A 60% client weight blends 60% client experience with 40% reference.",
  'Rider 1': 'Maternity — costed as a benefit (expected users × unit cost), loaded and spread over all principals. Credibility is not applied here.',
  'Rider 2': 'Dental — a flat per-member expense applied at its own stage, separately from the blended rate.',
  'Required contract value': "The group premium implied by the client's own experience (before VAT). It is the target the blended price is weighed against.",
  'Estimated contract value': 'The group premium implied by the proposed per-plan rates (before VAT). It need not match the required value exactly, because the per-plan build-up is blended with the reference at the credibility stage.',
}

// --- Member distribution ----------------------------------------------------
export type MemberType = 'Principal' | 'Dependent'

export interface MemberGroup {
  planId: string
  plan: string
  roomBoard: string
  mbl: number
  type: MemberType
  ageCat: string // 'Under 40' | '40 and over' | '—'
  count: number
}

/** Split a total into integer buckets by weight, remainder on the last. */
function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0) || 1
  const out = weights.map((w) => Math.round((total * w) / sum))
  const diff = total - out.reduce((a, b) => a + b, 0)
  if (out.length) out[out.length - 1] += diff
  return out.map((n) => Math.max(0, n))
}

/** Build a deterministic member breakdown across the priced plans + age bands. */
export function memberGroups(plans: BenefitPlanInput[], principals: number, dependents: number, averageAge: number): MemberGroup[] {
  if (!plans.length) return []
  const weights = plans.map((_, i) => plans.length - i) // more lives on the lower-tier plans
  const prinByPlan = allocate(principals, weights)
  const depByPlan = allocate(dependents, weights)
  // Fraction of principals aged 40+, derived from the confirmed average age.
  const frac40 = Math.min(0.6, Math.max(0.1, (averageAge - 25) / 40))
  const groups: MemberGroup[] = []
  plans.forEach((p, i) => {
    const [under40, over40] = allocate(prinByPlan[i], [1 - frac40, frac40])
    groups.push({ planId: p.id, plan: p.name, roomBoard: p.roomBoard, mbl: p.mbl, type: 'Principal', ageCat: 'Under 40', count: under40 })
    groups.push({ planId: p.id, plan: p.name, roomBoard: p.roomBoard, mbl: p.mbl, type: 'Principal', ageCat: '40 and over', count: over40 })
    groups.push({ planId: p.id, plan: p.name, roomBoard: p.roomBoard, mbl: p.mbl, type: 'Dependent', ageCat: '—', count: depByPlan[i] })
  })
  return groups
}

// --- Reference rate ---------------------------------------------------------
/**
 * Transparent reference annual rate from the plan's MBL + room tier. Reproduces
 * the sample lookup (Ward 150k→9,000; Semi 200k→13,500; Private 300k→18,000)
 * via a single explainable formula rather than a fixed table, so any plan the
 * analyst defines in Inputs & Benefits gets a rate. Returns 0 when no MBL — that
 * surfaces as a visible "reference rate not available", never a silent default.
 */
export function roomTierFactor(roomBoard: string): number {
  const r = roomBoard.toLowerCase()
  if (r.includes('semi')) return 1.125
  return 1.0
}

export function referenceRate(mbl: number, roomBoard: string): number {
  if (!mbl || mbl <= 0) return 0
  return Math.round(mbl * 0.06 * roomTierFactor(roomBoard))
}

// --- The full calculation ---------------------------------------------------
export interface PricedRow extends MemberGroup {
  refRate: number
  ageAdj: number
  rider1PerMember: number
  baseRider1: number // I
  afterCred: number // L
  rider2PerMember: number // M
  annualBeforeVat: number // O
  vat: number // P
  annualInclVat: number // Q
  groupValue: number // R
  rateAvailable: boolean
}

export interface PricingResult {
  // Client-experience chain.
  projectedRemaining: number
  annualized: number
  utilInclIBNR: number
  inflationAmount: number
  projectedUtil: number
  ratingHeadcount: number
  commissionEff: number
  requiredCV: number
  requiredPerMember: number
  // Benefit costing.
  rider1Gross: number
  rider1Loaded: number
  rider1PerPrincipal: number
  rider2PerMember: number
  totalPrincipals: number
  totalDependents: number
  totalMembers: number
  // Credibility block.
  actuarialBaseline: number
  clientRequired: number
  wClient: number
  wRef: number
  blended: number
  utilAdjComputed: number
  utilAdjEffective: number
  // Per-plan build-up.
  rows: PricedRow[]
  totalCV: number // estimated contract value (before VAT), = Σ O×F
  totalHeadcount: number
  // Payment modes (group, before VAT).
  payAnnual: number
  paySemiAnnual: number
  payQuarterly: number
  // Reconciliation.
  diff: number
  diffPct: number
  // Validation: plan rows priced with no reference rate available.
  errors: number
  weightsValid: boolean
}

export function computePricing(c: Case): PricingResult {
  const inputs: ActuarialInputs = actuarialInputs(c)
  const p = ensurePricing(c)
  const A = (key: string) => p.assumptions.find((a) => a.key === key)?.value ?? 0

  const ibnr = A('ibnr')
  const inflation = A('inflation')
  const margin = A('margin')
  const commissionBase = A('commissionBase')
  const commissionEff = p.businessType === 'Intermediary' ? commissionBase : 0
  const participation = A('participation')
  const clientWeight = A('clientWeight')
  const refWeight = 1 - clientWeight
  const ageAdj40 = A('ageAdj40')
  const depRatio = A('depRatio')
  const vatRate = A('vat')
  const discount = A('discount')
  const rider2PerMember = A('rider2PerMember')

  const totalPrincipals = inputs.principals || 0
  const totalDependents = inputs.dependents || 0
  const totalMembers = totalPrincipals + totalDependents
  const grossUp = Math.max(0.01, 1 - commissionEff - margin)

  // Client-experience chain.
  const projectedRemaining = p.observedDays ? (p.observedUtil / p.observedDays) * p.remainingDays : 0
  const annualized = p.observedUtil + projectedRemaining
  const utilInclIBNR = annualized * (1 + ibnr)
  const inflationAmount = utilInclIBNR * inflation
  const projectedUtil = utilInclIBNR + inflationAmount
  const ratingHeadcount = Math.round(totalMembers * participation)
  const requiredCV = projectedUtil / grossUp
  const requiredPerMember = ratingHeadcount ? requiredCV / ratingHeadcount : 0

  // Benefit costing — Rider 1 maternity (single figure, not blended).
  const expectedUsers = A('rider1Expected')
  const unitCost = A('rider1UnitCost')
  const rider1Gross = expectedUsers * unitCost
  const rider1Loaded = rider1Gross / grossUp
  const rider1PerPrincipal = totalPrincipals ? rider1Loaded / totalPrincipals : 0

  const groups = memberGroups(inputs.plans, totalPrincipals, totalDependents, inputs.averageAge ?? 34)

  // Reference per-plan baseline (base × age adj + Rider 1), used for the
  // credibility blend. Reads only pre-credibility columns, so there is no cycle
  // with the final rate. Matches the "Base+R1 (I)" column in the workbook.
  let actuarialBaseline = 0
  for (const g of groups) {
    const ref = referenceRate(g.mbl, g.roomBoard)
    const base = g.type === 'Dependent' ? ref * depRatio : ref
    const ageAdj = g.type === 'Principal' && g.ageCat === '40 and over' ? ageAdj40 : 0
    const rider1 = g.type === 'Principal' ? rider1PerPrincipal : 0
    actuarialBaseline += g.count * (base * (1 + ageAdj) + rider1)
  }

  // Credibility applied ONCE — one effective utilization/credibility adjustment.
  const clientRequired = requiredCV
  const blended = clientRequired * clientWeight + actuarialBaseline * refWeight
  const utilAdjComputed = actuarialBaseline ? blended / actuarialBaseline - 1 : 0
  const utilAdjEffective = p.utilOverride != null ? p.utilOverride : utilAdjComputed

  // Per-plan build-up.
  let totalCV = 0
  let totalHeadcount = 0
  let errors = 0
  const rows: PricedRow[] = groups.map((g) => {
    const refRate = referenceRate(g.mbl, g.roomBoard)
    const rateAvailable = refRate > 0
    if (!rateAvailable) errors += 1
    const baseRate = g.type === 'Dependent' ? refRate * depRatio : refRate
    const ageAdj = g.type === 'Principal' && g.ageCat === '40 and over' ? ageAdj40 : 0
    const rider1PerMember = g.type === 'Principal' ? rider1PerPrincipal : 0
    const baseRider1 = baseRate * (1 + ageAdj) + rider1PerMember // I
    const afterCred = baseRider1 * (1 + utilAdjEffective) // L
    const annualBeforeVat = Math.round((afterCred + rider2PerMember) * (1 - discount) * 100) / 100 // O
    const vat = Math.round(annualBeforeVat * vatRate * 100) / 100 // P
    const annualInclVat = annualBeforeVat + vat // Q
    const groupValue = annualBeforeVat * g.count // R
    totalCV += groupValue
    totalHeadcount += g.count
    return {
      ...g, refRate, ageAdj, rider1PerMember, baseRider1, afterCred,
      rider2PerMember, annualBeforeVat, vat, annualInclVat, groupValue, rateAvailable,
    }
  })

  const diff = totalCV - requiredCV
  const diffPct = requiredCV ? Math.round((diff / requiredCV) * 1000) / 10 : 0
  const weightsValid = clientWeight >= 0 && clientWeight <= 1

  return {
    projectedRemaining, annualized, utilInclIBNR, inflationAmount, projectedUtil,
    ratingHeadcount, commissionEff, requiredCV, requiredPerMember,
    rider1Gross, rider1Loaded, rider1PerPrincipal, rider2PerMember,
    totalPrincipals, totalDependents, totalMembers,
    actuarialBaseline, clientRequired, wClient: clientWeight, wRef: refWeight,
    blended, utilAdjComputed, utilAdjEffective,
    rows, totalCV, totalHeadcount,
    payAnnual: totalCV * A('payAnnual'),
    paySemiAnnual: totalCV * A('paySemi'),
    payQuarterly: totalCV * A('payQuarter'),
    diff, diffPct, errors, weightsValid,
  }
}

// --- Draft rate sheet -------------------------------------------------------
export interface DraftRateSheetRow {
  plan: string
  type: MemberType
  ageCat: string
  count: number
  annualBeforeVat: number
  vat: number
  annualInclVat: number
}

export interface DraftRateSheet {
  rsId: string
  revision: number
  createdAt: string
  updatedAt: string
  signature: string
  total: number
  headcount: number
  preparedBy: string
  wording: { coverage: string; validity: string; conditions: string; remarks: string }
  rows: DraftRateSheetRow[]
  paymentModes: { annual: number; semiAnnual: number; quarterly: number }
  sob: PricingBenefit[]
}

/** A stable signature of the current pricing — group total + headcount + rows. */
export function pricingSignature(r: PricingResult): string {
  const head = [Math.round(r.totalCV) || 'x', r.totalHeadcount || 'x']
  const rows = r.rows.map((row) => `${row.plan}|${row.type}|${row.ageCat}:${row.annualBeforeVat}`)
  return [...head, ...rows].join('|')
}

export function rateSheetIdFor(c: Case): string {
  const num = c.id.replace(/\D/g, '').slice(-4) || '0000'
  return `RS-NB-2026-${num}`
}

export function defaultWording(c: Case): DraftRateSheet['wording'] {
  const start = c.franchise.coverageStart ? new Date(c.franchise.coverageStart).toLocaleDateString() : 'the effective date'
  return {
    coverage: `Coverage effective from ${start} for a 12-month contract period (illustrative sample).`,
    validity: 'This quotation is valid for 30 days from the preparation date (illustrative sample).',
    conditions: 'Standard Corporate New Business terms apply. Pre-existing conditions are subject to the standard waiting period. Benefits per the linked Schedule of Benefits.',
    remarks: '',
  }
}

/** Build a draft rate sheet snapshot from the current pricing. */
export function buildDraft(c: Case, r: PricingResult, preparedBy: string, prev?: DraftRateSheet | null): DraftRateSheet {
  const now = new Date().toISOString()
  return {
    rsId: prev?.rsId ?? rateSheetIdFor(c),
    revision: (prev?.revision ?? 0) + 1,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
    signature: pricingSignature(r),
    total: r.totalCV,
    headcount: r.totalHeadcount,
    preparedBy,
    wording: prev?.wording ?? defaultWording(c),
    rows: r.rows.filter((row) => row.count > 0).map((row) => ({
      plan: row.plan, type: row.type, ageCat: row.ageCat, count: row.count,
      annualBeforeVat: row.annualBeforeVat, vat: row.vat, annualInclVat: row.annualInclVat,
    })),
    paymentModes: { annual: r.payAnnual, semiAnnual: r.paySemiAnnual, quarterly: r.payQuarterly },
    sob: pricingBenefits(),
  }
}
