// ===========================================================================
// Rate sheet & versions panel — the bottom card on the Review & Approval area.
// It replaces the generic "Supporting documents" card there with what the
// request actually carries at this stage: the drafted rate sheet (its current
// revision, who prepared it, headcount + annual value, created / last-updated
// timestamps) and the decision history (every approve / return, with reason).
// ===========================================================================
import { Descriptions, Empty, Tag, Timeline, Typography } from 'antd'
import { FormSection } from '../../components/ui/FormSection'
import { formatDateTime } from '../../lib/format'
import { ensureActuarial } from '../../domain/actuarial'
import { ensurePricing } from '../../domain/actuarialPricing'
import type { Case } from '../../domain/types'
import { peso } from './areas/pricing/pricingShared'

const { Text } = Typography

// A short label + colour for the rate sheet's current lifecycle state.
function statusTag(status: string): { label: string; color: string } {
  switch (status) {
    case 'for-approval': return { label: 'Submitted for approval', color: 'gold' }
    case 'approved': return { label: 'Approved', color: 'green' }
    case 'released': return { label: 'Released', color: 'green' }
    case 'revision':
    case 'pricing': return { label: 'Draft', color: 'default' }
    default: return { label: 'Draft', color: 'default' }
  }
}

export function RateSheetVersions({ c }: { c: Case }) {
  const a = ensureActuarial(c)
  const draft = ensurePricing(c).draft
  const approvals = a.approvals ?? []

  if (!draft) {
    return (
      <FormSection wide title="Rate sheet & versions">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No rate sheet drafted yet — it appears here once the analyst creates one in Pricing & Rate Sheet." />
      </FormSection>
    )
  }

  const tag = statusTag(a.status)

  return (
    <FormSection wide title="Rate sheet & versions">
      <Descriptions size="small" column={2} bordered
        items={[
          { key: 'rs', label: 'Rate sheet', children: <span>{draft.rsId} · rev {draft.revision} <Tag color={tag.color} style={{ marginLeft: 6 }}>{tag.label}</Tag></span> },
          { key: 'prep', label: 'Prepared by', children: `${draft.preparedBy || a.assignedAnalystName || '—'} · Actuarial Analyst` },
          { key: 'heads', label: 'Group headcount', children: draft.headcount.toLocaleString() },
          { key: 'total', label: 'Annual contract value (before VAT)', children: peso(draft.total) },
          { key: 'created', label: 'Created', children: formatDateTime(draft.createdAt) },
          { key: 'updated', label: 'Last updated', children: formatDateTime(draft.updatedAt) },
        ]} />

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
