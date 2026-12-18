import { type Enquiry, type Permissions, type App } from '@campus/contracts'
import { day } from '../lib/format'

export const pages = ['Leads', 'Follow-ups', 'Students', 'Fees', 'Learning'] as const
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
  Apps: '/',
  CRM: '/crm',
  ERP: '/erp',
  LMS: '/lms',
  HRMS: '/hrms',
  'Team access': '/access',
  Leads: '/admissions',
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

export const sections: Record<App, Page[]> = {
  CRM: ['Leads', 'Follow-ups', ...crmPages],
  ERP: ['Students', 'Fees'],
  LMS: ['Learning'],
  HRMS: [],
}
export function owner(page: Page): App | undefined {
  if (page === 'Apps') return
  if (page === 'Team access') return 'CRM'
  return (Object.keys(sections) as App[]).find(
    (app) => app === page || sections[app].includes(page),
  )
}
export function allowed(page: Page, p: Permissions) {
  switch (page) {
    case 'Apps':
      return true
    case 'Team access':
      return p.schoolAdmin
    case 'CRM':
    case 'LMS':
    case 'ERP':
    case 'HRMS':
      return p.apps.includes(page)
    case 'Students':
      return p.roster
    case 'Fees':
      return p.fees
    case 'Learning':
      return p.lessons
    case 'CRM settings':
      return p.crmAdmin
    default:
      return sections.CRM.includes(page) && p.crmRead
  }
}
