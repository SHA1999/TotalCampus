import { z } from 'zod'
import { classNumbers, gradeNumber } from './classes'
import { assignmentMethods, stages } from './leads'
import { schoolCode, schoolId } from './schools'
import type { CaptureSettings } from './capture'
import { enquiryCommands, type AnswersOverview, type EnquiryAnswer } from './enquiries'
import { messagingCommands, type Messaging } from './messaging'
export const escalations = ['None', 'Alert managers', 'Reassign'] as const
export const contactPhone = z
  .string()
  .trim()
  .refine((value) => !value || /[0-9]/.test(value))
  .transform((value) => value.replace(/[\s()-]/g, '').replace(/^\+?91(?=[6-9]\d{9}$)/, ''))
  .pipe(z.string().regex(/^(?:[6-9]\d{9})?$/))
export const contactEmail = z
  .string()
  .trim()
  .pipe(z.union([z.literal(''), z.email().max(200)]))
export const roles = [
  'Admin',
  'CRM Admin',
  'CRM Manager',
  'CRM User',
  'CRM Contractor',
  'Viewer',
  'Counsellor',
  'ERP Admin',
  'Education User',
  'Accounts Manager',
  'Accounts User',
  'Moderator',
  'Course Creator',
  'Batch Evaluator',
  'LMS Student',
  'HR Manager',
  'HR User',
  'Leave Approver',
  'Employee',
  'Parent',
  'Student',
  'Driver',
] as const
export const providers = ['Gmail', 'WhatsApp', 'Twilio', 'Exotel', 'Outlook', 'MSG91'] as const
// The connectors that send and receive email.
export const mailProviders = ['Gmail', 'Outlook'] as const
export const connectorFields = {
  Gmail: {
    clientId: 'OAuth client ID',
    clientSecret: 'Client secret',
    refreshToken: 'Refresh token',
  },
  WhatsApp: {
    phoneId: 'Phone number ID',
    token: 'Access token',
    appSecret: 'App secret',
    verifyToken: 'Webhook verify token',
    version: 'Graph API version',
    language: 'Template language',
  },
  Twilio: {
    sid: 'Account SID',
    token: 'Auth token',
    from: 'Caller ID',
    agent: 'Agent phone',
    callback: 'HTTPS callback URL',
  },
  Exotel: {
    sid: 'Account SID',
    key: 'API key',
    token: 'API token',
    secret: 'Callback secret',
    region: 'Region (in or sg)',
    from: 'Caller ID',
    agent: 'Agent phone',
    callback: 'HTTPS callback URL',
  },
  Outlook: {
    tenant: 'Directory (tenant) ID',
    clientId: 'Application (client) ID',
    clientSecret: 'Client secret',
    refreshToken: 'Refresh token',
  },
  MSG91: {
    authKey: 'Auth key',
    reportSecret: 'Delivery report secret (choose any long text)',
  },
}
export const sequenceChannels = ['Email', 'WhatsApp', 'Task'] as const
export const visitKinds = ['Campus tour', 'Counselling', 'Entrance test'] as const
export const visitStatuses = ['Scheduled', 'Attended', 'No show', 'Cancelled'] as const
export const dealStages = ['Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost'] as const
export const channels = ['Email', 'WhatsApp', 'Call', 'Note'] as const
export const access = z.enum(roles)
// Each school's built-in member that runs workflows. Nobody can sign in as it.
export const automationLogin = 'automation'
// The people who can own a lead, a task or a deal. The automation member works by itself.
export const leadOwners = <T extends { login: string; role: string }>(team: T[]) =>
  team.filter((t) => t.role !== 'Viewer' && t.login !== automationLogin)
export const login = z.string().regex(/^[a-z][a-z0-9_-]{1,39}$/)
const title = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\r\n]+$/)
const optional = z
  .string()
  .trim()
  .max(140)
  .regex(/^[^\r\n]*$/)
const memo = z.string().trim().max(4000)
const id = z.uuid(),
  revision = z.number().int().positive(),
  due = z.iso.date()
const link = { lead: id },
  staff = {
    login,
    role: access,
    additional: z.array(access).max(19).optional(),
    name: title,
    active: z.boolean(),
  }
export const credentials = z
  .strictObject({
    school: schoolId.optional(),
    // The phone app knows its school only by the code.
    code: schoolCode.optional(),
    // A username. Families can also type their mobile number or email.
    login: z.string().trim().toLowerCase().min(2).max(200),
    password: z.string().min(12).max(128),
    // The phone app stays signed in for longer.
    app: z.literal(true).optional(),
  })
  .refine((x) => !x.school !== !x.code)
