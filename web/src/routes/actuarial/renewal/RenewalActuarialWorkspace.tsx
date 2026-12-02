// ===========================================================================
// Actuarial renewal request workspace. Mirrors the New Business request layout:
// a header card (account, references, assigned analyst, status) beside the five
// work-area stepper, then the active work-area panel, with supporting documents
// and the rate-sheet versions available without leaving the request.
//
// The request IS the shared RenewalCase — opening it always opens the correct
// account and renewal; nothing new is created. A direct link to a seedable sample
// account starts its renewal (like the Sales renewal workspace does).
// ===========================================================================
import { useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Button, Result, Space } from 'antd'
import { useRenewals } from '../../../state/RenewalProvider'
import { useActiveUser } from '../../../state/ActiveUserProvider'
import { AccessDenied } from '../../../components/access/AccessGuards'
import { PageHeader } from '../../../components/ui/PageHeader'
import { ACTUARIAL_AREA_ORDER, type ActuarialAreaId } from '../../../domain/types'
import { roleLabel } from '../../../domain/access'
import { accountById, type RenewalCase } from '../../../domain/renewal'
import {
  canOpenRenActuarialRequest, isRenActuarialRequest, nextRenActuarialAction,
  renActuarialStatus, renAssignedAnalystName, renCurrentArea,
} from '../../../domain/renewalActuarial'
import { formatDate } from '../../../lib/format'
import { RenActuarialStepper, RenActuarialStatusTag } from './shared'
import { RenReviewRequest } from './areas/RenReviewRequest'
import { RenInputsBenefits } from './areas/RenInputsBenefits'
import { RenPricingRateSheet } from './areas/pricing/RenPricingRateSheet'
import { RenReviewApproval } from './areas/RenReviewApproval'
import { RenReleaseTracking } from './areas/RenReleaseTracking'
import { RenRequestSupporting, RenRateSheetVersions } from './supportingCards'

const AREAS = new Set<string>(ACTUARIAL_AREA_ORDER)

export default function RenewalActuarialWorkspace() {
  const { id = '', area = '' } = useParams()
  const navigate = useNavigate()
  const { getCase, startRenewal, patchCase } = useRenewals()
  const { role, user } = useActiveUser()

  const rn = getCase(id)
  const seedable = accountById(id)
  useEffect(() => {
    if (!rn && seedable) startRenewal(seedable)
  }, [rn, seedable, startRenewal])

  if (!rn) {
    if (seedable) return <div className="app-page" />
    return (
      <div className="app-page">
        <Result status="404" title="Renewal request not found"
          subTitle={`We couldn't find renewal ${id}. Open it from the Actuarial renewal queue.`}
          extra={<Button type="primary" onClick={() => navigate('/actuarial/renewals')}>Back to Renewal Business</Button>} />
      </div>
    )
  }

  if (!isRenActuarialRequest(rn)) {
    return (
      <div className="app-page">
        <Result status="info" title="No rate request yet"
          subTitle={`${rn.name} hasn't raised a renewal rate request to Actuarial. It will appear here once Sales reaches the quotation-request step.`}
          extra={<Button type="primary" onClick={() => navigate('/actuarial/renewals')}>Back to Renewal Business</Button>} />
      </div>
    )
  }

  if (!canOpenRenActuarialRequest(role, user.id, rn)) {
    return (
      <AccessDenied
        title="This request isn’t in your worklist"
        detail={`The ${roleLabel(role)} role can’t open this renewal request. Here is your own worklist instead.`} />
    )
  }

  const activeArea = (AREAS.has(area) ? area : renCurrentArea(rn)) as ActuarialAreaId
  const goArea = (a: ActuarialAreaId) => navigate(`/actuarial/renewals/${rn.id}/${a}`)
  const patch = (recipe: (rn: RenewalCase) => void) => patchCase(rn.id, recipe)
  const areaProps = { rn, patch, goArea, role, user }

  const analyst = renAssignedAnalystName(rn)
  const next = nextRenActuarialAction(rn)

  return (
    <div className="app-page app-page--wide">
      <div className="app-pageheader-cards">
        <div className="app-pageheader-card app-pageheader-card--name">
          <PageHeader
            breadcrumb={[{ title: 'Actuarial' }, { title: 'Renewal Business', to: '/actuarial/renewals' }, { title: rn.name }]}
            title={rn.name}
            supporting={
              <>
                {rn.code}
                {' · '}Expiry {formatDate(rn.currentContract.to)}
                {' · '}Analyst: {analyst ?? 'Unassigned'}
                {' · '}Next: {next.label} ({next.responsible})
              </>
            }
            extra={<RenActuarialStatusTag status={renActuarialStatus(rn)} />}
          />
        </div>
        <div className="app-pageheader-card app-pageheader-card--stepper">
          <RenActuarialStepper rn={rn} viewing={activeArea} onSelect={goArea} />
        </div>
      </div>

      <Space orientation="vertical" size="large" style={{ display: 'flex' }}>
        {activeArea === 'review' ? (
          <RenReviewRequest {...areaProps} />
        ) : activeArea === 'inputs' ? (
          <RenInputsBenefits {...areaProps} />
        ) : activeArea === 'pricing' ? (
          <RenPricingRateSheet {...areaProps} />
        ) : activeArea === 'approval' ? (
          <RenReviewApproval {...areaProps} />
        ) : (
          <RenReleaseTracking {...areaProps} />
        )}
        {activeArea === 'approval' || activeArea === 'release'
          ? <RenRateSheetVersions rn={rn} />
          : <RenRequestSupporting rn={rn} />}
      </Space>
    </div>
  )
}
