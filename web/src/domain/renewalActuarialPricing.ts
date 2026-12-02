// ===========================================================================
// Actuarial — Corporate RENEWAL Pricing & Rate Sheet calculation model.
//
// Mirrors the New Business guided-pricing pattern (actuarialPricing.ts) but is
// EXPERIENCE-based: a renewal starts from the account's own prior-year net
// claims, CCD availments, APE utilization and validated premium, rather than a
// manual book rate. The pipeline is deterministic (no formula engine) and
// recalculates live as the analyst edits assumptions:
//
//   current premium (normalized for mode)                        [stage 1-2]
//   net claims → project remaining → blend historical            [stage 3-4]
//   + IBNR → + medical inflation                                 [stage 5,7]
//   + APE (separate) + direct costs                              [stage 6,8]
//   ÷ (1 − commission − margin − risk)  = required premium       [stage 9]
//   required ÷ current = overall uplift → per member-type rates  [stage 10]
//
// Credibility between the account's own experience and the actuarial reference
// (the current premium × a reference loss-ratio) is applied EXACTLY ONCE.
// APE is kept separately identifiable and is never folded into net claims.
// ===========================================================================
import type { RenewalCase } from './renewal'

// --- Guided steps -----------------------------------------------------------
export type RenPricingStepId = 'experience' | 'assumptions' | 'calculate' | 'options' | 'draft'

export const REN_PRICING_STEPS: { id: RenPricingStepId; label: string; primary: string }[] = [
  { id: 'experience', label: 'Member data & experience', primary: 'Continue to assumptions' },
  { id: 'assumptions', label: 'Working assumptions', primary: 'Continue to benefit costing' },
  { id: 'calculate', label: 'Benefit costing & calculation', primary: 'Review renewal options' },
  { id: 'options', label: 'Renewal options & proposed rates', primary: 'Create draft rate sheet' },
  { id: 'draft', label: 'Create draft rate sheet', primary: 'Save draft' },
]

// --- Assumptions ------------------------------------------------------------
export type RenAssumptionUnit = 'percent' | 'currency' | 'factor'

export interface RenAssumption {
  key: string
  name: string
  category: string
  value: number // working value (percentages stored as fractions, e.g. 0.05)
  original: number
  unit: RenAssumptionUnit
  appliesTo: string
  basis: string
  editable: boolean
}

/** The renewal assumption set — account-specific defaults, not NB book rates. */
export function defaultRenAssumptions(): RenAssumption[] {
  const A = (
    key: string, name: string, category: string, value: number, unit: RenAssumptionUnit,
    appliesTo: string, basis: string, editable = true,
  ): RenAssumption => ({ key, name, category, value, original: value, unit, appliesTo, basis, editable })
  return [
    A('ibnr', 'IBNR rate', 'Reserving', 0.06, 'percent', 'Group', 'Account-specific — assessed from the claims-vs-CCD lag'),
    A('inflation', 'Medical inflation', 'Trend', 0.10, 'percent', 'Group', 'Prevailing medical trend for the renewal term'),
    A('commission', 'Commission', 'Distribution', 0.075, 'percent', 'Intermediary', 'Current commission arrangement (0 when Direct)'),
    A('margin', 'Margin', 'Pricing', 0.08, 'percent', 'Group', 'Target pricing margin'),
    A('risk', 'Risk / adjustment factor', 'Pricing', 0.00, 'percent', 'Group', 'Account-specific risk loading or concession'),
    A('clientWeight', 'Credibility weight — account experience', 'Blending', 0.70, 'percent', 'Group', 'Weight on the account’s own experience (0–100%)'),
    A('refWeight', 'Credibility weight — reference', 'Blending', 0.30, 'percent', 'Group', 'Auto = 100% − account weight', false),
    A('historicalWeight', 'Historical weight — prior year', 'Blending', 0.30, 'percent', 'Group', 'Weight on the prior policy year when historical averaging is on'),
    A('apePerMember', 'APE — per-member cost', 'Benefit', 350, 'currency', 'All members', 'Annual physical exam — costed and kept separate from net claims'),
    A('directCosts', 'Direct costs (retainer / physician / nurse)', 'Benefit', 0, 'currency', 'Group', 'On-site or retainer costs, where applicable'),
    A('enhancementLoad', 'Benefit enhancement load', 'Pricing', 0.04, 'percent', 'Enhancement option', 'Incremental cost of the requested enhancement'),
    A('vat', 'VAT rate', 'Statutory', 0.12, 'percent', 'Output', 'Applied separately at output'),
    A('payAnnual', 'Payment factor — annual', 'Billing', 1.00, 'factor', 'Billing', 'One payment'),
    A('paySemi', 'Payment factor — semi-annual', 'Billing', 0.515, 'factor', 'Billing', 'Explicit mode factor (not ÷2)'),
    A('payQuarter', 'Payment factor — quarterly', 'Billing', 0.262, 'factor', 'Billing', 'Explicit mode factor (not ÷4)'),
  ]
}

