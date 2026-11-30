// ===========================================================================
// Build the Pricing & Rate Sheet calculation as a live spreadsheet workbook.
//
// The guided-view record (case.actuarial.pricing + the Inputs & Benefits plans /
// census) is laid out across four sheets with real formulas, so the same model
// can be worked as an integrated Excel-style workbook:
//   • Assumptions  — the editable working values (ref weight is a formula).
//   • Experience   — client-experience inputs + the annualization chain.
//   • Members      — headcount by plan / member type / age band (read-only).
//   • Rates        — the full per-plan build-up + group credibility block.
// Editing an Assumptions or Experience input cell writes back to the record via
// `applyWorkbookEdit`, so the guided view and the workbook never diverge.
// ===========================================================================
import type { Case } from './types'
import { actuarialInputs } from './actuarial'
import {
  applyAssumptionEdit, defaultAssumptions, ensurePricing, memberGroups, referenceRate,
  type ActuarialPricing,
} from './actuarialPricing'
import type { ColFormat } from '../components/spreadsheet/Spreadsheet'
import type { WorkbookSheet } from '../components/spreadsheet/formula'

// Assumption key → its row on the Assumptions sheet (header is row 1).
const ASSUM_ORDER = defaultAssumptions().map((a) => a.key)
const assumRow = (key: string) => ASSUM_ORDER.indexOf(key) + 2
const AB = (key: string) => `Assumptions!B${assumRow(key)}`

export interface PricingWorkbook {
  sheets: WorkbookSheet[]
  editable: Set<string> // "Sheet!ADDR"
  format: (sheet: string, col: number) => ColFormat
  /** Map a committed cell edit to a pricing-record change (returns next pricing). */
  apply: (p: ActuarialPricing, sheet: string, addr: string, raw: string) => ActuarialPricing
}

