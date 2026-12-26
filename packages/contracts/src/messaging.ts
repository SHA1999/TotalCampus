import { z } from 'zod'

// What a school decides about messages to admission families: channels, SMS service, wording and timing.
export const messageChannels = ['WhatsApp', 'Email', 'SMS'] as const
export type MessageChannel = (typeof messageChannels)[number]
export const smsProviders = ['None', 'MSG91', 'Twilio'] as const
export type SmsProvider = (typeof smsProviders)[number]
export const messageKinds = [
  'Enquiry',
  'Invitation',
  'Reminder',
  'Corrections',
  'Payment',
  'Payment failed',
  'Confirmation',
  'Sign-in details',
  'Cancelled',
  'Review request',
] as const
export type MessageKind = (typeof messageKinds)[number]

type Kind = {
  name: string
  when: string
  placeholders: string[]
  // Placeholders the message is pointless without.
  needs: string[]
  subject: string
  body: string
  delay?: number
  off?: true
  // The one channel it can go by. The others follow the school's order.
  only?: MessageChannel
}
// The built-in messages, in the order an admission meets them.
export const messageCatalogue: Record<MessageKind, Kind> = {
  Enquiry: {
    name: 'Thank you for an email',
    when: 'Someone emails the school for the first time',
    placeholders: ['guardian', 'school', 'apply_online'],
    needs: [],
    subject: 'Thank you for contacting {school}',
    body: 'Dear {guardian}, thank you for contacting {school}. We have received your email, and our admissions team will reply within two working days. {apply_online}',
    off: true,
    only: 'Email',
  },
  Invitation: {
    name: 'Admission form link',
    when: 'A deal is won',
    placeholders: ['guardian', 'student', 'class', 'school', 'link', 'until', 'reference'],
    needs: ['link'],
    subject: "Complete {first_name}'s admission to {school}",
    body: "Dear {guardian}, {student}'s place in Class {class} at {school} is confirmed. Please complete the admission form and upload the documents at {link} . The link works until {until}. Reference {reference}.",
  },
  Reminder: {
    name: 'Form reminder',
    when: 'The form is still unfinished',
    placeholders: ['guardian', 'student', 'school', 'link', 'reference'],
    needs: ['link'],
    subject: "Reminder: {first_name}'s admission form",
    body: 'Dear {guardian}, the admission form for {student} is not finished yet. You can continue where you left off at {link} . Reference {reference}.',
  },
  Corrections: {
    name: 'Corrections needed',
    when: 'Staff ask for changes',
    placeholders: ['guardian', 'student', 'school', 'items', 'link', 'reference'],
    needs: ['link'],
    subject: "Please update {first_name}'s documents",
    body: 'Dear {guardian}, some details for {student} need attention: {items}. Please update them at {link} . Reference {reference}.',
  },
  Payment: {
    name: 'Fee payment link',
    when: 'The documents are approved',
    placeholders: ['guardian', 'student', 'school', 'amount', 'due', 'link', 'reference'],
    needs: ['link'],
    subject: 'Admission fee for {first_name}',
    body: "Dear {guardian}, {student}'s documents are verified. Please pay the admission fee of {amount} by {due} at {link} . Reference {reference}.",
  },
  'Payment failed': {
    name: 'Payment failed',
    when: 'An online payment does not go through',
    placeholders: ['guardian', 'student', 'school', 'link', 'reference'],
    needs: ['link'],
    subject: 'Payment not completed for {first_name}',
    body: 'Dear {guardian}, the payment for {student} did not go through. Nothing was charged by the school. You can try again at {link} . Reference {reference}.',
  },
  Confirmation: {
    name: 'Welcome',
    when: 'The admission is complete',
    placeholders: [
      'guardian',
      'student',
      'class',
      'school',
      'student_id',
      'admission_number',
      'receipt',
      'sign_in',
      'password_link',
      'reference',
    ],
    needs: [],
    subject: '{first_name} is admitted to {school}',
    body: 'Dear {guardian}, {student} is admitted to Class {class} at {school}. Student ID {student_id}, admission number {admission_number}. {receipt} {sign_in} Reference {reference}.',
  },
  'Sign-in details': {
    name: 'Sign-in details',
    when: 'A student or parent gets a sign-in',
    placeholders: [
      'guardian',
      'students',
      'school',
      'student_id',
      'username',
      'sign_in',
      'details_link',
      'until',
    ],
    needs: ['details_link'],
    subject: 'Your sign-in for {school}',
    body: 'Dear {guardian}, your sign-in for {school} is ready to use, to follow {students} at school. See your username and password at {details_link} . The link shows them once and works until {until}. {sign_in}',
  },
  Cancelled: {
    name: 'Admission cancelled',
    when: 'Staff cancel the case',
    placeholders: ['guardian', 'student', 'school', 'reason', 'reference'],
    needs: [],
    subject: "{first_name}'s admission was not completed",
    body: 'Dear {guardian}, the admission for {student} at {school} was not completed. {reason} Please contact the school office. Reference {reference}.',
  },
  'Review request': {
    name: 'Review request',
    when: 'Days after the admission is complete',
    placeholders: ['guardian', 'student', 'school', 'review_link'],
    needs: ['review_link'],
    subject: 'How was your admission to {school}?',
    body: 'Dear {guardian}, thank you for choosing {school} for {student}. We would value your honest review: {review_link}',
    delay: 7,
    off: true,
  },
}
// The messages by the step of an admission they belong to.
export const messageSteps: { title: string; kinds: MessageKind[] }[] = [
  { title: 'First contact', kinds: ['Enquiry'] },
  { title: 'Admission form', kinds: ['Invitation', 'Reminder', 'Corrections'] },
  { title: 'Fee', kinds: ['Payment', 'Payment failed'] },
  { title: 'Outcome', kinds: ['Confirmation', 'Sign-in details', 'Cancelled', 'Review request'] },
]
// What staff call each placeholder.
export const placeholderNames: Record<string, string> = {
  guardian: 'Guardian’s name',
  student: 'Student’s name',
  students: 'Children’s names',
  first_name: 'Student’s first name',
  class: 'Class',
  school: 'School’s name',
  link: 'Link',
  password_link: 'Sign-in details link',
  details_link: 'Sign-in details link',
  review_link: 'Review link',
  until: 'Link works until',
  reference: 'Reference number',
  items: 'What to correct',
  amount: 'Amount',
  due: 'Pay by',
  student_id: 'Student ID',
  admission_number: 'Admission number',
  receipt: 'Receipt',
  username: 'Parent’s username',
  sign_in: 'How to sign in',
  reason: 'Reason',
  apply_online: 'Application form link',
}
// Every message about a student can also use their first name, mostly for subjects.
export const placeholdersFor = (kind: MessageKind) => [
  ...messageCatalogue[kind].placeholders,
  ...(kind === 'Enquiry' ? [] : ['first_name']),
]
export const placeholdersIn = (text: string) => [
  ...new Set([...text.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1])),
]
// Fills every placeholder once, so a name that looks like a placeholder is never filled again.
export const fillMessage = (text: string, facts: Record<string, string>) =>
  text
    .replace(/\{([a-z_]+)\}/g, (all, key: string) => (Object.hasOwn(facts, key) ? facts[key] : all))
    .replace(/ {2,}/g, ' ')
    .trim()

