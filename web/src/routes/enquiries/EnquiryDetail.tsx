// ===========================================================================
// Enquiry detail — a premium, action-oriented CRM workspace.
//   • Header: company name + status, reference and created date, with Convert to
//     franchise (primary) and an overflow kebab. Back navigation lives in the
//     published breadcrumb (New Business → this enquiry).
//   • Two columns (60 / 40), centred in a ≈1440px container:
//       – Left (60%): Quick actions, then the Activity timeline.
//       – Right (40%): Enquiry details, Contact information and Notes.
// Converting produces a LEAD (carrying everything forward) and links the two.
// All data and workflows are the existing ones; editing writes through the
// EnquiryProvider's updateEnquiry. There is deliberately NO follow-up feature.
// ===========================================================================
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  App, Alert, Avatar, Button, Card, DatePicker, Descriptions, Drawer, Form,
  Input, Modal, Result, Select, Tag, Timeline, Tooltip, Typography,
} from 'antd'
import {
  ApartmentOutlined,
  ArrowRightOutlined,
  CalendarOutlined, CheckCircleOutlined, CloseCircleOutlined, ContactsOutlined,
  CopyOutlined, EditOutlined, EnvironmentOutlined, FileAddOutlined, FileTextOutlined,
  MailOutlined, MessageOutlined, PhoneOutlined, PlusOutlined, StopOutlined, TeamOutlined, TrophyOutlined, UserOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { useEnquiries, type ActivityInput, type EnquiryEdit } from '../../state/EnquiryProvider'
import { useLeads } from '../../state/LeadProvider'
import { useCases } from '../../state/CaseProvider'
import { useActiveUser } from '../../state/ActiveUserProvider'
import { PageHeader } from '../../components/ui/PageHeader'
import { companyFromLead } from '../../domain/lead'
import { intermediariesForSource } from '../../domain/intermediaries'
import { formatDate } from '../../lib/format'
import type { Enquiry, EnquiryActivity, EnquiryActivityType } from '../../domain/types'
import { consumeFailure } from '../../services/demoFailure'
import { simulate } from '../../services/mockClient'

const { Text, Title, Paragraph } = Typography

const STATUS_TAG: Record<Enquiry['status'], { color: string; label: string }> = {
  new: { color: 'blue', label: 'New' },
  qualified: { color: 'gold', label: 'Qualified' },
  franchised: { color: 'green', label: 'Franchised' },
  lost: { color: 'default', label: 'Lost' },
}

const ACTIVITY_ICON: Record<EnquiryActivityType, ReactNode> = {
  Call: <PhoneOutlined rotate={90} />, Email: <MailOutlined />, Meeting: <TeamOutlined />,
  Message: <MessageOutlined />, Note: <FileTextOutlined />, System: <FileTextOutlined />,
}

/** The four quick actions — each opens the activity form with its type preset. */
const QUICK_ACTIONS: { type: EnquiryActivityType; label: string; icon: ReactNode }[] = [
  { type: 'Call', label: 'Log call', icon: <PhoneOutlined rotate={90} /> },
  { type: 'Email', label: 'Log email', icon: <MailOutlined /> },
  { type: 'Meeting', label: 'Log meeting', icon: <CalendarOutlined /> },
  { type: 'Note', label: 'Add note', icon: <FileTextOutlined /> },
]

/** Next follow-up state — scheduled flag, urgency tone and a relative label. */
function computeFollowUp(dateStr?: string): { scheduled: boolean; tone: 'empty' | 'overdue' | 'today' | 'upcoming'; label: string } {
  if (!dateStr) return { scheduled: false, tone: 'empty', label: '' }
  const diff = dayjs(dateStr).startOf('day').diff(dayjs().startOf('day'), 'day')
  if (diff < 0) { const n = Math.abs(diff); return { scheduled: true, tone: 'overdue', label: `Overdue by ${n} day${n === 1 ? '' : 's'}` } }
  if (diff === 0) return { scheduled: true, tone: 'today', label: 'Due today' }
  return { scheduled: true, tone: 'upcoming', label: diff === 1 ? 'Due tomorrow' : `Due in ${diff} days` }
}

/** Meaningful event title, keyed off the event kind (not the generic type). */
function activityTitle(a: EnquiryActivity): string {
  switch (a.kind) {
    case 'created': return 'Lead created'
    case 'qualified': return 'Marked Qualified'
    case 'franchised': return 'Franchise created'
    case 'converted': return 'Converted to lead'
    case 'lost': return 'Marked lost'
    case 'follow-up': return 'Follow-up updated'
    default: return a.type === 'System' ? 'Update' : a.type
  }
}

/** Timeline dot: a semantic icon, tinted only where it carries real meaning. */
function activityDot(a: EnquiryActivity): { node: ReactNode; tone: string } {
  if (a.kind === 'created') return { node: <FileAddOutlined />, tone: 'neutral' }
  if (a.kind === 'qualified') return { node: <TrophyOutlined />, tone: 'info' }
  if (a.kind === 'franchised' || a.kind === 'converted') return { node: <CheckCircleOutlined />, tone: 'ok' }
  if (a.kind === 'lost') return { node: <CloseCircleOutlined />, tone: 'danger' }
  if (a.kind === 'follow-up') return { node: <CalendarOutlined />, tone: 'info' }
  return { node: ACTIVITY_ICON[a.type], tone: 'neutral' }
}

/** Simulate a persisted save; fails once if the demo failure switch is armed. */
async function saveSim(): Promise<boolean> {
  const fail = consumeFailure()
  const res = await simulate(() => true, { delayMs: 450, fail: fail ? { code: 'save', message: 'Could not save — network error (simulated).' } : undefined })
  return res.ok
}

export default function EnquiryDetail() {
  const { enquiryId = '' } = useParams()
  const { getEnquiry, updateEnquiry, logActivity, markQualified, markFranchised, markLost, scheduleFollowUp, completeFollowUp } = useEnquiries()
  const { createLeadFromEnquiry, getLeadByEnquiry, linkCase } = useLeads()
  const { createCase, getCase } = useCases()
  const { can } = useActiveUser()
  const navigate = useNavigate()
  const { message } = App.useApp()

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [logType, setLogType] = useState<EnquiryActivityType>('Call')
  const [editOpen, setEditOpen] = useState(false)
  const [lostOpen, setLostOpen] = useState(false)
  const [lostForm] = Form.useForm()
  const [followUpOpen, setFollowUpOpen] = useState(false)
  const [followUpForm] = Form.useForm()
  const [qualifying, setQualifying] = useState(false)
  const [converting, setConverting] = useState(false)

  const enquiry = getEnquiry(enquiryId)

  if (!enquiry) {
    return (
      <div className="app-page" style={{ maxWidth: 720 }}>
        <Result status="404" title="Lead not found" subTitle="This lead may have been removed."
          extra={<Button type="primary" onClick={() => navigate('/sales')}>Back to Sales</Button>} />
      </div>
    )
  }

  const tag = STATUS_TAG[enquiry.status]
  const isNew = enquiry.status === 'new'
  const isQualified = enquiry.status === 'qualified'
  const isFranchised = enquiry.status === 'franchised'
  // A lead is still worked (editable, activity-loggable) while new or qualified.
  const isActive = isNew || isQualified
  const canWork = can('enquiries', 'edit')
  const canEdit = isActive && canWork
  const linkedLead = getLeadByEnquiry(enquiry.id)
  // The franchise case that already exists for this lead, if any.
  const franchiseCaseId = linkedLead?.caseId && getCase(linkedLead.caseId) ? linkedLead.caseId : undefined

  function openLog(type: EnquiryActivityType) {
    setLogType(type)
    setDrawerOpen(true)
  }

  // Qualify — the explicit assessment step. It does NOT create anything; it only
  // marks the lead ready to convert. Logging activity never does this on its own.
  async function handleQualify() {
    if (!enquiry || qualifying || !isNew) return
    setQualifying(true)
    const ok = await saveSim()
    if (!ok) {
      setQualifying(false)
      message.error('Could not update the lead (simulated). It is unchanged — retry when ready.')
      return
    }
    markQualified(enquiry.id)
    setQualifying(false)
    message.success('Lead marked as Qualified.')
  }

  // Convert to franchise — creates the franchise record from the qualified lead,
  // links the two, and flips the lead to Franchised. Opening the prefilled form
  // only happens once that record exists. Guarded + idempotent so repeated clicks
  // never create a second franchise: if one is already linked we just open it.
  function openFranchise() {
    if (franchiseCaseId) navigate(`/cases/${franchiseCaseId}/create-franchise`)
  }

  async function handleConvert() {
    if (!enquiry || converting) return
    // Already franchised / linked → open the existing franchise, never re-create.
    if (franchiseCaseId) { openFranchise(); return }
    if (!isQualified) return

    setConverting(true)
    const ok = await saveSim()
    if (!ok) {
      setConverting(false)
      message.error('Could not create the franchise (simulated). Your lead stays Qualified and its details are kept — retry when ready.')
      return
    }
    // Carry the lead forward to the bridge record (idempotent per enquiry)…
    const lead = getLeadByEnquiry(enquiry.id) ?? createLeadFromEnquiry(enquiry)
    // …seed the New Business franchise case with everything prefilled…
    const created = lead.caseId && getCase(lead.caseId) ? getCase(lead.caseId)! : createCase(companyFromLead(lead))
    // …link both records and only now flip the lead to Franchised.
    linkCase(lead.id, created.id)
    markFranchised(enquiry.id, lead.id)
    setConverting(false)
    message.success({
      content: `Franchise ${created.id} created from ${enquiry.companyName}. This lead is now Franchised.`,
      duration: 4,
    })
    navigate(`/cases/${created.id}/create-franchise`)
  }

  // Newest-first, grouped by calendar day (groups and items both descending).
  const dateGroups = useMemo(() => {
    const sorted = [...(enquiry.activities ?? [])].sort((a, b) => (a.at < b.at ? 1 : -1))
    const groups: { date: string; items: EnquiryActivity[] }[] = []
    for (const a of sorted) {
      const date = formatDate(a.at)
      const last = groups[groups.length - 1]
      if (last && last.date === date) last.items.push(a)
      else groups.push({ date, items: [a] })
    }
    return groups
  }, [enquiry.activities])
  const activityCount = enquiry.activities?.length ?? 0
  const fu = computeFollowUp(enquiry.nextFollowUpDate)

  function handleCompleteFollowUp() {
    if (!enquiry) return
    completeFollowUp(enquiry.id)
    message.success('Follow-up marked complete.')
  }

  return (
    <div className="enq-page">
      <PageHeader
        breadcrumb={[{ title: 'Sales' }, { title: 'New Business', to: '/sales' }, { title: enquiry.companyName }]}
        title={
          <span className="enq-title">
            {enquiry.companyName}
            <Tag color={tag.color} className="enq-title__status">{tag.label}</Tag>
          </span>
        }
        supporting={<>{enquiry.id} · Created {formatDate(enquiry.createdAt)}</>}
      />

      {isFranchised && (
        <Alert type="success" showIcon style={{ marginBottom: 20 }}
          title="Franchise created from this lead"
          description={franchiseCaseId
            ? <>This lead became franchise <b>{franchiseCaseId}</b>. Its activity history carries forward — open the franchise to continue New Business.</>
            : 'This lead has been converted to a franchise.'}
          action={franchiseCaseId ? <Button size="small" type="primary" onClick={openFranchise}>Open franchise</Button> : undefined} />
      )}
      {enquiry.status === 'lost' && (
        <Alert type="warning" showIcon style={{ marginBottom: 20 }}
          title="Lead marked lost"
          description={enquiry.lostReason ? `Reason: ${enquiry.lostReason}` : 'No longer being pursued.'} />
      )}

      {/* Lifecycle next action — qualify a new lead, then convert a qualified one. */}
      {isActive && canWork && (
        <div className="rnw-next" style={{ marginBottom: 20 }}>
          <div className="rnw-next__main">
            <span className="rnw-next__eyebrow">Next action</span>
            <b className="rnw-next__sentence">
              {isNew
                ? 'Assess the opportunity, then mark this lead Qualified when it’s ready to pursue.'
                : 'This lead is qualified. Convert it to create the franchise record.'}
            </b>
          </div>
          {isNew ? (
            <Button type="primary" icon={<TrophyOutlined />} loading={qualifying} onClick={handleQualify}>
              Mark as Qualified
            </Button>
          ) : (
            <Button type="primary" icon={<ArrowRightOutlined />} loading={converting} onClick={handleConvert}>
              Convert to franchise
            </Button>
          )}
        </div>
      )}

      {/* Next follow-up — the single next action, tinted by urgency. */}
      {isActive && (fu.scheduled || canEdit) && (
        <Card size="small" className="enq-card" style={{ marginBottom: 20 }}>
          <div className={`enq-followup enq-followup--${fu.tone}`}>
            <span className="enq-followup__icon" aria-hidden><CalendarOutlined /></span>
            <div className="enq-followup__text">
              <div className="enq-followup__label">Next follow-up</div>
              {fu.scheduled ? (
                <div className="enq-followup__detail">
                  <span className="enq-followup__when">{fu.label}</span>
                  <span className="enq-followup__sep">·</span>
                  <span className="enq-followup__date">{formatDate(enquiry.nextFollowUpDate!)}</span>
                  {enquiry.nextFollowUpAction && (
                    <>
                      <span className="enq-followup__sep">·</span>
                      <span className="enq-followup__act">{enquiry.nextFollowUpAction}</span>
                    </>
                  )}
                </div>
              ) : (
                <div className="enq-followup__detail enq-followup__detail--empty">No follow-up scheduled</div>
              )}
            </div>
            {canEdit && (
              <div className="enq-followup__actions">
                {fu.scheduled ? (
                  <>
                    <Button size="small" onClick={() => setFollowUpOpen(true)}>Reschedule</Button>
                    <Button size="small" icon={<CheckCircleOutlined />} onClick={handleCompleteFollowUp}>Mark complete</Button>
                  </>
                ) : (
                  <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => setFollowUpOpen(true)}>Schedule follow-up</Button>
                )}
              </div>
            )}
          </div>
        </Card>
      )}

      <div className="enq-layout">
        {/* Left column (60%): quick actions + activity timeline. */}
        <div className="enq-col">
          {canEdit && (
            <Card title="Quick actions" size="small" className="enq-card">
              <div className="enq-quick" role="group" aria-label="Quick actions">
                {QUICK_ACTIONS.map((a) => (
                  <button key={a.type} type="button" className="enq-quick__tile" onClick={() => openLog(a.type)}>
                    <span className="enq-quick__tile-icon" aria-hidden>{a.icon}</span>
                    <span className="enq-quick__tile-label">{a.label}</span>
                  </button>
                ))}
              </div>
            </Card>
          )}

          <Card
            title="Activity timeline"
            size="small"
            className="enq-card"
            extra={<Text type="secondary" style={{ fontSize: 13 }}>{activityCount} {activityCount === 1 ? 'activity' : 'activities'}</Text>}
          >
            {activityCount === 0 ? (
              <Text type="secondary">No activity yet</Text>
            ) : (
              dateGroups.map((g) => (
                <div key={g.date} className="enq-tl-group">
                  <div className="enq-tl__date">{g.date}</div>
                  <Timeline
                    items={g.items.map((a) => {
                      const dot = activityDot(a)
                      return {
                        icon: <span className={`enq-tl__dot enq-tl__dot--${dot.tone}`}>{dot.node}</span>,
                        content: (
                          <div className="enq-tl__item">
                            <div className="enq-tl__head">
                              <span className="enq-tl__title">{activityTitle(a)}</span>
                              <span className="enq-tl__time">{dayjs(a.at).format('h:mm A')}</span>
                            </div>
                            {a.summary && <div className="enq-tl__desc">{a.summary}</div>}
                            <div className="enq-tl__by">
                              <Avatar size={20} style={{ fontSize: 10, background: '#f0f0f0', color: '#595959' }}>
                                {initials(a.by)}
                              </Avatar>
                              <span>{a.by}</span>
                            </div>
                          </div>
                        ),
                      }
                    })}
                  />
                </div>
              ))
            )}
          </Card>
        </div>

        {/* Right column (40%): details, contact, notes. */}
        <div className="enq-col">
          <Card
            title="Lead details"
            size="small"
            className="enq-card"
            extra={canEdit ? (
              <Tooltip title="Edit details">
                <Button type="text" size="small" icon={<EditOutlined />} aria-label="Edit lead details" onClick={() => setEditOpen(true)} />
              </Tooltip>
            ) : undefined}
          >
            <Descriptions column={1} size="small" colon={false} className="enq-desc"
              items={[
                { key: 'source', label: 'Business source', children: enquiry.businessSource },
                ...(enquiry.businessSource !== 'Direct'
                  ? [{
                      key: 'intermediary',
                      label: `${enquiry.businessSource} name`,
                      children: enquiry.intermediaryName
                        ? <span><ApartmentOutlined style={{ marginInlineEnd: 6, color: '#8c8c8c' }} />{enquiry.intermediaryName}</span>
                        : <Text type="secondary">Not selected</Text>,
                    }]
                  : []),
                { key: 'product', label: 'Product interest', children: enquiry.productType },
                {
                  key: 'address',
                  label: 'Company address',
                  children: formatAddress(enquiry.address)
                    ? <span><EnvironmentOutlined style={{ marginInlineEnd: 6, color: '#8c8c8c' }} />{formatAddress(enquiry.address)}</span>
                    : <Text type="secondary">Not provided</Text>,
                },
              ]} />
          </Card>

          <ContactCard enquiry={enquiry} canEdit={canEdit} onEdit={() => setEditOpen(true)} onCopy={(v) => { navigator.clipboard?.writeText(v).catch(() => {}); message.success('Copied.') }} />

          <Card
            title="Notes"
            size="small"
            className="enq-card"
            extra={canEdit ? (
              <Tooltip title={enquiry.notes ? 'Edit note' : 'Add note'}>
                <Button type="text" size="small" icon={<EditOutlined />} aria-label={enquiry.notes ? 'Edit note' : 'Add note'} onClick={() => setEditOpen(true)} />
              </Tooltip>
            ) : undefined}
          >
            {enquiry.notes ? (
              <Paragraph style={{ marginBottom: 0, whiteSpace: 'pre-wrap' }}>{enquiry.notes}</Paragraph>
            ) : (
              <Text type="secondary">No notes added</Text>
            )}
          </Card>
        </div>
      </div>

      {/* Floating action bar — the lead's primary/secondary actions, pinned near
          the viewport bottom while the user scrolls the workspace. The primary
          action follows the lifecycle: Qualify (new) → Convert (qualified) →
          Open franchise (franchised). */}
      {canWork && (isActive || isFranchised) && (
        <div className="app-form-floatbar">
          <div className="app-form-floatbar__actions">
            {isActive && (
              <Button icon={<StopOutlined />} onClick={() => setLostOpen(true)}>Mark as lost</Button>
            )}
            {isNew && (
              <Button type="primary" icon={<TrophyOutlined />} loading={qualifying} onClick={handleQualify}>
                Mark as Qualified
              </Button>
            )}
            {isQualified && (
              <Button type="primary" icon={<ArrowRightOutlined />} loading={converting} onClick={handleConvert}>
                Convert to franchise
              </Button>
            )}
            {isFranchised && franchiseCaseId && (
              <Button type="primary" icon={<ArrowRightOutlined />} onClick={openFranchise}>
                Open franchise
              </Button>
            )}
          </div>
        </div>
      )}

      <LogActivityDrawer open={drawerOpen} defaultType={logType} onClose={() => setDrawerOpen(false)}
        onSave={async (input) => {
          const ok = await saveSim()
          if (!ok) return false
          logActivity(enquiry.id, input)
          message.success('Activity logged.')
          return true
        }} />

      <EditEnquiryDrawer open={editOpen} enquiry={enquiry} onClose={() => setEditOpen(false)}
        onSave={async (changes) => {
          const ok = await saveSim()
          if (!ok) return false
          updateEnquiry(enquiry.id, changes)
          message.success('Lead updated.')
          return true
        }} />

      {/* Schedule / reschedule the next follow-up */}
      <Modal title={fu.scheduled ? 'Reschedule follow-up' : 'Schedule follow-up'} open={followUpOpen} okText="Save follow-up"
        onCancel={() => setFollowUpOpen(false)}
        afterOpenChange={(open) => {
          if (open) followUpForm.setFieldsValue({
            date: enquiry.nextFollowUpDate ? dayjs(enquiry.nextFollowUpDate) : undefined,
            action: enquiry.nextFollowUpAction,
          })
        }}
        onOk={() => followUpForm.validateFields().then((v) => {
          scheduleFollowUp(enquiry.id, { date: v.date.format('YYYY-MM-DD'), action: v.action?.trim() || undefined })
          message.success('Follow-up scheduled.')
          setFollowUpOpen(false)
        })}>
        <Form form={followUpForm} layout="vertical">
          <Form.Item name="date" label="Follow-up date" rules={[{ required: true, message: 'Pick a date for the follow-up.' }]}>
            <DatePicker style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="action" label="Next step (optional)" style={{ marginBottom: 0 }}>
            <Input placeholder="e.g. Send HMO options deck." />
          </Form.Item>
        </Form>
      </Modal>

      {/* Mark as lost */}
      <Modal title="Mark this lead as lost?" open={lostOpen} okText="Mark as lost" okButtonProps={{ danger: true }}
        onCancel={() => setLostOpen(false)}
        onOk={() => lostForm.validateFields().then((v) => {
          markLost(enquiry.id, v.reason)
          message.success('Lead marked lost.')
          setLostOpen(false)
        })}>
        <Paragraph type="secondary" style={{ marginTop: 0 }}>It will move to Lost but stays findable in the leads list via the status filter.</Paragraph>
        <Form form={lostForm} layout="vertical">
          <Form.Item name="reason" label="Reason" rules={[{ required: true, message: 'Record why this lead is lost.' }]}>
            <Input.TextArea rows={3} placeholder="e.g. Chose another provider on price." />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

/** Two-letter initials for a person's name (for the timeline avatar). */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '—'
}

/** Single-line company address, skipping empty parts. */
function formatAddress(a: Enquiry['address']): string {
  if (!a) return ''
  return [a.line1, a.city, a.province, a.region, a.postalCode].map((s) => s?.trim()).filter(Boolean).join(', ')
}

/** Contact information card — structured rows when present, one calm empty state
 *  (not an alert) when nothing has been captured yet. */
function ContactCard({ enquiry, canEdit, onEdit, onCopy }: {
  enquiry: Enquiry
  canEdit: boolean
  onEdit: () => void
  onCopy: (v: string) => void
}) {
  const hasAny = Boolean(enquiry.contactName || enquiry.contactEmail || enquiry.contactPhone)

  const row = (icon: ReactNode, label: string, value: string, href?: string) => (
    <div className="enq-contact__row">
      <span className="enq-contact__ico" aria-hidden>{icon}</span>
      <div className="enq-contact__text">
        <div className="enq-contact__label">{label}</div>
        <div className="enq-contact__value">
          {href ? <a href={href}>{value}</a> : <span>{value}</span>}
          <Tooltip title={`Copy ${label.toLowerCase()}`}>
            <Button type="text" size="small" className="enq-contact__copy" icon={<CopyOutlined />} aria-label={`Copy ${label.toLowerCase()}`} onClick={() => onCopy(value)} />
          </Tooltip>
        </div>
      </div>
    </div>
  )

  return (
    <Card
      title="Contact information"
      size="small"
      className="enq-card"
      extra={canEdit && hasAny ? (
        <Tooltip title="Edit contact information">
          <Button type="text" size="small" icon={<EditOutlined />} aria-label="Edit contact information" onClick={onEdit} />
        </Tooltip>
      ) : undefined}
    >
      {hasAny ? (
        <div className="enq-contact">
          {enquiry.contactName && row(<UserOutlined />, 'Contact', enquiry.contactName)}
          {enquiry.contactEmail && row(<MailOutlined />, 'Email', enquiry.contactEmail, `mailto:${enquiry.contactEmail}`)}
          {enquiry.contactPhone && row(<PhoneOutlined rotate={90} />, 'Phone', enquiry.contactPhone, `tel:${enquiry.contactPhone}`)}
        </div>
      ) : (
        <div className="enq-contact__empty">
          <span className="enq-contact__empty-ico" aria-hidden><ContactsOutlined /></span>
          <div className="enq-contact__empty-title">No contact details added</div>
          <div className="enq-contact__empty-desc">Add a contact name, email or phone so the team can reach this company.</div>
          {canEdit && (
            <Button type="link" icon={<PlusOutlined />} style={{ paddingInline: 0 }} onClick={onEdit}>Add contact details</Button>
          )}
        </div>
      )}
    </Card>
  )
}

/** Edit enquiry — business details, contact and notes in one accessible drawer. */
function EditEnquiryDrawer({ open, enquiry, onClose, onSave }: {
  open: boolean
  enquiry: Enquiry
  onClose: () => void
  onSave: (changes: EnquiryEdit) => Promise<boolean>
}) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const initial = {
    businessSource: enquiry.businessSource,
    productType: enquiry.productType,
    intermediaryId: enquiry.intermediaryId,
    contactName: enquiry.contactName,
    contactEmail: enquiry.contactEmail,
    contactPhone: enquiry.contactPhone,
    addrLine1: enquiry.address?.line1,
    addrCity: enquiry.address?.city,
    addrProvince: enquiry.address?.province,
    addrRegion: enquiry.address?.region,
    addrPostal: enquiry.address?.postalCode,
    notes: enquiry.notes,
  }

  async function submit() {
    const v = await form.validateFields()
    setSaving(true)
    setError(null)
    const source = v.businessSource as Enquiry['businessSource']
    const isInt = source === 'Agent' || source === 'Broker'
    const master = isInt ? intermediariesForSource(source).find((m) => m.id === v.intermediaryId) : undefined
    const hasAddress = [v.addrLine1, v.addrCity, v.addrProvince, v.addrRegion, v.addrPostal].some((s) => s?.trim())
    const changes: EnquiryEdit = {
      businessSource: source,
      productType: v.productType,
      intermediaryId: master?.id,
      intermediaryName: master?.name,
      contactName: v.contactName?.trim() || undefined,
      contactEmail: v.contactEmail?.trim() || undefined,
      contactPhone: v.contactPhone?.trim() || undefined,
      address: hasAddress
        ? {
            line1: v.addrLine1?.trim() ?? '',
            city: v.addrCity?.trim() ?? '',
            province: v.addrProvince?.trim() ?? '',
            region: v.addrRegion?.trim() ?? '',
            postalCode: v.addrPostal?.trim() ?? '',
          }
        : undefined,
      notes: v.notes?.trim() || undefined,
    }
    const ok = await onSave(changes)
    setSaving(false)
    if (!ok) { setError('Could not save — network error (simulated). Your changes are kept; retry.'); return }
    onClose()
  }

  return (
    <Drawer title="Edit lead" open={open} onClose={onClose} destroyOnHidden
      extra={<Button type="primary" loading={saving} onClick={submit}>{error ? 'Retry save' : 'Save changes'}</Button>}>
      {error && <Alert type="error" showIcon closable style={{ marginBottom: 12 }} title="Save failed" description={error} onClose={() => setError(null)} />}
      <Form form={form} layout="vertical" initialValues={initial} preserve={false}>
        <Title level={5} style={{ marginTop: 0 }}>Details</Title>
        <Form.Item name="businessSource" label="Business source">
          <Select
            options={['Direct', 'Agent', 'Broker'].map((v) => ({ value: v, label: v }))}
            onChange={() => form.setFieldValue('intermediaryId', undefined)}
          />
        </Form.Item>
        <Form.Item noStyle shouldUpdate={(p, c) => p.businessSource !== c.businessSource}>
          {({ getFieldValue }) => {
            const src = getFieldValue('businessSource') as Enquiry['businessSource']
            if (src === 'Direct') return null
            return (
              <Form.Item name="intermediaryId" label={`${src} name`}>
                <Select
                  showSearch
                  allowClear
                  optionFilterProp="label"
                  placeholder={`Search for the ${src.toLowerCase()}`}
                  options={intermediariesForSource(src).map((m) => ({ value: m.id, label: `${m.name} · ${m.licenseNo}` }))}
                />
              </Form.Item>
            )
          }}
        </Form.Item>
        <Form.Item name="productType" label="Product interest">
          <Select options={['HMO', 'TPA'].map((v) => ({ value: v, label: v }))} />
        </Form.Item>
        <Title level={5}>Company address</Title>
        <Form.Item name="addrLine1" label="Address"><Input placeholder="Street, building, barangay" /></Form.Item>
        <Form.Item name="addrCity" label="City / Municipality"><Input /></Form.Item>
        <Form.Item name="addrProvince" label="Province"><Input /></Form.Item>
        <Form.Item name="addrRegion" label="Region"><Input /></Form.Item>
        <Form.Item name="addrPostal" label="Postal code"><Input /></Form.Item>
        <Title level={5}>Contact</Title>
        <Form.Item name="contactName" label="Contact name"><Input /></Form.Item>
        <Form.Item name="contactEmail" label="Email" rules={[{ type: 'email', message: 'Enter a valid email.' }]}><Input type="email" /></Form.Item>
        <Form.Item name="contactPhone" label="Phone"><Input /></Form.Item>
        <Title level={5}>Notes</Title>
        <Form.Item name="notes" label="Notes" style={{ marginBottom: 0 }}>
          <Input.TextArea rows={4} placeholder="What is the lead asking about?" />
        </Form.Item>
      </Form>
    </Drawer>
  )
}

