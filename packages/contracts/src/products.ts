import type { App } from './index'

// The apps that a server can run. ERP holds the students, classes and fees that every other app builds on, so
// it is always there. The rest can be chosen for each school, and chosen again later. See docs/fleet.md.
export const schoolApps = ['ERP', 'CRM', 'HRMS', 'LMS', 'Portal'] as const satisfies App[]
export const serverApps = [...schoolApps, 'Platform'] as const satisfies App[]
export type ServerApp = (typeof serverApps)[number]

// TC_APPS on the server, such as "ERP,Portal". Without it every app is there, as on a shared server.
export function appsOf(text: string | undefined): ServerApp[] {
  if (!text?.trim()) return [...serverApps]
  const names = text.split(',').map((x) => x.trim())
  const unknown = names.find((x) => !(serverApps as readonly string[]).includes(x))
  if (unknown !== undefined || !names.includes('ERP'))
    throw Error('TC_APPS must hold ERP and may add ' + serverApps.slice(1).join(', ') + '.')
  return serverApps.filter((app) => names.includes(app))
}