// --- Experience basis + working state ---------------------------------------
export interface RenExperience {
  /** Validated current-year group premium (before VAT). */
  premium: number
  /** Current-year net (billed) claims. */
  netClaims: number
  /** CCD availments (estimate) — shown for reconciliation, NOT added to claims. */
  ccd: number
  /** CCD unbilled portion, within `ccd`. */
  ccdUnbilled: number
  /** Observation window + remaining days in the current policy year. */
  observedDays: number
  remainingDays: number
  /** Loss ratios by member type (claims ÷ premium). */
  principalUtil: number
  dependentUtil: number
  /** Historical averaging across prior years. */
  useHistorical: boolean
  priorYearLossRatio: number
  /** Claims basis the analyst selected. */
  claimsBasis: 'net' | 'incurred'
}

export interface RenActuarialPricing {
  step: RenPricingStepId
  assumptions: RenAssumption[]
  experience: RenExperience
  /** Which option is carried to the draft rate sheet. */
  selectedOptionId: RenOptionId
  draft?: RenDraftRateSheet | null
  versions?: RenRateSheetVersion[]
}

export type RenOptionId = 'status-quo' | 'enhancement'

export interface RenRateSheetVersion {
  rsId: string
  revision: number
  event: 'created' | 'revised'
  at: string
  preparedBy: string
  optionId: RenOptionId
  headcount: number
  total: number
  overallPct: number
}

/** Seed the experience block from the renewal case, scaled to THIS account.
 *
 * The Sales renewal `reports` carry fixed illustrative aggregates that don't
 * scale to a given account's size, so Actuarial derives a self-consistent
 * experience set from the account's own current group premium: a partial-year
 * (observed) billed-claims figure at the account's loss ratio, plus a CCD
 * estimate. Annualizing the observed claims returns the account's loss ratio,
 * keeping the required-premium chain and the uplift realistic.
 */
export function seedRenExperience(rn: RenewalCase): RenExperience {
  const rep = rn.reports
  const premium = groupCurrentPremium(rn)
  // Days elapsed in the current contract year to the cut-off.
  const start = new Date(rn.currentContract.from + 'T00:00:00').getTime()
  const end = new Date(rn.currentContract.to + 'T00:00:00').getTime()
  const now = Date.now()
  const totalDays = Math.max(1, Math.round((end - start) / 86_400_000))
  const observedDays = Math.min(totalDays, Math.max(30, Math.round((now - start) / 86_400_000)))
  const obsFrac = observedDays / totalDays
  const principalUtil = rep.principalUtil ?? 0.82
  const dependentUtil = rep.dependentUtil ?? 0.63
  const total = rn.members.principal + rn.members.dependent
  // Blended loss ratio from the per-member-type utilization.
  const lossRatio = total
    ? (principalUtil * rn.members.principal + dependentUtil * rn.members.dependent) / total
    : 0.78
  // Observed (partial-year) billed claims at that loss ratio, and a CCD estimate.
  const netClaims = Math.round(premium * lossRatio * obsFrac)
  const ccd = Math.round(netClaims * 0.13)
  return {
    premium,
    netClaims,
    ccd,
    ccdUnbilled: Math.round(ccd * 0.35),
    observedDays,
    remainingDays: Math.max(0, totalDays - observedDays),
    principalUtil,
    dependentUtil,
    useHistorical: false,
    priorYearLossRatio: 0.74,
    claimsBasis: 'net',
  }
}

