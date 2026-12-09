// ===========================================================================
// Renewal Pricing — integrated full workbook (Excel-style, editable).
//
// The same guided-view record (rn.actuarial.pricing) laid out as a live
// spreadsheet across Rates / Assumptions / Experience / Members sheets, with real
// formulas. Click a cell to see its formula; edit the highlighted input cells
// (Assumptions, Experience) and everything recalculates — and the guided view
// stays in sync because edits write back to the same record.
// ===========================================================================
import { FormSection } from '../../../../../components/ui/FormSection'
import { Spreadsheet } from '../../../../../components/spreadsheet/Spreadsheet'
import { buildRenPricingWorkbook } from '../../../../../domain/renewalActuarialWorkbook'
import type { RenPricingStepProps } from '../../pricing/renPricingShared'

export function RenPricingWorkbookGrid({ rn, readOnly, setPricing }: RenPricingStepProps) {
  const wb = buildRenPricingWorkbook(rn)
  return (
    <FormSection wide title="Full workbook"
      description="The complete renewal calculation as a live spreadsheet — status-quo and enhancement options, the required-premium chain and the assumptions. Click a cell to see its formula; edit the highlighted Assumptions / Experience inputs and everything recalculates. Edits here update the same record as the guided view.">
      <Spreadsheet
        sheets={wb.sheets}
        readOnly={readOnly}
        isEditable={(sheet, addr) => wb.editable.has(`${sheet}!${addr}`)}
        colFormat={wb.format}
        height={680}
        onCellChange={(sheet, addr, raw) => setPricing((p) => wb.apply(p, sheet, addr, raw))}
      />
    </FormSection>
  )
}
