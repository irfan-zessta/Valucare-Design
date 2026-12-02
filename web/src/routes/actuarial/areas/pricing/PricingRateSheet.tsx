// ===========================================================================
// Work Area 3 — Pricing & Rate Sheet (guided 5-step workbook).
//
// Ported from the legacy Wireframes guided pricing workspace. The analyst walks
// a 5-step flow over one live calculation model (case.actuarial.pricing):
//   1 Check source data → 2 Set assumptions → 3 Calculate benefits & rates
//   → 4 Review proposed rates → 5 Create draft rate sheet.
// Steps are freely revisitable; every figure recalculates from the assumptions.
// Submitting the draft advances the request to Review & Approval.
// ===========================================================================
import { useEffect, useState } from 'react'
import { App, Alert, Button, Empty, Upload } from 'antd'
import { CheckCircleOutlined, ClearOutlined, DatabaseOutlined, EyeOutlined, FileAddOutlined, ImportOutlined, SaveOutlined, SendOutlined, TableOutlined, UnorderedListOutlined } from '@ant-design/icons'
import { FormSection } from '../../../../components/ui/FormSection'
import type { WorkbookSheet } from '../../../../components/spreadsheet/formula'
import { parseWorkbookFile } from '../../../../components/spreadsheet/importXlsx'
import { withEvent } from '../../../../domain/caseHistory'
import { canActuarial } from '../../../../domain/access'
import { actuarialInputs, ensureActuarial } from '../../../../domain/actuarial'
import {
  appendVersion, buildDraft, computePricing, ensurePricing, PRICING_STEPS,
  type DraftRateSheet, type PricingStepId,
} from '../../../../domain/actuarialPricing'
import { ACTUARIAL_AREA_LABELS } from '../../../../domain/types'
import type { ActuarialRequestProps } from '../../shared'
import type { PricingStepProps } from './pricingShared'
import { PricingWorkbookGrid } from './PricingWorkbookGrid'
import { StepSourceData } from './StepSourceData'
import { StepAssumptions } from './StepAssumptions'
import { StepCalculate } from './StepCalculate'
import { StepReview } from './StepReview'
import { StepDraft } from './StepDraft'

const now = () => new Date().toISOString()

