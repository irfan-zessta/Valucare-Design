// ===========================================================================
// Renewal Work Area 3 — Pricing & Rate Sheet.
//
// Two surfaces over one live calculation model (rn.actuarial.pricing):
//   • Full workbook (default) — the complete renewal calculation as a live,
//     editable spreadsheet (Rates / Assumptions / Experience / Members). This is
//     where the analyst builds and prices the renewal and creates the draft.
//   • Detailed view — a single READ-ONLY copy of the final rate sheet, exactly as
//     it will be sent for approval. No step-by-step editing; it is the final
//     review copy. Submitting it advances to Review & Approval.
// ===========================================================================
import { useEffect, useState } from 'react'
import { App, Alert, Button, Descriptions, Modal, Result, Table, Tag, Typography } from 'antd'
import {
  EyeOutlined, FileAddOutlined, SaveOutlined, SendOutlined, TableOutlined, UnorderedListOutlined,
} from '@ant-design/icons'
import { FormSection } from '../../../../../components/ui/FormSection'
import { canActuarial } from '../../../../../domain/access'
import { formatDate } from '../../../../../lib/format'
import type { RenewalCase } from '../../../../../domain/renewal'
import { blankRenActuarialWork, ensureRenActuarial, renLog } from '../../../../../domain/renewalActuarial'
import {
  appendRenVersion, buildRenDraft, computeRenPricing, ensureRenPricing,
  type RenDraftRateSheet,
} from '../../../../../domain/renewalActuarialPricing'
import type { RenActuarialProps } from '../../shared'
import { peso, signedPct, type RenPricingStepProps } from '../../pricing/renPricingShared'
import { RenPricingWorkbookGrid } from './RenPricingWorkbookGrid'

const { Text, Paragraph, Title } = Typography
const now = () => new Date().toISOString()

