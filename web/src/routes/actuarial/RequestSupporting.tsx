// ===========================================================================
// Request supporting panel — supporting Documents for the request, available on
// every Actuarial work area without leaving the request.
// ===========================================================================
import { Empty, List, Tag, Typography } from 'antd'
import { FileTextOutlined } from '@ant-design/icons'
import { FormSection } from '../../components/ui/FormSection'
import { formatDateTime } from '../../lib/format'
import type { Case } from '../../domain/types'

const { Text } = Typography

function Documents({ c }: { c: Case }) {
  if (!c.documents.length) {
    return <Empty description="No supporting documents on this request yet." image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }
  return (
    <List
      size="small"
      dataSource={c.documents}
      renderItem={(d) => (
        <List.Item>
          <List.Item.Meta
            avatar={<FileTextOutlined style={{ fontSize: 18, color: '#8c8c8c' }} />}
            title={<span>{d.name} {d.simulated && <Tag>Sample</Tag>}</span>}
            description={
              <Text type="secondary" style={{ fontSize: 12 }}>
                {d.kind} · v{d.version} · {d.providedBy} · {formatDateTime(d.uploadedAt)}
              </Text>
            }
          />
        </List.Item>
      )}
    />
  )
}

export function RequestSupporting({ c }: { c: Case }) {
  return (
    <FormSection wide title="Supporting documents">
      <Documents c={c} />
    </FormSection>
  )
}
