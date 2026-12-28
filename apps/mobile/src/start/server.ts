import { Platform } from 'react-native'
import Constants, { ExecutionEnvironment } from 'expo-constants'
import { openBrowserAsync } from 'expo-web-browser'
import { connect, request } from '@campus/api-client'
import type { AppSettings, SchoolEntry } from '@campus/contracts'
import { installed } from '../theme'

const { version = '0.0.0', extra, hostUri } = Constants.expoConfig ?? {}
export const defaultHome: string =
  __DEV__ && extra?.wifi && hostUri ? 'http://' + hostUri.split('/')[0] : extra?.server
export const testBuild = installed && !!extra?.testBuild
// Expo Go on Android does not own the address that signing in returns to, so there the app shows the
// sign-in page itself. Only for testing: an installed app always uses the phone's browser.
export const signInHere =
  Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient
// Only a test build can be pointed at another server.
export const homeOf = (kept?: string) => (testBuild && kept) || defaultHome

let current = ''
const outside = (url: string) => void openBrowserAsync(url)

// Sends every later request to this server, and this sign-in only ever there. The website always uses its own.
export function use(server: string, token?: string) {
  if (!installed) return
  current = server
  connect(server, outside, token)
}

// Opens a page of the school's website: in this tab, or in the phone's browser from the app.
export function website(path: string) {
  if (installed) outside(current + path)
  else window.location.assign(path)
}
export const serverNow = () => current
// The page that draws the map. While Expo runs the app it also has this page, always the newest one.
export const mapPage = () =>
  __DEV__ && hostUri
    ? 'http://' + hostUri.split('/')[0] + '/map/index.html'
    : current + '/m/map/index.html'
export const serverOf = (school: SchoolEntry, home: string) => school.server ?? home

// Asks the directory which school a code belongs to. Only the code is sent.
export function findSchool(code: string, home: string) {
  use(home)
  return request<SchoolEntry>('public/schools/' + encodeURIComponent(code))
}
export const readSettings = () => request<AppSettings>('public/app')

// True when the server needs a newer app than this one.
export function tooOld(minimum: string) {
  const parts = (text: string) => text.split('.').map(Number)
  const [mine, needed] = [parts(version), parts(minimum)]
  const at = needed.findIndex((part, i) => part !== (mine[i] ?? 0))
  return at >= 0 && needed[at] > (mine[at] ?? 0)
}
