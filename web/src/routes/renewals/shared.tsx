// ===========================================================================
// Shared building blocks for the Corporate Renewal case screens:
//   • RenewalPhaseProps — the context each phase panel receives;
//   • RenewalStepper — the five-phase navigator (reuses the New Business
//     app-stepper CSS so it matches the journey stepper exactly);
//   • StatCards / UtilBar / MiniChart — compact figures reused in Review/Setup;
//   • SimNote — the "clearly-labelled simulated" callout;
//   • sample-document preview content + an openDocPreview() modal helper.
// Everything renders clearly-labelled sample data; nothing is a real file/send.
// ===========================================================================
import type { ReactNode } from 'react'
import { Alert, Table, Typography } from 'antd'
import {
  FileTextOutlined, InfoCircleOutlined, RocketOutlined, SolutionOutlined, TagOutlined, UserAddOutlined,
} from '@ant-design/icons'
import type { HookAPI } from 'antd/es/modal/useModal'
import {
  RENEWAL_PHASES, phaseStatus, recipientOf, renewalPhase,
  type RenewalCase, type RenewalPhaseId,
} from '../../domain/renewal'
import { formatDate, formatPeso } from '../../lib/format'

export interface RenewalPhaseProps {
  rn: RenewalCase
  /** Mutate the case (recipe runs on a clone), persist and re-render. */
  patch: (recipe: (rn: RenewalCase) => void) => void
  /** Navigate to another phase of this case. */
  goPhase: (p: RenewalPhaseId) => void
  /** Open a clearly-labelled sample-document preview. */
  preview: (kind: DocKind) => void
}

// --- Five-phase stepper -----------------------------------------------------
// Uses the New Business app-stepper CSS and the same icon-in-dot style as the
// shared JourneyStepper, so the renewal journey reads identically to the case
// journey. Each phase maps to an icon from the same set New Business uses.
const PHASE_ICONS: Record<RenewalPhaseId, ReactNode> = {
  review: <FileTextOutlined />,
  proposal: <TagOutlined />,
  setup: <UserAddOutlined />,
  contract: <SolutionOutlined />,
  activate: <RocketOutlined />,
}

export function RenewalStepper({
  rn, viewing, onSelect,
}: {
  rn: RenewalCase
  viewing: RenewalPhaseId
  onSelect: (p: RenewalPhaseId) => void
}) {
  return (
    <div className="app-stepper app-stepper--minimal">
      {RENEWAL_PHASES.map((p) => {
        const st = phaseStatus(rn, p.id)
        const cls =
          'app-stepper__item' +
          (st.state === 'current' ? ' is-active' : st.state === 'done' ? ' is-done' : '') +
          ' is-clickable' +
          (viewing === p.id ? ' is-viewing' : '')
        const dotCls =
          'app-stepper__dot' + (st.state === 'current' ? ' is-active' : st.state === 'done' ? ' is-done' : '')
        return (
          <button key={p.id} type="button" className={cls} onClick={() => onSelect(p.id)}
            aria-label={`Go to ${p.label}`} aria-current={viewing === p.id ? 'step' : undefined}>
            <span className={dotCls}>{PHASE_ICONS[p.id]}</span>
            <div className="app-stepper__label">{p.label}</div>
          </button>
        )
      })}
    </div>
  )
}

// --- Small figures ----------------------------------------------------------

export function StatCards({ children }: { children: ReactNode }) {
  return <div className="rnw-cards">{children}</div>
}
export function StatCard({ label, value, sub }: { label: ReactNode; value: ReactNode; sub?: ReactNode }) {
  // Value-first bordered tile — matches the New Business stat tiles exactly.
  return (
    <div className="rnw-card">
      <span className="rnw-card-v">{value}</span>
      <span className="rnw-card-l">{label}</span>
      {sub && <span className="rnw-card-sub">{sub}</span>}
    </div>
  )
}
export function UtilBar({ frac }: { frac: number }) {
  return (
    <span className="rnw-bar" aria-hidden>
      <span className="rnw-bar-fill" style={{ width: `${Math.round(frac * 100)}%` }} />
    </span>
  )
}
export function MiniChart({ vals }: { vals: number[] }) {
  const max = Math.max(...vals)
  return (
    <div className="rnw-chart" role="img" aria-label="Monthly utilization bar chart">
      {vals.map((v, i) => (
        <span key={i} className="rnw-chart-bar" style={{ height: `${Math.round((v / max) * 100)}%` }}
          title={`Month ${i + 1}: index ${v}`} />
      ))}
    </div>
  )
}

