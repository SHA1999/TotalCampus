import { type Workspace, sources, dealStages } from '@campus/contracts'
import { day } from '@campus/workspace/lib/format'
import { deadline, price } from './format'

export function Reports({ data }: { data: Workspace }) {
  const { crm, enquiries } = data
  const leads = crm.contacts.filter((c) => c.lead)
  const open = crm.deals.filter((d) => !['Won', 'Lost'].includes(d.stage))
  const won = crm.deals.filter((d) => d.stage === 'Won')
  const responded = leads.filter((c) => c.responded)
  const admitted = enquiries.filter((e) => e.stage === 'Admitted').length
  const calls = crm.log.filter((i) => i.channel === 'Call')
  const met = responded.filter((c) => c.responded! <= c.deadline!).length
  function bars(title: string, values: [string, number][], base?: number) {
    const peak = base || Math.max(1, ...values.map((v) => v[1]))
    return (
      <article className="panel">
        <h3>{title}</h3>
        {values.map(([name, value]) => (
          <div className="barline" key={name}>
            <span>{name}</span>
            <div>
              <i style={{ width: (100 * value) / peak + '%' }} />
            </div>
            <b>{value}</b>
          </div>
        ))}
      </article>
    )
  }
  return (
    <div className="reports">
      <div className="stats">
        {[
          ['Admission rate', Math.round((100 * admitted) / Math.max(1, enquiries.length)) + '%'],
          ['Open pipeline', price(open.reduce((v, d) => v + d.amount, 0))],
          [
            'Weighted forecast',
            price(open.reduce((v, d) => v + (d.amount * d.probability) / 100, 0)),
          ],
          ['Won value', price(won.reduce((v, d) => v + d.amount, 0))],
        ].map(([name, value]) => (
          <div className="panel" key={name}>
            <small>{name}</small>
            <b>{value}</b>
          </div>
        ))}
      </div>
      {bars(
        'Enquiries by source',
        sources.map((s) => [s, enquiries.filter((e) => e.source === s).length]),
      )}
      {bars(
        'Deal stages',
        dealStages.map((s) => [s, crm.deals.filter((d) => d.stage === s).length]),
      )}
      {bars(
        'First response',
        [
          ['On time', met],
          ['Late', responded.length - met],
          ['Awaiting reply', leads.length - responded.length],
          ['Overdue', leads.filter((c) => deadline(c).startsWith('Overdue')).length],
        ],
        leads.length,
      )}
      {bars('Communications', [
        ['Gmail', crm.log.filter((x) => x.provider === 'Gmail').length],
        ['WhatsApp', crm.log.filter((x) => x.channel === 'WhatsApp').length],
        ['Calls', calls.length],
        ['Missed calls', calls.filter((x) => x.status === 'Missed').length],
      ])}
      {bars(
        'Enquiries by owner',
        crm.team
          .filter((m) => m.role !== 'Viewer')
          .map((m) => [m.name, leads.filter((c) => c.owner === m.login).length]),
      )}
      {bars('Team tasks', [
        ['Open', crm.tasks.filter((t) => !t.done).length],
        ['Overdue', crm.tasks.filter((t) => !t.done && t.due < day()).length],
        ['Completed', crm.tasks.filter((t) => t.done).length],
      ])}
      <p>
        All dates · India time. Forecasts use open deals and their recorded probabilities.
        Communications include simulated activity.
      </p>
    </div>
  )
}
