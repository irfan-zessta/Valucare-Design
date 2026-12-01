// ===========================================================================
// Rate sheet & versions panel — the bottom card on the Review & Approval area.
// It replaces the generic "Supporting documents" card there with what the
// request actually carries at this stage: the list of rate-sheet versions (one
// row per create / revise, newest first, the current one tagged with its
// lifecycle state) and the decision history (every approve / return, with
// reason). Older drafts created before version tracking fall back to a single
// synthesised row from the current draft.
// ===========================================================================
import { useState } from 'react'
import { Button, Descriptions, Empty, Modal, Space, Table, Tag, Timeline, Typography } from 'antd'
import { EyeOutlined } from '@ant-design/icons'
import { FormSection } from '../../components/ui/FormSection'
import { formatDateTime } from '../../lib/format'
import { ensureActuarial } from '../../domain/actuarial'
import { appendVersion, ensurePricing, type DraftRateSheetRow, type RateSheetVersion } from '../../domain/actuarialPricing'
import type { Case } from '../../domain/types'
import { peso, peso2 } from './areas/pricing/pricingShared'

const { Text } = Typography

// A short label + colour for the latest version's lifecycle state.
function statusTag(status: string): { label: string; color: string } {
  switch (status) {
    case 'for-approval': return { label: 'Submitted for approval', color: 'gold' }
    case 'approved': return { label: 'Approved', color: 'green' }
    case 'released': return { label: 'Released', color: 'green' }
    default: return { label: 'Draft', color: 'default' }
  }
}

