import type { ReportLead, Workspace } from '@campus/contracts'
import { request } from '@campus/api-client'
import { saveCsv } from '@campus/workspace/lib/csv'
import { operator, firstReply } from './format'
import { reportChoice } from './reportFormat'

// Saves the leads that the report on screen covers.
export async function csv(data: Workspace, token: string, period: string, owner: string) {
  const leads = await request<ReportLead[]>(
    'crm/reports/download',
    token,
    reportChoice(period, owner),
  )
  const rows = [
    ['Student', 'Guardian', 'Source', 'Stage', 'Owner', 'First reply', 'Deals INR', 'Open tasks'],
    ...leads.map((e) => [
      e.student,
      e.guardian,
      e.source,
      e.stage,
      operator(data, e.owner),
      firstReply(e, e.stage),
      String(e.deals / 100),
      String(e.openTasks),
    ]),
  ]
  saveCsv(data.school + '-admissions.csv', rows)
}
