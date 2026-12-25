import { z } from 'zod'

// The events that alert families. Order matches the database and the settings screens.
export const notificationEvents = [
  'Absence',
  'Leave decision',
  'Fee due',
  'Payment receipt',
  'Result published',
  'Notice',
  'Message',
  'Bus near',
  'Bus arrived',
] as const
export const notificationChannels = ['In-app', 'Phone', 'Email', 'SMS', 'WhatsApp'] as const
export type NotificationEvent = (typeof notificationEvents)[number]
export type NotificationChannel = (typeof notificationChannels)[number]

// Placeholders each event fills. Templates may use any of them.
export const notificationFacts: Record<NotificationEvent, string[]> = {
  Absence: ['student', 'date'],
  'Leave decision': ['student', 'from', 'to', 'status', 'reason'],
  'Fee due': ['student', 'bill', 'amount', 'due'],
  'Payment receipt': ['student', 'bill', 'amount', 'method', 'reference', 'date'],
  'Result published': ['student', 'exam'],
  Notice: ['student', 'title', 'body'],
  Message: ['student', 'sender', 'message'],
  'Bus near': ['student', 'route', 'stop', 'when'],
  'Bus arrived': ['student', 'route', 'time'],
}

export const templateCommand = z
  .strictObject({
    event: z.enum(notificationEvents),
    channel: z.enum(notificationChannels),
    enabled: z.boolean(),
    subject: z.string().trim().min(3).max(120),
    body: z.string().trim().min(3).max(1000),
    // The approved MSG91 or WhatsApp wording for this alert.
    providerTemplate: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{0,100}$/, 'Copy only the template ID or name.')
      .default(''),
    // 0 while the school still uses the built-in wording.
    version: z.number().int().min(0),
  })
  .refine((c) => c.channel !== 'SMS' || c.body.length <= 320, {
    message: 'Keep an SMS to 320 characters.',
    path: ['body'],
  })
export type TemplateCommand = z.input<typeof templateCommand>

export type NotificationTemplate = {
  event: NotificationEvent
  channel: NotificationChannel
  enabled: boolean
  subject: string
  body: string
  providerTemplate: string
  version: number
  custom: boolean
}
export type DeliveryStatus =
  | 'Delivered'
  | 'Read'
  | 'Queued'
  | 'Sending'
  | 'Sent'
  | 'Failed'
  | 'Review'
  | 'Skipped'
  | 'Blocked'
  | 'Opted out'
export type Delivery = {
  id: string
  event: NotificationEvent
  channel: NotificationChannel
  student: string
  guardian: string
  destination: string
  subject: string
  status: DeliveryStatus
  detail: string
  created: string
  updated: string
}
export type NotificationCentre = {
  templates: NotificationTemplate[]
  log: Delivery[]
  // Outside channels that have a connector saved for this school.
  connected: NotificationChannel[]
  // The service that carries SMS for this school.
  smsProvider: 'None' | 'MSG91' | 'Twilio'
}

export type FamilyNotification = {
  id: string
  event: NotificationEvent
  studentId: string
  student: string
  subject: string
  body: string
  read: boolean
  created: string
}
export type FamilyPreference = {
  event: NotificationEvent
  channel: NotificationChannel
  // Whether the school sends this event on this channel at all.
  offered: boolean
  enabled: boolean
}
export type FamilyInbox = {
  notifications: FamilyNotification[]
  unread: number
  // Empty for a student's own sign-in, which has no guardian record.
  preferences: FamilyPreference[]
}
export const readCommand = z.strictObject({
  // Omit to mark everything read.
  ids: z.array(z.uuid()).max(100).optional(),
})
export const preferenceCommand = z.strictObject({
  event: z.enum(notificationEvents),
  channel: z.enum(notificationChannels),
  enabled: z.boolean(),
})

// A phone that shows alerts while the app is closed. The address comes from Google or Apple.
export const phonePlatforms = ['ios', 'android'] as const
export type PhonePlatform = (typeof phonePlatforms)[number]
export const phoneCommand = z.strictObject({
  platform: z.enum(phonePlatforms),
  // It becomes part of a web address, so nothing else may be in it.
  address: z.string().regex(/^[A-Za-z0-9_:.-]{20,4096}$/),
})
export type PhoneCommand = z.input<typeof phoneCommand>
// What an alert on a phone tells the app when someone taps it.
export type PhoneTap = {
  school: string
  event: NotificationEvent
  studentId: string
  notice?: string
  thread?: string
}

const messageBody = z.string().trim().min(1).max(2000)
export const messageCommand = z.strictObject({ id: z.uuid().toLowerCase(), body: messageBody })
export const threadCommand = z.strictObject({
  id: z.uuid().toLowerCase(),
  studentId: z.uuid().toLowerCase(),
  // Staff choose a guardian. Families leave it out.
  guardianId: z.uuid().toLowerCase().nullable().default(null),
  // Families choose a teacher, or null for the school office. Staff leave it out.
  staff: z.string().trim().min(1).max(80).nullable().default(null),
  subject: z.string().trim().min(3).max(120),
  messageId: z.uuid().toLowerCase(),
  body: messageBody,
})
export type ThreadCommand = z.input<typeof threadCommand>
export type MessageCommand = z.input<typeof messageCommand>

export type MessageThread = {
  id: string
  studentId: string
  student: string
  guardianId: string
  guardian: string
  staff: string | null
  staffName: string
  subject: string
  updated: string
  unread: boolean
  last: string | null
  side: 'family' | 'staff'
}
export type ThreadMessage = {
  id: string
  author: string
  fromFamily: boolean
  mine: boolean
  body: string
  created: string
}
export type MessageContact = { login: string; name: string; subjects: string }
export type MessageGuardian = { id: string; name: string; relationship: string; portal: boolean }
export type Messages = { threads: MessageThread[]; unread: number }