export function PricingRateSheet({ c, patch, goArea, role, user }: ActuarialRequestProps) {
  const { message } = App.useApp()
  // View toggle: defaults to the full Excel-style workbook; the analyst can
  // switch to the guided 5-step flow via "Back to guided view".
  const [fullWorkbook, setFullWorkbook] = useState(true)
  // Full workbook starts blank; "Load sample data" (floating bar) brings in the model.
  const [sampleLoaded, setSampleLoaded] = useState(false)
  // Sheets imported from an uploaded .xlsx/.csv (a rate sheet built in another
  // app). When set, they take precedence over the sample/blank workbook.
  const [imported, setImported] = useState<WorkbookSheet[] | null>(null)

  // Parse an uploaded spreadsheet into the workbook model; `false` stops antd's
  // default upload (we read the file locally, nothing is sent anywhere).
  const importFile = (file: File) => {
    parseWorkbookFile(file)
      .then((sheets) => {
        setImported(sheets)
        setFullWorkbook(true)
        message.success(`Imported “${file.name}” — review the fetched data, then build your rate sheet.`)
      })
      .catch(() => message.error('Could not read that file. Please upload a valid .xlsx or .csv spreadsheet.'))
    return false
  }
  const clearImport = () => {
    setImported(null)
    message.info('Cleared the imported file — back to this request’s own workbook.')
  }
  const onImportedChange = (sheet: string, addr: string, raw: string) =>
    setImported((cur) => cur && cur.map((s) => (s.name === sheet ? { ...s, cells: { ...s.cells, [addr]: raw } } : s)))
  const a = ensureActuarial(c)
  const pricing = ensurePricing(c)
  const result = computePricing(c)

  const mine = c.actuarial?.assignedAnalystId === user.id
  const canWork = canActuarial(role, 'work') && mine
  // Once submitted for approval (or beyond), the pricing is protected.
  const protectedStatus = ['for-approval', 'approved', 'released'].includes(a.status)
  const readOnly = !canWork || protectedStatus

  const preparedBy = c.actuarial?.assignedAnalystName ?? user.name
  // Step navigation is local (viewing a step never mutates the case); only data
  // edits persist. This keeps read-only viewing side-effect free.
  const [step, setStep] = useState<PricingStepId>(pricing.step ?? 'source')
  const stepIdx = PRICING_STEPS.findIndex((s) => s.id === step)
  const stepMeta = PRICING_STEPS[stepIdx]

  // Draft document editing state is lifted here so the draft's actions (Preview
  // / Save draft / Submit) can live on the floating action bar instead of
  // inline inside the document.
  const [wording, setWording] = useState<DraftRateSheet['wording']>(
    pricing.draft?.wording ?? { coverage: '', validity: '', conditions: '', remarks: '' },
  )
  const [preview, setPreview] = useState(false)
  // Re-sync when a new draft is created / refreshed.
  useEffect(() => { if (pricing.draft) setWording(pricing.draft.wording) }, [pricing.draft?.revision, pricing.draft?.rsId]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Persistence (data edits only; no-op when read-only) -----------------
  const setPricing: PricingStepProps['setPricing'] = (recipe) => {
    if (readOnly) return
    patch((prev) => ({ ...prev, actuarial: { ...ensureActuarial(prev), pricing: recipe(ensurePricing(prev)) } }))
  }

  const goStep = (s: PricingStepId) => setStep(s)

  const advance = () => {
    const next = PRICING_STEPS[stepIdx + 1]
    if (next) setStep(next.id)
  }

  // ---- Draft lifecycle -----------------------------------------------------
  const onCreate = () => {
    if (result.errors > 0) { message.error('Resolve pricing errors before creating a draft.'); return }
    patch((prev) => {
      const p = ensurePricing(prev)
      const draft = buildDraft(c, result, preparedBy, null)
      return withEvent(
        { ...prev, actuarial: { ...ensureActuarial(prev), pricing: { ...p, draft, step: 'draft', versions: appendVersion(p.versions, draft) } } },
        user, { action: 'Created draft rate sheet', area: ACTUARIAL_AREA_LABELS.pricing },
      )
    })
    setStep('draft')
    message.success('Draft rate sheet created.')
  }

  const onUpdateFromPricing = () => {
    patch((prev) => {
      const p = ensurePricing(prev)
      // Backfill the prior version for drafts that predate version tracking, so
      // the version list keeps the earlier revision rather than losing it.
      const history = p.versions?.length ? p.versions : (p.draft ? appendVersion(undefined, p.draft) : [])
      const draft = buildDraft(c, result, preparedBy, p.draft)
      return { ...prev, actuarial: { ...ensureActuarial(prev), pricing: { ...p, draft, versions: appendVersion(history, draft) } } }
    })
    message.success('Draft updated to match current pricing.')
  }

  const onSaveWording = (wording: DraftRateSheet['wording']) => {
    setPricing((p) => p.draft ? { ...p, draft: { ...p.draft, wording, updatedAt: now() } } : p)
    message.success('Draft saved.')
  }

  const onSubmit = (wording: DraftRateSheet['wording']) => {
    if (result.errors > 0) { message.error('Resolve pricing errors before submitting for review.'); return }
    patch((prev) => {
      const cur = ensureActuarial(prev)
      const p = ensurePricing(prev)
      const draft = p.draft ? { ...p.draft, wording, updatedAt: now() } : p.draft
      const completedAreas = cur.completedAreas.includes('pricing') ? cur.completedAreas : [...cur.completedAreas, 'pricing' as const]
      return withEvent(
        { ...prev, actuarial: { ...cur, status: 'for-approval', currentArea: 'approval', completedAreas, pricing: { ...p, draft } } },
        user, { action: 'Submitted rate sheet for review', area: ACTUARIAL_AREA_LABELS.pricing, to: ACTUARIAL_AREA_LABELS.approval },
      )
    })
    message.success('Rate sheet submitted for review.')
    goArea('approval')
  }

  // ---- Guards --------------------------------------------------------------
  // Pricing can run off the saved Inputs & Benefits record, or the defaults
  // seeded from the Sales rate request. Only block when there are no plans at all.
  const inputs = actuarialInputs(c)
  if (inputs.plans.length === 0) {
    return (
      <FormSection wide title="Pricing & Rate Sheet">
        <Alert type="warning" showIcon
          message="Complete Inputs & Benefits first"
          description="Pricing is built on the benefit plans and member census defined in Inputs & Benefits. Define at least one plan there to begin pricing."
          action={<Button onClick={() => goArea('inputs')}>Go to Inputs &amp; Benefits</Button>} />
      </FormSection>
    )
  }

  const stepProps: PricingStepProps = { c, pricing, result, readOnly, setPricing, goStep }

  return (
    <>
      {fullWorkbook ? (
        <>
          <PricingWorkbookGrid {...stepProps} loaded={sampleLoaded}
            imported={imported} onImportedChange={onImportedChange}
            headerExtra={!readOnly && (imported ? (
              <Button type="text" icon={<ClearOutlined />} onClick={clearImport}>Clear import</Button>
            ) : (
              <Upload accept=".xlsx,.xls,.csv" showUploadList={false} beforeUpload={importFile}>
                <Button icon={<ImportOutlined />}>Import .xlsx</Button>
              </Upload>
            ))} />
          <div className="app-form-floatbar">
            {!imported && (
              <Button type="text" icon={<DatabaseOutlined />} onClick={() => setSampleLoaded((v) => !v)}>
                {sampleLoaded ? 'Clear sample data' : 'Load sample data'}
              </Button>
            )}
            <div className="app-form-floatbar__actions">
              <Button icon={<UnorderedListOutlined />} onClick={() => setFullWorkbook(false)}>
                Back to guided view
              </Button>
              {!readOnly && (
                pricing.draft ? (
                  <Button type="primary" icon={<SendOutlined />} disabled={result.errors > 0}
                    onClick={() => onSubmit(pricing.draft!.wording)}>
                    Submit for approval
                  </Button>
                ) : (
                  <Button type="primary" icon={<FileAddOutlined />} disabled={result.errors > 0}
                    onClick={() => { onCreate(); setSampleLoaded(true); setFullWorkbook(false) }}>
                    Add rate sheet
                  </Button>
                )
              )}
            </div>
          </div>
        </>
      ) : !sampleLoaded ? (
        <>
          <FormSection wide title="Pricing & Rate Sheet"
            description="Load the sample data to begin — this request’s member data, assumptions, the per-plan rate build-up and the draft rate sheet all populate from the same model the full workbook uses.">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No pricing data loaded yet">
              <Button type="primary" icon={<DatabaseOutlined />} onClick={() => setSampleLoaded(true)}>Load sample data</Button>
            </Empty>
          </FormSection>
          <div className="app-form-floatbar">
            <Button icon={<TableOutlined />} onClick={() => setFullWorkbook(true)}>Open full workbook</Button>
          </div>
        </>
      ) : (
        <>
          {/* Active step */}
          {step === 'source' && <StepSourceData {...stepProps} />}
          {step === 'assumptions' && <StepAssumptions {...stepProps} />}
          {step === 'calculate' && <StepCalculate {...stepProps} />}
          {step === 'review' && <StepReview {...stepProps} />}
          {step === 'draft' && (
            <StepDraft {...stepProps}
              preparedBy={preparedBy}
              onCreate={onCreate}
              onUpdateFromPricing={onUpdateFromPricing}
              wording={wording}
              setWording={setWording}
              preview={preview}
              setPreview={setPreview} />
          )}

          {/* Footer */}
          <div className="app-form-floatbar">
            <Button icon={<TableOutlined />} onClick={() => setFullWorkbook(true)}>Open full workbook</Button>
            <Button type="text" icon={<DatabaseOutlined />} onClick={() => setSampleLoaded((v) => !v)}>
              {sampleLoaded ? 'Clear sample data' : 'Load sample data'}
            </Button>
            <div className="app-form-floatbar__actions">
              {step !== 'draft' && (
                <Button type="primary" icon={<CheckCircleOutlined />} onClick={advance}>
                  {stepMeta.primary}
                </Button>
              )}
              {step === 'draft' && pricing.draft && !readOnly && (
                <>
                  <Button icon={<EyeOutlined />} onClick={() => setPreview(true)}>Preview</Button>
                  <Button icon={<SaveOutlined />} onClick={() => onSaveWording(wording)}>Save draft</Button>
                  <Button type="primary" icon={<SendOutlined />} disabled={result.errors > 0}
                    onClick={() => onSubmit(wording)}>
                    Submit for review
                  </Button>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </>
  )
}
