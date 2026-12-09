// ===========================================================================
// Actuarial — Corporate RENEWAL Business helpers.
//
// A renewal quotation belongs to an EXISTING account and its Sales renewal
// record (domain/renewal.ts). The Actuarial-facing working state hangs off the
// SAME shared `RenewalCase` as `rn.actuarial` — Actuarial never creates a new
// franchise, account or franchise-approval process. The request is created from
// the Sales renewal when it reaches the quotation-request activity
// (`rn.rates.requested`), so there is never a separate disconnected ticket, and
// one record per renewal case prevents duplicates.
//
// Releasing a rate sheet writes a `RateResponse` back onto `rn.rates` — exactly
// what the Sales renewal proposal screen already reads — so Sales can prepare
// the proposal from the release. It does NOT activate the next policy period.
//
// The five work areas mirror New Business (review / inputs / pricing / approval
// / release). Personas are reused (Analyst / Supervisor / FA) — no new roles.
// ===========================================================================
import {
  ACTUARIAL_AREA_ORDER, type ActuarialAreaId,
} from './types'
import type { RenewalCase, RateResponse } from './renewal'
import {
  RENEWAL_ACCOUNTS, renewalIdFor, seedRenewal, doReceiveAllExtracts,
} from './renewal'
import type { RenActuarialPricing } from './renewalActuarialPricing'
import { canActuarial, type RoleKey } from './access'

// --- Status -----------------------------------------------------------------
export type RenActuarialStatus =
  | 'unassigned' // rates requested by Sales, not yet assigned to an analyst
  | 'assigned' // assigned, review not started
  | 'in-review' // analyst assessing the input pack
  | 'awaiting-sales' // a clarification is with Sales
  | 'decking' // input pack ready; awaiting Supervisor decking
  | 'pricing' // building pricing & rate sheet
  | 'for-approval' // submitted for quotation approval (first / second level)
  | 'approved' // approvals complete, not yet released
  | 'released' // rate sheet released to Sales
  | 'revision' // reworking after a Sales return / negotiation

/** A decision recorded against a renewal request (decking, approvals, release). */
export interface RenActuarialApproval {
  decision: 'decked' | 'decking-returned' | 'approved' | 'returned' | 'released'
  /** Approval level, for the two-level quotation approvals. */
  level?: 1 | 2
  by: string
  role: string
  at: string
  revision: number
  reason?: string
  rateSheetVersion?: number
}

/** A clarification round between Actuarial and Sales on the renewal request. */
export interface RenActuarialClarification {
  field: string
  question: string
  answer?: string
  askedAt: string
  answeredAt?: string
  raisedBy: 'Actuarial' | 'Sales'
}

/** Supervisor decking — a readiness review BEFORE pricing, distinct from the
    later quotation approvals. */
export interface RenDecking {
  status: 'pending' | 'cleared' | 'returned'
  by?: string
  at?: string
  comments?: string
}

/** A requested renewal benefit the analyst captures in Inputs & Benefits:
    the current coverage, what is requested at renewal, the change, and how
    Pricing should treat it. Carried forward by default; the analyst may add,
    edit or remove rows (e.g. a requested enhancement). */
export interface RenBenefitInput {
  id: string
  benefit: string
  current: string
  renewal: string
  change: 'Unchanged' | 'Enhanced' | 'Reduced' | 'Added' | 'Removed'
  treatment: string
}

/** The analyst-captured inputs for a renewal quotation: the requested benefit
    set plus basis notes. Experience figures live on `pricing.experience` (the
    same record Pricing reads) so there is one source of truth. */
export interface RenInputs {
  benefits: RenBenefitInput[]
  basisNotes?: string
  completedAt?: string
  completedBy?: string
}

/** The input-pack checklist the analyst validates in Review Request. */
export interface RenInputPackItem {
  key: string
  label: string
  source: string
  period: string
  asOf: string
  version: string
  ready: boolean
}

export interface RenActuarialWork {
  status: RenActuarialStatus
  requestRef?: string // e.g. RRN-2023-00412
  /** 0 = initial quotation; 1+ = a revision round. */
  revision: number
  assignedAnalystId?: string
  assignedAnalystName?: string
  assignedById?: string
  assignedAt?: string
  currentArea: ActuarialAreaId
  completedAreas: ActuarialAreaId[]
  receivedAt?: string
  startedReviewAt?: string
  assessment?: { decision?: 'complete' | 'needs-clarification'; notes?: string; by?: string; at?: string }
  /** Analyst-captured inputs & benefits (Work Area 2). */
  inputs?: RenInputs
  /** Supervisor decking (readiness review). */
  decking?: RenDecking
  /** Pricing & Rate Sheet working state. */
  pricing?: RenActuarialPricing
  clarifications?: RenActuarialClarification[]
  approvals?: RenActuarialApproval[]
  /** Latest rate-sheet version released to Sales. */
  releasedVersion?: number
  awaitingSalesSince?: string
}

