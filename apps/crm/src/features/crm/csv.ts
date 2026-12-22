import type { Workspace } from '@campus/contracts'
import { saveCsv } from '@campus/workspace/lib/csv'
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
  saveCsv(data.school + '-admissions.csv', rows)
}