export function RenPricingRateSheet({ rn, patch, goArea, role, user }: RenActuarialProps) {
  const { message } = App.useApp()
  const a = ensureRenActuarial(rn)
  const pricing = ensureRenPricing(rn)
  const result = computeRenPricing(rn)

  const mine = rn.actuarial?.assignedAnalystId === user.id
  const canWork = canActuarial(role, 'work') && mine
  const protectedStatus = ['for-approval', 'approved', 'released'].includes(a.status)
  const readOnly = !canWork || protectedStatus

  const preparedBy = rn.actuarial?.assignedAnalystName ?? user.name

  const [fullWorkbook, setFullWorkbook] = useState(true)
  const [wording, setWording] = useState<RenDraftRateSheet['wording']>(
    pricing.draft?.wording ?? { coverage: '', validity: '', conditions: '', remarks: '' },
  )
  const [preview, setPreview] = useState(false)
  useEffect(() => { if (pricing.draft) setWording(pricing.draft.wording) }, [pricing.draft?.revision, pricing.draft?.rsId]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Persistence (field edits only; no-op when read-only) ----------------
  const setPricing: RenPricingStepProps['setPricing'] = (recipe) => {
    if (readOnly) return
    patch((d) => { d.actuarial = { ...(d.actuarial ?? blankRenActuarialWork(d)), pricing: recipe(ensureRenPricing(d)) } })
  }

  // ---- Draft lifecycle -----------------------------------------------------
  const onCreate = () => {
    if (result.errors > 0) { message.error('Resolve pricing errors before creating a draft.'); return }
    patch((d) => {
      const p = ensureRenPricing(d)
      const draft = buildRenDraft(d, computeRenPricing(d), preparedBy, null)
      d.actuarial = { ...(d.actuarial ?? blankRenActuarialWork(d)), pricing: { ...p, draft, versions: appendRenVersion(p.versions, draft) } }
      renLog(d, `Created draft renewal rate sheet (${draft.optionName}, ${signedPct(draft.overallPct)}).`)
      d.documents.push({ name: `Renewal rate sheet ${draft.rsId} v${draft.revision}`, kind: 'Rate sheet', at: now(), sample: true })
      d.documents.push({ name: `Marked renewal SOB — ${draft.optionName}`, kind: 'SOB', at: now(), sample: true })
    })
    message.success('Draft rate sheet + marked SOB created.')
  }

  const onUpdateFromPricing = () => {
    patch((d) => {
      const p = ensureRenPricing(d)
      const history = p.versions?.length ? p.versions : (p.draft ? appendRenVersion(undefined, p.draft) : [])
      const draft = buildRenDraft(d, computeRenPricing(d), preparedBy, p.draft)
      d.actuarial = { ...(d.actuarial ?? blankRenActuarialWork(d)), pricing: { ...p, draft, versions: appendRenVersion(history, draft) } }
      renLog(d, `Updated draft renewal rate sheet to match current pricing (${signedPct(draft.overallPct)}).`)
    })
    message.success('Draft updated to match current pricing.')
  }

  const onSubmit = () => {
    if (result.errors > 0) { message.error('Resolve pricing errors before submitting for review.'); return }
    patch((d) => {
      const cur = d.actuarial ?? blankRenActuarialWork(d)
      const p = ensureRenPricing(d)
      const draft = p.draft ? { ...p.draft, wording, updatedAt: now() } : p.draft
      const completedAreas = cur.completedAreas.includes('pricing') ? cur.completedAreas : [...cur.completedAreas, 'pricing' as const]
      d.actuarial = { ...cur, status: 'for-approval', currentArea: 'approval', completedAreas, pricing: { ...p, draft } }
      renLog(d, 'Submitted renewal rate sheet for review.')
    })
    message.success('Rate sheet submitted for review.')
    goArea('approval')
  }

  // ---- Guard: pricing is unlocked once the Supervisor decks the input pack --
  const deckingCleared = a.decking?.status === 'cleared' || protectedStatus || !!pricing.draft || a.status === 'pricing' || a.status === 'revision'
  if (!deckingCleared) {
    return (
      <FormSection wide title="Pricing & Rate Sheet">
        <Alert type="warning" showIcon
          message="Pricing is locked until Supervisor decking"
          description="The renewal input pack must be validated and cleared by the Supervisor (Inputs & Benefits → Supervisor decking) before pricing begins."
          action={<Button onClick={() => goArea('inputs')}>Go to Inputs &amp; Benefits</Button>} />
      </FormSection>
    )
  }

  const stepProps: RenPricingStepProps = { rn, pricing, result, readOnly, setPricing }

  // ---- Full workbook (default build surface) --------------------------------
  if (fullWorkbook) {
    return (
      <>
        <RenPricingWorkbookGrid {...stepProps} />
        <div className="app-form-floatbar">
          <div className="app-form-floatbar__actions">
            <Button icon={<UnorderedListOutlined />} onClick={() => setFullWorkbook(false)}>Detailed view</Button>
            {!readOnly && (pricing.draft ? (
              <>
                <Button icon={<SaveOutlined />} onClick={onUpdateFromPricing}>Update draft</Button>
                <Button type="primary" icon={<SendOutlined />} disabled={result.errors > 0} onClick={onSubmit}>Submit for approval</Button>
              </>
            ) : (
              <Button type="primary" icon={<FileAddOutlined />} disabled={result.errors > 0} onClick={() => { onCreate(); setFullWorkbook(false) }}>Create draft rate sheet</Button>
            ))}
          </div>
        </div>
      </>
    )
  }

  // ---- Detailed view — single read-only copy of the final rate sheet --------
  return (
    <>
      <RateSheetDetail rn={rn} draft={pricing.draft} preparedBy={preparedBy} wording={wording}
        canCreate={!readOnly} onCreate={onCreate} preview={preview} setPreview={setPreview} />
      <div className="app-form-floatbar">
        <Button icon={<TableOutlined />} onClick={() => setFullWorkbook(true)}>Open full workbook</Button>
        <div className="app-form-floatbar__actions">
          {pricing.draft && (
            <Button icon={<EyeOutlined />} onClick={() => setPreview(true)}>Preview</Button>
          )}
          {pricing.draft && !readOnly && (
            <Button type="primary" icon={<SendOutlined />} disabled={result.errors > 0} onClick={onSubmit}>Submit for approval</Button>
          )}
        </div>
      </div>
    </>
  )
}

// --- Detailed view · read-only final rate sheet -----------------------------
function RateSheetDetail({
  rn, draft, preparedBy, wording, canCreate, onCreate, preview, setPreview,
}: {
  rn: RenewalCase
  draft: RenDraftRateSheet | undefined
  preparedBy: string
  wording: RenDraftRateSheet['wording']
  canCreate: boolean
  onCreate: () => void
  preview: boolean
  setPreview: (v: boolean) => void
}) {
  if (!draft) {
    return (
      <FormSection wide title="Rate sheet"
        description="The final rate sheet, as it will be sent for approval. Build and price it in the full workbook, then create the draft to see the read-only copy here.">
        <Result
          icon={<FileAddOutlined style={{ color: '#2b6cb0' }} />}
          title="No rate sheet yet"
          subTitle="Create the draft rate sheet from the full workbook — a read-only final copy will appear here to review before you submit it for approval."
          extra={canCreate && (
            <Button type="primary" icon={<FileAddOutlined />} onClick={onCreate}>Create draft rate sheet</Button>
          )}
        />
      </FormSection>
    )
  }

  return (
    <FormSection wide title="Rate sheet — final copy"
      description="A read-only copy of the final rate sheet, exactly as it will be sent for approval. Build or adjust it in the full workbook.">
      {/* Document header */}
      <div style={{ paddingBottom: 12, borderBottom: '1px solid #f0f0f0', marginBottom: 16 }}>
        <Title level={5} style={{ margin: 0 }}>Rate sheet · {draft.rsId}</Title>
        <Text type="secondary">Revision {draft.revision}</Text>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, marginBottom: 20 }}>
        <ReadField label="Coverage" value={wording.coverage} />
        <ReadField label="Validity" value={wording.validity} />
      </div>

      <Descriptions size="small" column={{ xs: 1, sm: 2 }} bordered
        items={[
          { key: 'rs', label: 'Rate sheet', children: `${draft.rsId} · rev ${draft.revision}` },
          { key: 'opt', label: 'Selected option', children: draft.optionName },
          { key: 'acct', label: 'Account / renewal', children: `${rn.code} · ${formatDate(draft.renewalPeriod.from)} – ${formatDate(draft.renewalPeriod.to)}` },
          { key: 'prep', label: 'Prepared by', children: `${preparedBy} · Actuarial Analyst` },
          { key: 'prin', label: 'Principal rate', children: `${peso(draft.principalCurrent)} → ${peso(draft.principalProposed)}` },
          { key: 'dep', label: 'Dependent rate', children: `${peso(draft.dependentCurrent)} → ${peso(draft.dependentProposed)}` },
          { key: 'pct', label: 'Overall change', children: signedPct(draft.overallPct) },
          { key: 'total', label: 'Proposed account value (before VAT)', children: peso(draft.total) },
        ]} />

      <Text strong style={{ display: 'block', margin: '16px 0 8px' }}>Payment modes (total group, before VAT)</Text>
      <Table size="small" pagination={false} rowKey="mode" style={{ maxWidth: 420 }}
        dataSource={[
          { mode: 'Annual', amt: draft.paymentModes.annual },
          { mode: 'Semi-annual', amt: draft.paymentModes.semiAnnual },
          { mode: 'Quarterly', amt: draft.paymentModes.quarterly },
        ]}
        columns={[{ title: 'Mode', dataIndex: 'mode' }, { title: 'Per payment', dataIndex: 'amt', align: 'right', render: (v: number) => peso(v) }]} />
      <Paragraph type="secondary" style={{ fontSize: 12, marginTop: 8 }}>
        VAT is applied separately at output; payment-mode factors are explicit, not a division of the annual total.
      </Paragraph>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, margin: '8px 0 20px' }}>
        <ReadField label="Benefits & conditions" value={wording.conditions} />
        <ReadField label="Exclusions & remarks" value={wording.remarks} />
      </div>

      <Text strong>Linked marked renewal SOB (rev {draft.revision} — same authoritative records)</Text>
      <Table size="small" pagination={false} rowKey="benefit" style={{ marginTop: 8 }} dataSource={draft.sob}
        columns={[
          { title: 'Benefit', dataIndex: 'benefit' },
          { title: 'Current', dataIndex: 'current', width: 160 },
          { title: 'Renewal', dataIndex: 'renewal', width: 160 },
          { title: 'Change', dataIndex: 'change', width: 120, render: (v: string) => <Tag color={v === 'Unchanged' ? 'default' : 'blue'}>{v}</Tag> },
        ]} />

      {/* Signature */}
      <div style={{ marginTop: 20, display: 'flex', gap: 48, flexWrap: 'wrap' }}>
        <div><Text type="secondary" style={{ fontSize: 12 }}>Prepared by</Text><div>{preparedBy} · Actuarial Analyst</div></div>
        <div><Text type="secondary" style={{ fontSize: 12 }}>Approval</Text><div>Actuarial Supervisor · on submission for review</div></div>
      </div>

      <RenDraftPreview open={preview} onClose={() => setPreview(false)} rn={rn} draft={draft} wording={wording} />
    </FormSection>
  )
}

