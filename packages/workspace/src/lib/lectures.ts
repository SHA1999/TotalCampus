import { useEffect, useRef, useState } from 'react'
import { classTitle, type LearnerWork, type Lecture, type NextLecture } from '@campus/contracts'
import { day as schoolDay, pretty } from './format'

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const names = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long' })
export type Now = { day: string; time: string }
const read = (): Now => ({ day: schoolDay(), time: clock.format(new Date()) })

// The time at school, kept current while the page is open.
export function useNow() {
  const [now, setNow] = useState(read)
  useEffect(() => {
    const timer = setInterval(() => {
      const next = read()
      setNow((old) => (old.day === next.day && old.time === next.time ? old : next))
    }, 15000)
    return () => clearInterval(timer)
  }, [])
  return now
}

// Loads again when a page left open overnight reaches a new day.
export function useNewDay(day: string, reload: () => Promise<void>) {
  const shown = useRef(day)
  useEffect(() => {
    if (shown.current === day) return
    shown.current = day
    void reload()
  }, [day, reload])
}

export const addDays = (day: string, count: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + count * 86400000).toISOString().slice(0, 10)
export const dayName = (day: string) => names.format(new Date(day + 'T00:00:00Z'))

export type LectureState = 'Now' | 'Finished' | 'Later'
export function lectureState(x: Lecture, now: Now): LectureState {
  if (x.day !== now.day) return x.day < now.day ? 'Finished' : 'Later'
  if (!x.starts || !x.ends || now.time >= x.ends) return 'Finished'
  return now.time >= x.starts ? 'Now' : 'Later'
}
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
export const minutesBetween = (from: string, to: string) => minutes(to) - minutes(from)

export function nextLabel(next: NextLecture, today: string) {
  if (!next) return 'No lecture planned'
  if (next.day === today) return `Today at ${next.starts}`
  if (next.day === addDays(today, 1)) return `Tomorrow at ${next.starts}`
  return `${dayName(next.day)}, ${pretty(next.day)} at ${next.starts}`
}
export const className = (x: { grade: number; section: string }) =>
  `${classTitle(x.grade)} ${x.section}`
export const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

const early = 15
// An online lecture can be joined from 15 minutes before it starts until it ends.
export const joinable = (x: Lecture, now: Now) =>
  !!x.join &&
  x.day === now.day &&
  !!x.starts &&
  !!x.ends &&
  now.time < x.ends &&
  minutesBetween(now.time, x.starts) <= early

// A quiz can no longer be answered after its due date. An assignment can still be handed in late.
export const missed = (x: LearnerWork, today: string) =>
  !x.submitted && x.kind === 'Quiz' && x.due < today
export const waiting = (x: LearnerWork, today: string) => !x.submitted && !missed(x, today)
