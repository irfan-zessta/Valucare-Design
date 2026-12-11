// ===========================================================================
// Agent / Broker master records — the small directory of intermediaries a lead
// can be attributed to. Kept here (not inline in a form) so every surface that
// needs to look one up — the New Lead popup, lead detail, franchise prefill —
// reads the SAME source and saves both the stable record id and display name.
//
// Prototype master data. In production this comes from the intermediary master;
// the shape (id + display name + licence) is what the rest of the app relies on.
// Names deliberately match the broker names already used in sampleData so a
// franchise seeded from a lead reads consistently.
// ===========================================================================
import type { BusinessSource } from './types'

export type IntermediaryKind = 'Agent' | 'Broker'

export interface Intermediary {
  id: string
  name: string
  kind: IntermediaryKind
  licenseNo: string
}

/** Licensed agents (individual intermediaries). */
export const AGENTS: Intermediary[] = [
  { id: 'AGT-0001', name: 'Marisol Reyes', kind: 'Agent', licenseNo: 'AG-2024-0188' },
  { id: 'AGT-0002', name: 'Dennis Lacsina', kind: 'Agent', licenseNo: 'AG-2023-0342' },
  { id: 'AGT-0003', name: 'Grace Fernandez', kind: 'Agent', licenseNo: 'AG-2025-0071' },
  { id: 'AGT-0004', name: 'Summit General Agency', kind: 'Agent', licenseNo: 'AG-2023-0121' },
]

/** Licensed brokers (brokerage firms). */
export const BROKERS: Intermediary[] = [
  { id: 'BRK-0001', name: 'Pioneer Insurance Brokers', kind: 'Broker', licenseNo: 'IB-2024-0455' },
  { id: 'BRK-0002', name: 'Metro Risk Advisors', kind: 'Broker', licenseNo: 'IB-2022-0310' },
  { id: 'BRK-0003', name: 'Archipelago Benefits Brokers', kind: 'Broker', licenseNo: 'IB-2025-0092' },
]

export const INTERMEDIARIES: Intermediary[] = [...AGENTS, ...BROKERS]

/** The master list for a business source (Agent → agents, Broker → brokers). */
export function intermediariesForSource(source: BusinessSource): Intermediary[] {
  if (source === 'Agent') return AGENTS
  if (source === 'Broker') return BROKERS
  return []
}

/** Look up an intermediary by its stable record id. */
export function findIntermediary(id: string | undefined): Intermediary | undefined {
  if (!id) return undefined
  return INTERMEDIARIES.find((m) => m.id === id)
}