/** Quick activity logger. Opens with the chosen type preselected; keeps the draft
 *  in the drawer and offers Retry on a failed save (fields are never cleared). */
function LogActivityDrawer({ open, defaultType, onClose, onSave }: {
  open: boolean
  defaultType: EnquiryActivityType
  onClose: () => void
  onSave: (input: ActivityInput) => Promise<boolean>
}) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Preselect the activity type (and reset the draft) each time the drawer opens.
  useEffect(() => {
    if (open) {
      form.setFieldsValue({ type: defaultType, at: dayjs(), summary: undefined })
      setError(null)
    }
  }, [open, defaultType, form])

  const titleText = defaultType === 'Note' ? 'Add note' : `Log ${defaultType.toLowerCase()}`

  async function submit() {
    const v = await form.validateFields()
    setSaving(true)
    setError(null)
    const input: ActivityInput = { type: v.type, at: (v.at ?? dayjs()).toISOString(), summary: v.summary }
    const ok = await onSave(input)
    setSaving(false)
    if (!ok) { setError('Could not save — network error (simulated). Your entry is kept; retry.'); return }
    form.resetFields()
    onClose()
  }

  return (
    <Drawer title={titleText} open={open} onClose={onClose}
      extra={<Button type="primary" loading={saving} onClick={submit}>{error ? 'Retry save' : 'Save'}</Button>}>
      {error && <Alert type="error" showIcon closable style={{ marginBottom: 12 }} title="Save failed" description={error} onClose={() => setError(null)} />}
      <Form form={form} layout="vertical" initialValues={{ type: defaultType, at: dayjs() }}>
        <Form.Item name="type" label="Activity type" rules={[{ required: true }]}>
          <Select options={['Call', 'Email', 'Meeting', 'Message', 'Note'].map((v) => ({ value: v, label: v }))} />
        </Form.Item>
        <Form.Item name="at" label="Date and time" rules={[{ required: true }]}>
          <DatePicker showTime style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="summary" label="Outcome or notes" rules={[{ required: true, message: 'Record what happened.' }]} style={{ marginBottom: 0 }}>
          <Input.TextArea rows={3} placeholder="What happened and what the customer needs." />
        </Form.Item>
      </Form>
    </Drawer>
  )
}
