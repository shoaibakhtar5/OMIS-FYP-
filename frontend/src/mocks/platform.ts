import type { PlatformOrganization } from '../types'
import { MOCK_ORG_ID } from './users'

/**
 * Organizations on the OMIS platform, as the Super Admin manages them.
 * userCount is worked out from the users at request time, so it is not
 * stored here.
 */
export type OrganizationRecord = Omit<PlatformOrganization, 'userCount'>

export const MOCK_PLATFORM_ORGS: OrganizationRecord[] = [
  {
    id: MOCK_ORG_ID,
    name: 'Nexora Technologies',
    status: 'ACTIVE',
    contactName: 'Ayesha Khan',
    contactEmail: 'ceo@omis.test',
    message: 'Software house in Islamabad, about 60 people.',
    createdAt: '2026-08-30T06:00:00Z',
    decidedAt: '2026-09-01T04:00:00Z',
    rejectionReason: null,
  },
  {
    id: 'org-req-1',
    name: 'Margalla Foods',
    status: 'PENDING',
    contactName: 'Imran Qureshi',
    contactEmail: 'imran@margalla.example.com',
    message: 'We hold weekly operations meetings in Urdu and English.',
    createdAt: '2026-11-30T09:15:00Z',
    decidedAt: null,
    rejectionReason: null,
  },
  {
    id: 'org-req-2',
    name: 'Indus Logistics',
    status: 'PENDING',
    contactName: 'Mehwish Tariq',
    contactEmail: 'mehwish@indus.example.com',
    message: null,
    createdAt: '2026-11-28T13:40:00Z',
    decidedAt: null,
    rejectionReason: null,
  },
  {
    id: 'org-saffron',
    name: 'Saffron Studio',
    status: 'SUSPENDED',
    contactName: 'Zainab Iqbal',
    contactEmail: 'saffron@omis.test',
    message: 'Design agency, 12 people.',
    createdAt: '2026-10-02T07:00:00Z',
    decidedAt: '2026-10-03T05:00:00Z',
    rejectionReason: null,
  },
  {
    id: 'org-rej-1',
    name: 'Quick Cab Rentals',
    status: 'REJECTED',
    contactName: 'Asad Mir',
    contactEmail: 'asad@quickcab.example.com',
    message: 'Can we try it for free?',
    createdAt: '2026-11-10T10:00:00Z',
    decidedAt: '2026-11-11T08:30:00Z',
    rejectionReason: 'Not part of the pilot group.',
  },
]
