import { Linking, Platform } from 'react-native'
import {
  CryptoDigestAlgorithm,
  CryptoEncoding,
  digestStringAsync,
  getRandomValues,
} from 'expo-crypto'
import { openAuthSessionAsync, openBrowserAsync } from 'expo-web-browser'
import { apiUrl, request } from '@campus/api-client'
import { appReturn, type SchoolEntry } from '@campus/contracts'
import type { Kept } from './kept'

const forAddress = (base64: string) =>
  base64.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const random = () => forAddress(btoa(String.fromCharCode(...getRandomValues(new Uint8Array(32)))))

export const reasons: Record<string, string> = {
  'unknown-school': 'This school code no longer works. Ask the school office for the new one.',
  'other-school': 'That account belongs to another school. Check the school code or the username.',
  expired: 'That sign-in took too long. Try again.',
  unavailable: 'Sign-in is not available right now. Try again in a moment.',
  'no-access': 'This account is not linked to the school. Ask the school office to check it.',
  roles: 'The school is still updating your access. Ask the school office, then try again.',
}

// Shows the sign-in page over the app and gives the address it ended at. Only for Expo Go on Android.
export type ShowSignIn = (url: string) => Promise<string | undefined>
export const returned = (url: string) => url.startsWith(appReturn + '?')

// Opens the school's sign-in page in the phone's own browser, so the app never sees the password.
// Gives the address it came back with on an iPhone. Android opens the app with it. See `onReturn`.
export async function beginSignIn(
  school: SchoolEntry,
  save: (kept: Partial<Kept>) => Promise<void>,
  show?: ShowSignIn,
) {
  const waiting = { state: random(), verifier: random() }
  const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, waiting.verifier, {
    encoding: CryptoEncoding.BASE64,
  })
  // The phone may close the app while the browser is open.
  await save({ waiting })
  const query = new URLSearchParams({
    school: school.code,
    state: waiting.state,
    challenge: forAddress(digest),
  })
  const url = apiUrl('auth/app/login?' + query)
  if (show) return show(url)
  if (Platform.OS !== 'ios') return void (await openBrowserAsync(url))
  const result = await openAuthSessionAsync(url, appReturn)
  return result.type === 'success' ? result.url : undefined
}

// Turns the address that the browser came back with into a token. Ignores one we did not start.
export async function finishSignIn(address: string, waiting: Kept['waiting']) {
  if (!waiting || !returned(address)) return
  const query = new URLSearchParams(address.slice(appReturn.length + 1))
  if (query.get('state') !== waiting.state) return
  const code = query.get('code')
  if (!code) throw Error(reasons[query.get('error') ?? ''] ?? reasons.unavailable)
  const { verifier } = waiting
  return (await request<{ token: string }>('auth/app/token', undefined, { code, verifier })).token
}

// Calls back with every address that opens the app, also the one that started it.
export function onReturn(back: (address: string) => void) {
  const listener = Linking.addEventListener('url', ({ url }) => back(url))
  void Linking.getInitialURL().then((url) => url && back(url))
  return () => listener.remove()
}
