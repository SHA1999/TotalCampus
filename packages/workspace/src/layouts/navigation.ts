import { type Enquiry, type Permissions, type App } from '@campus/contracts'
import { day } from '../lib/format'

export const pages = [
  'Leads',
  'Follow-ups',
  'Applications',
  'Onboarding',
  'Students',
  'Attendance',
  'Timetable',
  'Exams',
  'Transport',
  'Hostel',
  'Notices',
  'Notifications',
  'Family messages',
  'Certificates',
  'Fees',
  'Fee billing',
  'Accounting',
  'Purchasing',
  'Stock',
  'Assets',
  'My classes',
  'Classwork',
  'Courses',
  'Learning',
  'Staff',
  'Staff attendance',
  'Staff leave',
  'Payroll',
  'My HR',
] as const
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
// School-wide settings. They belong to the main shell, not to an app, so they show without an app sidebar.
export const settingsPages = ['Team access', 'Audit log', 'Security'] as const
export const isSetting = (page: Page) => (settingsPages as readonly Page[]).includes(page)
export const paths = {
  Apps: '/',
  CRM: '/crm',
  ERP: '/erp',
  LMS: '/lms',
  HRMS: '/hrms',
  Portal: '/portal',
  'Phone app': '/m',
  'Team access': '/access',
  'Audit log': '/access/audit',
  Security: '/access/security',
  Leads: '/admissions',
  'Follow-ups': '/admissions/follow-ups',
  Applications: '/admissions/applications',
  Onboarding: '/admissions/onboarding',
  Students: '/erp/students',
  Attendance: '/erp/attendance',
  Timetable: '/erp/timetable',
  Exams: '/erp/exams',
  Transport: '/erp/transport',
  Hostel: '/erp/hostel',
  Notices: '/erp/notices',
  Notifications: '/erp/notifications',
  'Family messages': '/erp/messages',
  Certificates: '/erp/certificates',
  Fees: '/erp/fees',
  'Fee billing': '/erp/billing',
  Accounting: '/erp/accounting',
  Purchasing: '/erp/purchasing',
  Stock: '/erp/stock',
  Assets: '/erp/assets',
  'My classes': '/lms/classes',
  Classwork: '/lms/classwork',
  Courses: '/lms/courses',
  Learning: '/lms/learning',
  Staff: '/hrms/staff',
  'Staff attendance': '/hrms/attendance',
  'Staff leave': '/hrms/leave',
  Payroll: '/hrms/payroll',
  'My HR': '/hrms/me',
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

// Core ERP pages come before school pages, the way ERPNext puts accounts,
// buying and stock ahead of its Education module.
export const erpGroups = [
  { label: 'Core ERP', pages: ['Accounting', 'Purchasing', 'Stock', 'Assets'] },
  {
    label: 'School',
    pages: [
      'Students',
      'Attendance',
      'Timetable',
      'Exams',
      'Certificates',
      'Fees',
      'Fee billing',
      'Transport',
      'Hostel',
      'Notices',
      'Notifications',
      'Family messages',
    ],
  },
] as const satisfies readonly { label: string; pages: readonly Page[] }[]

export const sections: Record<App, Page[]> = {
  CRM: ['Leads', 'Follow-ups', 'Applications', 'Onboarding', ...crmPages],
  ERP: erpGroups.flatMap((g) => g.pages),
  LMS: ['My classes', 'Classwork', 'Courses', 'Learning'],
  HRMS: ['Staff', 'Staff attendance', 'Staff leave', 'Payroll', 'My HR'],
  Portal: [],
}

// The sidebar's headed groups, in order. A heading shows only when the
// signed-in person may open at least one page under it.
export const navGroups: { label?: string; pages: readonly Page[] }[] = [
  { label: 'Pipeline', pages: ['Leads', 'Follow-ups', 'Applications', 'Onboarding'] },
  { label: 'CRM', pages: crmPages },
  ...erpGroups,
  { pages: sections.LMS },
  { pages: sections.HRMS },
]

export function owner(page: Page): App | undefined {
  if (page === 'Apps') return
  if (page === 'Phone app') return 'Portal'
  if (page === 'Team access' || page === 'Audit log' || page === 'Security') return 'CRM'
  return (Object.keys(sections) as App[]).find(
    (app) => app === page || sections[app].includes(page),
  )
}
export function allowed(page: Page, p: Permissions) {
  switch (page) {
    case 'Apps':
      return true
    case 'Team access':
    case 'Audit log':
      return p.schoolAdmin
    case 'Security':
      return true
    case 'Phone app':
      return p.family
    case 'CRM':
    case 'LMS':
    case 'ERP':
    case 'HRMS':
    case 'Portal':
      return p.apps.includes(page)
    case 'Students':
    case 'Attendance':
    case 'Timetable':
    case 'Exams':
      return p.roster
    case 'Transport':
    case 'Hostel':
      return p.roster || p.fees
    case 'Notices':
    case 'Notifications':
    case 'Certificates':
      return p.manageAcademics
    case 'Family messages':
      return p.roster
    case 'Fees':
    case 'Fee billing':
    case 'Accounting':
    case 'Purchasing':
    case 'Stock':
    case 'Assets':
      return p.fees
    case 'My classes':
    case 'Classwork':
    case 'Courses':
      return p.teach || p.family
    case 'Learning':
      return p.lessons
    case 'Staff':
    case 'Staff attendance':
      return p.hrStaff
    case 'Staff leave':
      return p.hrStaff || p.hrLeave
    case 'Payroll':
      return p.hrManage
    case 'My HR':
      return p.hrSelf
    case 'CRM settings':
      return p.crmAdmin
    default:
      return sections.CRM.includes(page) && p.crmRead
  }
}
