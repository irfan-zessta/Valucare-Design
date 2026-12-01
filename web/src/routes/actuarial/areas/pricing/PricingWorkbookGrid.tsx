// ===========================================================================
// Pricing — integrated full workbook (Excel-style, editable).
// Renders the pricing model as a live spreadsheet (Spreadsheet + WorkbookEngine):
// click a cell, see its formula in the formula bar, edit the input cells and
// everything recalculates. Editing an assumption or client-experience input
// writes back to the same record the guided view uses, so they stay in sync.
// ===========================================================================
import { FormSection } from '../../../../components/ui/FormSection'
import { Spreadsheet } from '../../../../components/spreadsheet/Spreadsheet'
import { buildPricingWorkbook } from '../../../../domain/pricingWorkbook'
import type { PricingStepProps } from './pricingShared'

export function PricingWorkbookGrid({ c, readOnly, setPricing }: PricingStepProps) {
  const wb = buildPricingWorkbook(c)

  return (
    <FormSection wide title="Full workbook"
      description="The complete calculation as a live spreadsheet — every sheet and the full per-plan build-up. Click a cell to see its formula; edit the highlighted input cells (Assumptions, Experience) and everything recalculates. Edits here update the same record as the guided view.">
      <Spreadsheet
        sheets={wb.sheets}
        readOnly={readOnly}
        isEditable={(sheet, addr) => wb.editable.has(`${sheet}!${addr}`)}
        colFormat={wb.format}
        onCellChange={(sheet, addr, raw) => setPricing((p) => wb.apply(p, sheet, addr, raw))}
      />
    </FormSection>
  )
}
