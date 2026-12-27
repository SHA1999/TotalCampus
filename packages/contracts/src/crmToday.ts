import { z } from 'zod'
import { supportScopes, type WorkScope } from './notifications'

export const crmTodayQuery = z.strictObject({ scope: z.enum(supportScopes).default('mine') })

export const dueKinds = ['Request', 'First reply', 'Follow-up', 'Task'] as const
export type DueKind = (typeof dueKinds)[number]
export type WorkItem = {
  kind: DueKind
  // The request, the lead or the task.
  id: string
  lead: string | null
  title: string
  // Whom it is about.
  about: string
  grade: number | null
  owner: string | null
  // The moment it is due. Work that is due on a day has its date in `day` as well.
  at: string
  day: string | null
  late: boolean
}
export type CrmToday = {
  today: string
  scope: WorkScope
  // Whether this person may look at everyone's work.
  everyone: boolean
  inbox: { leads: number; senders: number }
  // Missing for people who only read.
  support?: { open: number; overdue: number; today: number }
  due: Record<DueKind, number>
  late: Record<DueKind, number>
  // The most pressing first.
  first: WorkItem[]
  schedule: {
    id: string
    kind: string
    starts: string
    about: string
    grade: number | null
    lead: string | null
    who: string
    done: boolean
  }[]
}
