import type { Ref } from 'react'
import type { Bus, BusRoad, MapPlace } from '@campus/contracts'

// Messages between the app and apps/mobile/public/map/map.js.
type MapStop = {
  place: MapPlace | null
  state: 'done' | 'own' | 'next' | 'later' | 'school'
  label?: string
}
export type MapMessage = {
  type: 'show'
  style: string
  stops: MapStop[]
  school: MapPlace | null
  road: BusRoad | null
  bus: (MapPlace & { heading: number | null; quiet: boolean }) | null
  pad: { top: number; bottom: number }
}
export type MapHandle = { center: () => void }
export type MapProps = {
  message: MapMessage
  told: (what: 'moved' | 'failed') => void
  ref?: Ref<MapHandle>
}

export function fromMap(data: unknown) {
  try {
    const heard = typeof data === 'string' ? JSON.parse(data) : data
    if (['ready', 'moved', 'failed'].includes(heard?.type))
      return heard as { type: 'ready' | 'moved' | 'failed' }
  } catch {
    // Not one of ours.
  }
}

// Without news for this many seconds the bus is drawn faintly and called out as old.
export const oldAfter = 90

export function mapMessage(bus: Bus, style: string, pad: MapMessage['pad']): MapMessage {
  const { trip } = bus
  const stops = (trip?.stops ?? []).map((x, i): MapStop => {
    const own = x.name === bus.stop
    const done = i < trip!.passed
    const state = done
      ? 'done'
      : x.school
        ? 'school'
        : own
          ? 'own'
          : i === trip!.passed
            ? 'next'
            : 'later'
    return {
      place: x.place,
      state,
      label: own ? 'Your stop' : state === 'next' ? x.name : undefined,
    }
  })
  // A bus far from its route would shrink the map to a whole state, so it shows the route instead.
  const position = trip?.far ? null : trip?.position
  return {
    type: 'show',
    style,
    stops,
    school: bus.school,
    road: trip?.road ?? null,
    bus: position
      ? {
          lat: position.lat,
          lng: position.lng,
          heading: position.heading,
          quiet: position.age > oldAfter,
        }
      : null,
    pad,
  }
}