export function buildPricingWorkbook(c: Case): PricingWorkbook {
  const inputs = actuarialInputs(c)
  const p = ensurePricing(c)
  const assumptions = p.assumptions
  const groups = memberGroups(inputs.plans, inputs.principals, inputs.dependents, inputs.averageAge ?? 34)
  const n = groups.length
  const editable = new Set<string>()

  // --- Assumptions sheet ----------------------------------------------------
  const aCells: Record<string, string> = { A1: 'Assumption', B1: 'Working value', C1: 'Applies to', D1: 'Source / basis' }
  assumptions.forEach((a, i) => {
    const r = i + 2
    aCells[`A${r}`] = a.name
    if (a.key === 'refWeight') {
      aCells[`B${r}`] = `=1-${AB('clientWeight')}` // derived, not editable
    } else {
      aCells[`B${r}`] = String(a.value)
      editable.add(`Assumptions!B${r}`)
    }
    aCells[`C${r}`] = a.appliesTo
    aCells[`D${r}`] = a.basis
  })
  const assumptionsSheet: WorkbookSheet = { name: 'Assumptions', rows: ASSUM_ORDER.length + 1, cols: 4, cells: aCells }

  // --- Members sheet (read-only) --------------------------------------------
  const mCells: Record<string, string> = { A1: 'Plan', B1: 'Room plan', C1: 'MBL', D1: 'Member type', E1: 'Age cat', F1: 'Members' }
  groups.forEach((g, i) => {
    const r = i + 2
    mCells[`A${r}`] = g.plan
    mCells[`B${r}`] = g.roomBoard || '—'
    mCells[`C${r}`] = String(g.mbl)
    mCells[`D${r}`] = g.type
    mCells[`E${r}`] = g.ageCat
    mCells[`F${r}`] = String(g.count)
  })
  const mTotalRow = n + 2
  mCells[`A${mTotalRow}`] = 'Total members'
  mCells[`F${mTotalRow}`] = `=SUM(F2:F${n + 1})`
  const membersSheet: WorkbookSheet = { name: 'Members', rows: mTotalRow, cols: 6, cells: mCells }

  // --- Experience sheet -----------------------------------------------------
  const eCells: Record<string, string> = {
    A1: 'Client experience', B1: 'Value', C1: 'Basis',
    A2: 'Observed paid utilization', B2: String(p.observedUtil), C2: 'input',
    A3: 'Observation window (days)', B3: String(p.observedDays), C3: 'input',
    A4: 'Remaining days in period', B4: String(p.remainingDays), C4: 'input',
    A5: 'Business type', B5: p.businessType, C5: 'Direct / Intermediary',
    A6: 'Projected remaining utilization', B6: '=B2/B3*B4', C6: 'observed ÷ days × remaining',
    A7: 'Annualized utilization', B7: '=B2+B6', C7: 'observed + projected remaining',
    A8: 'Utilization incl. IBNR', B8: `=B7*(1+${AB('ibnr')})`, C8: '× (1 + IBNR)',
    A9: 'Projected utilization (after inflation)', B9: `=B8*(1+${AB('inflation')})`, C9: '× (1 + medical inflation)',
    A10: 'Commission (effective)', B10: `=IF(B5="Intermediary",${AB('commissionBase')},0)`, C10: '0 when direct',
    A11: 'Required contract value (group)', B11: `=B9/(1-B10-${AB('margin')})`, C11: 'projected ÷ (1 − commission − margin)',
    A12: 'Rating headcount', B12: `=ROUND(Members!F${mTotalRow}*${AB('participation')},0)`, C12: 'total members × participation',
    A13: 'Required value per member', B13: '=B11/B12', C13: 'required ÷ rating headcount',
  }
  editable.add('Experience!B2'); editable.add('Experience!B3'); editable.add('Experience!B4'); editable.add('Experience!B5')
  const experienceSheet: WorkbookSheet = { name: 'Experience', rows: 13, cols: 3, cells: eCells }

  // --- Rates sheet (per-plan build-up + group credibility block) ------------
  const rCells: Record<string, string> = {
    A1: 'Plan', B1: 'Type', C1: 'Age cat', D1: 'Heads (F)', E1: 'Ref rate (G)', F1: 'Age adj (H)',
    G1: 'Base+R1 (I)', H1: 'Cred adj (K)', I1: 'After cred (L)', J1: 'Rider 2 (M)',
    K1: 'Annual b/VAT (O)', L1: 'VAT (P)', M1: 'Annual +VAT (Q)', N1: 'Group value (R)',
  }
  const dataRows: number[] = []
  const principalRows: number[] = []
  // Positions of the group-calc cells, filled in after the table.
  const calcStart = n + 4
  const rRider1Per = `B${calcStart + 3}` // Rider 1 per principal
  const rCredAdj = `B${calcStart + 7}` // Util / credibility adjustment (K)

  groups.forEach((g, i) => {
    const r = i + 2
    dataRows.push(r)
    const isPrincipal = g.type === 'Principal'
    if (isPrincipal) principalRows.push(r)
    rCells[`A${r}`] = g.plan
    rCells[`B${r}`] = g.type
    rCells[`C${r}`] = g.ageCat
    rCells[`D${r}`] = `=Members!F${r}`
    rCells[`E${r}`] = String(referenceRate(g.mbl, g.roomBoard))
    rCells[`F${r}`] = isPrincipal && g.ageCat === '40 and over' ? `=${AB('ageAdj40')}` : '0'
    // Base + Rider 1 (I): dependents apply the dependent ratio; principals add Rider 1 per principal.
    rCells[`G${r}`] = isPrincipal
      ? `=E${r}*(1+F${r})+${rRider1Per}`
      : `=E${r}*${AB('depRatio')}*(1+F${r})`
    rCells[`H${r}`] = `=${rCredAdj}`
    rCells[`I${r}`] = `=G${r}*(1+H${r})`
    rCells[`J${r}`] = `=${AB('rider2PerMember')}`
    rCells[`K${r}`] = `=ROUND((I${r}+J${r})*(1-${AB('discount')}),2)`
    rCells[`L${r}`] = `=ROUND(K${r}*${AB('vat')},2)`
    rCells[`M${r}`] = `=K${r}+L${r}`
    rCells[`N${r}`] = `=K${r}*D${r}`
  })
  const totalRow = n + 2
  rCells[`A${totalRow}`] = 'Total'
  rCells[`D${totalRow}`] = `=SUM(D2:D${n + 1})`
  rCells[`N${totalRow}`] = `=SUM(N2:N${n + 1})`

  // Group calculation block (labels in A, values in B).
  const totalPrincipalsExpr = principalRows.length ? principalRows.map((r) => `D${r}`).join('+') : '0'
  const blk = [
    ['Rider 1 — gross cost', `=${AB('rider1Expected')}*${AB('rider1UnitCost')}`],
    ['Rider 1 — loaded cost', `=B${calcStart}/(1-Experience!B10-${AB('margin')})`],
    ['Total principals', `=${totalPrincipalsExpr}`],
    ['Rider 1 — per principal', `=B${calcStart + 1}/B${calcStart + 2}`],
    ['Actuarial baseline (group)', `=SUMPRODUCT(D2:D${n + 1},G2:G${n + 1})`],
    ['Client required value (group)', '=Experience!B11'],
    ['Blended value (group)', `=B${calcStart + 5}*${AB('clientWeight')}+B${calcStart + 4}*${AB('refWeight')}`],
    ['Utilization / credibility adjustment', `=B${calcStart + 6}/B${calcStart + 4}-1`],
  ]
  blk.forEach(([label, formula], i) => {
    rCells[`A${calcStart + i}`] = label
    rCells[`B${calcStart + i}`] = formula
  })
  const ratesSheet: WorkbookSheet = { name: 'Rates', rows: calcStart + blk.length, cols: 14, cells: rCells }

  // --- Column formats -------------------------------------------------------
  const format = (sheet: string, col: number): ColFormat => {
    if (sheet === 'Rates') {
      const map: Record<number, ColFormat> = { 1: 'text', 2: 'text', 3: 'text', 4: 'int', 5: 'currency', 6: 'percent', 7: 'currency', 8: 'percent', 9: 'currency', 10: 'currency', 11: 'currency', 12: 'currency', 13: 'currency', 14: 'currency' }
      return map[col] ?? 'number'
    }
    if (sheet === 'Members') return col === 3 ? 'currency' : col === 6 ? 'int' : 'text'
    if (sheet === 'Experience') return col === 2 ? 'number' : 'text'
    // Assumptions: values are raw numbers (fractions for %), labels are text.
    return col === 2 ? 'number' : 'text'
  }

  // --- Edit write-back ------------------------------------------------------
  const apply = (pr: ActuarialPricing, sheet: string, addr: string, raw: string): ActuarialPricing => {
    const num = Number(raw.replace(/[₱,\s%]/g, ''))
    if (sheet === 'Assumptions') {
      const m = /^B(\d+)$/.exec(addr)
      if (m) {
        const key = ASSUM_ORDER[Number(m[1]) - 2]
        if (key && key !== 'refWeight' && Number.isFinite(num)) return applyAssumptionEdit(pr, key, num)
      }
    }
    if (sheet === 'Experience') {
      if (addr === 'B2' && Number.isFinite(num)) return { ...pr, observedUtil: num }
      if (addr === 'B3' && Number.isFinite(num)) return { ...pr, observedDays: num }
      if (addr === 'B4' && Number.isFinite(num)) return { ...pr, remainingDays: num }
      if (addr === 'B5') return { ...pr, businessType: raw.trim().toLowerCase().startsWith('i') ? 'Intermediary' : 'Direct' }
    }
    return pr
  }

  return { sheets: [ratesSheet, assumptionsSheet, experienceSheet, membersSheet], editable, format, apply }
}
