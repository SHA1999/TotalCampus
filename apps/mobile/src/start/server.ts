import { Browser } from '@capacitor/browser'
import { connect, request } from '@campus/api-client'
import type { AppSettings, SchoolEntry } from '@campus/contracts'

// True inside the Android and iPhone app. False for the same screens at /m of the website.
export const installed = import.meta.env.INSTALLED
export const testBuild = installed && import.meta.env.TEST_BUILD

let current = ''
const outside = (url: string) => void Browser.open({ url })

// Sends every later request to this server. The website always uses its own.
export function use(server: string) {
  if (!installed) return
  current = server
  connect(server, outside)
}

// Opens a page of the school's website: in this tab, or in the phone's browser from the app.
export function website(path: string) {
  if (installed) outside(current + path)
  else window.location.assign(path)
}
export const serverOf = (school: SchoolEntry, home: string) => school.server ?? home

// Asks the directory which school a code belongs to. Only the code is sent.
export function findSchool(code: string, home: string) {
  use(home)
  return request<SchoolEntry>('public/schools/' + encodeURIComponent(code))
}
export const readSettings = () => request<AppSettings>('public/app')

// True when the server needs a newer app than this one.
export function tooOld(minimum: string) {
  const parts = (version: string) => version.split('.').map(Number)
  const [mine, needed] = [parts(import.meta.env.VERSION), parts(minimum)]
  const at = needed.findIndex((part, i) => part !== (mine[i] ?? 0))
  return at >= 0 && needed[at] > (mine[at] ?? 0)
}
