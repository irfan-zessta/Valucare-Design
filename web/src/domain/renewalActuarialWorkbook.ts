// ===========================================================================
// Build the renewal Pricing & Rate Sheet as a live spreadsheet workbook.
//
// The same guided-view record (rn.actuarial.pricing) is laid out across four
// sheets with real formulas, so the model can be worked as an integrated
// Excel-style workbook and both views stay in sync:
//   • Assumptions — editable working values (reference weight is a formula).
//   • Experience  — account experience inputs + the required-premium chain.
//   • Members     — headcount + current rates by member type (read-only).
//   • Rates       — status-quo and enhancement options (current vs proposed).
// Editing an Assumptions or Experience input writes back to the record.
// ===========================================================================
import type { RenewalCase } from './renewal'
import {
  applyRenAssumptionEdit, computeRenPricing, defaultRenAssumptions, ensureRenPricing,
  type RenActuarialPricing,
} from './renewalActuarialPricing'
import type { ColFormat } from '../components/spreadsheet/Spreadsheet'
import type { WorkbookSheet } from '../components/spreadsheet/formula'

const ASSUM_ORDER = defaultRenAssumptions().map((a) => a.key)
const assumRow = (key: string) => ASSUM_ORDER.indexOf(key) + 2
const AB = (key: string) => `Assumptions!B${assumRow(key)}`

export interface RenPricingWorkbook {
  sheets: WorkbookSheet[]
  editable: Set<string>
  format: (sheet: string, col: number) => ColFormat
  apply: (p: RenActuarialPricing, sheet: string, addr: string, raw: string) => RenActuarialPricing
}

