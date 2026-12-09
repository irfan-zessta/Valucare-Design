// ===========================================================================
// Actuarial — Corporate Renewal dashboard. Reuses the shared DepartmentDashboard
// wired to the real RenewalCase records: a request is a renewal whose Sales rate
// request has been raised (rn.rates.requested). Stats and the queue come from the
// same scoped records, so a count always equals its worklist.
//
// The view adapts to the persona: an Analyst sees renewals assigned to them; the
// Supervisor and FA see the whole department queue. "Needs my action" surfaces
// exactly the rows actionable by the current role. "Load sample data" brings a
// fresh, unassigned renewal request into the queue without touching New Business.
// ===========================================================================
import { useMemo } from 'react'
import { useNavigate, Link as RouterLink } from 'react-router-dom'
import { App, Button, Tag, Typography } from 'antd'
import { DatabaseOutlined } from '@ant-design/icons'
import type { ColumnsType } from 'antd/es/table'
import { useRenewals } from '../../../state/RenewalProvider'
import { useActiveUser } from '../../../state/ActiveUserProvider'
import { useInitialLoad } from '../../../hooks/useInitialLoad'
import { DepartmentDashboard, type DashboardConfig } from '../../../components/dashboard/DepartmentDashboard'
import { canActuarial } from '../../../domain/access'
import { RENEWAL_ACCOUNTS, type RenewalCase } from '../../../domain/renewal'
import {
  isRenActuarialRequest, nextRenActuarialAction, renActuarialNeedsMyAction, renActuarialQueue,
  renActuarialRevisionLabel, renActuarialStatus, renAssignedAnalystName, renCurrentArea,
  renLatestReleasedVersion, renRequestRef, isRenReleased,
  withSampleRenActuarialRequest, renewalIdFor,
} from '../../../domain/renewalActuarial'
import { ACTUARIAL_AREA_LABELS } from '../../../domain/types'
import { formatDate } from '../../../lib/format'
import { RenActuarialStatusTag } from './shared'

const { Text } = Typography

