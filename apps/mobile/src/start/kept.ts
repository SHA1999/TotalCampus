import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin'
import type { SchoolEntry } from '@campus/contracts'
import { installed } from './server'

// What stays on the phone between visits. School records are never stored.
export type Kept = {
  school?: SchoolEntry
  // Proves who signed in. The app keeps it in the phone's secure storage.
  token?: string
  // A sign-in that is waiting for the phone's browser to come back.
  waiting?: { state: string; verifier: string }
  // The directory's server, when a test build was pointed at another one.
  home?: string
}
const key = 'campus'
const schoolKey = 'tc-phone-school'

export async function readKept(): Promise<Kept> {
  if (installed)
    // Nothing is stored on the first visit, and that is reported as an error.
    return SecureStoragePlugin.get({ key }).then(
      ({ value }) => JSON.parse(value) as Kept,
      () => ({}),
    )
  const school = localStorage.getItem(schoolKey)
  return {
    school: school ? (JSON.parse(school) as SchoolEntry) : undefined,
    token: sessionStorage.getItem('tc-session') ?? undefined,
  }
}

export async function keep(kept: Kept) {
  if (installed) return void (await SecureStoragePlugin.set({ key, value: JSON.stringify(kept) }))
  if (kept.school) localStorage.setItem(schoolKey, JSON.stringify(kept.school))
  else localStorage.removeItem(schoolKey)
  // The same keys as the rest of the website, so the family portal opens without signing in again.
  if (kept.token) {
    sessionStorage.setItem('tc-staff', '1')
    sessionStorage.setItem('tc-session', kept.token)
  } else sessionStorage.removeItem('tc-session')
}
