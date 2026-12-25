import { getItem, getItemAsync, setItem, setItemAsync } from 'expo-secure-store'
import type { SchoolEntry } from '@campus/contracts'
import { parseChoice, readChoice, saveChoice, type ChildChoice } from '@campus/workspace/lib/child'
import { installed } from '../theme'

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
  if (installed) {
    // A phone that was restored from another one cannot read what that one locked.
    const text = await getItemAsync(key).catch(() => null)
    return text ? (JSON.parse(text) as Kept) : {}
  }
  const school = localStorage.getItem(schoolKey)
  return {
    school: school ? (JSON.parse(school) as SchoolEntry) : undefined,
    token: sessionStorage.getItem('tc-session') ?? undefined,
  }
}

export async function keep(kept: Kept) {
  if (installed) return setItemAsync(key, JSON.stringify(kept))
  if (kept.school) localStorage.setItem(schoolKey, JSON.stringify(kept.school))
  else localStorage.removeItem(schoolKey)
  // The same keys as the rest of the website, so the family portal opens without signing in again.
  if (kept.token) {
    sessionStorage.setItem('tc-staff', '1')
    sessionStorage.setItem('tc-session', kept.token)
  } else sessionStorage.removeItem('tc-session')
}

// The child that was last shown, also after the app was closed.
const childKey = 'campus-child'
export function keptChild(): ChildChoice {
  if (!installed) return readChoice()
  try {
    return parseChoice(getItem(childKey))
  } catch {
    return { all: true }
  }
}
export function keepChild(choice: ChildChoice) {
  if (!installed) return saveChoice(choice)
  try {
    setItem(childKey, JSON.stringify(choice))
  } catch {
    // The app then opens with the whole family.
  }
}