const channelList = z
  .array(z.enum(messageChannels))
  .max(3)
  .refine((all) => new Set(all).size === all.length, 'Choose each channel once.')
const version = z.number().int().min(0)
const wording = {
  subject: z.string().trim().min(3).max(120),
  body: z.string().trim().min(3).max(1000),
}
const templates = {
  smsTemplate: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{0,60}$/, 'Copy only the MSG91 template ID.'),
  whatsappTemplate: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{0,100}$/, 'Use the approved WhatsApp template name.'),
}
// Half-typed wording can be previewed too.
export const messagePreview = z.strictObject({
  kind: z.enum(messageKinds),
  subject: z.string().max(120),
  body: z.string().max(1000),
})
export type MessagePreview = {
  subject: string
  text: string
  sms: string
  // How many SMS the text is charged as.
  parts: number
  // The designed email as a page. Missing when it would go as plain text.
  html?: string
}
export const messagingCommands = [
  z.strictObject({
    action: z.literal('messaging'),
    version,
    channels: channelList,
    smsProvider: z.enum(smsProviders),
    codeTemplate: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{0,60}$/, 'Copy only the template ID.'),
    smsLimit: z.number().int().min(0).max(1000000),
    reviewUrl: z
      .string()
      .trim()
      .max(300)
      .refine(
        (v) => !v || (/^https:\/\/\S+$/.test(v) && URL.canParse(v)),
        'Enter the full review link, starting with https://.',
      ),
    opens: z.number().int().min(0).max(23),
    closes: z.number().int().min(1).max(24),
    // How parents and students sign in. At least one stays on.
    familyPassword: z.boolean(),
    familyCode: z.boolean(),
  }),
  z.strictObject({
    action: z.literal('messageRule'),
    kind: z.enum(messageKinds),
    version,
    enabled: z.boolean(),
    // Empty follows the school's order.
    channels: channelList,
    delayDays: z.number().int().min(0).max(90),
    ...wording,
    ...templates,
  }),
  // Sends one message with made-up details to a number or address the administrator enters.
  z.strictObject({
    action: z.literal('testMessage'),
    kind: z.enum(messageKinds),
    channel: z.enum(messageChannels),
    to: z.string().trim().min(3).max(200),
    // The wording on screen, when it is not saved yet.
    draft: z.strictObject({ ...wording, ...templates }).optional(),
  }),
  z.strictObject({ action: z.literal('messageSent'), id: z.uuid().toLowerCase() }),
] as const
type Of<T extends { action: string }, A> = Omit<Extract<T, { action: A }>, 'action'>
type MessagingCommand = z.infer<(typeof messagingCommands)[number]>
export type MessageSettings = Of<MessagingCommand, 'messaging'>
export type MessageRule = Of<MessagingCommand, 'messageRule'>
export type Messaging = {
  settings: MessageSettings
  rules: MessageRule[]
  // SMS parts sent this month.
  smsUsed: number
  // Messages no channel could carry.
  waiting: number
}
export const messagingDefaults: MessageSettings = {
  version: 0,
  channels: [...messageChannels],
  smsProvider: 'None',
  codeTemplate: '',
  smsLimit: 1000,
  reviewUrl: '',
  opens: 9,
  closes: 20,
  familyPassword: true,
  familyCode: true,
}
export const defaultRule = (kind: MessageKind): MessageRule => {
  const k = messageCatalogue[kind]
  return {
    kind,
    version: 0,
    enabled: !k.off,
    channels: [],
    delayDays: k.delay ?? 0,
    subject: k.subject,
    body: k.body,
    smsTemplate: '',
    whatsappTemplate: '',
  }
}

// A finished message waiting for staff to send it from their own WhatsApp, phone or mailbox.
export type WaitingMessage = {
  id: string
  lead: string
  kind: MessageKind
  student: string
  guardian: string
  phone: string
  email: string
  subject: string
  body: string
  detail: string
  created: string
}