export const crmCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('staff'),
    ...staff,
    password: z.union([z.literal(''), credentials.shape.password]),
    // The branches they work at. An empty list means every branch. Left out, it stays as it is.
    branches: z.array(z.uuid().toLowerCase()).max(100).optional(),
  }),
  z.strictObject({
    action: z.literal('org'),
    id: id.optional(),
    revision: revision.optional(),
    name: title,
    city: optional,
    website: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(256)]),
  }),
  z.strictObject({
    action: z.literal('contact'),
    id: id.optional(),
    revision: revision.optional(),
    name: title,
    phone: contactPhone,
    email: contactEmail,
    owner: login,
    org: id.nullable(),
    opted: z.boolean(),
    smsOpted: z.boolean().default(false),
    consent: z.boolean(),
    fields: z.record(z.string().min(1).max(50), optional),
  }),
  z.strictObject({
    action: z.literal('deal'),
    ...link,
    id: id.optional(),
    revision: revision.optional(),
    title,
    stage: z.enum(dealStages),
    amount: z.number().int().min(0).max(1000000000000),
    due,
    probability: z.number().int().min(0).max(100),
    reason: optional,
  }),
  z.strictObject({
    action: z.literal('task'),
    ...link,
    id: id.optional(),
    revision: revision.optional(),
    owner: login,
    title,
    priority: z.enum(['High', 'Normal', 'Low']),
    due,
  }),
  z.strictObject({ action: z.literal('toggle'), id, done: z.boolean() }),
  z.strictObject({
    action: z.literal('field'),
    name: z
      .string()
      .trim()
      .regex(/^[A-Za-z][\w -]{0,49}$/),
  }),
  z.strictObject({
    action: z.literal('template'),
    id: id.optional(),
    name: title,
    channel: z.enum(['Email', 'WhatsApp']),
    subject: optional,
    body: memo.min(1),
  }),
  z.strictObject({
    action: z.literal('rule'),
    id,
    version: z.number().int().nonnegative(),
    name: title.max(80),
    priority: z.number().int().min(1).max(999),
    active: z.boolean(),
    // Empty lists match every lead.
    sources: z.array(title).max(10),
    gradeFrom: gradeNumber,
    gradeTo: gradeNumber,
    campaign: optional.max(80),
    days: z.array(z.number().int().min(1).max(7)).max(7),
    hourFrom: z.number().int().min(0).max(23),
    hourTo: z.number().int().min(1).max(24),
    method: z.enum(assignmentMethods),
    pool: z.array(login).min(1).max(50),
    cap: z.number().int().min(1).max(10000).nullable(),
    hours: z.number().int().min(1).max(720),
    fallback: login.nullable(),
    // What happens once when the first response is missed.
    escalation: z.enum(escalations),
  }),
  z.strictObject({ action: z.literal('removeRule'), id }),
  // Office hours for first-response deadlines.
  z.strictObject({
    action: z.literal('hours'),
    version: z.number().int().nonnegative(),
    businessHours: z.boolean(),
    days: z.array(z.number().int().min(1).max(7)).min(1).max(7),
    opens: z.number().int().min(0).max(23),
    closes: z.number().int().min(1).max(24),
  }),
  // Requests from families to the school office.
  z.strictObject({
    action: z.literal('support'),
    version: z.number().int().nonnegative(),
    owner: login.nullable(),
    days: z.number().int().min(1).max(5),
  }),
  // Folds a duplicate lead into the one to keep. The duplicate closes as lost.
  z.strictObject({ action: z.literal('merge'), keep: id, remove: id }),
  // Marks the listed alerts read, or all of them when the list is empty.
  z.strictObject({ action: z.literal('readAlerts'), ids: z.array(id).max(200) }),
  z.strictObject({
    action: z.literal('stageTask'),
    id,
    version: z.number().int().nonnegative(),
    stage: title,
    title,
    sources: z.array(title).max(10),
    priority: z.enum(['High', 'Normal', 'Low']),
    dueDays: z.number().int().min(0).max(60),
    active: z.boolean(),
  }),
  z.strictObject({ action: z.literal('removeStageTask'), id }),
  // Away members receive no new leads until the day after this date. Null clears it.
  z.strictObject({ action: z.literal('away'), login, until: due.nullable() }),
  z.strictObject({
    action: z.literal('reassign'),
    leads: z.array(id).min(1).max(200),
    owner: login,
    // The owner on the screen of the person changing it.
    from: login.optional(),
    note: optional,
  }),
  // The public enquiry form.
  z.strictObject({
    action: z.literal('capture'),
    version: z.number().int().nonnegative(),
    open: z.boolean(),
    grades: z.array(gradeNumber).min(1).max(classNumbers.length),
    intro: z.string().trim().max(500),
  }),
  // Makes a new key for lead webhooks. The old key stops working.
  z.strictObject({ action: z.literal('captureKey') }),
  z.strictObject({
    action: z.literal('bulkStage'),
    leads: z.array(id).min(1).max(200),
    stage: z.enum(stages).exclude(['Admitted']),
    lostReason: optional,
  }),
  // Sends one message to each selected lead. Leads that cannot receive it are listed, not failed.
  z.strictObject({
    action: z.literal('broadcast'),
    leads: z.array(id).min(1).max(200),
    channel: z.enum(['Email', 'WhatsApp']),
    subject: optional,
    body: memo.min(1),
    live: z.boolean(),
  }),
  // A marketing campaign and what it cost, in rupees.
  z.strictObject({
    action: z.literal('campaign'),
    id,
    version: z.number().int().nonnegative(),
    name: title.max(80),
    source: title.max(40),
    starts: due,
    ends: due.nullable(),
    spend: z.number().int().min(0).max(1000000000),
    active: z.boolean(),
  }),
  z.strictObject({ action: z.literal('removeCampaign'), id }),
  // Messages and tasks sent on a schedule once a lead reaches a stage. Days count from that moment.
  z.strictObject({
    action: z.literal('sequence'),
    id,
    version: z.number().int().nonnegative(),
    name: title.max(80),
    stage: z.enum(['New', 'Contacted', 'Visit scheduled', 'Applied']),
    sources: z.array(title).max(10),
    steps: z
      .array(
        z.strictObject({
          days: z.number().int().min(0).max(90),
          channel: z.enum(sequenceChannels),
          subject: optional,
          body: memo,
        }),
      )
      .min(1)
      .max(8),
    active: z.boolean(),
  }),
  z.strictObject({ action: z.literal('removeSequence'), id }),
  z.strictObject({ action: z.literal('stopSequence'), lead: id }),
  z.strictObject({
    action: z.literal('visit'),
    id,
    version: z.number().int().nonnegative(),
    lead: id,
    kind: z.enum(visitKinds),
    starts: z.iso.datetime({ offset: true }),
    host: login,
    status: z.enum(visitStatuses),
    note: optional,
  }),
  // Records that the referral reward for an admitted lead was given.
  z.strictObject({ action: z.literal('referralPaid'), lead: id }),
  // Staff answered the family outside the CRM, such as from the office phone.
  z.strictObject({ action: z.literal('replied'), lead: id }),
  // A person's own named set of lead list filters.
  z.strictObject({
    action: z.literal('view'),
    id,
    page: z.enum(['Leads', 'Follow-ups']),
    name: title.max(60),
    filters: z.strictObject({
      q: optional,
      stage: title.max(40),
      grade: title.max(40),
      source: title.max(40),
      owner: title.max(60),
      // Views saved before the school had branches have none.
      branch: title.max(60).optional(),
      rows: z.number().int().min(8).max(100),
    }),
  }),
  z.strictObject({ action: z.literal('removeView'), id }),
  z.strictObject({ action: z.literal('removeTemplate'), id }),
  z.strictObject({
    action: z.literal('preference'),
    account: z
      .record(
        z.string(),
        z
          .string()
          .trim()
          .min(1)
          .max(8192)
          .regex(/^[^\r\n]+$/),
      )
      .optional(),
    provider: z.enum(providers),
    enabled: z.boolean(),
    retention: z.number().int().min(1).max(365),
  }),
  z.strictObject({
    action: z.literal('interact'),
    ...link,
    id,
    channel: z.enum(channels),
    direction: z.enum(['Inbound', 'Outbound']),
    provider: z.enum([...providers, 'Internal']),
    subject: optional,
    body: memo,
    record: z.boolean(),
    live: z.boolean(),
  }),
  z.strictObject({
    action: z.literal('call'),
    id,
    status: z.enum(['Connected', 'Missed', 'Completed']),
    seconds: z.number().int().min(0).max(86400),
  }),
  z.strictObject({
    action: z.literal('upload'),
    ...link,
    call_id: id.nullable(),
    filename: title,
    kind: z.enum([
      'application/pdf',
      'image/png',
      'image/jpeg',
      'audio/wav',
      'audio/mpeg',
      'text/plain',
    ]),
    base64: z.base64().max(7000000),
  }),
  z.strictObject({ action: z.literal('deleteFile'), id }),
  // Email from someone who is not a lead yet.
  // `lead` says which child is meant when the address is on several leads.
  // Emails that are on somebody's screen now: those of a lead, or from new senders.
  z.strictObject({
    action: z.literal('seen'),
    lead: id.optional(),
    mail: z.array(id).max(200).optional(),
  }),
  z.strictObject({ action: z.literal('mailLead'), id, lead: id.optional() }),
  z.strictObject({ action: z.literal('dismissMail'), id }),
  ...messagingCommands,
  ...enquiryCommands,
])
export type Command = z.infer<typeof crmCommand>
export type Provider = (typeof providers)[number]
export type Role = (typeof roles)[number]
export type Member = {
  login: string
  name: string
  profiles?: Role[]
  contractor?: boolean
  role: Role
  active: boolean
  // Only for administrators, and only for people limited to some branches.
  branches?: string[] | null
}
export type Contact = {
  id: string
  lead: string | null
  name: string
  email: string
  phone: string
  org: string | null
  owner: string
  opted: boolean
  smsOpted: boolean
  consent: boolean
  fields: Record<string, string>
  deadline: string | null
  responded: string | null
  revision: number
}
export type Interaction = {
  id: string
  lead: string
  actor: string
  channel: (typeof channels)[number]
  direction: string
  provider: string
  destination: string
  subject: string
  body: string
  status: string
  // Why it was not delivered.
  detail?: string
  // Whether somebody at the school has opened it.
  seen?: boolean
  // The reply carries a personal link to the admission form, and when the family opened it.
  applyLink?: boolean
  linkOpened?: string | null
  seconds: number
  created: string
}
export type Media = {
  id: string
  lead: string
  filename: string
  kind: string
  call_id: string | null
  bytes: number
  expires: string | null
  created: string
}
// Deals, tasks, contacts and organisations carry the revision that an edit is made from.
export type Row<A> = Omit<Extract<Command, { action: A }>, 'action' | 'id' | 'revision'> & {
  id: string
}
// Settings and the team. Leads and the records linked to them load a page at a time, see lists.ts.
export type UnknownMail = {
  mail: {
    id: string
    provider: 'Gmail' | 'Outlook'
    sender: string
    name: string
    subject: string
    body: string
    received: string
    // Whether somebody at the school has opened it.
    seen: boolean
    // The leads that already have this address, when there are several.
    leads: { id: string; student: string }[]
    // The automatic thank-you to this address, when there is one.
    thanks?: { status: string; detail: string } | null
  }[]
  checks: { provider: 'Gmail' | 'Outlook'; checked: string; problem: string }[]
  // Newsletters and no-reply mail left out in the last 30 days.
  automatic: number
}
export type CRM = {
  // Emails from people who are not leads yet.
  newSenders: number
  login: string
  role: Role
  staffOnly: boolean
  team: Member[]
  orgs: (Row<'org'> & { revision: number })[]
  fields: string[]
  templates: Row<'template'>[]
  answers: EnquiryAnswer[]
  answering: AnswersOverview
  rules: AssignmentRule[]
  stageTasks: StageTask[]
  availability: Availability[]
  alerts: StaffAlert[]
  hours: ResponseHours
  support: SupportSettings
  capture: CaptureSettings
  campaigns: Campaign[]
  sequences: Sequence[]
  views: SavedView[]
  messaging: Messaging
  connections: (Omit<Row<'preference'>, 'id' | 'account'> & {
    live: boolean
    configured: boolean
    canConfigure: boolean
  })[]
}
export type AssignmentRule = Omit<Extract<Command, { action: 'rule' }>, 'action'> & {
  lastAssigned: string | null
}
export type Campaign = Omit<Extract<Command, { action: 'campaign' }>, 'action'>
export type Sequence = Omit<Extract<Command, { action: 'sequence' }>, 'action'>
export type SequenceRun = {
  id: string
  sequence: string
  lead: string
  step: number
  due: string
  status: 'Active' | 'Done' | 'Stopped'
  reason: string
}
export type SavedView = Omit<Extract<Command, { action: 'view' }>, 'action'>
export type Visit = Omit<Extract<Command, { action: 'visit' }>, 'action'>
export type StageTask = Omit<Extract<Command, { action: 'stageTask' }>, 'action'>
export type Availability = {
  login: string
  awayUntil: string | null
  openLeads: number
  onLeave: boolean
}
export type Assignment = {
  id: string
  lead: string
  owner: string
  previous: string | null
  rule: string | null
  reason: string
  note: string
  actor: string | null
  created: string
}
export type StaffAlert = {
  id: string
  // The conversation of a request from a family, and whether it is with the school office.
  thread: string | null
  office: boolean
  kind:
    | 'Support'
    | 'Assigned'
    | 'Reply'
    | 'Task'
    | 'Overdue'
    | 'Escalated'
    | 'Visit'
    | 'Repeat'
    | 'Referral'
    | 'Not delivered'
  lead: string | null
  body: string
  created: string
  read: boolean
}
export type Duplicate = { lead: string; match: string; reason: string }
export type SupportSettings = Omit<Extract<Command, { action: 'support' }>, 'action'>
export type ResponseHours = Omit<Extract<Command, { action: 'hours' }>, 'action'>
