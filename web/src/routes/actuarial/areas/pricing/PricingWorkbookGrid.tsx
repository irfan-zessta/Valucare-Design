// ===========================================================================
// Pricing — integrated full workbook (Excel-style, editable).
//
// Starts as a plain, blank workbook (a free-form scratch sheet). Pressing
// "Load sample data" brings in the live pricing model — the Assumptions,
// Experience, Members and Rates sheets built from this request — with real
// formulas: click a cell to see its formula, edit the highlighted input cells
// and everything recalculates. Editing an assumption/experience input writes
// back to the same record the guided view uses, so they stay in sync.
// ===========================================================================
import { useState } from 'react'
import { Button, Space, Tag } from 'antd'
import { DatabaseOutlined, ReloadOutlined } from '@ant-design/icons'
import { FormSection } from '../../../../components/ui/FormSection'
import { Spreadsheet } from '../../../../components/spreadsheet/Spreadsheet'
import type { WorkbookSheet } from '../../../../components/spreadsheet/formula'
import { buildPricingWorkbook } from '../../../../domain/pricingWorkbook'
import type { PricingStepProps } from './pricingShared'

export function PricingWorkbookGrid({ c, readOnly, setPricing }: PricingStepProps) {
  const [loaded, setLoaded] = useState(false)
  // Local-only scratch cells for the blank workbook (not persisted to the record).
  const [plainCells, setPlainCells] = useState<Record<string, string>>({})

  const wb = buildPricingWorkbook(c)
  const plainSheet: WorkbookSheet = { name: 'Sheet 1', rows: 40, cols: 12, cells: plainCells }

  return (
    <FormSection wide title="Full workbook"
      description={loaded
        ? 'The complete calculation as a live spreadsheet — every sheet and the full per-plan build-up. Click a cell to see its formula; edit the highlighted input cells (Assumptions, Experience) and everything recalculates. Edits here update the same record as the guided view.'
        : 'A blank workbook to work in. Load the sample data to bring in this request’s pricing model — Assumptions, Experience, Members and Rates — with live formulas.'}>

      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
        {loaded ? (
          <Space size={8}>
            <Tag color="green">Sample data loaded</Tag>
            <Button size="small" icon={<ReloadOutlined />} onClick={() => setLoaded(false)}>Clear &amp; start blank</Button>
          </Space>
        ) : (
          <Button type="primary" icon={<DatabaseOutlined />} onClick={() => setLoaded(true)}>Load sample data</Button>
        )}
      </div>

      {loaded ? (
        <Spreadsheet
          sheets={wb.sheets}
          readOnly={readOnly}
          isEditable={(sheet, addr) => wb.editable.has(`${sheet}!${addr}`)}
          colFormat={wb.format}
          onCellChange={(sheet, addr, raw) => setPricing((p) => wb.apply(p, sheet, addr, raw))}
        />
      ) : (
        <Spreadsheet
          sheets={[plainSheet]}
          readOnly={readOnly}
          onCellChange={(_sheet, addr, raw) => setPlainCells((m) => ({ ...m, [addr]: raw }))}
        />
      )}
    </FormSection>
  )
}
