import { z } from 'zod'

export const weekdays = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const
export const attendanceStatuses = ['Present', 'Absent', 'Late', 'Half day', 'Leave'] as const
export const leaveStatuses = ['Pending', 'Approved', 'Rejected', 'Cancelled'] as const
export type AttendanceStatus = (typeof attendanceStatuses)[number]
export type LeaveStatus = (typeof leaveStatuses)[number]

const id = z.uuid().toLowerCase()
const version = z.number().int().nonnegative()
const login = z.string().min(1).max(80)
const weekday = z.number().int().min(1).max(7)
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

// Version 0 creates the record.
export const subjectCommand = z.strictObject({
  id,
  name: z.string().trim().min(2).max(60),
  active: z.boolean(),
  version,
})
export const roomCommand = subjectCommand.extend({
  name: z.string().trim().min(1).max(60),
  capacity: z.number().int().min(1).max(999),
})
export const weekCommand = z.strictObject({
  days: z
    .array(weekday)
    .min(1)
    .refine((days) => new Set(days).size === days.length),
  periods: z
    .array(z.strictObject({ starts: time, ends: time }))
    .min(1)
    .max(12),
  version,
})
export const holidayCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('add'),
    day: z.iso.date(),
    name: z.string().trim().min(2).max(80),
  }),
  z.strictObject({ action: z.literal('remove'), day: z.iso.date() }),
])
export const classTeacherCommand = z.strictObject({ teacher: login.nullable(), version })
export const lessonCommand = z.strictObject({
  weekday,
  period: z.number().int().min(1).max(12),
  // The lesson this change replaces, or null for an empty slot.
  stamp: id.nullable(),
  lesson: z
    .strictObject({ subjectId: id, teacher: login.nullable(), roomId: id.nullable() })
    .nullable(),
})
export const registerCommand = z.strictObject({
  version,
  marks: z
    .array(z.strictObject({ enrolmentId: id, status: z.enum(attendanceStatuses) }))
    .min(1)
    .max(999),
})
export const leaveCommand = z.strictObject({
  id,
  enrolmentId: id,
  from: z.iso.date(),
  to: z.iso.date(),
  reason: z.string().trim().min(3).max(200),
})
export const leaveDecision = z.strictObject({
  status: z.enum(['Approved', 'Rejected', 'Cancelled']),
  version: z.number().int().positive(),
})
export const registerDay = z.iso.date()
export const dayQuery = z.strictObject({ day: registerDay.optional() })
export const rangeQuery = z.strictObject({ from: registerDay, to: registerDay })
export const yearQuery = z.strictObject({ year: z.coerce.number().int().min(2000).max(2100) })

export type SubjectCommand = z.input<typeof subjectCommand>
export type RoomCommand = z.input<typeof roomCommand>
export type WeekCommand = z.input<typeof weekCommand>
export type LessonCommand = z.input<typeof lessonCommand>
export type RegisterCommand = z.input<typeof registerCommand>
export type LeaveCommand = z.input<typeof leaveCommand>

export type Subject = { id: string; name: string; active: boolean; version: number }
export type Room = Subject & { capacity: number }
export type Teacher = { login: string; name: string; eligible: boolean }
export type SchoolDay = {
  today: string
  year: number
  days: number[]
  version: number
  periods: { number: number; starts: string; ends: string }[]
  holidays: { day: string; name: string }[]
  subjects: Subject[]
  rooms: Room[]
  teachers: Teacher[]
  classTeachers: { sectionId: string; teacher: string | null; version: number }[]
}
export type TimetableLesson = {
  sectionId: string
  weekday: number
  period: number
  subjectId: string
  teacher: string | null
  roomId: string | null
  stamp: string
}
export type AttendanceCounts = Record<AttendanceStatus, number>
export type AttendanceDay = {
  today: string
  day: string
  // Why no register can be taken, such as a holiday.
  closed: string | null
  sections: {
    id: string
    grade: number
    name: string
    students: number
    marked: boolean
    counts: AttendanceCounts
  }[]
}
export type Register = {
  day: string
  closed: string | null
  version: number
  updated: string | null
  actor: string | null
  students: {
    enrolmentId: string
    student: string
    roll: number | null
    status: AttendanceStatus | null
    onLeave: boolean
  }[]
}
export type AttendanceSummary = {
  from: string
  to: string
  registers: number
  students: {
    enrolmentId: string
    student: string
    roll: number | null
    days: number
    counts: AttendanceCounts
    percent: number | null
  }[]
}
export type LeaveRequest = {
  id: string
  enrolmentId: string
  student: string
  grade: number
  section: string | null
  from: string
  to: string
  reason: string
  status: LeaveStatus
  version: number
}
export type LeaveList = {
  today: string
  // Whether there are students this person can record leave for.
  canAdd: boolean
  requests: LeaveRequest[]
  total: number
}