export function RateSheetVersions({ c }: { c: Case }) {
  const a = ensureActuarial(c)
  const pricing = ensurePricing(c)
  const draft = pricing.draft
  const approvals = a.approvals ?? []
  // The version row the reviewer is currently viewing (opens the sheet pop-up).
  const [viewRev, setViewRev] = useState<number | null>(null)

  if (!draft) {
    return (
      <FormSection wide title="Rate sheet & versions">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No rate sheet drafted yet — it appears here once the analyst creates one in Pricing & Rate Sheet." />
      </FormSection>
    )
  }

  // Prefer the stored version history; fall back to a single row synthesised
  // from the current draft for requests that predate version tracking.
  const stored = pricing.versions ?? []
  const versions = (stored.length ? stored : appendVersion(undefined, draft))
    .slice()
    .sort((x, y) => y.revision - x.revision) // newest first
  const latestRev = versions[0]?.revision
  const tag = statusTag(a.status)
  const viewed = versions.find((v) => v.revision === viewRev)

  // Full line detail is retained only for the current revision (the live draft);
  // superseded rows show their summary snapshot.
  const planCols = [
    { title: 'Type', dataIndex: 'type', width: 100 },
    { title: 'Plan', render: (_: unknown, r: DraftRateSheetRow) => (r.type === 'Principal' ? `${r.plan} · ${r.ageCat}` : r.plan) },
    { title: 'Heads', dataIndex: 'count', align: 'right' as const, width: 90 },
    { title: 'Annual before VAT', align: 'right' as const, render: (_: unknown, r: DraftRateSheetRow) => peso2(r.annualBeforeVat) },
    { title: 'Annual incl VAT', align: 'right' as const, render: (_: unknown, r: DraftRateSheetRow) => peso2(r.annualInclVat) },
  ]

  // Short label for a row's state — the current one carries its lifecycle state,
  // older ones are marked created / revised.
  function rowTag(v: RateSheetVersion, isLatest: boolean) {
    if (isLatest) return <Tag color={tag.color}>{tag.label}</Tag>
    return <Tag>{v.event === 'created' ? 'Created' : 'Revised'}</Tag>
  }

  return (
    <FormSection wide title="Rate sheet & versions"
      description="Every version of the rate sheet for this request, newest first. The current version carries its approval state.">
      <Space orientation="vertical" size="small" style={{ display: 'flex' }}>
        {versions.map((v) => {
          const isLatest = v.revision === latestRev
          return (
            <div key={`${v.rsId}-${v.revision}`} className="app-decision-row"
              style={{ border: '1px solid #f0f0f0', borderRadius: 8, padding: '8px 12px' }}>
              <Space wrap>
                <strong>Rate sheet v{v.revision}</strong>
                {rowTag(v, isLatest)}
                {isLatest && <Tag color="blue">Current</Tag>}
                <Text type="secondary" style={{ fontSize: 12 }}>
                  issued {formatDateTime(v.at)} by {v.preparedBy || a.assignedAnalystName || 'Actuarial'}
                </Text>
              </Space>
              <Space>
                <Button size="small" icon={<EyeOutlined />} onClick={() => setViewRev(v.revision)}>View</Button>
              </Space>
            </div>
          )
        })}
      </Space>

      <Text strong style={{ display: 'block', marginTop: 20 }}>Decision history</Text>
      {approvals.length === 0 ? (
        <Text type="secondary" style={{ fontSize: 13 }}>No decisions recorded yet — awaiting first review.</Text>
      ) : (
        <Timeline style={{ marginTop: 12 }}
          items={approvals.map((ap) => {
            const color = ap.decision === 'approved' ? 'green' : ap.decision === 'released' ? 'blue' : 'orange'
            const label = ap.decision === 'approved' ? 'Approved' : ap.decision === 'released' ? 'Sent to Sales' : 'Returned'
            return {
              color,
              children: (
                <div>
                  <Tag color={color}>{label}</Tag>
                  <Text>{ap.by} · {ap.role}</Text>
                  <div style={{ fontSize: 12, color: '#8c93a0' }}>
                    {formatDateTime(ap.at)} · rev {ap.revision}
                    {ap.decision === 'released' && ap.rateSheetVersion != null ? ` · rate sheet v${ap.rateSheetVersion}` : ''}
                  </div>
                  {ap.reason && <div style={{ fontSize: 13, marginTop: 2 }}>Reason: {ap.reason}</div>}
                </div>
              ),
            }
          })} />
      )}

      {/* Rate-sheet viewer — full line detail for the current revision; a summary
          snapshot for superseded ones (only the current draft keeps its rows). */}
      <Modal
        open={viewRev !== null}
        width={viewed && viewed.revision === latestRev ? 1100 : 560}
        title={viewed ? `Rate sheet v${viewed.revision} · ${viewed.revision === latestRev ? tag.label : viewed.event === 'created' ? 'Created' : 'Revised'} · issued ${formatDateTime(viewed.at)} by ${viewed.preparedBy || a.assignedAnalystName || 'Actuarial'}` : 'Rate sheet'}
        onCancel={() => setViewRev(null)}
        footer={[<Button key="close" onClick={() => setViewRev(null)}>Close</Button>]}
      >
        {viewed && (
          <>
            <Descriptions size="small" column={1} bordered
              items={[
                { key: 'rs', label: 'Rate sheet', children: `${viewed.rsId} · rev ${viewed.revision}` },
                { key: 'prep', label: 'Prepared by', children: `${viewed.preparedBy || a.assignedAnalystName || '—'} · Actuarial Analyst` },
                { key: 'heads', label: 'Group headcount', children: viewed.headcount.toLocaleString() },
                { key: 'total', label: 'Annual contract value (before VAT)', children: peso(viewed.total) },
                { key: 'at', label: 'Issued', children: formatDateTime(viewed.at) },
              ]} />
            {viewed.revision === latestRev ? (
              <Table<DraftRateSheetRow> rowKey={(r) => `${r.type}-${r.plan}-${r.ageCat}`} size="small" pagination={false}
                style={{ marginTop: 16 }} dataSource={draft.rows} columns={planCols}
                summary={() => (
                  <Table.Summary.Row>
                    <Table.Summary.Cell index={0} colSpan={2}><Text strong>Group total (before VAT)</Text></Table.Summary.Cell>
                    <Table.Summary.Cell index={2} align="right"><Text strong>{draft.headcount}</Text></Table.Summary.Cell>
                    <Table.Summary.Cell index={3} align="right"><Text strong>{peso(draft.total)}</Text></Table.Summary.Cell>
                    <Table.Summary.Cell index={4} />
                  </Table.Summary.Row>
                )} />
            ) : (
              <Text type="secondary" style={{ display: 'block', marginTop: 16, fontSize: 13 }}>
                Line-by-line detail is kept only for the current revision. This superseded version shows its recorded summary.
              </Text>
            )}
          </>
        )}
      </Modal>
    </FormSection>
  )
}
