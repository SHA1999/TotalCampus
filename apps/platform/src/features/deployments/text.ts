import type { FleetRollout, JobStatus, ServerApp } from '@campus/contracts'

export const clock = (hour: number) => `${hour % 12 || 12} ${hour % 24 < 12 ? 'AM' : 'PM'}`
export const hours = ({ from, hours }: { from: number; hours: number }) =>
  `from ${clock(from)} to ${clock((from + hours) % 24)}`
export const jobTone: Record<JobStatus, string> = {
  Queued: 's1',
  Running: 's2',
  Done: 's4',
  Failed: 's5',
  Skipped: 's1',
}
export const jobLabel: Record<JobStatus, string> = {
  Queued: 'Waiting',
  Running: 'Updating',
  Done: 'Done',
  Failed: 'Failed',
  Skipped: 'Left out',
}
export const titleOf = (r: FleetRollout) =>
  r.kind === 'Update' ? `Update to ${r.release}` : `${r.jobs[0].serverName} back to ${r.release}`
export const groups = (r: FleetRollout) =>
  [...new Set(r.jobs.map((j) => j.wave))].map((wave) => ({
    wave,
    jobs: r.jobs.filter((j) => j.wave === wave),
  }))
// The names are those of the tabs that the school sees.
export const appText: Record<ServerApp, { name: string; about: string }> = {
  ERP: { name: 'Operations (ERP)', about: 'Students, classes, fees and accounts. Always there.' },
  CRM: { name: 'CRM', about: 'Enquiries, follow-ups and campaigns' },
  HRMS: { name: 'HR', about: 'Staff attendance, leave and payroll' },
  LMS: { name: 'LMS', about: 'Lessons, quizzes and training' },
  Portal: { name: 'Family portal', about: 'Parents and students, also on the phone' },
  Platform: { name: 'Owner portal', about: 'Only on your own server' },
}
export const appNames = (apps: ServerApp[]) =>
  apps.map((app) => appText[app].name.replace(' (ERP)', '')).join(', ')
