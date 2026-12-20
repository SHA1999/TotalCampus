import { type Workspace, sources, dealStages } from '@campus/contracts'
import { day } from '@campus/workspace/lib/format'
import { deadline, price } from './format'
import { leadScore } from './score'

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
        'Lost leads by reason',
        Object.entries(
          enquiries
            .filter((e) => e.stage === 'Lost')
            .reduce<Record<string, number>>((m, e) => {
              const k = e.lostReason || 'No reason'
              m[k] = (m[k] ?? 0) + 1
              return m
            }, {}),
        )
          .sort((x, y) => y[1] - x[1])
          .slice(0, 8),
      )}
      {bars(
        'Open leads by counsellor',
        crm.availability.map((m) => [
          crm.team.find((t) => t.login === m.login)?.name ?? m.login,
          m.openLeads,
        ]),
      )}
      <article className="panel wide-report">
        <h3>Campaigns</h3>
        {crm.campaigns.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {['Campaign', 'Leads', 'Admitted', 'Spend', 'Per lead', 'Per admission'].map(
                    (h) => (
                      <th key={h}>{h}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {crm.campaigns.map((c) => {
                  const mine = enquiries.filter(
                    (e) =>
                      (e.profile?.campaign ?? '').trim().toLowerCase() === c.name.toLowerCase(),
                  )
                  const joined = mine.filter((e) => e.stage === 'Admitted').length
                  const each = (n: number) => (n ? price(Math.round((c.spend * 100) / n)) : '—')
                  return (
                    <tr key={c.id}>
                      <td>
                        {c.name}
                        <small> · {c.source}</small>
                      </td>
                      <td>{mine.length}</td>
                      <td>{joined}</td>
                      <td>{price(c.spend * 100)}</td>
                      <td>{each(mine.length)}</td>
                      <td>{each(joined)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <small>
            Add campaigns under CRM settings → Campaigns to compare their cost per admission.
          </small>
        )}
      </article>
      {bars(
        'Referrals by referrer',
        Object.entries(
          enquiries
            .filter((e) => e.referredBy)
            .reduce<Record<string, number>>((m, e) => {
              const k = e.referredBy! + (e.referralReward === 'Due' ? ' · reward due' : '')
              m[k] = (m[k] ?? 0) + 1
              return m
            }, {}),
        )
          .sort((x, y) => y[1] - x[1])
          .slice(0, 8),
      )}
      {bars(
        'Leads most likely to join',
        enquiries
          .map((e) => [e.student, leadScore(e, data)?.score ?? -1] as [string, number])
          .filter((x) => x[1] >= 0)
          .sort((x, y) => y[1] - x[1])
          .slice(0, 8),
        100,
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
        ['Email', crm.log.filter((x) => x.channel === 'Email').length],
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