export function SimNote({ children }: { children: ReactNode }) {
  return (
    <Alert type="info" showIcon icon={<InfoCircleOutlined />} style={{ marginBlock: 12 }}
      message={<span style={{ fontSize: 13 }}>{children}</span>} />
  )
}

// --- Renewal data extracts (read-only body) --------------------------------
// The billed-claims / CCD / premium aggregates, utilization split, monthly
// index and top-illness table pulled from MDA, Claims and CCD. Rendered the
// same way on the Sales renewal (Renewal Data & Pricing) and on the Actuarial
// renewal request (Inputs & Benefits) so both teams read identical figures
// from the one `rn.reports` record. Presentational only — no actions; callers
// supply their own FormSection wrapper (title/extra tag) and any footer.
export function RenewalExtractsBody({ rn }: { rn: RenewalCase }) {
  const r = rn.reports
  const { Text } = Typography
  return (
    <>
      <SimNote>Figures are fictional aggregates for the mock. Member identities are masked; no personal or medical information is shown.</SimNote>
      <StatCards>
        <StatCard label="Billed claims (actual)" value={formatPeso(r.claimsBilled!)} sub="Settled and billed" />
        <StatCard label="CCD estimated availments" value={formatPeso(r.ccdEstimate!)} sub={`Includes ${formatPeso(r.ccdUnbilled!)} unbilled — estimate, not settled`} />
        <StatCard label="Premium" value={formatPeso(r.premium!)} sub="Current contract year" />
      </StatCards>
      <Text type="secondary" style={{ display: 'block', fontSize: 13, marginTop: 8 }}>
        <b>Read estimates carefully.</b> CCD estimated availments are shown separately from billed claims so an estimate is never mistaken for a settled amount. A small reconciliation difference is expected and is informational only — it does not block the renewal.
      </Text>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 24, marginTop: 16 }}>
        <div>
          <Text strong style={{ fontSize: 12 }}>Utilization — principals vs dependents</Text>
          <div className="rnw-util" style={{ marginTop: 8 }}>
            <div className="rnw-util-row"><span>Principal</span><UtilBar frac={r.principalUtil!} /><span>{Math.round(r.principalUtil! * 100)}%</span></div>
            <div className="rnw-util-row"><span>Dependent</span><UtilBar frac={r.dependentUtil!} /><span>{Math.round(r.dependentUtil! * 100)}%</span></div>
          </div>
        </div>
        <div>
          <Text strong style={{ fontSize: 12 }}>Monthly utilization (indexed)</Text>
          <MiniChart vals={r.monthly!} />
        </div>
      </div>
      <div style={{ marginTop: 16 }}>
        <Text strong style={{ fontSize: 12 }}>Top illness groups (fictional aggregate)</Text>
        <Table size="small" pagination={false} style={{ marginTop: 8 }}
          rowKey={(row) => row[0]} dataSource={r.topIllness!}
          columns={[
            { title: 'Illness group', key: 'g', render: (_, row) => row[0] },
            { title: 'Share of claims', key: 'p', align: 'right', render: (_, row) => `${row[1]}%` },
          ]} />
      </div>
      <Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 12 }}>
        <b>Data cut-off:</b> {formatDate(r.cutoff)}. <b>Analyst comment:</b> {r.analyst}
      </Text>
    </>
  )
}

/** A benefit/acronym gloss, spelled out on first use. */
export function Gloss({ code, full }: { code: string; full: string }) {
  return (
    <span>
      {code} <Typography.Text type="secondary" style={{ fontSize: 12 }}>({full})</Typography.Text>
    </span>
  )
}

// --- Sample-document previews ----------------------------------------------

export type DocKind =
  | 'utilization' | 'top' | 'preact' | 'proposal' | 'acceptance' | 'advisory'
  | 'sob' | 'crf' | 'contract' | 'dsa' | 'signed' | 'notarized' | 'coc' | 'kyc'

