// ===========================================================================
// Rate sheet & versions panel — the bottom card on the Review & Approval area.
// It replaces the generic "Supporting documents" card there with what the
// request actually carries at this stage: the list of rate-sheet versions (one
// row per create / revise, newest first, the current one tagged with its
// lifecycle state) and the decision history (every approve / return, with
// reason). Older drafts created before version tracking fall back to a single
// synthesised row from the current draft.
// ===========================================================================
import { Empty, List, Tag, Timeline, Typography } from 'antd'
import { FormSection } from '../../components/ui/FormSection'
import { formatDateTime } from '../../lib/format'
import { ensureActuarial } from '../../domain/actuarial'
import { appendVersion, ensurePricing } from '../../domain/actuarialPricing'
import type { Case } from '../../domain/types'
import { peso } from './areas/pricing/pricingShared'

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

  return (
    <FormSection wide title="Rate sheet & versions"
      description="Every version of the rate sheet for this request, newest first. The current version carries its approval state.">
      <List
        size="small"
        dataSource={versions}
        renderItem={(v) => {
          const isLatest = v.revision === latestRev
          return (
            <List.Item>
              <List.Item.Meta
                title={
                  <span>
                    {v.rsId} · rev {v.revision}
                    {isLatest
                      ? <Tag color={tag.color} style={{ marginLeft: 8 }}>{tag.label}</Tag>
                      : <Tag style={{ marginLeft: 8 }}>{v.event === 'created' ? 'Created' : 'Revised'}</Tag>}
                    {isLatest && <Tag color="blue" style={{ marginLeft: 4 }}>Current</Tag>}
                  </span>
                }
                description={
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {v.preparedBy || a.assignedAnalystName || '—'} · Actuarial Analyst · {v.headcount.toLocaleString()} heads · {peso(v.total)} (before VAT) · {formatDateTime(v.at)}
                  </Text>
                }
              />
            </List.Item>
          )
        }}
      />

      <Text strong style={{ display: 'block', marginTop: 20 }}>Decision history</Text>
      {approvals.length === 0 ? (
        <Text type="secondary" style={{ fontSize: 13 }}>No decisions recorded yet — awaiting first review.</Text>
      ) : (
        <Timeline style={{ marginTop: 12 }}
          items={approvals.map((ap) => ({
            color: ap.decision === 'approved' ? 'green' : 'orange',
            children: (
              <div>
                <Tag color={ap.decision === 'approved' ? 'green' : 'orange'}>{ap.decision === 'approved' ? 'Approved' : 'Returned'}</Tag>
                <Text>{ap.by} · {ap.role}</Text>
                <div style={{ fontSize: 12, color: '#8c93a0' }}>{formatDateTime(ap.at)} · rev {ap.revision}</div>
                {ap.reason && <div style={{ fontSize: 13, marginTop: 2 }}>Reason: {ap.reason}</div>}
              </div>
            ),
          }))} />
      )}
    </FormSection>
  )
}
