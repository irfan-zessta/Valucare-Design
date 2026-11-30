// ===========================================================================
// Coherent fictional seed data. All of this is clearly sample/simulated and is
// internally consistent: short names derive from the company name, each company
// has ONE consistent address, and member totals add up. No real policy values.
// ===========================================================================
import { makeCaseId, makeRequestRef, makeAccountRef, uid } from './ids'
import type { Address, BusinessSource, Case, Company, ProductType } from './types'

export function shortNameFrom(name: string): string {
  const stop = new Set(['and', 'the', 'of', 'inc', 'inc.', 'corp', 'corp.', 'co', 'co.'])
  return name
    .replace(/[.,]/g, '')
    .split(/\s+/)
    .filter((w) => !stop.has(w.toLowerCase()))
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
    .slice(0, 5)
}

function addr(line1: string, city: string, province: string, region: string, postalCode: string): Address {
  return { line1, city, province, region, postalCode }
}

function makeCompany(
  id: string,
  name: string,
  productType: ProductType,
  businessSource: BusinessSource,
  address: Address,
  contactName: string,
  extra?: Partial<Company>,
): Company {
  return {
    id,
    name,
    shortName: shortNameFrom(name),
    productType,
    businessSource,
    address,
    billingAddressSameAsCompany: true,
    contact: {
      name: contactName,
      role: 'HR Manager',
      email: `${contactName.split(' ')[0].toLowerCase()}@${shortNameFrom(name).toLowerCase()}.example`,
      phone: '+63 2 8888 0000',
    },
    ...extra,
  }
}

const now = '2026-11-10T09:00:00+08:00'

function baseCase(seq: number, company: Company): Case {
  const id = makeCaseId(seq)
  return {
    id,
    company,
    franchise: { status: 'draft', estimatedPrincipals: 0, estimatedDependents: 0 },
    quotation: { status: 'not-started', rateSheets: [] },
    offer: { proposals: [] },
    account: { status: 'not-created', contractMilestones: [], planCodeSetStatus: 'none', planCodes: [] },
    coverage: { status: 'not-activated' },
    memberData: { total: 0, accepted: 0, rejected: 0, importProcessed: false },
    handovers: [
      { department: 'MDA', label: 'MDA member setup', status: 'pending' },
      { department: 'Billing', label: 'Billing setup', status: 'pending' },
    ],
    documents: [],
    currentWorkArea: 'create-franchise',
    createdAt: now,
    updatedAt: now,
    isProspect: true,
    isCompleted: false,
  }
}

/** A fresh blank case for the Create flow (company captured in work area 1). */
export function makeBlankCase(seq: number, company: Company): Case {
  return baseCase(seq, company)
}

export function makeBlankCompany(seq: number): Company {
  return makeCompany(
    `co-${seq}`,
    '',
    'HMO',
    'Direct',
    addr('', '', '', '', ''),
    '',
  )
}

// --- Seeded demo cases across the journey ----------------------------------