function docContent(kind: DocKind, rn: RenewalCase): [string, string] {
  const period = `${formatDate(rn.renewal.from)} – ${formatDate(rn.renewal.to)}`
  const T: Record<DocKind, [string, string]> = {
    utilization: ['Masked utilization report',
      `Account ${rn.code} · ${rn.name}\nUtilization period ${formatDate(rn.utilizationPeriod.from)} – ${formatDate(rn.utilizationPeriod.to)}\n\nMember identities are masked (e.g. M-00124). Figures are fictional aggregates.\nBilled claims and CCD estimated availments are reported separately. Use this masked set for client previews and exports.`],
    top: ['Top utilization (client) report',
      `A client-facing summary of utilization and value for ${rn.name}.\nDesigned for presentation; no personal or medical detail is exposed. Masked for client sharing.`],
    preact: ['Pre-actuarial summary',
      `Prepared inputs for Actuarial pricing: loss ratio, utilization by member type, seasonal pattern and top illness groups.\nFor internal pricing only — kept separate from the masked client reports.`],
    proposal: ['Renewal proposal',
      `To: ${recipientOf(rn)}\nRenewal period ${period}\nPlan ${rn.currentSob} · MBL ${formatPeso(rn.mbl)}\n\nCurrent vs renewal premiums, plans, room entitlement, network access, payment terms and coverage dates are shown side by side.\n\nCurrent SOB: ${rn.proposal.sobImported ? `${rn.currentSob} (imported)` : 'not yet imported'}\n\nRate recommendation:${rn.rates.response ? `\nPrincipal ${formatPeso(rn.rates.response.principalRecommended)} · Dependent ${formatPeso(rn.rates.response.dependentRecommended)} · Overall +${rn.rates.response.pct}%` : ' pending'}\n\nCommission: ${rn.proposal.edits.commissionPct != null ? `${rn.proposal.edits.commissionPct}%` : '—'}${rn.proposal.edits.commissionNote ? ` (${rn.proposal.edits.commissionNote})` : ''}\n\nSales recommendation: ${rn.proposal.edits.salesRecommendation || '—'}\n\nRate justification: ${rn.proposal.edits.rateJustification || rn.rates.response?.note || '—'}`],
    acceptance: ['Signed acceptance',
      `A sample signed-acceptance attachment confirming the client accepted renewal proposal v${rn.proposal.acceptedVersion ?? rn.proposal.versions.length}.`],
    advisory: ['Non-renewal advisory',
      `A courteous advisory confirming the client's decision not to renew.\nReason: ${rn.proposal.notRenewReason || '—'}.\nThis does not cancel existing cover — no termination is performed.`],
    sob: ['Renewal Schedule of Benefits (SOB)',
      `Renewal-year SOB for ${rn.name}, linked to the previous version (${rn.currentSob}).\nThe historical SOB is retained unchanged. Amendments are highlighted against the configured benefits.`],
    crf: ['Commission Rate Form (CRF)',
      `Intermediary ${rn.intermediary || 'N/A (Direct)'}\nCommission basis: premium · Renewal period ${period}.`],
    contract: ['Renewal contract',
      `Renewal contract for ${rn.name} (${rn.code}).\nNew contract period ${period}.`],
    dsa: ['Data Sharing Agreement (DSA)', 'Standard data-sharing terms accompanying the renewal contract.'],
    signed: ['Signed renewal contract', 'The renewal contract with sample client signatures.'],
    notarized: ['Notarized contract copy', 'A sample notarized copy of the signed renewal contract.'],
    coc: ['Certificate of Coverage (CoC)', 'Optional temporary-cover documentation.\nSample validity only — not completed renewal processing.'],
    kyc: ['KYC screening form', `Know Your Customer screening record for ${rn.name}.\nScreening is a staged indicator in this demo — not a real compliance service.`],
  }
  return T[kind] ?? ['Sample document', 'Sample content for the demo.']
}

export function openDocPreview(modal: HookAPI, kind: DocKind, rn: RenewalCase) {
  const [title, body] = docContent(kind, rn)
  modal.info({
    title,
    width: 560,
    icon: null,
    okText: 'Close',
    content: (
      <div className="rnw-doc">
        <div className="rnw-doc-ribbon">SAMPLE — demo only, not a real document</div>
        <pre className="rnw-doc-body">{body}</pre>
      </div>
    ),
  })
}

/** Download the sample document as a plain-text file (clearly labelled demo). */
export function downloadDoc(kind: DocKind, rn: RenewalCase) {
  const [title, body] = docContent(kind, rn)
  const text = `SAMPLE — demo only, not a real document\n\n${title}\n${'='.repeat(title.length)}\n\n${body}\n`
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const fileName = `${rn.code}-${slug}.txt`
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export const phaseLabel = (id: RenewalPhaseId) => renewalPhase(id).label
