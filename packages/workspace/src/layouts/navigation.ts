import { type Enquiry, type Permissions, type App } from '@campus/contracts'
import { day } from '../lib/format'

export const pages = [
  'Leads',
  'Follow-ups',
  'Students',
  'Attendance',
  'Timetable',
  'Exams',
  'Transport',
  'Hostel',
  'Notices',
  'Notifications',
  'Family messages',
  'Fees',
  'Fee billing',
  'Accounting',
  'Purchasing',
  'Stock',
  'Assets',
  'My classes',
  'Classwork',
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
export const paths = {
  Apps: '/',
  CRM: '/crm',
  ERP: '/erp',
  LMS: '/lms',
  HRMS: '/hrms',
  Portal: '/portal',
  'Team access': '/access',
  Leads: '/admissions',
  'Follow-ups': '/admissions/follow-ups',
  Students: '/erp/students',
  Attendance: '/erp/attendance',
  Timetable: '/erp/timetable',
  Exams: '/erp/exams',
  Transport: '/erp/transport',
  Hostel: '/erp/hostel',
  Notices: '/erp/notices',
  Notifications: '/erp/notifications',
  'Family messages': '/erp/messages',
  Fees: '/erp/fees',
  'Fee billing': '/erp/billing',
  Accounting: '/erp/accounting',
  Purchasing: '/erp/purchasing',
  Stock: '/erp/stock',
  Assets: '/erp/assets',
  'My classes': '/lms/classes',
  Classwork: '/lms/classwork',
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

export const sections: Record<App, Page[]> = {
  CRM: ['Leads', 'Follow-ups', ...crmPages],
  ERP: [
    'Students',
    'Attendance',
    'Timetable',
    'Exams',
    'Transport',
    'Hostel',
    'Notices',
    'Notifications',
    'Family messages',
    'Fees',
    'Fee billing',
    'Accounting',
    'Purchasing',
    'Stock',
    'Assets',
  ],
  LMS: ['My classes', 'Classwork', 'Learning'],
  HRMS: ['Staff', 'Staff attendance', 'Staff leave', 'Payroll', 'My HR'],
  Portal: [],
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