// --- Request identity -------------------------------------------------------
/** A renewal is an Actuarial request once Sales reaches the rate-request step. */
export function isRenActuarialRequest(rn: RenewalCase): boolean {
  return !!rn.actuarial || rn.rates.requested || !!rn.rates.response
}

/**
 * Derived status — owned by the Actuarial record. A renewal is only "released"
 * once THIS desk releases it (an Actuarial record exists and says so). A Sales
 * rate response (`rn.rates.response`) is NOT an Actuarial release: seeded demo
 * renewals and "Load sample Actuarial rate sheet" both populate it without the
 * Actuarial workflow ever running, so treating it as released marked unworked
 * requests "Completed" and opened them in a contradictory Released + Unassigned
 * state. Until Actuarial picks the request up, it is simply unassigned.
 */
export function renActuarialStatus(rn: RenewalCase): RenActuarialStatus {
  if (rn.actuarial) return rn.actuarial.status
  return 'unassigned'
}

export function renActuarialRevision(rn: RenewalCase): number {
  return rn.actuarial?.revision ?? 0
}

export function renActuarialRevisionLabel(rn: RenewalCase): string {
  const r = renActuarialRevision(rn)
  return r === 0 ? 'Initial' : `Revision ${r}`
}

export function renReceivedAt(rn: RenewalCase): string | undefined {
  return rn.actuarial?.receivedAt ?? rn.rates.requestedAt ?? rn.createdAt
}

export function renCurrentArea(rn: RenewalCase): ActuarialAreaId {
  return rn.actuarial?.currentArea ?? 'review'
}

export function renFurthestArea(rn: RenewalCase): ActuarialAreaId {
  const done = rn.actuarial?.completedAreas ?? []
  const cur = renCurrentArea(rn)
  let maxIdx = ACTUARIAL_AREA_ORDER.indexOf(cur)
  for (const a of done) maxIdx = Math.max(maxIdx, ACTUARIAL_AREA_ORDER.indexOf(a))
  return ACTUARIAL_AREA_ORDER[Math.max(0, maxIdx)]
}

export function renAssignedAnalystName(rn: RenewalCase): string | undefined {
  return rn.actuarial?.assignedAnalystName
}

export function renLatestReleasedVersion(rn: RenewalCase): number | undefined {
  if (rn.actuarial?.releasedVersion != null) return rn.actuarial.releasedVersion
  return rn.rates.response?.version
}

export function isRenReleased(rn: RenewalCase): boolean {
  return renActuarialStatus(rn) === 'released'
}

// --- Status display ---------------------------------------------------------
export interface RenStatusMeta { label: string; color: string }

export function renActuarialStatusMeta(status: RenActuarialStatus): RenStatusMeta {
  switch (status) {
    case 'unassigned': return { label: 'Unassigned', color: 'default' }
    case 'assigned': return { label: 'Assigned', color: 'blue' }
    case 'in-review': return { label: 'In review', color: 'processing' }
    case 'awaiting-sales': return { label: 'Awaiting Sales', color: 'gold' }
    case 'decking': return { label: 'Supervisor decking', color: 'magenta' }
    case 'pricing': return { label: 'Pricing', color: 'geekblue' }
    case 'for-approval': return { label: 'For approval', color: 'purple' }
    case 'approved': return { label: 'Approved', color: 'cyan' }
    case 'released': return { label: 'Released', color: 'green' }
    case 'revision': return { label: 'Revision', color: 'orange' }
  }
}

// --- Next action ------------------------------------------------------------
export interface NextRenActuarialAction {
  label: string
  responsible: string
  waitingOnSales: boolean
}

export function nextRenActuarialAction(rn: RenewalCase): NextRenActuarialAction {
  const status = renActuarialStatus(rn)
  const analyst = renAssignedAnalystName(rn)
  switch (status) {
    case 'unassigned': return { label: 'Assign an analyst', responsible: 'Actuarial Supervisor', waitingOnSales: false }
    case 'assigned': return { label: 'Validate the input pack', responsible: analyst ?? 'Actuarial Analyst', waitingOnSales: false }
    case 'in-review': return { label: 'Validate the input pack', responsible: analyst ?? 'Actuarial Analyst', waitingOnSales: false }
    case 'awaiting-sales': return { label: 'Awaiting Sales response', responsible: 'Sales', waitingOnSales: true }
    case 'decking': return { label: 'Supervisor decking', responsible: 'Actuarial Supervisor', waitingOnSales: false }
    case 'pricing': return { label: 'Build pricing & rate sheet', responsible: analyst ?? 'Actuarial Analyst', waitingOnSales: false }
    case 'for-approval': return { label: 'Review & approve', responsible: 'Actuarial Supervisor', waitingOnSales: false }
    case 'approved': return { label: 'Release to Sales', responsible: 'Actuarial Supervisor', waitingOnSales: false }
    case 'released': return { label: 'Released to Sales', responsible: '—', waitingOnSales: false }
    case 'revision': return { label: 'Work the revision', responsible: analyst ?? 'Actuarial Analyst', waitingOnSales: false }
  }
}

