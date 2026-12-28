import { deleteItemAsync, getItem, getItemAsync, setItem, setItemAsync } from 'expo-secure-store'
import type { SchoolEntry } from '@campus/contracts'
import { parseChoice, readChoice, saveChoice, type ChildChoice } from '@campus/workspace/lib/child'
import { installed } from '../theme'

export type KeptSchool = SchoolEntry & {
  // Proves who signed in at this school. The app keeps it in the phone's secure storage.
  token?: string
  // What the school's own server calls it. Alerts name the school with it.
  id?: string
  // Someone who works at the school and also has children there last looked at their work.
  work?: boolean
}
// What stays on the phone between visits. School records are never stored.
export type Kept = {
  // Each has its own sign-in, because schools share nothing with each other.
  schools: KeptSchool[]
  // The code of the school that is open.
  at?: string
  // A browser that signed in on the website before anyone chose a school here.
  token?: string
  // A sign-in that is waiting for the phone's browser to come back.
  waiting?: { state: string; verifier: string }
  // The directory's server, when a test build was pointed at another one. Other builds never use it.
  home?: string
}
const key = 'campus'
// A phone stores little under one name, so each sign-in has its own.
const tokenKey = (code: string) => `${key}-${code}`
const listKey = 'tc-phone-schools'
const othersKey = 'tc-phone-tokens'
// Until 2026-12-25 there was only one school on a phone.
const oldKey = 'tc-phone-school'
type OldKept = Partial<Kept> & { school?: SchoolEntry }

export const schoolAt = ({ schools, at }: Kept) => schools.find((x) => x.code === at)
const upgrade = ({ school, token, schools, at, ...rest }: OldKept): Kept =>
  school && !schools
    ? { ...rest, schools: [{ ...school, token }], at: school.code }
    : { ...rest, schools: schools ?? [], at, token }
const parse = (text: string | null) => JSON.parse(text ?? '{}') as OldKept

export async function readKept(): Promise<Kept> {
  // A phone that was restored from another one cannot read what that one locked.
  const read = (name: string) => getItemAsync(name).catch(() => null)
  if (installed) {
    const kept = upgrade(parse(await read(key)))
    const schools = await Promise.all(
      kept.schools.map(async (x) => ({
        ...x,
        token: (await read(tokenKey(x.code))) ?? x.token,
      })),
    )
    return { ...kept, schools }
  }
  const old = localStorage.getItem(oldKey)
  const kept = upgrade(
    old && !localStorage.getItem(listKey)
      ? { school: JSON.parse(old) as SchoolEntry }
      : parse(localStorage.getItem(listKey)),
  )
  const others = parse(sessionStorage.getItem(othersKey)) as Record<string, string>
  const token = sessionStorage.getItem('tc-session') ?? undefined
  const schools = kept.schools.map((x) => ({
    ...x,
    token: x.code === kept.at ? token : others[x.code],
  }))
  return { schools, at: kept.at, token: schoolAt(kept) ? undefined : token }
}

export async function keep(kept: Kept) {
  const { schools, at, home, waiting } = kept
  const list = schools.map(({ token: _, ...x }) => x)
  if (installed) {
    await Promise.all(
      schools.map(({ code, token }) =>
        token ? setItemAsync(tokenKey(code), token) : deleteItemAsync(tokenKey(code)),
      ),
    )
    return setItemAsync(key, JSON.stringify({ schools: list, at, home, waiting }))
  }
  localStorage.setItem(listKey, JSON.stringify({ schools: list, at }))
  localStorage.removeItem(oldKey)
  const others = schools.filter((x) => x.code !== at && x.token).map((x) => [x.code, x.token])
  sessionStorage.setItem(othersKey, JSON.stringify(Object.fromEntries(others)))
  // The same keys as the rest of the website, so the family portal opens without signing in again.
  const token = schoolAt(kept)?.token ?? kept.token
  if (token) {
    sessionStorage.setItem('tc-staff', '1')
    sessionStorage.setItem('tc-session', token)
  } else sessionStorage.removeItem('tc-session')
}
// The sign-in of a school that left the phone must not stay in its storage.
export const forgetToken = (code: string) =>
  installed ? deleteItemAsync(tokenKey(code)) : Promise.resolve()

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