export default function RenewalActuarialDashboard() {
  const { cases, startRenewal, patchCase } = useRenewals()
  const { role, user } = useActiveUser()
  const { message } = App.useApp()
  const { loading, error, retry } = useInitialLoad()
  const navigate = useNavigate()

  const rows = useMemo(() => renActuarialQueue(role, user.id, cases), [role, user.id, cases])

  const config = useMemo<DashboardConfig<RenewalCase>>(() => {
    const href = (rn: RenewalCase) => `/actuarial/renewals/${rn.id}`
    const open = (rn: RenewalCase) => navigate(href(rn))

    const companyCell = (rn: RenewalCase) => (
      <div className="sales-co">
        <RouterLink className="sales-co__name" to={href(rn)} onClick={(e) => e.stopPropagation()}>
          {rn.name}
        </RouterLink>
        <div className="sales-co__refs">
          <span><span className="sales-co__reflabel">Account</span> {rn.code}</span>
          <span className="sales-co__sep">·</span>
          <span><span className="sales-co__reflabel">Request</span> {rn.actuarial?.requestRef ?? renRequestRef(rn)}</span>
        </div>
      </div>
    )

    const periodCell = (rn: RenewalCase) => (
      <div style={{ lineHeight: 1.4 }}>
        <div>Expiry {formatDate(rn.currentContract.to)}</div>
        <Text type="secondary" style={{ fontSize: 12 }}>
          Renewal {formatDate(rn.renewal.from)} – {formatDate(rn.renewal.to)}
        </Text>
      </div>
    )

    const analystCell = (rn: RenewalCase) => {
      const name = renAssignedAnalystName(rn)
      return name ? <span>{name}</span> : <Text type="secondary">Unassigned</Text>
    }

    const nextCell = (rn: RenewalCase) => {
      const n = nextRenActuarialAction(rn)
      return (
        <div style={{ lineHeight: 1.4 }}>
          <div>{n.label}</div>
          <Text type="secondary" style={{ fontSize: 12 }}>{n.responsible}</Text>
        </div>
      )
    }

    const releasedCell = (rn: RenewalCase) => {
      const v = renLatestReleasedVersion(rn)
      return v != null ? <Tag color="green">v{v}</Tag> : <Text type="secondary">—</Text>
    }

    const actionCell = (rn: RenewalCase) => (
      <div className="sales-action" onClick={(e) => e.stopPropagation()}>
        <Button type="link" className="sales-action__cta" onClick={() => open(rn)}>Open request</Button>
      </div>
    )

    const inProgressColumns: ColumnsType<RenewalCase> = [
      { title: 'Company', key: 'company', render: (_, rn) => companyCell(rn) },
      { title: 'Period', key: 'period', width: 220, render: (_, rn) => periodCell(rn) },
      { title: 'Analyst', key: 'analyst', width: 120, render: (_, rn) => analystCell(rn) },
      { title: 'Next action', key: 'next', width: 180, render: (_, rn) => nextCell(rn) },
      { title: 'Action', key: 'action', width: 150, align: 'right', fixed: 'right', render: (_, rn) => actionCell(rn) },
    ]

    const completedColumns: ColumnsType<RenewalCase> = [
      { title: 'Company', key: 'company', render: (_, rn) => companyCell(rn) },
      { title: 'Renewal period', key: 'period', width: 220, render: (_, rn) => `${formatDate(rn.renewal.from)} – ${formatDate(rn.renewal.to)}` },
      { title: 'Analyst', key: 'analyst', width: 120, render: (_, rn) => analystCell(rn) },
      { title: 'Released version', key: 'released', width: 140, render: (_, rn) => releasedCell(rn) },
      { title: 'Action', key: 'action', width: 150, align: 'right', fixed: 'right', render: (_, rn) => actionCell(rn) },
    ]

    const renderMobileCard = (rn: RenewalCase) => (
      <div className="case-card">
        <div className="case-card__head">
          {companyCell(rn)}
          <RenActuarialStatusTag status={renActuarialStatus(rn)} />
        </div>
        <dl className="case-card__meta">
          <div><dt>Request</dt><dd>{rn.actuarial?.requestRef ?? renRequestRef(rn)} · {renActuarialRevisionLabel(rn)}</dd></div>
          <div><dt>Analyst</dt><dd>{renAssignedAnalystName(rn) ?? 'Unassigned'}</dd></div>
          <div><dt>Work area</dt><dd>{ACTUARIAL_AREA_LABELS[renCurrentArea(rn)]}</dd></div>
          <div><dt>Next action</dt><dd>{nextRenActuarialAction(rn).label}</dd></div>
        </dl>
        <div className="case-card__foot">{actionCell(rn)}</div>
      </div>
    )

    // Seed a fresh, unassigned renewal request into the Actuarial queue: pick the
    // first eligible account (preset 'new') whose renewal isn't already a request,
    // start its renewal, load the data extracts and mark the rate request raised —
    // no New Business touched, no duplicate created.
    const loadSample = () => {
      const taken = new Set(cases.filter(isRenActuarialRequest).map((rn) => rn.id))
      const acct = RENEWAL_ACCOUNTS.find((a) => a.preset === 'new' && !taken.has(renewalIdFor(a.code)))
      if (!acct) {
        message.info('Sample renewal requests are already in the queue.')
        return
      }
      const id = renewalIdFor(acct.code)
      startRenewal(acct)
      patchCase(id, (rn) => { withSampleRenActuarialRequest(rn) })
      message.success(`Loaded a sample renewal request for ${acct.name}.`)
    }

    const roleTitle =
      role === 'actuarial-analyst' ? 'Actuarial — My renewal requests'
        : role === 'actuarial-fa' ? 'Actuarial — Renewals'
          : 'Actuarial — Renewal Business'
    const supportingText =
      role === 'actuarial-analyst' ? 'Renewal requests assigned to you and the work that needs attention.'
        : role === 'actuarial-fa' ? 'Renewal requests across the queue (view only — the Supervisor approves and releases).'
          : 'The renewal queue — assign analysts, deck input packs, review quotations and release approved rate sheets.'

    return {
      deptId: `actuarial-renewal:${role}`,
      title: roleTitle,
      supportingText,
      secondaryAction: canActuarial(role, 'work') || canActuarial(role, 'assign')
        ? { label: 'Load sample data', icon: <DatabaseOutlined />, onClick: loadSample }
        : undefined,
      rowId: (rn) => rn.id,
      onRowClick: open,
      isCompleted: (rn) => isRenReleased(rn),
      // A freshly assigned request is still a "new request" for the analyst until
      // they actually start working (status moves past 'assigned' to 'in-review').
      isInProgress: (rn) => !isRenReleased(rn) && renActuarialStatus(rn) !== 'unassigned' && renActuarialStatus(rn) !== 'assigned',
      needsMyAction: (rn) => renActuarialNeedsMyAction(role, user.id, rn),
      searchText: (rn) =>
        [rn.name, rn.code, rn.actuarial?.requestRef ?? renRequestRef(rn)].filter(Boolean).join(' ').toLowerCase(),
      filters: [
        { key: 'channel', label: 'Business source', options: [
          { label: 'Direct', value: 'Direct' },
          { label: 'Agent', value: 'Agent' },
          { label: 'Broker', value: 'Broker' },
        ] },
        { key: 'request', label: 'Request type', options: [
          { label: 'Initial', value: 'initial' },
          { label: 'Revision', value: 'revision' },
        ] },
        { key: 'assignment', label: 'Assignment', options: [
          { label: 'Assigned to me', value: 'mine' },
          { label: 'Unassigned', value: 'unassigned' },
        ] },
      ],
      matchesFilters: (rn, s) => {
        if (s.channel && rn.channel !== s.channel) return false
        if (s.request === 'revision' && renActuarialStatus(rn) !== 'revision') return false
        if (s.request === 'initial' && renActuarialStatus(rn) === 'revision') return false
        if (s.assignment === 'mine' && rn.actuarial?.assignedAnalystId !== user.id) return false
        if (s.assignment === 'unassigned' && !!rn.actuarial?.assignedAnalystId) return false
        return true
      },
      extraViews: [
        { value: 'new-request', label: 'New Request', predicate: (rn: RenewalCase) => renActuarialStatus(rn) === 'unassigned' || renActuarialStatus(rn) === 'assigned', insertAfter: 'all' },
      ],
      inProgressColumns,
      completedColumns,
      scrollX: 1050,
      renderMobileCard,
      emptyText: role === 'actuarial-analyst'
        ? 'No renewal requests are assigned to you yet.'
        : 'No renewal rate requests in the queue yet. Use “Load sample data” to add one.',
    }
  }, [navigate, role, user.id, cases, startRenewal, patchCase, message])

  return <DepartmentDashboard<RenewalCase> config={config} rows={rows} loading={loading} error={error} onRetry={retry} />
}
