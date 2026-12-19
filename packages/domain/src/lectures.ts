import type { ClosedDay, Lecture, LectureWeek, NextLecture } from '@campus/contracts'

// One timetable period in the weekly plan.
export type Slot = Pick<
  Lecture,
  'sectionId' | 'grade' | 'section' | 'subjectId' | 'subject' | 'period' | 'teacher' | 'room'
> & { weekday: number }
export type SchoolWeek = {
  days: number[]
  periods: { number: number; starts: string; ends: string }[]
  holidays: ClosedDay[]
}
// What a teacher wrote about one period on one date.
export type WrittenLecture = Omit<
  Lecture,
  'starts' | 'ends' | 'teacher' | 'room' | 'online' | 'join'
>
// The usual online link of a class.
export type OnlineRoom = { sectionId: string; subjectId: string; meeting: string }

export const addDays = (day: string, count: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + count * 86400000).toISOString().slice(0, 10)
// ISO numbers, where Monday is 1 and Sunday is 7.
export const weekday = (day: string) => new Date(day + 'T00:00:00Z').getUTCDay() || 7
export const mondayOf = (day: string) => addDays(day, 1 - weekday(day))

// Why the school has no lectures on a date, or null on a school day.
export const closedReason = (day: string, week: SchoolWeek) =>
  week.holidays.find((h) => h.day === day)?.name ??
  (week.days.includes(weekday(day)) ? null : 'Not a school day')

// Puts the weekly timetable on real dates. A written lecture wins over a timetable that changed since.
export function lectureWeek(
  today: string,
  monday: string,
  week: SchoolWeek,
  slots: Slot[],
  written: WrittenLecture[],
  rooms: OnlineRoom[],
): LectureWeek {
  const usual = (x: { sectionId: string; subjectId: string }) =>
    rooms.find((r) => r.sectionId === x.sectionId && r.subjectId === x.subjectId)?.meeting ?? ''
  const times = new Map(week.periods.map((p) => [p.number, p]))
  const key = (x: { sectionId: string; period: number }, day: string) =>
    [day, x.sectionId, x.period].join()
  const lectures = new Map<string, Lecture>()
  for (let i = 0; i < 7; i++) {
    const day = addDays(monday, i)
    if (closedReason(day, week)) continue
    for (const { weekday: on, ...slot } of slots) {
      const time = times.get(slot.period)
      if (on !== i + 1 || !time) continue
      const { starts, ends } = time
      const blank = { topic: '', note: '', lessonId: null, version: 0 }
      const media = { meeting: '', recording: '', files: [] }
      const join = usual(slot)
      const online = { online: !!join, join }
      lectures.set(key(slot, day), { ...slot, day, starts, ends, ...blank, ...media, ...online })
    }
  }
  for (const entry of written) {
    const plan = lectures.get(key(entry, entry.day))
    const same = plan?.subjectId === entry.subjectId
    const join = entry.meeting || usual(entry)
    lectures.set(key(entry, entry.day), {
      ...entry,
      starts: times.get(entry.period)?.starts ?? null,
      ends: times.get(entry.period)?.ends ?? null,
      teacher: same ? plan.teacher : null,
      room: same ? plan.room : null,
      online: !!join,
      join,
    })
  }
  return {
    today,
    monday,
    lectures: [...lectures.values()].sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        a.period - b.period ||
        a.grade - b.grade ||
        a.section.localeCompare(b.section),
    ),
    closed: week.holidays.filter((h) => h.day >= monday && h.day <= addDays(monday, 6)),
  }
}

// The first period that has not started yet, looking two weeks ahead.
export function nextLecture(
  today: string,
  now: string,
  week: SchoolWeek,
  slots: Slot[],
): NextLecture {
  for (let i = 0; i <= 14; i++) {
    const day = addDays(today, i)
    if (closedReason(day, week)) continue
    const first = week.periods.find(
      (p) =>
        (i || p.starts > now) &&
        slots.some((s) => s.weekday === weekday(day) && s.period === p.number),
    )
    if (first) return { day, starts: first.starts, ends: first.ends }
  }
  return null
}