export function buildRenPricingWorkbook(rn: RenewalCase): RenPricingWorkbook {
  const p = ensureRenPricing(rn)
  const r = computeRenPricing(rn)
  const e = p.experience
  const editable = new Set<string>()

  // --- Assumptions sheet ----------------------------------------------------
  const aCells: Record<string, string> = { A1: 'Assumption', B1: 'Working value', C1: 'Applies to', D1: 'Source / basis' }
  p.assumptions.forEach((a, i) => {
    const row = i + 2
    aCells[`A${row}`] = a.name
    if (a.key === 'refWeight') {
      aCells[`B${row}`] = `=1-${AB('clientWeight')}`
    } else {
      aCells[`B${row}`] = String(a.value)
      editable.add(`Assumptions!B${row}`)
    }
    aCells[`C${row}`] = a.appliesTo
    aCells[`D${row}`] = a.basis
  })
  const assumptionsSheet: WorkbookSheet = { name: 'Assumptions', rows: ASSUM_ORDER.length + 1, cols: 4, cells: aCells }

  // --- Members sheet --------------------------------------------------------
  const mCells: Record<string, string> = {
    A1: 'Member type', B1: 'Heads', C1: 'Current rate', D1: 'Current value',
    A2: 'Principal', B2: String(rn.members.principal), C2: String(rn.currentPremium.principal), D2: '=B2*C2',
    A3: 'Dependent', B3: String(rn.members.dependent), C3: String(rn.currentPremium.dependent), D3: '=B3*C3',
    A4: 'Total', B4: '=SUM(B2:B3)', D4: '=SUM(D2:D3)',
  }
  const membersSheet: WorkbookSheet = { name: 'Members', rows: 4, cols: 4, cells: mCells }

  // --- Experience sheet -----------------------------------------------------
  const commissionEff = rn.channel === 'Direct' ? 0 : p.assumptions.find((a) => a.key === 'commission')?.value ?? 0
  const eCells: Record<string, string> = {
    A1: 'Account experience', B1: 'Value', C1: 'Basis',
    A2: 'Validated premium (group)', B2: String(e.premium), C2: 'input',
    A3: 'Net (billed) claims', B3: String(e.netClaims), C3: 'input',
    A4: 'CCD availments (estimate)', B4: String(e.ccd), C4: 'reconciliation only — not added',
    A5: 'Observed days', B5: String(e.observedDays), C5: 'input',
    A6: 'Remaining days', B6: String(e.remainingDays), C6: 'input',
    A7: 'Annualized net claims', B7: '=B3*(B5+B6)/B5', C7: 'net claims ÷ observed × full year',
    A8: 'Actuarial reference', B8: '=B2*0.8', C8: 'premium × reference loss ratio',
    A9: 'Blended required (credibility)', B9: `=B7*${AB('clientWeight')}+B8*${AB('refWeight')}`, C9: 'account vs reference — applied once',
    A10: 'Claims incl. IBNR', B10: `=B9*(1+${AB('ibnr')})`, C10: '× (1 + IBNR)',
    A11: 'Projected claims (after inflation)', B11: `=B10*(1+${AB('inflation')})`, C11: '× (1 + medical inflation)',
    A12: 'APE total (separate)', B12: `=${AB('apePerMember')}*Members!B4`, C12: 'per-member × members — never in net claims',
    A13: 'Commission (effective)', B13: String(commissionEff), C13: rn.channel === 'Direct' ? '0 — Direct account' : 'current commission',
    A14: 'Required premium (group)', B14: `=(B11+B12+${AB('directCosts')})/(1-B13-${AB('margin')}-${AB('risk')})`, C14: 'projected ÷ (1 − commission − margin − risk)',
    A15: 'Current premium (group)', B15: '=Members!D4', C15: 'carried-forward current value',
    A16: 'Required overall uplift', B16: '=B14/B15-1', C16: 'required ÷ current − 1',
  }
  ;['B2', 'B3', 'B4', 'B5', 'B6'].forEach((addr) => editable.add(`Experience!${addr}`))
  const experienceSheet: WorkbookSheet = { name: 'Experience', rows: 16, cols: 3, cells: eCells }

  // --- Rates sheet (options) ------------------------------------------------
  const rCells: Record<string, string> = {
    A1: 'Option', B1: 'Member', C1: 'Heads', D1: 'Current rate', E1: 'Proposed rate', F1: 'Change %', G1: 'Proposed value',
    A2: 'Status quo', B2: 'Principal', C2: '=Members!B2', D2: '=Members!C2', E2: '=ROUND(Members!C2*(1+Experience!B16),0)', F2: '=E2/D2-1', G2: '=E2*C2',
    A3: 'Status quo', B3: 'Dependent', C3: '=Members!B3', D3: '=Members!C3', E3: '=ROUND(Members!C3*(1+Experience!B16+0.01),0)', F3: '=E3/D3-1', G3: '=E3*C3',
    A4: 'Enhancement', B4: 'Principal', C4: '=Members!B2', D4: '=Members!C2', E4: `=ROUND(Members!C2*(1+Experience!B16+${AB('enhancementLoad')}),0)`, F4: '=E4/D4-1', G4: '=E4*C4',
    A5: 'Enhancement', B5: 'Dependent', C5: '=Members!B3', D5: '=Members!C3', E5: `=ROUND(Members!C3*(1+Experience!B16+0.01+${AB('enhancementLoad')}),0)`, F5: '=E5/D5-1', G5: '=E5*C5',
    A6: 'Status-quo total', G6: '=G2+G3',
    A7: 'Enhancement total', G7: '=G4+G5',
  }
  const ratesSheet: WorkbookSheet = { name: 'Rates', rows: 7, cols: 7, cells: rCells }

  // --- Column formats -------------------------------------------------------
  const format = (sheet: string, col: number): ColFormat => {
    if (sheet === 'Rates') {
      const map: Record<number, ColFormat> = { 1: 'text', 2: 'text', 3: 'int', 4: 'currency', 5: 'currency', 6: 'percent', 7: 'currency' }
      return map[col] ?? 'number'
    }
    if (sheet === 'Members') return col === 1 ? 'text' : col === 2 ? 'int' : 'currency'
    if (sheet === 'Experience') return col === 2 ? 'number' : 'text'
    return col === 2 ? 'number' : 'text'
  }

  // --- Edit write-back ------------------------------------------------------
  const apply = (pr: RenActuarialPricing, sheet: string, addr: string, raw: string): RenActuarialPricing => {
    const num = Number(raw.replace(/[₱,\s%]/g, ''))
    if (sheet === 'Assumptions') {
      const m = /^B(\d+)$/.exec(addr)
      if (m) {
        const key = ASSUM_ORDER[Number(m[1]) - 2]
        if (key && key !== 'refWeight' && Number.isFinite(num)) return applyRenAssumptionEdit(pr, key, num)
      }
    }
    if (sheet === 'Experience' && Number.isFinite(num)) {
      if (addr === 'B2') return { ...pr, experience: { ...pr.experience, premium: num } }
      if (addr === 'B3') return { ...pr, experience: { ...pr.experience, netClaims: num } }
      if (addr === 'B4') return { ...pr, experience: { ...pr.experience, ccd: num } }
      if (addr === 'B5') return { ...pr, experience: { ...pr.experience, observedDays: num } }
      if (addr === 'B6') return { ...pr, experience: { ...pr.experience, remainingDays: num } }
    }
    return pr
  }

  return { sheets: [ratesSheet, assumptionsSheet, experienceSheet, membersSheet], editable, format, apply }
}
