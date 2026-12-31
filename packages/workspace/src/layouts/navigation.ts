import { type Permissions, type App } from '@campus/contracts'

export const pages = [
  'Leads',
  'Follow-ups',
  'Applications',
  'Admissions',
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
  'Fee billing',
  'Uniforms and books',
  'Accounting',
  'Purchasing',
  'Stock',
  'Assets',
  'My classes',
  'Classwork',
  'Courses',
  'Library',
  'Staff',
  'Staff attendance',
  'Staff leave',
  'Payroll',
  'Staff reports',
  'My HR',
] as const
export const crmPages = [
  'Inbox',
  'Support',
  'Contacts',
  'Deals',
  'Tasks',
  'Calls',
  'Reports',
  'CRM settings',
] as const
export type Page = keyof typeof paths
// School-wide settings. They belong to the main shell, not to an app, so they show without an app sidebar.
export const settingsPages = [
  'Team access',
  'School profile',
  'Branches',
  'Audit log',
  'Payments',
  'AI',
  'Security',
] as const
export const isSetting = (page: Page) => (settingsPages as readonly Page[]).includes(page)
export const paths = {
  Apps: '/',
  CRM: '/crm',
  ERP: '/erp',
  LMS: '/lms',
  HRMS: '/hrms',
  Portal: '/portal',
  'Team access': '/access',
  'School profile': '/access/school',
  Branches: '/access/branches',
  'Audit log': '/access/audit',
  Payments: '/access/payments',
  AI: '/access/ai',
  Security: '/access/security',
  Leads: '/admissions',
  'Follow-ups': '/admissions/follow-ups',
  Applications: '/admissions/applications',
  Admissions: '/admissions/onboarding',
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
  'Fee billing': '/erp/billing',
  'Uniforms and books': '/erp/shop',
  Accounting: '/erp/accounting',
  Purchasing: '/erp/purchasing',
  Stock: '/erp/stock',
  Assets: '/erp/assets',
  'My classes': '/lms/classes',
  Classwork: '/lms/classwork',
  Courses: '/lms/courses',
  Library: '/lms/library',
  Staff: '/hrms/staff',
  'Staff attendance': '/hrms/attendance',
  'Staff leave': '/hrms/leave',
  Payroll: '/hrms/payroll',
  'Staff reports': '/hrms/reports',
  'My HR': '/hrms/me',
  Inbox: '/crm/inbox',
  Support: '/crm/support',
  Contacts: '/crm/contacts',
  Deals: '/crm/deals',
  Tasks: '/crm/tasks',
  Calls: '/crm/calls',
  Reports: '/crm/reports',
  'CRM settings': '/crm/settings',
  Platform: '/platform',
  Schools: '/platform/schools',
  Plans: '/platform/plans',
  Invoices: '/platform/invoices',
  Deployments: '/platform/deployments',
  Team: '/platform/team',
  Activity: '/platform/activity',
  'Portal settings': '/platform/settings',
} as const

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
      'Fee billing',
      'Uniforms and books',
      'Transport',
      'Hostel',
      'Notices',
      'Notifications',
      'Family messages',
    ],
  },
] as const satisfies readonly { label: string; pages: readonly Page[] }[]

export const sections: Record<App, Page[]> = {
  CRM: ['Leads', 'Follow-ups', 'Admissions', 'Applications', ...crmPages],
  ERP: erpGroups.flatMap((g) => g.pages),
  LMS: ['My classes', 'Classwork', 'Courses', 'Library'],
  HRMS: ['Staff', 'Staff attendance', 'Staff leave', 'Payroll', 'Staff reports', 'My HR'],
  Portal: [],
  Platform: ['Schools', 'Plans', 'Invoices', 'Deployments', 'Team', 'Activity', 'Portal settings'],
}

// What a school needs from the CRM pages even when it has no CRM: admitting students, answering families
// and connecting SMS, email and WhatsApp. They then belong to the ERP.
const officePages = [
  'Admissions',
  'Applications',
  'Support',
  'CRM settings',
] as const satisfies Page[]
const withoutCRM = (p: Permissions) => !p.installed.includes('CRM')
export const sectionsOf = (app: App, p: Permissions): Page[] =>
  app === 'ERP' && withoutCRM(p) ? [...sections.ERP, ...officePages] : sections[app]
// The app whose sidebar and tab a page shows. The server that builds the page stays the same.
export const shownApp = (app: App | undefined, p: Permissions) =>
  app === 'CRM' && withoutCRM(p) ? 'ERP' : app
export const pageLabel = (page: Page, p: Permissions) =>
  page === 'CRM settings' && withoutCRM(p) ? 'Messages and connections' : page
export const groupsOf = (p: Permissions) =>
  withoutCRM(p)
    ? [
        ...erpGroups,
        ...navGroups.slice(4),
        { label: 'Office', pages: ['Admissions', 'Support', 'CRM settings'] as const },
      ]
    : navGroups

// The sidebar's headed groups, in order. A heading shows only when the
// signed-in person may open at least one page under it.
const navGroups: { label?: string; pages: readonly Page[] }[] = [
  // Online applications are a tab of Admissions, so they have no entry of their own.
  { label: 'Pipeline', pages: ['Leads', 'Follow-ups', 'Admissions'] },
  { label: 'CRM', pages: crmPages },
  ...erpGroups,
  { pages: sections.LMS },
  { pages: sections.HRMS },
  { pages: sections.Platform },
]

// The tabs across the top, in order. My apps is Home there.
export const appTabs = ['Apps', 'CRM', 'ERP', 'HRMS', 'LMS', 'Portal'] as const satisfies Page[]
export type AppTab = (typeof appTabs)[number]
const tabNames: Partial<Record<Page, string>> = { Apps: 'Home', ERP: 'Operations', HRMS: 'HR' }
export const tabName = (page: Page) => tabNames[page] ?? page
export function owner(page: Page): App | undefined {
  if (page === 'Apps') return
  if (isSetting(page)) return 'CRM'
  return (Object.keys(sections) as App[]).find(
    (app) => app === page || sections[app].includes(page),
  )
}
export function allowed(page: Page, p: Permissions) {
  const app = owner(page)
  if (app && !isSetting(page) && !p.installed.includes(app) && !sectionsOf('ERP', p).includes(page))
    return false
  switch (page) {
    case 'Apps':
      return true
    case 'Team access':
    case 'School profile':
    case 'Branches':
    case 'Audit log':
    case 'Payments':
    case 'AI':
      return p.schoolAdmin
    case 'Security':
      return true
    case 'CRM':
    case 'LMS':
    case 'ERP':
    case 'HRMS':
    case 'Portal':
    case 'Platform':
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
    case 'Fee billing':
    case 'Uniforms and books':
    case 'Accounting':
    case 'Purchasing':
    case 'Stock':
    case 'Assets':
      return p.fees
    case 'My classes':
    case 'Classwork':
    case 'Courses':
    case 'Library':
      return p.teach || p.family
    case 'Staff':
    case 'Staff attendance':
    case 'Staff reports':
      return p.hrStaff
    case 'Staff leave':
      return p.hrStaff || p.hrLeave
    case 'Payroll':
      return p.hrManage
    case 'My HR':
      return p.hrSelf
    case 'Schools':
    case 'Plans':
    case 'Invoices':
    case 'Deployments':
    case 'Team':
    case 'Activity':
    case 'Portal settings':
      return !!p.platform
    case 'CRM settings':
      return p.crmAdmin
    // Someone who only reads the CRM does not read what families write.
    case 'Support':
      return p.crmWrite
    default:
      return sections.CRM.includes(page) && p.crmRead
  }
}
