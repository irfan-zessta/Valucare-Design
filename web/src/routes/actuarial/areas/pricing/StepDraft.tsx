// ===========================================================================
// Pricing step 5 — Create draft rate sheet.
// Before a draft exists: an explainer + "Create draft rate sheet" (blocked when
// the pricing has unresolved errors). After: a document-style editor with
// editable wording, the plan tables, payment modes, the linked Schedule of
// Benefits, stale-detection against the live pricing, and Save / Preview /
// Submit for review.
// ===========================================================================
import { useEffect, useState } from 'react'
import { Alert, Button, Input, Modal, Result, Space, Table, Tag, Typography } from 'antd'
import { EyeOutlined, FileAddOutlined, SaveOutlined, SendOutlined } from '@ant-design/icons'
import { FormSection } from '../../../../components/ui/FormSection'
import { pricingSignature, type DraftRateSheet, type DraftRateSheetRow } from '../../../../domain/actuarialPricing'
import { formatDateTime } from '../../../../lib/format'
import { peso, peso2, type PricingStepProps } from './pricingShared'

const { Text, Paragraph, Title } = Typography

type Wording = DraftRateSheet['wording']

interface Props extends PricingStepProps {
  preparedBy: string
  onCreate: () => void
  onUpdateFromPricing: () => void
  onSaveWording: (w: Wording) => void
  onSubmit: (w: Wording) => void
}