/** Current-year group premium from the carried-forward per-member premiums. */
export function groupCurrentPremium(rn: RenewalCase): number {
  return rn.members.principal * rn.currentPremium.principal + rn.members.dependent * rn.currentPremium.dependent
}

export function defaultRenPricing(rn: RenewalCase): RenActuarialPricing {
  return {
    step: 'experience',
    assumptions: defaultRenAssumptions().map((a) =>
      // Default commission to 0 for Direct accounts (no intermediary).
      a.key === 'commission' && rn.channel === 'Direct' ? { ...a, value: 0, original: 0 } : a,
    ),
    experience: seedRenExperience(rn),
    selectedOptionId: 'status-quo',
    draft: null,
    versions: [],
  }
}

/** Apply an edit to one assumption, keeping the derived reference weight in sync. */
export function applyRenAssumptionEdit(p: RenActuarialPricing, key: string, value: number): RenActuarialPricing {
  const assumptions = p.assumptions.map((x) => (x.key === key ? { ...x, value } : x))
  if (key === 'clientWeight') {
    return { ...p, assumptions: assumptions.map((x) => (x.key === 'refWeight' ? { ...x, value: 1 - value } : x)) }
  }
  return { ...p, assumptions }
}

export function ensureRenPricing(rn: RenewalCase): RenActuarialPricing {
  const p = rn.actuarial?.pricing
  if (!p) return defaultRenPricing(rn)
  // Backfill any assumptions added since the record was saved.
  const defaults = defaultRenAssumptions()
  const byKey = new Map(p.assumptions.map((a) => [a.key, a]))
  const assumptions = defaults.map((d) => byKey.get(d.key) ?? d)
  return { ...p, assumptions, experience: { ...seedRenExperience(rn), ...p.experience } }
}

// --- The calculation --------------------------------------------------------
export interface RenOptionRate {
  memberType: 'Principal' | 'Dependent'
  headcount: number
  currentRate: number
  proposedRate: number
  changeAmt: number
  changePct: number
  proposedValue: number
}

export interface RenPricingOption {
  id: RenOptionId
  name: string
  benefitNote: string
  rates: RenOptionRate[]
  currentValue: number
  proposedValue: number
  overallPct: number
}

export interface RenPricingResult {
  // Experience chain (group, before VAT).
  annualizedClaims: number
  blendedClaims: number
  claimsInclIBNR: number
  inflationAmount: number
  projectedClaims: number
  apeTotal: number
  directCosts: number
  commissionEff: number
  requiredPremium: number
  currentPremium: number
  requiredUplift: number
  // Credibility.
  actuarialReference: number
  accountRequired: number
  wClient: number
  wRef: number
  blendedRequired: number
  // Reconciliation.
  claimsTotal: number
  ccdTotal: number
  reconDiff: number
  lossRatio: number
  // Options.
  options: RenPricingOption[]
  selected: RenPricingOption
  // Payment modes (selected option, group, before VAT).
  payAnnual: number
  paySemiAnnual: number
  payQuarterly: number
  // Validation.
  errors: number
}

const round = (n: number) => Math.round(n)

