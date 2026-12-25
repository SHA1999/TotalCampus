import { useSyncExternalStore } from 'react'
import Constants from 'expo-constants'
import * as Location from 'expo-location'
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake'
import { deleteItemAsync, getItemAsync, setItemAsync } from 'expo-secure-store'
import * as TaskManager from 'expo-task-manager'
import { Refused, request } from '@campus/api-client'
import type { BusPositionCommand } from '@campus/contracts'
import { readKept, schoolAt } from '../start/kept'
import { defaultHome, serverNow, serverOf, use } from '../start/server'
import { installed } from '../theme'

// Sends where the bus is, from when the driver starts a trip until it ends.

export type Sharing = {
  state: 'off' | 'starting' | 'on' | 'problem'
  // What the driver can do about it.
  problem?: string
  // The phone no longer asks, so only its settings can allow it.
  settings?: boolean
  // True when the app must stay open, because this phone cannot share in the background.
  open?: boolean
}
let sharing: Sharing = { state: 'off' }
const listeners = new Set<() => void>()
const tell = (next: Sharing) => {
  sharing = next
  listeners.forEach((x) => x())
}
export const useSharing = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => sharing,
    () => sharing,
  )

const task = 'campus-bus'
const key = 'campus-trip'
const every = 5000
// Expo Go cannot keep sharing when it is not on the screen, and neither can a browser.
const background = installed && Constants.executionEnvironment !== 'storeClient'
let trip: { id: string; token: string } | undefined
let sent = 0
let sending = false
// The newest place that came too soon to be sent. It goes out next, in case the bus now stands still.
let waiting: Location.LocationObject | undefined
let later: ReturnType<typeof setTimeout> | undefined
let watch: { remove: () => void } | undefined

// Android can start this code again without the app's screens, so it finds the trip by itself.
async function current() {
  if (trip || !background) return trip
  const [id, code] = ((await getItemAsync(key).catch(() => null)) ?? '').split(' ')
  if (!id) return
  const kept = await readKept()
  const school = code ? kept.schools.find((x) => x.code === code) : schoolAt(kept)
  if (!school?.token) return
  if (!serverNow()) use(serverOf(school, kept.home ?? defaultHome), school.token)
  return (trip = { id, token: school.token })
}

async function send(place: Location.LocationObject) {
  const now = Date.now()
  if (sending || now - sent < every - 500) {
    waiting = place
    later ??= setTimeout(() => {
      later = undefined
      if (waiting) void send(waiting)
    }, every)
    return
  }
  sending = true
  waiting = undefined
  try {
    const active = await current()
    if (!active) return
    const { latitude: lat, longitude: lng, heading } = place.coords
    const body: BusPositionCommand = {
      lat,
      lng,
      // Phones give -1 when they do not know.
      heading: heading !== null && heading >= 0 && heading <= 360 ? heading : null,
    }
    await request(`driver/trips/${active.id}/position`, active.token, body)
    sent = now
    if (trip === active) tell({ state: 'on', open: !background })
  } catch (err) {
    // The trip ended on the server, or this driver may no longer drive it.
    if (err instanceof Refused && [401, 403, 404, 409].includes(err.status)) await stopSharing()
    else if (trip)
      tell({ state: 'problem', problem: 'No connection. Your place is sent again soon.' })
  } finally {
    sending = false
  }
}

if (background)
  TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(task, async ({ data }) => {
    const last = data?.locations?.at(-1)
    if (last) await send(last)
  })

// The first place goes out at once, also when the bus stands still.
const once = () =>
  void Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).then(
    send,
    () => undefined,
  )

export async function startSharing(id: string, token: string) {
  if (trip?.id === id && sharing.state !== 'problem') return
  tell({ state: 'starting' })
  trip = { id, token }
  sent = 0
  try {
    const { granted, canAskAgain } = await Location.requestForegroundPermissionsAsync()
    if (!granted)
      return tell({
        state: 'problem',
        problem: 'Allow the location, so families can see the bus.',
        settings: installed && !canAskAgain,
      })
    if (background) {
      // The driver may look at another school of theirs during the trip.
      const school = (await readKept()).schools.find((x) => x.token === token)
      await setItemAsync(key, school ? id + ' ' + school.code : id)
      await Location.startLocationUpdatesAsync(task, {
        accuracy: Location.Accuracy.High,
        activityType: Location.ActivityType.AutomotiveNavigation,
        timeInterval: every,
        distanceInterval: 0,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: 'Bus trip in progress',
          notificationBody: 'Families and teachers can see the bus until you finish the trip.',
          notificationColor: '#0f6b4d',
        },
      })
    } else {
      await activateKeepAwakeAsync(task).catch(() => undefined)
      watch?.remove()
      const following = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: every, distanceInterval: 0 },
        (place) => void send(place),
        () => tell({ state: 'problem', problem: 'Turn on the location of this device.' }),
      )
      // A browser says nothing while the bus stands still, so it is asked as well.
      const timer = setInterval(once, 30000)
      watch = {
        remove: () => {
          following.remove()
          clearInterval(timer)
        },
      }
    }
    once()
  } catch {
    tell({ state: 'problem', problem: 'Turn on the location of this phone.' })
  }
}

// With a sign-in, only a trip that was started with it ends. It may belong to another school.
export async function stopSharing(token?: string) {
  if (token && ((await current())?.token ?? token) !== token) return
  trip = undefined
  waiting = undefined
  tell({ state: 'off' })
  watch?.remove()
  watch = undefined
  if (!background) return void deactivateKeepAwake(task).catch(() => undefined)
  await deleteItemAsync(key).catch(() => undefined)
  if (await Location.hasStartedLocationUpdatesAsync(task).catch(() => false))
    await Location.stopLocationUpdatesAsync(task).catch(() => undefined)
}