export function seedCases(): { cases: Case[]; nextSeq: number } {
  const cases: Case[] = []

  // 1 — Prospect, draft franchise (Sales' turn)
  const c1 = baseCase(
    18,
    makeCompany('co-18', 'Tagumpay Professional Services Inc.', 'HMO', 'Direct',
      addr('12 Sampaguita St., Barangay San Antonio', 'Pasig City', 'Metro Manila', 'NCR', '1600'),
      'Liza Mercado'),
  )
  c1.franchise = { ...c1.franchise, status: 'draft', estimatedPrincipals: 230, estimatedDependents: 180 }
  cases.push(c1)

  // 2 — Franchise submitted, waiting for Account Services
  const c2 = baseCase(
    15,
    makeCompany('co-15', 'Masigla Retail Ventures Inc.', 'HMO', 'Direct',
      addr('88 Mabini Ave.', 'Cebu City', 'Cebu', 'Central Visayas', '6000'),
      'Rafael Ocampo'),
  )
  c2.franchise = { ...c2.franchise, status: 'submitted', estimatedPrincipals: 330, estimatedDependents: 300, submittedAt: now }
  cases.push(c2)

  // 3 — Returned by Account Services with specific corrections
  const c3 = baseCase(
    12,
    makeCompany('co-12', 'Habagat Realty Holdings Inc.', 'HMO', 'Direct',
      addr('5F Lakandula Bldg., Roxas Blvd.', 'Pasay City', 'Metro Manila', 'NCR', '1300'),
      'Teresa Dela Cruz'),
  )
  c3.franchise = {
    ...c3.franchise,
    status: 'returned',
    estimatedPrincipals: 75,
    estimatedDependents: 40,
    returnReasons: [
      { field: 'coverageStart', message: 'Coverage start date is before the signed intent date — please confirm the correct effectivity.' },
      { field: 'contact.email', message: 'Contact email bounced; provide a reachable address.' },
    ],
  }
  cases.push(c3)

  // 4 — Quotation submitted, waiting for Actuarial (Broker source)
  const c4 = baseCase(
    6,
    makeCompany('co-6', 'Malaya Construction and Development Corp.', 'HMO', 'Broker',
      addr('Km 21 Ortigas Ext.', 'Taytay', 'Rizal', 'CALABARZON', '1920'),
      'Noel Villanueva',
      { intermediaryName: 'Pioneer Insurance Brokers', intermediaryLicenseNo: 'IB-2024-0455' }),
  )
  c4.franchise = { ...c4.franchise, status: 'accepted', estimatedPrincipals: 480, estimatedDependents: 420, coverageStart: '2027-01-01' }
  c4.currentWorkArea = 'prepare-quotation'
  c4.isProspect = false
  c4.quotation = {
    status: 'submitted',
    requestRef: makeRequestRef(6),
    rateSheets: [],
    rateRequest: {
      requestedPlans: 'Plan A (Private), Plan B (Semi-private), Plan C (Ward)',
      roomBoard: 'Private / Semi-private / Ward',
      mblOptions: '₱200,000 · ₱150,000 · ₱100,000',
      dependentCoverage: 'Up to 3 qualified dependents per principal',
      targetRates: 'Within ±5% of the incumbent carrier',
      paymentModes: ['Annual', 'Semi-annual', 'Quarterly'],
      specialRequirements: 'Maternity waiting period waived for existing members; include annual physical exam.',
      jumbo: true,
      submittedAt: now,
    },
    requirements: [
      { key: 'member-data', label: 'Member Data (census)', status: 'Received' },
      { key: 'tor', label: 'Current SOB / TOR', status: 'Received' },
      { key: 'utilization', label: 'Utilization / claims experience', status: 'Not Available', note: 'No previous HMO experience — new business.' },
    ],
    torLines: [
      { benefit: 'Room & board', limit: 'Up to ₱4,000/day (Private)' },
      { benefit: 'Annual physical exam', limit: 'Once per member/year' },
      { benefit: 'Outpatient consultations', limit: 'Unlimited (accredited network)' },
      { benefit: 'Emergency care', limit: 'Up to MBL (accredited & non-accredited)' },
    ],
  }
  c4.documents = [
    { id: uid('doc'), name: 'Member Data (initial).xlsx', kind: 'Member Data', version: 1, providedBy: 'Noel Villanueva', uploadedAt: now, simulated: true },
    { id: uid('doc'), name: 'Current SOB / TOR.pdf', kind: 'TOR', version: 1, providedBy: 'Noel Villanueva', uploadedAt: now, simulated: true },
  ]
  cases.push(c4)

  // 5 — Offer in progress, proposal sent to client
  const c5 = baseCase(
    23,
    makeCompany('co-23', 'Ulap Cloud Systems Inc.', 'TPA', 'Direct',
      addr('2280 Chino Roces Ave.', 'Makati City', 'Metro Manila', 'NCR', '1231'),
      'Grace Tan'),
  )
  c5.franchise = { ...c5.franchise, status: 'accepted', estimatedPrincipals: 180, estimatedDependents: 120, coverageStart: '2026-12-01' }
  c5.currentWorkArea = 'finalize-offer'
  c5.isProspect = false
  const rs5 = { id: uid('rs'), version: 1, status: 'selected' as const, receivedAt: now, preparedBy: 'Actuarial (ACCUSA)' }
  c5.quotation = { status: 'responded', requestRef: makeRequestRef(23), rateSheets: [rs5] }
  c5.offer = {
    proposals: [
      {
        id: uid('prop'),
        version: 1,
        sobVersion: 1,
        rateSheetId: rs5.id,
        status: 'sent',
        createdAt: now,
        templateAdditions: ['Annual physical exam (template standard — not in requested TOR)'],
      },
    ],
  }
  cases.push(c5)

  // 6 — Completed, coverage active (Broker)
  const c6 = baseCase(
    9,
    makeCompany('co-9', 'Bagwis Logistics Corp.', 'HMO', 'Broker',
      addr('Warehouse 4, MacArthur Hwy.', 'San Fernando', 'Pampanga', 'Central Luzon', '2000'),
      'Marco Aguilar',
      { intermediaryName: 'Summit General Agency', intermediaryLicenseNo: 'AG-2023-0121' }),
  )
  c6.franchise = { ...c6.franchise, status: 'accepted', estimatedPrincipals: 520, estimatedDependents: 610, coverageStart: '2026-11-01' }
  c6.currentWorkArea = 'activate-handover'
  c6.isProspect = false
  c6.isCompleted = true
  const rs6 = { id: uid('rs'), version: 2, status: 'selected' as const, receivedAt: now, preparedBy: 'Actuarial (ACCUSA)' }
  c6.quotation = { status: 'responded', requestRef: makeRequestRef(9), rateSheets: [rs6] }
  c6.offer = {
    acceptedProposalId: 'accepted',
    proposals: [
      { id: 'accepted', version: 2, sobVersion: 2, rateSheetId: rs6.id, status: 'accepted', createdAt: now, acceptedAt: now, templateAdditions: [] },
    ],
  }
  c6.account = {
    status: 'approved',
    accountRef: makeAccountRef(9),
    contractMilestones: [
      { label: 'Contract drafted', done: true, at: now },
      { label: 'Contract signed', done: true, at: now },
    ],
    planCodeSetStatus: 'approved',
    planCodes: [
      { id: uid('pc'), code: 'BAGWIS-PRM-A', planMemberType: 'Principal', roomEntitlement: 'Semi-private', mbl: 200000, rate: 14500, linkedSobVersion: 2 },
      { id: uid('pc'), code: 'BAGWIS-PRM-D', planMemberType: 'Dependent', roomEntitlement: 'Ward', mbl: 150000, rate: 11200, linkedSobVersion: 2 },
    ],
  }
  c6.coverage = { status: 'active', effectiveDate: '2026-11-01' }
  c6.memberData = { total: 1130, accepted: 1124, rejected: 6, importProcessed: true }
  c6.handovers = [
    { department: 'MDA', label: 'MDA member setup', status: 'acknowledged' },
    { department: 'Billing', label: 'Billing setup', status: 'acknowledged' },
  ]
  cases.push(c6)

  // --- 20 brand-new Actuarial requests (unassigned → "New Request" tab) ------
  // Each is a submitted rate request with coherent detail but NO actuarial
  // working record yet, so actuarialStatus() derives 'unassigned'. The whole
  // department queue (Supervisor / FA) sees these the moment Sales submits.
  const newRequestSeqs: number[] = []
  NEW_REQUEST_COMPANIES.forEach((d, i) => {
    const seq = 100 + i
    newRequestSeqs.push(seq)
    const c = baseCase(
      seq,
      makeCompany(`co-${seq}`, d.name, d.productType, d.businessSource,
        addr(d.line1, d.city, d.province, d.region, d.postalCode), d.contact,
        d.businessSource === 'Broker'
          ? { intermediaryName: d.intermediaryName, intermediaryLicenseNo: d.intermediaryLicenseNo }
          : undefined),
    )
    c.franchise = {
      ...c.franchise,
      status: 'accepted',
      estimatedPrincipals: d.principals,
      estimatedDependents: d.dependents,
      coverageStart: d.coverageStart,
    }
    c.currentWorkArea = 'prepare-quotation'
    c.isProspect = false
    c.quotation = {
      status: 'submitted',
      requestRef: makeRequestRef(seq),
      rateSheets: [],
      rateRequest: {
        requestedPlans: 'Plan A (Private), Plan B (Semi-private), Plan C (Ward)',
        roomBoard: 'Private / Semi-private / Ward',
        mblOptions: '₱200,000 · ₱150,000 · ₱100,000',
        dependentCoverage: 'Up to 3 qualified dependents per principal',
        targetRates: 'Within ±5% of the incumbent carrier',
        paymentModes: ['Annual', 'Semi-annual'],
        jumbo: d.principals + d.dependents >= 1000,
        submittedAt: now,
      },
    }
    cases.push(c)
  })

  // Next sequence number is above the highest seeded case number.
  const nextSeq = Math.max(18, 15, 12, 6, 23, 9, ...newRequestSeqs) + 1
  return { cases, nextSeq }
}