export function computeRenPricing(rn: RenewalCase): RenPricingResult {
  const p = ensureRenPricing(rn)
  const e = p.experience
  const A = (key: string) => p.assumptions.find((a) => a.key === key)?.value ?? 0

  const ibnr = A('ibnr')
  const inflation = A('inflation')
  const margin = A('margin')
  const risk = A('risk')
  const commissionEff = rn.channel === 'Direct' ? 0 : A('commission')
  const clientWeight = Math.min(1, Math.max(0, A('clientWeight')))
  const refWeight = 1 - clientWeight
  const apePerMember = A('apePerMember')
  const directCosts = A('directCosts')
  const enhancementLoad = A('enhancementLoad')

  const totalMembers = rn.members.principal + rn.members.dependent
  const currentPremium = groupCurrentPremium(rn)

  // Stage 3-4 — project the current year's net claims to a full-year figure,
  // then optionally blend with the prior policy year (historical averaging).
  const annualizedClaims = e.observedDays
    ? e.netClaims * ((e.observedDays + e.remainingDays) / e.observedDays)
    : e.netClaims
  const priorYearClaims = e.priorYearLossRatio * currentPremium
  const hw = e.useHistorical ? A('historicalWeight') : 0
  const blendedClaims = annualizedClaims * (1 - hw) + priorYearClaims * hw

  // Credibility — blend the account's own projected claims with the actuarial
  // reference (current premium at a reference loss ratio). Applied ONCE.
  const actuarialReference = currentPremium * 0.80
  const accountRequired = blendedClaims
  const blendedRequired = accountRequired * clientWeight + actuarialReference * refWeight

  // Stage 5,7 — IBNR then medical inflation on the blended claims.
  const claimsInclIBNR = blendedRequired * (1 + ibnr)
  const inflationAmount = claimsInclIBNR * inflation
  const projectedClaims = claimsInclIBNR + inflationAmount

  // Stage 6,8 — APE (separate) + direct costs.
  const apeTotal = apePerMember * totalMembers

  // Stage 9 — gross up for commission, margin and risk → required premium.
  const grossUp = Math.max(0.01, 1 - commissionEff - margin - risk)
  const requiredPremium = (projectedClaims + apeTotal + directCosts) / grossUp
  const requiredUplift = currentPremium ? requiredPremium / currentPremium - 1 : 0

  // Reconciliation — claims vs CCD (never summed as independent expenses).
  const claimsTotal = annualizedClaims
  const ccdTotal = e.ccd
  const reconDiff = claimsTotal - ccdTotal
  const lossRatio = e.premium ? annualizedClaims / e.premium : 0

  // Build the renewal options. Each applies the computed uplift; the enhancement
  // option adds the incremental enhancement load on top. Allowing a different
  // treatment by population: principals carry the base uplift, dependents carry
  // the base uplift plus a small extra (dependent experience runs richer).
  const buildOption = (id: RenOptionId): RenPricingOption => {
    const extra = id === 'enhancement' ? enhancementLoad : 0
    const prinUplift = requiredUplift + extra
    const depUplift = requiredUplift + extra + 0.01
    const prinCurrent = rn.currentPremium.principal
    const depCurrent = rn.currentPremium.dependent
    const prinProposed = round(prinCurrent * (1 + prinUplift))
    const depProposed = round(depCurrent * (1 + depUplift))
    const rates: RenOptionRate[] = [
      {
        memberType: 'Principal', headcount: rn.members.principal,
        currentRate: prinCurrent, proposedRate: prinProposed,
        changeAmt: prinProposed - prinCurrent,
        changePct: prinCurrent ? (prinProposed / prinCurrent - 1) : 0,
        proposedValue: prinProposed * rn.members.principal,
      },
      {
        memberType: 'Dependent', headcount: rn.members.dependent,
        currentRate: depCurrent, proposedRate: depProposed,
        changeAmt: depProposed - depCurrent,
        changePct: depCurrent ? (depProposed / depCurrent - 1) : 0,
        proposedValue: depProposed * rn.members.dependent,
      },
    ]
    const currentValue = prinCurrent * rn.members.principal + depCurrent * rn.members.dependent
    const proposedValue = rates.reduce((s, r) => s + r.proposedValue, 0)
    return {
      id,
      name: id === 'status-quo' ? 'Status quo' : 'Requested enhancement',
      benefitNote: id === 'status-quo'
        ? 'Benefit package unchanged — renewal rates may still change.'
        : 'Requested benefit enhancement — incremental cost loaded on top of the status-quo renewal rate.',
      rates,
      currentValue,
      proposedValue,
      overallPct: currentValue ? proposedValue / currentValue - 1 : 0,
    }
  }

  const options = [buildOption('status-quo'), buildOption('enhancement')]
  const selected = options.find((o) => o.id === p.selectedOptionId) ?? options[0]

  const errors = currentPremium > 0 ? 0 : 1

  return {
    annualizedClaims, blendedClaims, claimsInclIBNR, inflationAmount, projectedClaims,
    apeTotal, directCosts, commissionEff, requiredPremium, currentPremium, requiredUplift,
    actuarialReference, accountRequired, wClient: clientWeight, wRef: refWeight, blendedRequired,
    claimsTotal, ccdTotal, reconDiff, lossRatio,
    options, selected,
    payAnnual: selected.proposedValue * A('payAnnual'),
    paySemiAnnual: selected.proposedValue * A('paySemi'),
    payQuarterly: selected.proposedValue * A('payQuarter'),
    errors,
  }
}

