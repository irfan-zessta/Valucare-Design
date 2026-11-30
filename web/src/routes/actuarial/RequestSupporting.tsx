// ===========================================================================
// Request supporting panel — supporting Documents for the request, available on
// every Actuarial work area without leaving the request. Documents can be viewed
// and downloaded; since this is a prototype, each file is generated on the fly
// from the document's details.
// ===========================================================================
import { Button, Empty, List, Tag, Typography } from 'antd'
import { DownloadOutlined, EyeOutlined, FileTextOutlined } from '@ant-design/icons'
import { FormSection } from '../../components/ui/FormSection'
import { formatDateTime } from '../../lib/format'
import type { Case, CaseDocument } from '../../domain/types'

const { Text } = Typography

// Build a readable stand-in file for a prototype document.
function documentContent(c: Case, d: CaseDocument): string {
  return [
    d.name,
    '='.repeat(d.name.length),
    '',
    `Request:      ${c.company.name}`,
    `Kind:         ${d.kind}`,
    `Version:      v${d.version}`,
    `Provided by:  ${d.providedBy}`,
    `Uploaded:     ${formatDateTime(d.uploadedAt)}`,
    d.comment ? `Comment:      ${d.comment}` : '',
    '',
    d.simulated
      ? 'This is a simulated sample document generated for the prototype.'
      : 'Prototype document — contents are generated from the request record.',
  ]
    .filter(Boolean)
    .join('\n')
}

function fileNameFor(d: CaseDocument): string {
  const base = d.name.replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '')
  return base.toLowerCase().endsWith('.txt') ? base : `${base}.txt`
}

function Documents({ c }: { c: Case }) {
  if (!c.documents.length) {
    return <Empty description="No supporting documents on this request yet." image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  const view = (d: CaseDocument) => {
    const blob = new Blob([documentContent(c, d)], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank', 'noopener,noreferrer')
    // Revoke after a tick so the opened tab has time to load the resource.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const download = (d: CaseDocument) => {
    const blob = new Blob([documentContent(c, d)], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileNameFor(d)
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <List
      size="small"
      dataSource={c.documents}
      renderItem={(d) => (
        <List.Item
          actions={[
            <Button key="view" type="link" size="small" icon={<EyeOutlined />} onClick={() => view(d)}>View</Button>,
            <Button key="download" type="link" size="small" icon={<DownloadOutlined />} onClick={() => download(d)}>Download</Button>,
          ]}
        >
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
