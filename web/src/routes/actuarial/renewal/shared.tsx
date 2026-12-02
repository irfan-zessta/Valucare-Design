// ===========================================================================
// Shared building blocks for the Actuarial Corporate RENEWAL screens:
//   • RenActuarialProps — the context each work-area panel receives;
//   • RenActuarialStepper — the five work-area navigator (reuses the New Business
//     app-stepper CSS so it matches the New Business journey exactly);
//   • RenActuarialStatusTag — the status chip used across the queue and header.
// Everything renders the shared RenewalCase record; nothing creates a new
// franchise, account or franchise-approval process.
// ===========================================================================
import type { ReactNode } from 'react'
import { Tag } from 'antd'
import {
  AuditOutlined, CalculatorOutlined, FileSearchOutlined, RocketOutlined, SolutionOutlined,
} from '@ant-design/icons'
import {
  ACTUARIAL_AREA_LABELS, ACTUARIAL_AREA_ORDER, type ActuarialAreaId,
} from '../../../domain/types'
import type { RenewalCase } from '../../../domain/renewal'
import {
  renActuarialStatus, renActuarialStatusMeta, renCurrentArea, renFurthestArea,
  type RenActuarialStatus,
} from '../../../domain/renewalActuarial'
import type { RoleKey } from '../../../domain/access'
import type { DemoUser } from '../../../domain/demoRoster'

export interface RenActuarialProps {
  rn: RenewalCase
  /** Mutate the renewal case (recipe runs on a clone), persist and re-render. */
  patch: (recipe: (rn: RenewalCase) => void) => void
  /** Navigate to another work area of this request. */
  goArea: (a: ActuarialAreaId) => void
  role: RoleKey
  user: DemoUser
}

const AREA_ICONS: Record<ActuarialAreaId, ReactNode> = {
  review: <FileSearchOutlined />,
  inputs: <SolutionOutlined />,
  pricing: <CalculatorOutlined />,
  approval: <AuditOutlined />,
  release: <RocketOutlined />,
}

export function RenActuarialStatusTag({ status }: { status: RenActuarialStatus }) {
  const meta = renActuarialStatusMeta(status)
  return <Tag color={meta.color}>{meta.label}</Tag>
}

export function RenActuarialStepper({
  rn, viewing, onSelect,
}: {
  rn: RenewalCase
  viewing: ActuarialAreaId
  onSelect: (a: ActuarialAreaId) => void
}) {
  const cur = renCurrentArea(rn)
  const reachableIdx = ACTUARIAL_AREA_ORDER.indexOf(renFurthestArea(rn))
  const curIdx = ACTUARIAL_AREA_ORDER.indexOf(cur)
  return (
    <div className="app-stepper app-stepper--minimal">
      {ACTUARIAL_AREA_ORDER.map((a, i) => {
        const state = i === curIdx ? ' is-active' : i < curIdx ? ' is-done' : ''
        const reached = i <= Math.max(curIdx, reachableIdx)
        const cls =
          'app-stepper__item' + state + (reached ? ' is-clickable' : '') + (viewing === a ? ' is-viewing' : '')
        const dotCls = 'app-stepper__dot' + state
        const inner = (
          <>
            <span className={dotCls}>{AREA_ICONS[a]}</span>
            <div className="app-stepper__label">{ACTUARIAL_AREA_LABELS[a]}</div>
          </>
        )
        return reached ? (
          <button key={a} type="button" className={cls} onClick={() => onSelect(a)}
            aria-label={`Go to ${ACTUARIAL_AREA_LABELS[a]}`} aria-current={viewing === a ? 'step' : undefined}>
            {inner}
          </button>
        ) : (
          <div key={a} className={cls}>{inner}</div>
        )
      })}
    </div>
  )
}

export function CaseRenActuarialStatusTag({ rn }: { rn: RenewalCase }) {
  return <RenActuarialStatusTag status={renActuarialStatus(rn)} />
}