// --- Draft rate sheet -------------------------------------------------------
export interface RenDraftPlanRow {
  code: string
  member: 'Principal' | 'Dependent'
  room: string
  mbl: number
  currentRate: number
  proposedRate: number
  changePct: number
}

export interface RenDraftRateSheet {
  rsId: string
  revision: number
  createdAt: string
  updatedAt: string
  signature: string
  optionId: RenOptionId
  optionName: string
  total: number
  headcount: number
  overallPct: number
  preparedBy: string
  renewalPeriod: { from: string; to: string }
  principalCurrent: number
  principalProposed: number
  dependentCurrent: number
  dependentProposed: number
  paymentModes: { annual: number; semiAnnual: number; quarterly: number }
  wording: { coverage: string; validity: string; conditions: string; remarks: string }
  /** Per-plan lines carried forward from the current plan codes. */
  rows: RenDraftPlanRow[]
  /** The marked renewal SOB lines (current vs proposed change marks). */
  sob: RenSobLine[]
}

export interface RenSobLine {
  benefit: string
  current: string
  renewal: string
  change: 'Unchanged' | 'Enhanced' | 'Reduced' | 'Added' | 'Removed'
}

/** A stable signature of the current pricing — group total + headcount + option. */
export function renPricingSignature(r: RenPricingResult, optionId: RenOptionId): string {
  return [optionId, round(r.selected.proposedValue) || 'x', r.selected.rates.map((x) => x.proposedRate).join('-')].join('|')
}

export function renRateSheetIdFor(rn: RenewalCase): string {
  return `RS-RN-${rn.code.replace(/^MA-/, '')}`
}

export function markedRenewalSob(rn: RenewalCase, optionId: RenOptionId): RenSobLine[] {
  const base: RenSobLine[] = [
    { benefit: 'Room & board', current: rn.planCodes[0]?.room ?? 'Per plan', renewal: rn.planCodes[0]?.room ?? 'Per plan', change: 'Unchanged' },
    { benefit: 'Maximum Benefit Limit (MBL)', current: `₱${rn.mbl.toLocaleString()}`, renewal: `₱${rn.mbl.toLocaleString()}`, change: 'Unchanged' },
    { benefit: 'Outpatient consultations', current: 'Covered', renewal: 'Covered', change: 'Unchanged' },
    { benefit: 'Annual physical exam (APE)', current: 'Covered', renewal: 'Covered', change: 'Unchanged' },
    { benefit: 'Emergency care', current: 'Up to MBL', renewal: 'Up to MBL', change: 'Unchanged' },
  ]
  if (optionId === 'enhancement') {
    base.push({ benefit: 'Dental (requested enhancement)', current: 'Not covered', renewal: '₱12,000 benefit', change: 'Added' })
    base.push({ benefit: 'Maternity (requested enhancement)', current: 'Not covered', renewal: '₱60,000 benefit', change: 'Added' })
  }
  return base
}

