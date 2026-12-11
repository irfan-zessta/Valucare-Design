// ===========================================================================
// New enquiry capture flow — shared by the full page (/sales/enquiries/new)
// and the "New lead" modal on the Sales dashboard / Enquiries list.
//
// A single form: the Company name field doubles as the duplicate check — as
// you type, any open enquiry or existing case with a matching name surfaces
// inline so you don't log a duplicate. The remaining details sit in a compact
// three-column layout, with the company address tucked behind a disclosure so
// the whole card fits on screen without scrolling.
// ===========================================================================
import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { AutoComplete, Button, Col, Form, Input, Row, Select, Typography } from 'antd'
import { DownOutlined, RightOutlined } from '@ant-design/icons'
import { useCases } from '../../state/CaseProvider'
import { useEnquiries } from '../../state/EnquiryProvider'
import { shortNameFrom } from '../../domain/sampleData'
import { intermediariesForSource } from '../../domain/intermediaries'
import type { BusinessSource, Enquiry, ProductType } from '../../domain/types'

const SOURCES: BusinessSource[] = ['Direct', 'Agent', 'Broker']
const PRODUCTS: ProductType[] = ['HMO', 'TPA']

/** A lead is still "active" (worth deduping against) while new. */
const isActiveLead = (e: Enquiry) => e.status === 'new'

