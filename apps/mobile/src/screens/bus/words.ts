import type { Bus, BusTrip, NextTrip } from '@campus/contracts'
import { count } from '@campus/workspace/lib/lectures'
import { daysBetween, joined, longDay, time } from '../phone'
import { oldAfter } from './map'

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata',
  hour: 'numeric',
  minute: '2-digit',
})
const about = (minutes: number) =>
  'about ' +
  clock
    .format(Date.now() + minutes * 60000)
    .replace(/\s/, ' ')
    .toLowerCase()

// A far bus takes hours, such as one that is still on its way to the first stop.
export const span = (minutes: number) =>
  minutes < 90
    ? `${minutes}\u00a0min`
    : `${Math.floor(minutes / 60)}\u00a0h ${minutes % 60}\u00a0min`

export const tripName = (direction: NextTrip['direction']) =>
  direction === 'Pickup' ? 'Morning bus' : 'Afternoon bus'

// The place a bus or its driver is far from, such as "the pickup point Film Nagar".
export function farFrom({ direction, stops, passed }: BusTrip, own = '') {
  const next = stops.slice(passed).find((x) => x.place)
  if (!own && next?.school) return 'the school'
  return `the ${direction === 'Pickup' ? 'pickup' : 'drop'} point ${own || (next?.name ?? '')}`
}

// What to say first about a bus on its way. Without a stop of their own, people see the next one.
export function liveWords({ trip, stop }: Bus): { title: string; sub: string } {
  if (!trip) return { title: '', sub: '' }
  const { passed, stops, position } = trip
  const own = stops.findIndex((x) => x.name === stop)
  const waits = own >= 0 && passed <= own
  const lost = trip.far
    ? {
        title: 'Bus far away',
        sub: `It is still far from ${farFrom(trip, waits ? stops[own].name : '')}. The time shows here once it is near the route.`,
      }
    : null
  if (!position)
    return { title: 'The bus has started', sub: 'Its place on the map appears in a moment.' }
  const far = (km: number | null) => km !== null && km + ' km'
  if (waits) {
    if (lost) return lost
    const { minutes, km } = stops[own]
    const before = own - passed
    const where = before ? count(before, 'stop') + ' before yours' : 'Your stop is next'
    if (minutes === null) return { title: 'On the way', sub: where }
    if (minutes === 1 && !before) return { title: 'Arriving now', sub: 'At ' + stops[own].name }
    return { title: `${span(minutes)} away`, sub: joined([where, far(km), about(minutes)]) }
  }
  if (own >= 0 && passed === own + 1) return { title: 'At your stop', sub: stops[own].name }
  const next = stops[passed]
  if (!next)
    return trip.direction === 'Pickup'
      ? { title: 'At school', sub: 'The morning trip is done.' }
      : { title: 'Last stop reached', sub: 'The afternoon trip is done.' }
  if (own >= 0 && trip.direction === 'Drop')
    return { title: 'Your stop is done', sub: 'The bus has gone on to ' + next.name + '.' }
  if (lost) return lost
  const aim = own >= 0 ? stops[stops.length - 1] : next
  const title = aim.school ? 'On the way to school' : 'Next: ' + aim.name
  return {
    title,
    sub: aim.minutes === null ? '' : joined([span(aim.minutes), far(aim.km), about(aim.minutes)]),
  }
}

export function freshness({ trip }: Bus): { text: string; old: boolean } {
  const age = trip?.position?.age
  if (age === undefined) return { text: 'Starting', old: false }
  if (age <= oldAfter) return { text: 'Live', old: false }
  return { text: `Last seen ${count(Math.round(age / 60), 'minute')} ago`, old: true }
}

// When no bus is on the road.
export function nextWords(next: NextTrip, today: string) {
  const away = daysBetween(today, next.day)
  const day = away === 0 ? '' : away === 1 ? 'tomorrow' : longDay(next.day)
  const name = tripName(next.direction)
  if (next.late)
    return {
      small: 'Not started yet',
      big: time(next.starts),
      sub: `The ${name.toLowerCase()} was due to start at ${time(next.starts)}. The map opens here as soon as the driver starts.`,
      line: `Due at ${time(next.starts)}, not started yet`,
    }
  return {
    small: 'Next bus starts' + (day ? ' ' + (away === 1 ? day : 'on ' + day) : ' today'),
    big: time(next.starts),
    sub: `${name}. The live map opens here once the driver starts.`,
    line: `Next bus ${joined([day, time(next.starts)], ', ')}`,
  }
}
