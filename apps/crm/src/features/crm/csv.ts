import type { Workspace } from '@campus/contracts'
import { operator, deadline } from './format'

export function csv(data: Workspace) {
  const rows = [
    ['Student', 'Guardian', 'Source', 'Stage', 'Owner', 'Response SLA', 'Deals INR', 'Open tasks'],
    ...data.enquiries.map((e) => {
      const c = data.crm.contacts.find((x) => x.lead === e.id)!
      return [
        e.student,
        e.guardian,
        e.source,
        e.stage,
        operator(data, c.owner),
        deadline(c),
        String(
          data.crm.deals.filter((d) => d.lead === e.id).reduce((v, d) => v + d.amount, 0) / 100,
        ),
        String(data.crm.tasks.filter((t) => t.lead === e.id && !t.done).length),
      ]
    }),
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
