import { appsOf, type Permissions, type PlatformRole, type Role, type App } from '@campus/contracts'

const running = appsOf(process.env.TC_APPS)

// The company's own team opens the owner portal and nothing of a school.
export function platformPermissions(role: PlatformRole, profiles: Role[]): Permissions {
  return { ...permissions([]), apps: ['Platform'], profiles, platform: role }
}
export function permissions(profiles: Role[], installed: App[] = running): Permissions {
  const schoolAdmin = profiles.includes('Admin')
  const has = (...roles: Role[]) => schoolAdmin || roles.some((r) => profiles.includes(r))
  const crmAdmin = has('CRM Admin')
  const crmWrite = crmAdmin || has('CRM Manager', 'CRM User', 'Counsellor')
  const crmRead = crmWrite || has('Viewer')
  const roster = has('ERP Admin', 'Education User')
  const fees = has('ERP Admin', 'Accounts Manager', 'Accounts User')
  const grade = has('Moderator', 'Batch Evaluator')
  const lessons = grade || has('Course Creator')
  const teach = roster || lessons
  // An administrator has no family record, so this needs its own role.
  const family = profiles.includes('Parent') || profiles.includes('Student')
  const apps: App[] = []
  if (crmRead || has('CRM Contractor')) apps.push('CRM')
  if (roster || fees) apps.push('ERP')
  if (teach || family || has('LMS Student')) apps.push('LMS')
  if (has('HR Manager', 'HR User', 'Leave Approver', 'Employee')) apps.push('HRMS')
  if (family) apps.push('Portal')
  const here = (app: App) => installed.includes(app)
  return {
    // Without the CRM its roles still admit students, which is part of running a school.
    apps: apps.filter(here),
    installed,
    profiles,
    schoolAdmin,
    crmAdmin,
    crmRead,
    crmWrite,
    roster,
    manageAcademics: has('ERP Admin'),
    fees,
    payment: has('ERP Admin', 'Accounts Manager'),
    hrManage: here('HRMS') && has('HR Manager'),
    hrStaff: here('HRMS') && has('HR Manager', 'HR User'),
    hrLeave: here('HRMS') && has('HR Manager', 'Leave Approver'),
    hrSelf: here('HRMS') && has('Employee'),
    family,
    driver: profiles.includes('Driver'),
    teach: here('LMS') && teach,
    lessons: here('LMS') && lessons,
    grade: here('LMS') && grade,
    platform: null,
  }
}
