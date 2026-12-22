import type { ReportLead, Workspace } from '@campus/contracts'
import { request } from '@campus/api-client'
import { operator, deadline } from './format'
import { reportQuery } from './reportFormat'

// Saves the leads that the report on screen covers.
export async function csv(data: Workspace, token: string, period: string, owner: string) {
  const leads = await request<ReportLead[]>(
    'crm/reports/leads?' + reportQuery(period, owner),
    token,
  )
  const rows = [
    ['Student', 'Guardian', 'Source', 'Stage', 'Owner', 'Response SLA', 'Deals INR', 'Open tasks'],
    ...leads.map((e) => [
      e.student,
      e.guardian,
      e.source,
      e.stage,
      operator(data, e.owner),
      deadline(e),
      String(e.deals / 100),
      String(e.openTasks),
    ]),
  ]
  const text = rows
    .map((row) =>
      row
        .map((s) => '"' + (/^[=+@\-\t\r]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"')
        .join(','),
    )
    .join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }))
  link.download = data.school + '-admissions.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 3000)
}