export function StepDraft(props: Props) {
  const { c, pricing, result, readOnly, preparedBy, onCreate, onUpdateFromPricing, onSaveWording, onSubmit } = props
  const draft = pricing.draft
  const [preview, setPreview] = useState(false)
  const [wording, setWording] = useState<Wording>(draft?.wording ?? { coverage: '', validity: '', conditions: '', remarks: '' })

  // Re-sync the local wording when a new draft is created / refreshed.
  useEffect(() => { if (draft) setWording(draft.wording) }, [draft?.revision, draft?.rsId]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Before a draft exists ----------------------------------------------
  if (!draft) {
    return (
      <FormSection wide title="Create draft rate sheet"
        description="Create the draft rate sheet from the current pricing. This saves a real draft version — a document you can edit, preview and submit for review.">
        {result.errors > 0 && (
          <Alert type="error" showIcon style={{ marginBottom: 16 }}
            message="Resolve pricing errors first"
            description={`The pricing has ${result.errors} plan row(s) with no reference rate. Fix the plan MBLs in Inputs & Benefits before creating a draft rate sheet.`} />
        )}
        <Result
          icon={<FileAddOutlined style={{ color: '#2b6cb0' }} />}
          title="No draft rate sheet yet"
          subTitle="A draft captures a rate-sheet reference + revision, the source pricing version, editable quotation wording, and a matching Schedule of Benefits. It is distinct from a preview."
          extra={!readOnly && (
            <Button type="primary" icon={<FileAddOutlined />} disabled={result.errors > 0} onClick={onCreate}>
              Create draft rate sheet
            </Button>
          )}
        />
      </FormSection>
    )
  }

  // ---- A draft exists ------------------------------------------------------
  const editable = !readOnly
  const stale = pricingSignature(result) !== draft.signature
  const principalRows = draft.rows.filter((r) => r.type === 'Principal')
  const dependentRows = draft.rows.filter((r) => r.type === 'Dependent')

  const planCols = [
    { title: 'Plan', render: (_: unknown, r: DraftRateSheetRow) => r.type === 'Principal' ? `${r.plan} · ${r.ageCat}` : r.plan },
    { title: 'Headcount', dataIndex: 'count', align: 'right' as const },
    { title: 'Annual before VAT', align: 'right' as const, render: (_: unknown, r: DraftRateSheetRow) => peso2(r.annualBeforeVat) },
    { title: 'VAT', align: 'right' as const, render: (_: unknown, r: DraftRateSheetRow) => peso2(r.vat) },
    { title: 'Annual incl VAT', align: 'right' as const, render: (_: unknown, r: DraftRateSheetRow) => peso2(r.annualInclVat) },
  ]

  return (
    <FormSection wide title="Draft rate sheet"
      description="This is the saved draft rate sheet. Edit the wording, preview it, save your changes, and submit it for review when ready.">
      <Tag color="gold" style={{ marginBottom: 12 }}>DRAFT — illustrative, not an approved rate sheet</Tag>

      {stale && (
        <Alert type="warning" showIcon style={{ marginBottom: 16 }}
          message="Pricing changed since this draft was prepared"
          description={
            <Space direction="vertical">
              <span>The draft below still shows the figures captured at revision {draft.revision}. Update it to match the current workbook, or submit the draft as prepared.</span>
              {editable && <Button size="small" onClick={onUpdateFromPricing}>Update draft from current pricing</Button>}
            </Space>
          } />
      )}

      {/* Document header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, paddingBottom: 12, borderBottom: '1px solid #f0f0f0', marginBottom: 16 }}>
        <div>
          <Title level={5} style={{ margin: 0 }}>Rate sheet · {draft.rsId}</Title>
          <Text type="secondary">Revision {draft.revision}</Text>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div>{c.company.name}</div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Request {c.quotation.requestRef ?? c.id} · Prepared {formatDateTime(draft.createdAt)} by {draft.preparedBy || preparedBy}
          </Text>
        </div>
      </div>
      <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 16 }}>
        Prepared from pricing version {draft.signature.slice(0, 10)}… — {stale ? 'superseded by newer pricing' : 'matches current pricing'}
      </Text>

      {/* Editable wording */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, marginBottom: 20 }}>
        <WordingField label="Coverage & validity" value={wording.coverage} disabled={!editable}
          onChange={(v) => setWording((w) => ({ ...w, coverage: v }))} />
        <WordingField label="Validity" value={wording.validity} disabled={!editable}
          onChange={(v) => setWording((w) => ({ ...w, validity: v }))} />
      </div>

      {/* Plan tables */}
      <Text strong>Principal plans</Text>
      <Table<DraftRateSheetRow> rowKey={(r) => `p-${r.plan}-${r.ageCat}`} size="small" pagination={false}
        style={{ margin: '8px 0 16px' }} dataSource={principalRows} columns={planCols} />
      <Text strong>Dependent plans</Text>
      <Table<DraftRateSheetRow> rowKey={(r) => `d-${r.plan}`} size="small" pagination={false}
        style={{ margin: '8px 0 16px' }} dataSource={dependentRows} columns={planCols} />

      {/* Payment modes */}
      <Text strong>Payment modes (total group, before VAT)</Text>
      <Table
        rowKey="mode" size="small" pagination={false} style={{ margin: '8px 0 16px', maxWidth: 420 }}
        dataSource={[
          { mode: 'Annual', amt: draft.paymentModes.annual },
          { mode: 'Semi-annual', amt: draft.paymentModes.semiAnnual },
          { mode: 'Quarterly', amt: draft.paymentModes.quarterly },
        ]}
        columns={[
          { title: 'Mode', dataIndex: 'mode' },
          { title: 'Per payment', dataIndex: 'amt', align: 'right', render: (v: number) => peso(v) },
        ]}
      />
      <Paragraph type="secondary" style={{ fontSize: 12 }}>
        VAT is applied separately at output; payment-mode factors are explicit, not a division of the annual total.
      </Paragraph>

      {/* Benefits & conditions */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, margin: '8px 0 20px' }}>
        <WordingField label="Benefits & conditions" value={wording.conditions} disabled={!editable}
          onChange={(v) => setWording((w) => ({ ...w, conditions: v }))} />
        <WordingField label="Exclusions & remarks" value={wording.remarks} disabled={!editable}
          onChange={(v) => setWording((w) => ({ ...w, remarks: v }))} />
      </div>

      {/* Linked SOB */}
      <Text strong>Linked Schedule of Benefits (rev {draft.revision} — same authoritative records)</Text>
      <Table
        rowKey="id" size="small" pagination={false} style={{ marginTop: 8 }}
        dataSource={draft.sob}
        columns={[
          { title: 'ID', dataIndex: 'id', width: 60 },
          { title: 'Benefit', dataIndex: 'name' },
          { title: 'Requested', dataIndex: 'requested' },
          { title: 'Treatment', dataIndex: 'treatment' },
          { title: 'Change', render: (_: unknown, b) => b.changed ? <Tag color="gold">Changed</Tag> : <Tag>Same</Tag> },
        ]}
      />

      {/* Signature */}
      <div style={{ marginTop: 20, display: 'flex', gap: 48, flexWrap: 'wrap' }}>
        <div><Text type="secondary" style={{ fontSize: 12 }}>Prepared by</Text><div>{draft.preparedBy || preparedBy} · Actuarial Analyst</div></div>
        <div><Text type="secondary" style={{ fontSize: 12 }}>Approval</Text><div>Actuarial Supervisor · on submission for review</div></div>
      </div>

      {/* Actions */}
      {editable ? (
        <div style={{ marginTop: 20, display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Button icon={<EyeOutlined />} onClick={() => setPreview(true)}>Preview</Button>
          <Button icon={<SaveOutlined />} onClick={() => onSaveWording(wording)}>Save draft</Button>
          <Button type="primary" icon={<SendOutlined />} disabled={result.errors > 0} onClick={() => onSubmit(wording)}>
            Submit for review ›
          </Button>
        </div>
      ) : (
        <Alert style={{ marginTop: 20 }} type="info" showIcon message="This version is protected — it has been submitted or beyond." />
      )}

      {/* Preview modal */}
      <Modal open={preview} onCancel={() => setPreview(false)} footer={null} width={820}
        title={`Draft rate sheet & Schedule of Benefits — ${draft.rsId}`}>
        <Tag color="gold" style={{ marginBottom: 12 }}>DRAFT — illustrative sample</Tag>
        <Table<DraftRateSheetRow> rowKey={(r) => `pv-${r.plan}-${r.type}-${r.ageCat}`} size="small" pagination={false}
          dataSource={draft.rows} columns={[
            { title: 'Type', dataIndex: 'type' },
            { title: 'Plan', dataIndex: 'plan' },
            { title: 'Age cat', dataIndex: 'ageCat' },
            { title: 'Heads', dataIndex: 'count', align: 'right' },
            { title: 'Annual b/VAT', align: 'right', render: (_: unknown, r) => peso2(r.annualBeforeVat) },
            { title: 'VAT', align: 'right', render: (_: unknown, r) => peso2(r.vat) },
            { title: 'Annual +VAT', align: 'right', render: (_: unknown, r) => peso2(r.annualInclVat) },
          ]}
          summary={() => (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} colSpan={3}><Text strong>Group total (before VAT)</Text></Table.Summary.Cell>
              <Table.Summary.Cell index={3} align="right"><Text strong>{draft.headcount}</Text></Table.Summary.Cell>
              <Table.Summary.Cell index={4} colSpan={3} align="right"><Text strong>{peso(draft.total)}</Text></Table.Summary.Cell>
            </Table.Summary.Row>
          )} />
      </Modal>
    </FormSection>
  )
}

function WordingField({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <div>
      <div style={{ marginBottom: 4 }}><Text strong style={{ fontSize: 13 }}>{label}</Text></div>
      <Input.TextArea rows={3} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}
