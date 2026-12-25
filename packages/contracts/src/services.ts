import { z } from 'zod'
import { gstRate } from './finance'
import { mapPlace } from './buses'
import { gradeNumber } from './classes'
import { branchId } from './branches'

export const serviceKinds = ['Transport', 'Hostel'] as const
export type ServiceKind = (typeof serviceKinds)[number]
export const audiences = ['Everyone', 'Staff', 'Families'] as const
export type Audience = (typeof audiences)[number]
export const noticeKinds = ['Announcement', 'News', 'Event'] as const
export type NoticeKind = (typeof noticeKinds)[number]

const id = z.uuid().toLowerCase()
const version = z.number().int().nonnegative()
const date = z.iso.date()
const text = z.string().trim().max(80)
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

export const serviceKind = z.enum(serviceKinds)
export const serviceStop = z.strictObject({
  name: z.string().trim().min(2).max(80),
  pickup: time,
  drop: time,
  // Where the stop is on the map. The live bus needs it for distances.
  place: mapPlace.nullable().optional(),
})
// Version 0 creates the record.
export const serviceCommand = z.strictObject({
  id,
  kind: serviceKind,
  name: z.string().trim().min(1).max(80),
  // Vehicle number of a route, or building of a room.
  place: text,
  // Driver of a route, or warden of a room.
  contact: text,
  phone: z.string().trim().max(20),
  // The sign-in that starts the trips of a route on a phone.
  driver: z.string().min(1).max(80).nullable().default(null),
  // The branch it belongs to, or every branch when empty.
  branchId: branchId.nullable().default(null),
  capacity: z.number().int().min(1).max(500),
  fee: z.number().int().min(0).max(100_000_000),
  gst: gstRate,
  stops: z.array(serviceStop).max(40),
  active: z.boolean(),
  version,
})
export const placeCommand = z.strictObject({ id, studentId: id, stop: text, starts: date })
export const endPlaceCommand = z.strictObject({ ends: date, version: z.number().int().positive() })
export const serviceBillCommand = z.strictObject({
  requestId: id,
  label: z.string().trim().min(1).max(60),
  posted: date,
  due: date,
  account: z.string().regex(/^\d{4}$/),
})
export const noticeCommand = z.strictObject({
  id,
  title: z.string().trim().min(3).max(120),
  body: z.string().trim().min(3).max(2000),
  audience: z.enum(audiences),
  grade: gradeNumber.nullable(),
  starts: date,
  ends: date.nullable(),
  active: z.boolean(),
  // Older clients send neither, and get a plain announcement.
  kind: z.enum(noticeKinds).default('Announcement'),
  pinned: z.boolean().default(false),
  eventOn: date.nullable().default(null),
  branchId: branchId.nullable().default(null),
  version,
})
export type ServiceCommand = z.input<typeof serviceCommand>
export type PlaceCommand = z.input<typeof placeCommand>
export type EndPlaceCommand = z.input<typeof endPlaceCommand>
export type ServiceBillCommand = z.input<typeof serviceBillCommand>
export type NoticeCommand = z.input<typeof noticeCommand>

export type ServiceStop = z.infer<typeof serviceStop>
export type ServiceGroup = Omit<z.infer<typeof serviceCommand>, 'kind'> & { used: number }
export type ServicePlace = {
  id: string
  groupId: string
  studentId: string
  student: string
  admissionNo: string
  grade: number | null
  section: string | null
  stop: string
  starts: string
  ends: string | null
  version: number
}
export type Services = {
  today: string
  groups: ServiceGroup[]
  // One page of the places, and how many there are in all.
  places: ServicePlace[]
  total: number
  accounts: { code: string; name: string }[]
}
export type Notice = {
  id: string
  title: string
  body: string
  audience: Audience
  grade: number | null
  starts: string
  ends: string | null
  active: boolean
  kind: NoticeKind
  // Shown as the banner on the My apps home page.
  pinned: boolean
  eventOn: string | null
  // Null is for every branch. Families do not see which.
  branchId?: string | null
  version: number
}
export type Notices = { today: string; notices: Notice[] }