// --- Queue + "needs my action" ----------------------------------------------
export function renActuarialQueue(role: RoleKey, userId: string, cases: RenewalCase[]): RenewalCase[] {
  const reqs = cases.filter(isRenActuarialRequest)
  if (role === 'actuarial-analyst') {
    return reqs.filter((rn) => rn.actuarial?.assignedAnalystId === userId)
  }
  return reqs
}

export function renActuarialNeedsMyAction(role: RoleKey, userId: string, rn: RenewalCase): boolean {
  const status = renActuarialStatus(rn)
  if (status === 'released' || status === 'awaiting-sales') return false
  if (canActuarial(role, 'assign') && status === 'unassigned') return true
  if (canActuarial(role, 'assign') && status === 'decking') return true // decking is the supervisor's
  // Single-level renewal approval: only the Supervisor (release-capable) signs off.
  if (canActuarial(role, 'release') && status === 'for-approval') return true
  if (canActuarial(role, 'release') && status === 'approved') return true
  if (
    canActuarial(role, 'work') &&
    rn.actuarial?.assignedAnalystId === userId &&
    (status === 'assigned' || status === 'in-review' || status === 'pricing' || status === 'revision')
  ) return true
  return false
}

export function canOpenRenActuarialRequest(role: RoleKey, userId: string, rn: RenewalCase): boolean {
  if (!canActuarial(role, 'view')) return false
  if (!isRenActuarialRequest(rn)) return false
  if (role === 'actuarial-analyst') return rn.actuarial?.assignedAnalystId === userId
  return true
}

// --- Create / ensure the working record -------------------------------------
export function renRequestRef(rn: RenewalCase): string {
  return `RRN-${rn.code.replace(/^MA-/, '')}`
}

export function blankRenActuarialWork(rn: RenewalCase): RenActuarialWork {
  return {
    status: 'unassigned',
    requestRef: renRequestRef(rn),
    revision: 0,
    currentArea: 'review',
    completedAreas: [],
    receivedAt: renReceivedAt(rn),
  }
}

export function ensureRenActuarial(rn: RenewalCase): RenActuarialWork {
  return rn.actuarial ?? blankRenActuarialWork(rn)
}

// --- Input pack checklist ---------------------------------------------------
export function renInputPack(rn: RenewalCase): RenInputPackItem[] {
  const cut = rn.reports.cutoff ?? rn.currentContract.to
  const period = `${rn.currentContract.from} – ${rn.currentContract.to}`
  const member = rn.reports.extracts.members
  const claims = rn.reports.extracts.claims
  const ccd = rn.reports.extracts.ccd
  return [
    { key: 'members', label: 'Current Member Data', source: 'MDA', period, asOf: cut, version: member.ref ?? 'v1', ready: member.status === 'received' },
    { key: 'sob', label: 'Current SOB & rates', source: 'Account (carried forward)', period, asOf: rn.currentContract.from, version: rn.currentSob, ready: true },
    { key: 'claims', label: 'Net claims utilization', source: 'Claims', period, asOf: cut, version: claims.ref ?? 'v1', ready: claims.status === 'received' },
    { key: 'ccd', label: 'CCD availments', source: 'CCD', period, asOf: cut, version: ccd.ref ?? 'v1', ready: ccd.status === 'received' },
    { key: 'ape', label: 'APE utilization & applicable rates', source: 'CCD / Account', period, asOf: cut, version: 'v1', ready: ccd.status === 'received' },
    { key: 'premium', label: 'Validated membership fees / premiums', source: 'Billing (carried forward)', period, asOf: rn.currentContract.from, version: 'v1', ready: true },
    { key: 'commission', label: 'Commission information', source: 'Account (carried forward)', period, asOf: rn.currentContract.from, version: 'v1', ready: true },
    { key: 'experience', label: 'Available prior-year experience', source: 'Actuarial archive', period: 'Prior policy year', asOf: rn.currentContract.from, version: 'v1', ready: true },
  ]
}