export function NewEnquiryForm({
  onCreated,
  onOpenExisting,
  onCancel,
}: {
  /** Called with the newly-created enquiry. */
  onCreated: (e: Enquiry) => void
  /** Called before navigating to an existing enquiry/case match (e.g. to close a modal). */
  onOpenExisting?: () => void
  /** Called when the user cancels (renders a Cancel button when provided). */
  onCancel?: () => void
}) {
  const { cases } = useCases()
  const { enquiries, createEnquiry } = useEnquiries()
  const navigate = useNavigate()

  const [name, setName] = useState('')
  const [source, setSource] = useState<BusinessSource>('Direct')
  const [product, setProduct] = useState<ProductType>('HMO')
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  // Company address — reuses the franchise address structure (line1 / city /
  // province / region / postal code) so it carries straight into conversion.
  const [addrLine1, setAddrLine1] = useState('')
  const [addrCity, setAddrCity] = useState('')
  const [addrProvince, setAddrProvince] = useState('')
  const [addrRegion, setAddrRegion] = useState('')
  const [addrPostal, setAddrPostal] = useState('')
  // Linked agent/broker — only for an Agent/Broker source.
  const [intermediaryId, setIntermediaryId] = useState<string | undefined>(undefined)
  // Free-text source name — only for a Direct source.
  const [directName, setDirectName] = useState('')
  const [notes, setNotes] = useState('')
  const [nameInvalid, setNameInvalid] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  // Company address is optional, so it's tucked behind a disclosure (collapsed
  // by default) to keep the card compact — it springs open if it holds a value.
  const hasAddressValue = [addrLine1, addrCity, addrProvince, addrRegion, addrPostal].some((v) => v.trim())
  const [addressOpen, setAddressOpen] = useState(false)

  const isIntermediary = source === 'Agent' || source === 'Broker'
  const intermediaryOptions = useMemo(
    () => intermediariesForSource(source).map((m) => ({ value: m.id, label: `${m.name} · ${m.licenseNo}` })),
    [source],
  )

  // Switching source clears a now-irrelevant name field (the agent/broker when
  // moving to Direct or between Agent/Broker, and the Direct name otherwise).
  function changeSource(next: BusinessSource) {
    setSource(next)
    setIntermediaryId(undefined)
    setDirectName('')
  }

  const q = name.trim().toLowerCase()
  const enquiryMatches = useMemo(
    () =>
      q.length < 2
        ? []
        : enquiries.filter((e) => isActiveLead(e) && e.companyName.toLowerCase().includes(q)),
    [enquiries, q],
  )
  const caseMatches = useMemo(
    () => (q.length < 2 ? [] : cases.filter((c) => c.company.name.toLowerCase().includes(q))),
    [cases, q],
  )
  // Google-style suggestions: matching enquiries/cases shown inline under the
  // field as you type. Each option's value is the path to open it; picking one
  // navigates there instead of logging a new lead.
  const suggestRow = (title: string, meta: string) => (
    <div className="enq-suggest">
      <span className="enq-suggest__name">{title}</span>
      <span className="enq-suggest__meta">{meta}</span>
    </div>
  )
  const options = useMemo(() => {
    const groups: { label: string; options: { value: string; label: ReactNode }[] }[] = []
    if (enquiryMatches.length) {
      groups.push({
        label: 'Active leads',
        options: enquiryMatches.slice(0, 5).map((e) => ({
          value: `/sales/enquiries/${e.id}`,
          label: suggestRow(e.companyName, `New lead · ${e.id}`),
        })),
      })
    }
    if (caseMatches.length) {
      groups.push({
        label: 'Existing cases',
        options: caseMatches.slice(0, 5).map((c) => ({
          value: `/cases/${c.id}/${c.currentWorkArea}`,
          label: suggestRow(c.company.name, `Existing case · ${c.id}`),
        })),
      })
    }
    return groups
  }, [enquiryMatches, caseMatches])

  function goToExisting(path: string) {
    onOpenExisting?.()
    navigate(path)
  }

  function handleCreate() {
    if (submitting) return
    if (name.trim() === '') {
      setNameInvalid(true)
      return
    }
    setSubmitting(true)
    const hasAddress = [addrLine1, addrCity, addrProvince, addrRegion, addrPostal].some((v) => v.trim())
    const master = isIntermediary ? intermediariesForSource(source).find((m) => m.id === intermediaryId) : undefined
    const created = createEnquiry({
      companyName: name.trim(),
      shortName: shortNameFrom(name.trim()),
      productType: product,
      businessSource: source,
      contactName: contactName.trim() || undefined,
      contactEmail: contactEmail.trim() || undefined,
      contactPhone: contactPhone.trim() || undefined,
      address: hasAddress
        ? {
            line1: addrLine1.trim(),
            city: addrCity.trim(),
            province: addrProvince.trim(),
            region: addrRegion.trim(),
            postalCode: addrPostal.trim(),
          }
        : undefined,
      intermediaryId: master?.id,
      // Agent/Broker → the master record name; Direct → the free-text source name.
      intermediaryName: isIntermediary ? master?.name : directName.trim() || undefined,
      notes: notes.trim() || undefined,
    })
    onCreated(created)
  }

  const showAddress = addressOpen || hasAddressValue

  return (
    <Form
      layout="vertical"
      onSubmitCapture={(e) => {
        e.preventDefault()
        handleCreate()
      }}
    >
      {/* Fields scroll inside the card — expanding the address no longer grows
          the modal past the viewport; only this region scrolls. */}
      <div style={{ maxHeight: '56vh', overflowY: 'auto', paddingRight: 8, marginRight: -8 }}>
      {/* Company name — full width, with the dedupe hint underneath. */}
      <Form.Item
        label="Company name"
        required
        validateStatus={nameInvalid ? 'error' : undefined}
        help={
          nameInvalid
            ? 'Enter the company name to log the lead.'
            : options.length > 0
              ? 'A similar company already exists. Pick it to open instead of logging a duplicate.'
              : 'We’ll flag existing leads or cases with a matching name.'
        }
      >
        <AutoComplete
          autoFocus
          style={{ width: '100%' }}
          value={name}
          options={options}
          classNames={{ popup: { root: 'enq-suggest-dropdown' } }}
          filterOption={false}
          status={nameInvalid ? 'error' : undefined}
          onSelect={(value) => goToExisting(String(value))}
          onChange={(v) => {
            setName(v)
            if (nameInvalid) setNameInvalid(false)
          }}
        >
          <Input placeholder="Enter company name" />
        </AutoComplete>
      </Form.Item>

      {/* Source, product and the source name on one row. */}
      <Row gutter={16}>
        <Col xs={24} sm={8}>
          <Form.Item label="Business source">
            <Select value={source} onChange={changeSource} options={SOURCES.map((s) => ({ value: s, label: s }))} />
          </Form.Item>
        </Col>
        <Col xs={24} sm={8}>
          <Form.Item label="Product interest">
            <Select value={product} onChange={(v) => setProduct(v)} options={PRODUCTS.map((p) => ({ value: p, label: p }))} />
          </Form.Item>
        </Col>
        <Col xs={24} sm={8}>
          {/* Searchable agent/broker for an intermediary source, free-text name for Direct. */}
          {isIntermediary ? (
            <Form.Item label={`${source} name`}>
              <Select
                showSearch
                allowClear
                placeholder={`Search ${source.toLowerCase()}s`}
                value={intermediaryId}
                onChange={(v) => setIntermediaryId(v)}
                options={intermediaryOptions}
                optionFilterProp="label"
              />
            </Form.Item>
          ) : (
            <Form.Item label="Source name">
              <Input
                value={directName}
                onChange={(e) => setDirectName(e.target.value)}
                placeholder="Who referred or owns this lead"
              />
            </Form.Item>
          )}
        </Col>
      </Row>

      {/* Company address — optional, behind a disclosure to keep the card compact. */}
      <button
        type="button"
        className="enq-disclosure"
        aria-expanded={showAddress}
        onClick={() => setAddressOpen((o) => !o)}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 8, background: 'none', border: 'none',
          padding: '4px 0', cursor: 'pointer', font: 'inherit', color: 'inherit', marginBottom: showAddress ? 12 : 4,
        }}
      >
        {showAddress ? <DownOutlined style={{ fontSize: 12 }} /> : <RightOutlined style={{ fontSize: 12 }} />}
        <span style={{ fontWeight: 600 }}>Company address</span>
        <Typography.Text type="secondary">(optional)</Typography.Text>
      </button>

      {showAddress && (
        <Row gutter={16}>
          <Col xs={24} sm={8}>
            <Form.Item label="Address">
              <Input value={addrLine1} onChange={(e) => setAddrLine1(e.target.value)} placeholder="Street, building, barangay" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={8}>
            <Form.Item label="City / Municipality">
              <Input value={addrCity} onChange={(e) => setAddrCity(e.target.value)} />
            </Form.Item>
          </Col>
          <Col xs={24} sm={8}>
            <Form.Item label="Province">
              <Input value={addrProvince} onChange={(e) => setAddrProvince(e.target.value)} />
            </Form.Item>
          </Col>
          <Col xs={24} sm={8}>
            <Form.Item label="Region">
              <Input value={addrRegion} onChange={(e) => setAddrRegion(e.target.value)} />
            </Form.Item>
          </Col>
          <Col xs={24} sm={8}>
            <Form.Item label="Postal code">
              <Input value={addrPostal} onChange={(e) => setAddrPostal(e.target.value)} />
            </Form.Item>
          </Col>
        </Row>
      )}

      <div style={{ borderTop: '1px solid #f0f0f0', margin: '8px 0 16px' }} />

      {/* Contact details — optional, on one row. */}
      <div style={{ marginBottom: 8 }}>
        <Typography.Text strong>Contact details</Typography.Text>{' '}
        <Typography.Text type="secondary">(optional)</Typography.Text>
      </div>
      <Row gutter={16}>
        <Col xs={24} sm={8}>
          <Form.Item label="Name">
            <Input value={contactName} onChange={(e) => setContactName(e.target.value)} />
          </Form.Item>
        </Col>
        <Col xs={24} sm={8}>
          <Form.Item label="Email">
            <Input type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
          </Form.Item>
        </Col>
        <Col xs={24} sm={8}>
          <Form.Item label="Phone">
            <Input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
          </Form.Item>
        </Col>
      </Row>

      <Form.Item label={<span>Notes <Typography.Text type="secondary">(optional)</Typography.Text></span>} style={{ marginBottom: 0 }}>
        <Input.TextArea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What is the lead asking about?" />
      </Form.Item>
      </div>

      {/* Footer stays pinned below the scroll region. */}
      <Form.Item style={{ marginBottom: 0, marginTop: 16, paddingTop: 16, borderTop: '1px solid #f0f0f0', textAlign: 'right' }}>
        {onCancel && (
          <Button onClick={onCancel} style={{ marginInlineEnd: 8 }}>
            Cancel
          </Button>
        )}
        <Button type="primary" htmlType="submit" loading={submitting}>
          Log lead
        </Button>
      </Form.Item>
    </Form>
  )
}
