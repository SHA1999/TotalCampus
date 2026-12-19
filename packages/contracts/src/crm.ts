import { z } from 'zod'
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
] as const
export const providers = ['Gmail', 'WhatsApp', 'Twilio', 'Exotel'] as const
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
}
export const dealStages = ['Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost'] as const
export const channels = ['Email', 'WhatsApp', 'Call', 'Note'] as const
export const access = z.enum(roles)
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
export const credentials = z.strictObject({
  school: z.enum(['maple', 'cedar']),
  login,
  password: z.string().min(12).max(128),
})
export const crmCommand = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('staff'),
    ...staff,
    password: z.union([z.literal(''), credentials.shape.password]),
  }),
  z.strictObject({
    action: z.literal('org'),
    id: id.optional(),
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
    source: title,
    owner: login,
    hours: z.number().int().min(1).max(720),
    task: optional,
    trigger_stage: title,
  }),
  z.strictObject({ action: z.literal('removeRule'), source: title }),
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
type Row<A> = Omit<Extract<Command, { action: A }>, 'action' | 'id' | 'revision'> & { id: string }
export type CRM = {
  login: string
  role: Role
  staffOnly: boolean
  team: Member[]
  contacts: Contact[]
  orgs: Row<'org'>[]
  fields: string[]
  deals: (Row<'deal'> & { revision: number })[]
  tasks: (Row<'task'> & { done: boolean })[]
  templates: Row<'template'>[]
  rules: Omit<Row<'rule'>, 'id'>[]
  connections: (Omit<Row<'preference'>, 'id' | 'account'> & {
    live: boolean
    configured: boolean
    canConfigure: boolean
  })[]
  log: Interaction[]
  media: Media[]
}