export function defaultRenWording(rn: RenewalCase): RenDraftRateSheet['wording'] {
  return {
    coverage: `Renewal coverage for the period ${rn.renewal.from} to ${rn.renewal.to} (illustrative sample).`,
    validity: 'This renewal quotation is valid for 30 days from the preparation date (illustrative sample).',
    conditions: 'Renewal of the existing Corporate account. Benefits per the linked marked Schedule of Benefits. Carried-forward terms apply unless amended above.',
    remarks: '',
  }
}

export function buildRenDraft(
  rn: RenewalCase, r: RenPricingResult, preparedBy: string, prev?: RenDraftRateSheet | null,
): RenDraftRateSheet {
  const now = new Date().toISOString()
  const opt = r.selected
  const prin = opt.rates.find((x) => x.memberType === 'Principal')!
  const dep = opt.rates.find((x) => x.memberType === 'Dependent')!
  const upliftByType = (member: 'Principal' | 'Dependent') =>
    member === 'Principal' ? prin.changePct : dep.changePct
  const rows: RenDraftPlanRow[] = rn.planCodes.map((pc) => {
    const proposed = round(pc.premium * (1 + upliftByType(pc.member)))
    return {
      code: pc.code, member: pc.member, room: pc.room, mbl: pc.mbl,
      currentRate: pc.premium, proposedRate: proposed,
      changePct: pc.premium ? proposed / pc.premium - 1 : 0,
    }
  })
  return {
    rsId: prev?.rsId ?? renRateSheetIdFor(rn),
    revision: (prev?.revision ?? 0) + 1,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
    signature: renPricingSignature(r, opt.id),
    optionId: opt.id,
    optionName: opt.name,
    total: opt.proposedValue,
    headcount: rn.members.principal + rn.members.dependent,
    overallPct: opt.overallPct,
    preparedBy,
    renewalPeriod: { from: rn.renewal.from, to: rn.renewal.to },
    principalCurrent: prin.currentRate,
    principalProposed: prin.proposedRate,
    dependentCurrent: dep.currentRate,
    dependentProposed: dep.proposedRate,
    paymentModes: { annual: r.payAnnual, semiAnnual: r.paySemiAnnual, quarterly: r.payQuarterly },
    wording: prev?.wording ?? defaultRenWording(rn),
    rows,
    sob: markedRenewalSob(rn, opt.id),
  }
}

export function appendRenVersion(
  versions: RenRateSheetVersion[] | undefined, draft: RenDraftRateSheet,
): RenRateSheetVersion[] {
  const entry: RenRateSheetVersion = {
    rsId: draft.rsId,
    revision: draft.revision,
    event: draft.revision <= 1 ? 'created' : 'revised',
    at: draft.updatedAt,
    preparedBy: draft.preparedBy,
    optionId: draft.optionId,
    headcount: draft.headcount,
    total: draft.total,
    overallPct: draft.overallPct,
  }
  return [...(versions ?? []), entry]
}

// --- Key terms --------------------------------------------------------------
export const REN_PRICING_TERMS: Record<string, string> = {
  IBNR: 'Incurred But Not Reported — an allowance for claims that have happened but have not yet been filed. The CCD-versus-net-claims gap is supporting information for assessing it, not the reserve itself.',
  Credibility: "How much weight the account's own experience is given versus the actuarial reference. Applied once, at the group required-premium stage.",
  APE: 'Annual Physical Exam — a known scheduled cost, costed per member and kept separate from net claims so it is never double-counted.',
  'Net claims': 'Settled / billed claims for the current policy year. CCD availments are an estimate shown for reconciliation and are not added to net claims.',
  'Required premium': 'The renewal premium implied by the projected experience after IBNR, inflation, APE and loadings (before VAT). The overall uplift is required ÷ current premium − 1.',
}
