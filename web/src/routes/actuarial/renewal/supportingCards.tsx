// ===========================================================================
// Bottom cards for the renewal Actuarial work areas:
//   • RenRequestSupporting — the supporting documents carried on the renewal
//     (Member Data / claims / CCD reports + any generated rate sheet / SOB),
//     available on every area; each file is generated on the fly for the demo.
//   • RenRateSheetVersions — the rate-sheet version list (newest first, current
//     tagged with its lifecycle state) + the decision history (decking, approve,
//     return, release). Shown on the Approval and Release areas.
// ===========================================================================
import { useState } from 'react'
import { Button, Descriptions, Empty, List, Modal, Space, Tag, Timeline, Typography } from 'antd'
import { DownloadOutlined, EyeOutlined, FileTextOutlined } from '@ant-design/icons'
import { FormSection } from '../../../components/ui/FormSection'
import { formatDate, formatDateTime } from '../../../lib/format'
import type { RenewalCase, RenewalDocument } from '../../../domain/renewal'
import { ensureRenActuarial } from '../../../domain/renewalActuarial'
import {
  appendRenVersion, ensureRenPricing, type RenRateSheetVersion,
} from '../../../domain/renewalActuarialPricing'
import { peso, pct } from './pricing/renPricingShared'

const { Text } = Typography

// --- Supporting documents ---------------------------------------------------
function docContent(rn: RenewalCase, d: RenewalDocument): string {
  return [
    d.name,
    '='.repeat(d.name.length),
    '',
    `Account:   ${rn.name} (${rn.code})`,
    `Kind:      ${d.kind}`,
    `Generated: ${formatDateTime(d.at)}`,
    '',
    d.sample
      ? 'SAMPLE — demo only, generated from the renewal record. Not a real document.'
      : 'Prototype document — contents are generated from the renewal record.',
  ].join('\n')
}

export function RenRequestSupporting({ rn }: { rn: RenewalCase }) {
  const docs = rn.documents
  const view = (d: RenewalDocument) => {
    const blob = new Blob([docContent(rn, d)], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank', 'noopener,noreferrer')
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
  const download = (d: RenewalDocument) => {
    const blob = new Blob([docContent(rn, d)], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${rn.code}-${d.name.replace(/[^\w.-]+/g, '_')}.txt`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <FormSection wide title="Supporting documents">
      {docs.length ? (
        <List
          size="small"
          dataSource={docs}
          renderItem={(d) => (
            <List.Item actions={[
              <Button key="view" type="link" size="small" icon={<EyeOutlined />} onClick={() => view(d)}>View</Button>,
              <Button key="dl" type="link" size="small" icon={<DownloadOutlined />} onClick={() => download(d)}>Download</Button>,
            ]}>
              <List.Item.Meta
                avatar={<FileTextOutlined style={{ fontSize: 18, color: '#8c8c8c' }} />}
                title={<span>{d.name} {d.sample && <Tag>Sample</Tag>}</span>}
                description={<Text type="secondary" style={{ fontSize: 12 }}>{d.kind} · {formatDateTime(d.at)}</Text>}
              />
            </List.Item>
          )}
        />
      ) : (
        <Empty description="No supporting documents on this renewal yet." image={Empty.PRESENTED_IMAGE_SIMPLE} />
      )}
    </FormSection>
  )
}

// --- Rate-sheet versions + decision history ---------------------------------
function statusTag(status: string): { label: string; color: string } {
  switch (status) {
    case 'for-approval': return { label: 'Submitted for approval', color: 'gold' }
    case 'approved': return { label: 'Approved', color: 'green' }
    case 'released': return { label: 'Released', color: 'green' }
    default: return { label: 'Draft', color: 'default' }
  }
}

export function RenRateSheetVersions({ rn }: { rn: RenewalCase }) {
  const a = ensureRenActuarial(rn)
  const pricing = ensureRenPricing(rn)
  const draft = pricing.draft
  const approvals = a.approvals ?? []
  const [viewRev, setViewRev] = useState<number | null>(null)

  if (!draft) {
    return (
      <FormSection wide title="Rate sheet & versions">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="No rate sheet drafted yet — it appears here once the analyst creates one in Pricing & Rate Sheet." />
      </FormSection>
    )
  }

  const stored = pricing.versions ?? []
  const versions = (stored.length ? stored : appendRenVersion(undefined, draft))
    .slice().sort((x, y) => y.revision - x.revision)
  const latestRev = versions[0]?.revision
  const tag = statusTag(a.status)
  const viewed = versions.find((v) => v.revision === viewRev)

  function rowTag(v: RenRateSheetVersion, isLatest: boolean) {
    if (isLatest) return <Tag color={tag.color}>{tag.label}</Tag>
    return <Tag>{v.event === 'created' ? 'Created' : 'Revised'}</Tag>
  }

  const decisionLabel: Record<string, { label: string; color: string }> = {
    decked: { label: 'Decked for pricing', color: 'magenta' },
    'decking-returned': { label: 'Decking returned', color: 'orange' },
    approved: { label: 'Approved', color: 'green' },
    returned: { label: 'Returned', color: 'orange' },
    released: { label: 'Sent to Sales', color: 'blue' },
  }

  return (
    <FormSection wide title="Rate sheet & versions"
      description="Every version of the renewal rate sheet, newest first. The current version carries its approval state.">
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
                <Tag>{v.optionId === 'enhancement' ? 'Enhancement' : 'Status quo'}</Tag>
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
        <Text type="secondary" style={{ fontSize: 13 }}>No decisions recorded yet.</Text>
      ) : (
        <Timeline style={{ marginTop: 12 }}
          items={approvals.map((ap) => {
            const meta = decisionLabel[ap.decision] ?? { label: ap.decision, color: 'default' }
            return {
              color: meta.color,
              children: (
                <div>
                  <Tag color={meta.color}>{meta.label}{ap.level ? ` · L${ap.level}` : ''}</Tag>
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

      <Modal open={viewRev !== null} width={620}
        title={viewed ? `Rate sheet v${viewed.revision} · ${viewed.optionId === 'enhancement' ? 'Enhancement' : 'Status quo'} · issued ${formatDateTime(viewed.at)}` : 'Rate sheet'}
        onCancel={() => setViewRev(null)}
        footer={[<Button key="close" onClick={() => setViewRev(null)}>Close</Button>]}>
        {viewed && (
          <Descriptions size="small" column={1} bordered
            items={[
              { key: 'rs', label: 'Rate sheet', children: `${viewed.rsId} · rev ${viewed.revision}` },
              { key: 'opt', label: 'Option', children: viewed.optionId === 'enhancement' ? 'Requested enhancement' : 'Status quo' },
              { key: 'prep', label: 'Prepared by', children: `${viewed.preparedBy || a.assignedAnalystName || '—'} · Actuarial Analyst` },
              { key: 'heads', label: 'Group headcount', children: viewed.headcount.toLocaleString() },
              { key: 'pct', label: 'Overall change', children: pct(viewed.overallPct) },
              { key: 'total', label: 'Proposed account value (before VAT)', children: peso(viewed.total) },
              { key: 'at', label: 'Issued', children: formatDate(viewed.at) },
            ]} />
        )}
      </Modal>
    </FormSection>
  )
}
