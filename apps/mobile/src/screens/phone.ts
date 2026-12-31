import { createContext, useContext } from 'react'
import { classTitle, type Family, type FamilyChild, type FamilyRecord } from '@campus/contracts'
import { firstName } from '@campus/workspace/lib/child'
import type { View } from './route'

// What every screen of the phone app needs to know.
export type Phone = {
  family: Family
  child: FamilyChild
  record: FamilyRecord
  // Loads the student's record again after a change.
  refresh: () => Promise<void>
  parent: boolean
  // Whether this school has lessons and homework online. Some schools use only the ERP.
  learning: boolean
  // Whether Home shows all children of this parent together.
  all: boolean
  today: string
  school: string
  // The person who signed in.
  person: string
  unread: number
  messages: number
  // What this screen is about, such as a subject or a conversation.
  id?: string
  // Whether this screen is one of the four in the menu.
  tab: boolean
  go: (view: View, id?: string) => void
  back: () => void
  // Shows another child, or all of them on Home, starting at the given screen.
  choose: (childId: string | null, view: View) => void
  toast: (text: string) => void
}
export const PhoneContext = createContext<Phone | null>(null)
export function usePhone() {
  const phone = useContext(PhoneContext)
  if (!phone) throw Error('The phone app is missing.')
  return phone
}

export { firstName }
export const classOf = (child: FamilyChild) =>
  `${child.grade < 0 ? classTitle(child.grade) : 'Grade ' + child.grade}${child.section ? '-' + child.section : ''}`
// The class, and the branch when the children of a family go to different ones.
export const placeOf = (child: FamilyChild) =>
  child.active ? joined([classOf(child), child.branch]) : 'Left the school'
const long = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
})
const short = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' })
const brief = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})
const at = (day: string) => new Date(day + 'T00:00:00Z')
export const longDay = (day: string) => long.format(at(day))
export const briefDay = (day: string) => brief.format(at(day)).replace(',', '')
export const shortDay = (day: string) => short.format(at(day))
export const daysBetween = (from: string, to: string) =>
  Math.round((at(to).getTime() - at(from).getTime()) / 86400000)
export const span = (from: string, to: string) =>
  from === to ? shortDay(from) : `${shortDay(from)} to ${shortDay(to)}`

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  hour: 'numeric',
  minute: '2-digit',
})
// 15:55 becomes 3:55 pm.
export const time = (value: string) =>
  clock
    .format(new Date('2000-01-01T' + value + ':00Z'))
    .replace(/\s/, ' ')
    .toLowerCase()
// 9:00 to 10:00 am, with am or pm once when both share it.
export const times = (from: string, to: string) =>
  from < '12:00' === to < '12:00'
    ? `${time(from).slice(0, -3)} to ${time(to)}`
    : `${time(from)} to ${time(to)}`
// The pieces of a line under a title, without the empty ones.
export const joined = (parts: (string | number | false | null | undefined)[], by = ', ') =>
  parts.filter(Boolean).join(by)
