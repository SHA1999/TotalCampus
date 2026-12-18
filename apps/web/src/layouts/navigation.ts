import { type Enquiry } from '@campus/contracts'
import { day } from '@/lib/format'

export const pages = ['Admissions', 'Follow-ups', 'Students', 'Fees', 'Learning'] as const
export const crmPages = [
  'Inbox',
  'Contacts',
  'Deals',
  'Tasks',
  'Calls',
  'Reports',
  'CRM settings',
] as const
export type Page = keyof typeof paths
export const paths = {
  Admissions: '/',
  'Follow-ups': '/admissions/follow-ups',
  Students: '/erp/students',
  Fees: '/erp/fees',
  Learning: '/lms/learning',
  Inbox: '/crm/inbox',
  Contacts: '/crm/contacts',
  Deals: '/crm/deals',
  Tasks: '/crm/tasks',
  Calls: '/crm/calls',
  Reports: '/crm/reports',
  'CRM settings': '/crm/settings',
} as const
export const todayOrLate = (e: Enquiry) =>
  e.stage !== 'Admitted' && e.followUp && e.followUp <= day()
