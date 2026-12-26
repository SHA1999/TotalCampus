import type { Permissions, PlatformRole, Role, App } from '@campus/contracts'

// The company's own team opens the owner portal and nothing of a school.
export function platformPermissions(role: PlatformRole, profiles: Role[]): Permissions {
  return { ...permissions([]), apps: ['Platform'], profiles, platform: role }
}
export function permissions(profiles: Role[]): Permissions {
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
  return {
    apps,
    profiles,
    schoolAdmin,
    crmAdmin,
    crmRead,
    crmWrite,
    roster,
    manageAcademics: has('ERP Admin'),
    fees,
    payment: has('ERP Admin', 'Accounts Manager'),
    hrManage: has('HR Manager'),
    hrStaff: has('HR Manager', 'HR User'),
    hrLeave: has('HR Manager', 'Leave Approver'),
    hrSelf: has('Employee'),
    family,
    driver: profiles.includes('Driver'),
    teach,
    lessons,
    grade,
    platform: null,
  }
}
