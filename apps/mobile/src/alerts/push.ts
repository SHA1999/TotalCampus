import { useSyncExternalStore } from 'react'
import { AppState, Platform } from 'react-native'
import Constants from 'expo-constants'
import type { NotificationResponse } from 'expo-notifications'
import { request } from '@campus/api-client'
import {
  notificationEvents,
  type PhoneCommand,
  type PhonePlatform,
  type PhoneTap,
} from '@campus/contracts'
import { color } from '../theme'
import type { PhoneAlerts, Taps } from './state'

// Alerts on the phone while the app is closed. Google or Apple gives the phone an address, and the
// school's server sends to it. Signing out ends the sign-in, and the server forgets the address with it.

const platform = Platform.OS as PhonePlatform
const built =
  // Expo Go cannot receive alerts.
  Constants.executionEnvironment !== 'storeClient' &&
  (Constants.expoConfig?.extra?.alerts as string[] | undefined)?.includes(platform)
let offered = false
export const allowAlerts = (kinds: PhonePlatform[]) => void (offered = kinds.includes(platform))

const load = () => import('expo-notifications')
let state: PhoneAlerts = 'unavailable'
const listeners = new Set<() => void>()
const tell = (next: PhoneAlerts) => {
  state = next
  listeners.forEach((x) => x())
}
export const usePhoneAlerts = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => state,
  )

// The address can change at any time, so the app gives the current one each time it opens.
let saved = ''
async function save(token: string) {
  const { getDevicePushTokenAsync } = await load()
  const address = String((await getDevicePushTokenAsync()).data)
  if (saved === token + address) return
  const body: PhoneCommand = { platform, address }
  await request('portal/phone', token, body)
  saved = token + address
}

async function look(token: string) {
  const { getPermissionsAsync } = await load()
  const { granted, canAskAgain } = await getPermissionsAsync()
  if (granted) await save(token)
  tell(granted ? 'on' : canAskAgain ? 'ask' : 'blocked')
}

// Android lets people silence each of these by itself in the phone's settings.
async function channels() {
  if (platform !== 'android') return
  const { setNotificationChannelAsync, AndroidImportance: rank } = await load()
  await setNotificationChannelAsync('bus', {
    name: 'School bus',
    importance: rank.HIGH,
    lightColor: color.green,
  })
  await setNotificationChannelAsync('school', {
    name: 'News from school',
    importance: rank.DEFAULT,
    lightColor: color.green,
  })
}

// Runs while a parent is signed in. It never asks for permission by itself.
export function startAlerts(token: string) {
  if (!built || !offered) return
  const quietly = () => void look(token).catch(() => undefined)
  void load().then(({ setNotificationHandler }) => {
    setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    })
  })
  void channels()
    .catch(() => undefined)
    .then(quietly)
  // The person may come back from the phone's settings.
  const listener = AppState.addEventListener('change', (now) => {
    if (now === 'active') quietly()
  })
  return () => {
    listener.remove()
    tell('unavailable')
  }
}

export async function turnOnAlerts(token: string) {
  const { requestPermissionsAsync } = await load()
  await channels()
  const { granted, canAskAgain } = await requestPermissionsAsync()
  if (granted) await save(token)
  tell(granted ? 'on' : canAskAgain ? 'ask' : 'blocked')
}

// What the server put in an alert, or nothing when it is not one of ours.
function readTap(data: unknown): PhoneTap | undefined {
  const x = (data ?? {}) as PhoneTap
  const known = notificationEvents.includes(x.event)
  return known && typeof x.studentId === 'string' && typeof x.school === 'string' ? x : undefined
}
// Calls back with every alert that someone tapped, also the one that opened the app.
export const onTap: Taps = (open) => {
  if (!built) return () => undefined
  let stop = false
  let remove = () => {}
  void load().then((x) => {
    if (stop) return
    const take = (response: NotificationResponse) => {
      // Once is enough, also when the screens start again.
      x.clearLastNotificationResponse()
      const tap = readTap(response.notification.request.content.data)
      if (tap) open(tap)
    }
    const last = x.getLastNotificationResponse()
    if (last) take(last)
    const listener = x.addNotificationResponseReceivedListener(take)
    remove = () => listener.remove()
  })
  return () => {
    stop = true
    remove()
  }
}
