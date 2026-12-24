'use client'
import { useEffect, useRef } from 'react'
import type { MapPlace } from '@campus/contracts'

export type Pin = { place: MapPlace | null; text: string; name: string }

// "17.4401, 78.3489", the way map websites copy a place.
export const placeText = (place?: MapPlace | null) => (place ? `${place.lat}, ${place.lng}` : '')
export function readPlace(text: string): MapPlace | null {
  if (!text.trim()) return null
  const [lat, lng, ...rest] = text.split(',').map((x) => (x.trim() ? Number(x) : NaN))
  if (rest.length || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180))
    throw Error('Write a map location as two numbers, such as 17.4401, 78.3489.')
  return { lat, lng }
}
// The same without an error, for the map while someone is still typing.
export const tryPlace = (text: string) => {
  try {
    return readPlace(text)
  } catch {
    return null
  }
}

// The map page of the phone app, where a click chooses a place.
export function MapPicker({
  style,
  pins,
  active,
  school,
  pick,
}: {
  style: string
  pins: Pin[]
  active?: number
  school?: MapPlace | null
  pick: (place: MapPlace) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const ready = useRef(false)
  const message = JSON.stringify({
    type: 'show',
    style,
    stops: pins.map((pin, i) => ({
      place: pin.place,
      state: 'later',
      look: i === active ? 'pin on' : 'pin',
      text: pin.text,
      label: i === active ? pin.name : undefined,
    })),
    school: school ?? null,
    bus: null,
    pad: { top: 60, bottom: 40 },
  })
  const latest = useRef({ message, pick })
  useEffect(() => {
    latest.current = { message, pick }
    if (ready.current)
      frame.current?.contentWindow?.postMessage(JSON.parse(message), window.location.origin)
  }, [message, pick])
  useEffect(() => {
    const listen = ({ source, data }: MessageEvent) => {
      if (!source || source !== frame.current?.contentWindow) return
      if (data?.type === 'ready') {
        ready.current = true
        frame.current?.contentWindow?.postMessage(
          JSON.parse(latest.current.message),
          window.location.origin,
        )
      }
      if (data?.type === 'picked') latest.current.pick({ lat: data.lat, lng: data.lng })
    }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [])
  return (
    <iframe
      ref={frame}
      className="map-picker"
      src="/m/map/index.html?pick"
      title="Map. Click to choose the place."
    />
  )
}