// --- Inputs & Benefits ------------------------------------------------------
let renBenefitSeq = 0
export function newRenBenefitId(): string {
  return `renben-${Date.now()}-${renBenefitSeq++}`
}

/** The carried-forward benefit set, seeded from the account. The analyst then
    adds the requested renewal changes (e.g. an enhancement option). */
export function defaultRenBenefits(rn: RenewalCase): RenBenefitInput[] {
  const peso = (n: number) => `₱${(n || 0).toLocaleString()}`
  const room = rn.planCodes[0]?.room ?? 'Per plan'
  return [
    { id: newRenBenefitId(), benefit: 'Room & board', current: room, renewal: room, change: 'Unchanged', treatment: 'Carried forward — in reference rate' },
    { id: newRenBenefitId(), benefit: 'Maximum Benefit Limit', current: peso(rn.mbl), renewal: peso(rn.mbl), change: 'Unchanged', treatment: 'Carried forward' },
    { id: newRenBenefitId(), benefit: 'Outpatient consultations', current: 'Covered', renewal: 'Covered', change: 'Unchanged', treatment: 'Carried forward' },
    { id: newRenBenefitId(), benefit: 'Annual physical exam (APE)', current: 'Covered', renewal: 'Covered', change: 'Unchanged', treatment: 'Costed separately (not in net claims)' },
    { id: newRenBenefitId(), benefit: 'Emergency care', current: 'Up to MBL', renewal: 'Up to MBL', change: 'Unchanged', treatment: 'Carried forward' },
  ]
}

/** The persisted inputs, or a seeded default set (never mutates the case). */
export function ensureRenInputs(rn: RenewalCase): RenInputs {
  return rn.actuarial?.inputs ?? { benefits: defaultRenBenefits(rn) }
}

// --- Release to Sales -------------------------------------------------------
/**
 * Push a rate sheet onto `rn.rates` (the shared Sales renewal record), so the
 * Sales renewal proposal screen receives it. Mutates the passed draft (the
 * provider recipe mutates a clone). Returns the new version number.
 */
export function pushReleasedRateSheet(
  rn: RenewalCase,
  sheet: { principalCurrent: number; principalRecommended: number; dependentCurrent: number; dependentRecommended: number; pct: number; note: string; requestReason?: string },
): number {
  const version = rn.rates.history.length + 1
  const response: RateResponse = {
    at: new Date().toISOString(),
    principalCurrent: sheet.principalCurrent,
    principalRecommended: sheet.principalRecommended,
    dependentCurrent: sheet.dependentCurrent,
    dependentRecommended: sheet.dependentRecommended,
    mbl: rn.mbl,
    plan: rn.currentSob,
    pct: sheet.pct,
    note: sheet.note,
    version,
    requestReason: sheet.requestReason,
  }
  rn.rates.requested = true
  rn.rates.history.push(response)
  rn.rates.response = response
  return version
}

// --- Activity log -----------------------------------------------------------
export function renLog(rn: RenewalCase, text: string) {
  rn.activity.push({ at: new Date().toISOString(), text })
}

// --- Sample data ------------------------------------------------------------
/**
 * The demo account used to seed a fresh, unassigned Actuarial renewal request:
 * an account whose renewal is otherwise unstarted (preset 'new'), so loading it
 * produces a clean request sitting at the top of the queue.
 */
export const SAMPLE_RENEWAL_ACCOUNT_CODE = 'MA-2023-00412' // Northwind Pacific Logistics

/**
 * Seed (or reuse) a renewal case and bring it to the quotation-request activity
 * with the input-pack data available, WITHOUT a rate response — so it lands in
 * the Actuarial queue as a fresh unassigned request. Never overwrites an account
 * that already has an actuarial record or a released rate.
 */
export function withSampleRenActuarialRequest(rn: RenewalCase): RenewalCase {
  // Ensure the renewal data extracts are in so there is experience to price.
  if (!rn.reports.extracts.claims || rn.reports.extracts.claims.status !== 'received') {
    doReceiveAllExtracts(rn, true)
  }
  rn.rates.requested = true
  rn.rates.requestedAt = rn.rates.requestedAt ?? new Date().toISOString()
  renLog(rn, 'Renewal rate request received by Actuarial (quotation-request activity) — awaiting analyst assignment.')
  return rn
}

/** The seedable sample account record (for the dashboard "Load sample data"). */
export function sampleRenewalAccount() {
  return RENEWAL_ACCOUNTS.find((a) => a.code === SAMPLE_RENEWAL_ACCOUNT_CODE) ?? RENEWAL_ACCOUNTS[0]
}
export { renewalIdFor, seedRenewal }