// 20 fictional companies for the "New Request" Actuarial queue. All clearly
// sample data; member totals are internally consistent per company.
interface NewRequestSeed {
  name: string
  productType: ProductType
  businessSource: BusinessSource
  line1: string
  city: string
  province: string
  region: string
  postalCode: string
  contact: string
  principals: number
  dependents: number
  coverageStart: string
  intermediaryName?: string
  intermediaryLicenseNo?: string
}

const NEW_REQUEST_COMPANIES: NewRequestSeed[] = [
  { name: 'Sinag Energy Solutions Inc.', productType: 'HMO', businessSource: 'Direct', line1: '14 Katipunan Ave.', city: 'Quezon City', province: 'Metro Manila', region: 'NCR', postalCode: '1108', contact: 'Andrea Lim', principals: 210, dependents: 160, coverageStart: '2027-01-01' },
  { name: 'Alon Maritime Services Corp.', productType: 'HMO', businessSource: 'Broker', line1: '7 Harbor Dr.', city: 'Davao City', province: 'Davao del Sur', region: 'Davao Region', postalCode: '8000', contact: 'Rico Panganiban', principals: 340, dependents: 280, coverageStart: '2027-01-01', intermediaryName: 'Pioneer Insurance Brokers', intermediaryLicenseNo: 'IB-2024-0455' },
  { name: 'Liwayway Food Manufacturing Inc.', productType: 'HMO', businessSource: 'Direct', line1: '220 Governor Dr.', city: 'Dasmariñas', province: 'Cavite', region: 'CALABARZON', postalCode: '4114', contact: 'Maricel Ramos', principals: 520, dependents: 610, coverageStart: '2027-02-01' },
  { name: 'Tala Financial Group Inc.', productType: 'TPA', businessSource: 'Direct', line1: '6F Ayala Triangle', city: 'Makati City', province: 'Metro Manila', region: 'NCR', postalCode: '1226', contact: 'Jonas Reyes', principals: 150, dependents: 90, coverageStart: '2027-01-15' },
  { name: 'Bukal Water Districts Corp.', productType: 'HMO', businessSource: 'Direct', line1: '3 Rizal St.', city: 'Iloilo City', province: 'Iloilo', region: 'Western Visayas', postalCode: '5000', contact: 'Elena Cruz', principals: 190, dependents: 140, coverageStart: '2027-02-01' },
  { name: 'Himpapawid Airways Support Inc.', productType: 'HMO', businessSource: 'Broker', line1: 'Terminal Rd., Clark', city: 'Angeles City', province: 'Pampanga', region: 'Central Luzon', postalCode: '2009', contact: 'Paolo Tan', principals: 410, dependents: 360, coverageStart: '2027-03-01', intermediaryName: 'Summit General Agency', intermediaryLicenseNo: 'AG-2023-0121' },
  { name: 'Marahuyo Hospitality Group Inc.', productType: 'HMO', businessSource: 'Direct', line1: '19 Beachfront Ave.', city: 'Lapu-Lapu City', province: 'Cebu', region: 'Central Visayas', postalCode: '6015', contact: 'Celine Yap', principals: 280, dependents: 220, coverageStart: '2027-01-01' },
  { name: 'Dagitab Electronics Mfg. Corp.', productType: 'HMO', businessSource: 'Direct', line1: 'Lot 5, FTI Complex', city: 'Taguig City', province: 'Metro Manila', region: 'NCR', postalCode: '1630', contact: 'Victor Sy', principals: 640, dependents: 540, coverageStart: '2027-02-15' },
  { name: 'Payapa Senior Care Inc.', productType: 'HMO', businessSource: 'Direct', line1: '42 Serenity Rd.', city: 'Baguio City', province: 'Benguet', region: 'CAR', postalCode: '2600', contact: 'Teresa Lopez', principals: 95, dependents: 60, coverageStart: '2027-01-15' },
  { name: 'Agos River Transport Corp.', productType: 'TPA', businessSource: 'Broker', line1: '2 Riverside Rd.', city: 'Cagayan de Oro', province: 'Misamis Oriental', region: 'Northern Mindanao', postalCode: '9000', contact: 'Ramon Castro', principals: 230, dependents: 175, coverageStart: '2027-03-01', intermediaryName: 'Pioneer Insurance Brokers', intermediaryLicenseNo: 'IB-2024-0455' },
  { name: 'Silahis Hotels and Resorts Inc.', productType: 'HMO', businessSource: 'Direct', line1: '100 Roxas Blvd.', city: 'Manila', province: 'Metro Manila', region: 'NCR', postalCode: '1000', contact: 'Grace Villar', principals: 360, dependents: 300, coverageStart: '2027-02-01' },
  { name: 'Kalasag Security Agency Inc.', productType: 'HMO', businessSource: 'Direct', line1: '77 EDSA', city: 'Mandaluyong City', province: 'Metro Manila', region: 'NCR', postalCode: '1550', contact: 'Dennis Aquino', principals: 480, dependents: 210, coverageStart: '2027-01-01' },
  { name: 'Mithi Educational Foundation Inc.', productType: 'HMO', businessSource: 'Direct', line1: '5 University Ave.', city: 'Los Baños', province: 'Laguna', region: 'CALABARZON', postalCode: '4030', contact: 'Olivia Santos', principals: 175, dependents: 130, coverageStart: '2027-03-01' },
  { name: 'Tanglaw Media Networks Inc.', productType: 'TPA', businessSource: 'Direct', line1: '9F Eastwood City', city: 'Quezon City', province: 'Metro Manila', region: 'NCR', postalCode: '1110', contact: 'Miguel Flores', principals: 240, dependents: 190, coverageStart: '2027-02-15' },
  { name: 'Haraya Design and Build Corp.', productType: 'HMO', businessSource: 'Broker', line1: 'Km 18 Aguinaldo Hwy.', city: 'Bacoor', province: 'Cavite', region: 'CALABARZON', postalCode: '4102', contact: 'Patricia Gomez', principals: 320, dependents: 260, coverageStart: '2027-01-15', intermediaryName: 'Summit General Agency', intermediaryLicenseNo: 'AG-2023-0121' },
  { name: 'Ginhawa Wellness Clinics Inc.', productType: 'HMO', businessSource: 'Direct', line1: '33 Health Park', city: 'Pasig City', province: 'Metro Manila', region: 'NCR', postalCode: '1600', contact: 'Hannah Dizon', principals: 120, dependents: 85, coverageStart: '2027-02-01' },
  { name: 'Batingaw Telecom Services Inc.', productType: 'TPA', businessSource: 'Direct', line1: '12F BGC Corporate Center', city: 'Taguig City', province: 'Metro Manila', region: 'NCR', postalCode: '1634', contact: 'Carlo Mendoza', principals: 560, dependents: 470, coverageStart: '2027-03-01' },
  { name: 'Sampaguita Textile Mills Inc.', productType: 'HMO', businessSource: 'Direct', line1: 'Lot 9, Carmelray IP', city: 'Calamba', province: 'Laguna', region: 'CALABARZON', postalCode: '4027', contact: 'Rosario Bautista', principals: 420, dependents: 380, coverageStart: '2027-01-01' },
  { name: 'Pandayan Hardware Trading Corp.', productType: 'HMO', businessSource: 'Direct', line1: '15 Commerce St.', city: 'Bacolod City', province: 'Negros Occidental', region: 'Western Visayas', postalCode: '6100', contact: 'Edgar Navarro', principals: 260, dependents: 200, coverageStart: '2027-02-15' },
  { name: 'Aruga Pharmaceuticals Inc.', productType: 'HMO', businessSource: 'Broker', line1: '8F Science Hub', city: 'Muntinlupa City', province: 'Metro Manila', region: 'NCR', postalCode: '1781', contact: 'Isabel Chua', principals: 300, dependents: 250, coverageStart: '2027-03-01', intermediaryName: 'Pioneer Insurance Brokers', intermediaryLicenseNo: 'IB-2024-0455' },
]
