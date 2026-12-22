import { z } from 'zod'
import type { Enquiry } from './index'

// A period covers the leads that arrived in it. year:<name> covers one academic year.
export const reportFilter = z.strictObject({
  period: z
    .string()
    .regex(/^(all|30|90|365|year:.{1,120})$/)
    .default('all'),
  owner: z
    .string()
    .regex(/^[a-z][a-z0-9_-]{0,39}$/)
    .optional(),
})
export type ReportFilter = z.input<typeof reportFilter>

// Amounts are in paise. Months are 2026-12 and days are India dates.
export type CRMReport = {
  years: string[]
  total: number
  admitted: number
  // Leads that reached each stage, and those lost at it.
  funnel: { stage: string; count: number; lost: number }[]
  money: { won: number; open: number; likely: number; later: number; laterDeals: number }
  // Two months back to three ahead. The third is this month and includes late open deals.
  months: {
    key: string
    won: number
    wonDeals: number
    open: number
    openDeals: number
    late: number
    likely: number
  }[]
  dealStages: { stage: string; deals: number; value: number; likely: number }[]
  lost: number
  lostReasons: { name: string; leads: number }[]
  // Spend is recorded for a whole campaign, so it is null unless the report covers every lead.
  spend: number | null
  sources: { name: string; leads: number; admitted: number; spend: number | null }[]
  campaigns: {
    id: string
    name: string
    source: string
    leads: number
    admitted: number
    spend: number | null
  }[]
  counsellors: {
    login: string
    leads: number
    open: number
    admitted: number
    answered: number
    onTime: number
    waiting: number
    overdue: number
    lateTasks: number
  }[]
  referrals: { name: string; leads: number; due: number }[]
  rewardsDue: number
  tasks: { open: number; late: number; done: number }
  contact: { whatsapp: number; email: number; calls: number; missed: number }
  prospects: {
    id: string
    student: string
    grade: number | null
    stage: string
    owner: string
    score: number
    reasons: string[]
  }[]
}
export type ReportLead = Pick<Enquiry, 'student' | 'guardian' | 'source' | 'stage'> & {
  owner: string
  deadline: string | null
  responded: string | null
  deals: number
  openTasks: number
}