function ReadField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ marginBottom: 4 }}><Text strong style={{ fontSize: 13 }}>{label}</Text></div>
      <Text type="secondary">{value || '—'}</Text>
    </div>
  )
}

function RenDraftPreview({ open, onClose, rn, draft, wording }: {
  open: boolean; onClose: () => void; rn: RenewalCase
  draft: RenDraftRateSheet; wording: RenDraftRateSheet['wording']
}) {
  const { Paragraph: P } = Typography
  return (
    <Modal open={open} width={680} title={`Draft renewal rate sheet ${draft.rsId} v${draft.revision}`} onCancel={onClose}
      footer={[<Button key="x" onClick={onClose}>Close</Button>]}>
      <div className="rnw-doc">
        <div className="rnw-doc-ribbon">DRAFT — demo only, not a released rate sheet</div>
        <div style={{ padding: 8 }}>
          <P style={{ marginBottom: 4 }}><b>{rn.name}</b> ({rn.code})</P>
          <P style={{ marginBottom: 4 }}>Renewal period {formatDate(draft.renewalPeriod.from)} – {formatDate(draft.renewalPeriod.to)} · {draft.optionName} · {signedPct(draft.overallPct)}</P>
          <P style={{ marginBottom: 4 }}>Principal {peso(draft.principalCurrent)} → {peso(draft.principalProposed)} · Dependent {peso(draft.dependentCurrent)} → {peso(draft.dependentProposed)}</P>
          <P style={{ marginBottom: 4 }}>Proposed account value (before VAT): {peso(draft.total)}</P>
          <P type="secondary" style={{ fontSize: 13 }}>{wording.coverage}</P>
          <P type="secondary" style={{ fontSize: 13 }}>{wording.validity}</P>
          <P type="secondary" style={{ fontSize: 13 }}>{wording.conditions}</P>
          {wording.remarks && <P type="secondary" style={{ fontSize: 13 }}>Remarks: {wording.remarks}</P>}
        </div>
      </div>
    </Modal>
  )
}
