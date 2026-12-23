import './reports.css'
import { useEffect, useRef, useState } from 'react'
import { classTitle, type CRMReport, type Workspace } from '@campus/contracts'
import { request } from '@campus/api-client'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { PersonAvatar } from '@campus/workspace/features/photos/Photos'
import { operator, price } from './format'
import { compact, percent, reportQuery } from './reportFormat'
import { ReportForecast } from './ReportForecast'
import type { CRMModel } from './useCRM'

const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many)

function Bar({ value, tone = '' }: { value: number; tone?: string }) {
  return (
    <span className={'report-bar ' + tone} aria-hidden>
      <i style={{ width: Math.min(100, value) + '%' }} />
    </span>
  )
}

function Bars({ rows, empty }: { rows: { name: string; leads: number }[]; empty: string }) {
  const peak = Math.max(1, ...rows.map((r) => r.leads))
  if (!rows.length) return <p className="report-note">{empty}</p>
  return (
    <ul className="report-bars">
      {rows.map(({ name, leads: value }) => (
        <li key={name}>
          <span>{name}</span>
          <b>{value}</b>
          <Bar value={(100 * value) / peak} tone="loss" />
        </li>
      ))}
    </ul>
  )
}

const funnelText = ['were contacted', 'booked a visit', 'applied', 'were admitted']
const funnelNames = ['Enquired', 'Contacted', 'Visit booked', 'Applied', 'Admitted']

function Summary({ report }: { report: CRMReport }) {
  const { funnel, money, total, admitted } = report
  const expected = money.won + money.likely
  const height = (n: number) => (total ? (150 * n) / total : 0)
  return (
    <section className="report-hero" aria-labelledby="report-headline">
      <div className="report-headline">
        <div>
          <h2 id="report-headline">
            {expected
              ? compact(expected) + ' expected from these admissions'
              : `${admitted} of ${plural(total, 'enquiry', 'enquiries')} admitted so far`}
          </h2>
          <p>
            {!expected
              ? 'Convert leads to deals to see the fees you can expect.'
              : money.won && money.open
                ? `${compact(money.won)} is already won. Open deals should add ${compact(money.likely)}, going by the chance of closing on each one.`
                : money.won
                  ? 'All of it is won. There are no open deals.'
                  : 'None of it is won yet. This goes by the chance of closing on each open deal.'}
          </p>
        </div>
        <dl>
          <div>
            <dt>Admission rate</dt>
            <dd>{percent(admitted, total)}%</dd>
          </div>
          <div>
            <dt>Won value</dt>
            <dd>{compact(money.won)}</dd>
          </div>
          <div>
            <dt>Open pipeline</dt>
            <dd>{compact(money.open)}</dd>
          </div>
        </dl>
      </div>
      <div className="report-funnel" tabIndex={0} role="region" aria-label="Admissions funnel">
        <ol>
          {funnel.map((f, i) => {
            const next = funnel[i + 1]
            const top = 150 - height(f.count),
              end = next ? 150 - height(next.count) : top
            return (
              <li key={f.stage}>
                <span>{funnelNames[i]}</span>
                <strong>{f.count}</strong>
                <svg viewBox="0 0 100 150" preserveAspectRatio="none" aria-hidden>
                  <polygon points={`0,${top} 70,${top} 100,${end} 100,150 0,150`} />
                </svg>
                <b>
                  {next
                    ? percent(next.count, f.count) + '% ' + funnelText[i]
                    : percent(f.count, total) + '% of all enquiries'}
                </b>
                <small>{next ? f.lost + ' lost here' : compact(money.won) + ' in won deals'}</small>
              </li>
            )
          })}
        </ol>
      </div>
    </section>
  )
}

function Attention({ report }: { report: CRMReport }) {
  const { counsellors, tasks, months, rewardsDue } = report
  const overdue = counsellors.reduce((n, c) => n + c.overdue, 0)
  const items: [string, string, string, string][] = [
    [
      String(overdue),
      overdue === 1 ? 'first reply overdue' : 'first replies overdue',
      'See by counsellor',
      '#report-team',
    ],
    [
      String(tasks.late),
      tasks.late === 1 ? 'task past its due date' : 'tasks past their due date',
      'See by counsellor',
      '#report-team',
    ],
    [
      compact(months[2].open),
      'in open deals due to close this month',
      'See the forecast',
      '#report-forecast',
    ],
    [
      String(rewardsDue),
      rewardsDue === 1 ? 'referral reward to pay' : 'referral rewards to pay',
      'See referrers',
      '#report-referrals',
    ],
  ]
  return (
    <section className="report-attention" aria-label="Needs attention today">
      {items.map(([figure, text, link, to]) => (
        <div key={text}>
          <strong>{figure}</strong>
          <span>{text}</span>
          <a href={to}>{link}</a>
        </div>
      ))}
    </section>
  )
}

function Prospects({ data, report }: { data: Workspace; report: CRMReport }) {
  const top = report.prospects
  return (
    <section className="report-block">
      <header>
        <h2>
          {top.length > 1 ? `Call these ${top.length} families first` : 'Leads most likely to join'}
        </h2>
        <p>Open leads with the highest score for joining, out of 100.</p>
      </header>
      {top.length ? (
        <div className="report-table text">
          <table style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th scope="col">Student</th>
                <th scope="col">Score</th>
                <th scope="col">Stage</th>
                <th scope="col">Why</th>
                <th scope="col">Counsellor</th>
              </tr>
            </thead>
            <tbody>
              {top.map((e) => (
                <tr key={e.id}>
                  <th scope="row">
                    <a className="report-person" href={'/admissions?lead=' + e.id}>
                      <PersonAvatar name={e.student} who={'lead:' + e.id} />
                      <span>
                        {e.student}
                        <small>{e.grade ? classTitle(e.grade) : 'Class not known'}</small>
                      </span>
                    </a>
                  </th>
                  <td>
                    <span className="report-meter">
                      <b>{e.score}</b>
                      <Bar value={e.score} />
                    </span>
                  </td>
                  <td>{e.stage}</td>
                  <td>{e.reasons.join(', ') || 'Furthest along'}</td>
                  <td>{operator(data, e.owner)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="report-note">There are no open leads here.</p>
      )}
    </section>
  )
}

function Sources({ report }: { report: CRMReport }) {
  const { sources, total, admitted, spend } = report
  const costs = spend !== null
  const [top, second] = sources
  const clear = top?.admitted > 0 && top.admitted > (second?.admitted ?? 0)
  const peak = Math.max(1, ...sources.map((s) => percent(s.admitted, s.leads)))
  const each = (cost: number | null, n: number) =>
    !cost ? 'None' : n ? price(Math.round(cost / n / 100) * 100) : 'No admissions'
  return (
    <section className="report-block">
      <header>
        <h2>
          {clear
            ? top.name +
              ' is the top source of admissions' +
              (costs && !top.spend ? ', at no ad cost' : '')
            : 'Where families come from'}
        </h2>
        <p>
          {costs
            ? 'How many families join from each source, and what each admission costs in ads.'
            : 'To see ad costs, choose All time and All counsellors.'}
        </p>
      </header>
      <div className="report-table">
        <table style={{ minWidth: costs ? 740 : 460 }}>
          <thead>
            <tr>
              <th scope="col">Source</th>
              <th scope="col">Enquiries</th>
              <th scope="col">Admitted</th>
              <th scope="col" className="chart">
                Share admitted
              </th>
              {costs && <th scope="col">Ad spend</th>}
              {costs && <th scope="col">Per admission</th>}
            </tr>
          </thead>
          <tbody>
            {sources.map((s) => (
              <tr key={s.name}>
                <th scope="row">{s.name}</th>
                <td>{s.leads}</td>
                <td>{s.admitted}</td>
                <td className="chart">
                  <span className="report-meter end">
                    <Bar
                      value={(100 * percent(s.admitted, s.leads)) / peak}
                      tone={clear && s === top ? 'good' : ''}
                    />
                    <b>{percent(s.admitted, s.leads)}%</b>
                  </span>
                </td>
                {costs && <td>{s.spend ? price(s.spend) : 'None'}</td>}
                {costs && <td>{each(s.spend, s.admitted)}</td>}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">All sources</th>
              <td>{total}</td>
              <td>{admitted}</td>
              <td>{percent(admitted, total)}%</td>
              {costs && <td>{spend ? price(spend) : 'None'}</td>}
              {costs && <td>{each(spend, admitted)}</td>}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  )
}

function Campaigns({ report }: { report: CRMReport }) {
  const { campaigns, spend } = report
  const costs = spend !== null
  const each = (cost: number | null, n: number) =>
    cost && n ? price(Math.round(cost / n / 100) * 100) : 'None'
  const paid = campaigns.filter((c) => c.spend && c.admitted)
  const best = paid.length
    ? paid.reduce((x, y) => (y.spend! / y.admitted < x.spend! / x.admitted ? y : x))
    : undefined
  return (
    <section className="report-block wide">
      <header>
        <h2>
          {costs && best && paid.length > 1
            ? best.name + ' costs the least per admission'
            : 'Campaigns'}
        </h2>
        <p>
          {costs
            ? 'Spend so far and what it brought in.'
            : 'To see ad costs, choose All time and All counsellors.'}
        </p>
      </header>
      {campaigns.length ? (
        <div className="report-table">
          <table style={{ minWidth: costs ? 600 : 0 }}>
            <thead>
              <tr>
                <th scope="col">Campaign</th>
                <th scope="col">Leads</th>
                <th scope="col">Admitted</th>
                {costs && <th scope="col">Spend</th>}
                {costs && <th scope="col">Per lead</th>}
                {costs && <th scope="col">Per admission</th>}
              </tr>
            </thead>
            <tbody>
              {campaigns.map((c) => (
                <tr key={c.id}>
                  <th scope="row">
                    {c.name}
                    <small>{c.source}</small>
                  </th>
                  <td>{c.leads}</td>
                  <td>{c.admitted}</td>
                  {costs && <td>{price(c.spend ?? 0)}</td>}
                  {costs && <td>{each(c.spend, c.leads)}</td>}
                  {costs && <td>{each(c.spend, c.admitted)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="report-note">
          Add campaigns under CRM settings, Campaigns, to compare their cost per admission.
        </p>
      )}
    </section>
  )
}

function Referrals({ report }: { report: CRMReport }) {
  const { referrals, rewardsDue } = report
  return (
    <section id="report-referrals" className="report-block">
      <header>
        <h2>
          {rewardsDue
            ? plural(rewardsDue, 'referral reward') + (rewardsDue === 1 ? ' is due' : ' are due')
            : 'Referrals'}
        </h2>
        <p>People who sent us the most leads.</p>
      </header>
      {referrals.length ? (
        <div className="report-table">
          <table>
            <thead>
              <tr>
                <th scope="col">Referred by</th>
                <th scope="col">Leads</th>
                <th scope="col">Reward</th>
              </tr>
            </thead>
            <tbody>
              {referrals.map((r) => (
                <tr key={r.name}>
                  <th scope="row">{r.name}</th>
                  <td>{r.leads}</td>
                  <td>
                    {r.due ? (
                      <span className="report-due">{r.due > 1 ? r.due + ' due' : 'Due'}</span>
                    ) : (
                      'None due'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="report-note">Fill in Referred by on a lead to count referrals here.</p>
      )}
    </section>
  )
}

function Team({ data, report }: { data: Workspace; report: CRMReport }) {
  const { tasks, contact } = report
  const counsellors = report.counsellors.map((c) => ({ ...c, name: operator(data, c.login) }))
  const all = (key: 'answered' | 'onTime' | 'waiting') =>
    counsellors.reduce((n, c) => n + c[key], 0)
  const [top, second] = counsellors
  const clear = top?.admitted > 0 && second && top.admitted > second.admitted
  const facts = [
    [
      'First replies',
      all('onTime') + ' on time',
      `${all('answered') - all('onTime')} late, ${all('waiting')} still waiting`,
    ],
    ['Tasks', tasks.done + ' completed', tasks.open + ' open'],
    ['Messages', contact.whatsapp + ' WhatsApp', plural(contact.email, 'email')],
    ['Calls', String(contact.calls), contact.missed + ' missed'],
  ]
  return (
    <section id="report-team" className="report-block">
      <header>
        <h2>{clear ? top.name + ' has the most admissions' : 'Results by counsellor'}</h2>
        <p>Leads each person owns, how quickly they first reply and how many families join.</p>
      </header>
      {counsellors.length > 0 && (
        <div className="report-table">
          <table style={{ minWidth: 780 }}>
            <thead>
              <tr>
                <th scope="col">Counsellor</th>
                <th scope="col">Leads</th>
                <th scope="col">Open</th>
                <th scope="col" className="chart">
                  First reply on time
                </th>
                <th scope="col">Admitted</th>
                <th scope="col">Admission rate</th>
                <th scope="col">Overdue tasks</th>
              </tr>
            </thead>
            <tbody>
              {counsellors.map((c) => {
                const rate = percent(c.onTime, c.answered)
                return (
                  <tr key={c.login}>
                    <th scope="row">
                      <span className="report-person">
                        <PersonAvatar name={c.name} who={'login:' + c.login} />
                        <span>{c.name}</span>
                      </span>
                    </th>
                    <td>{c.leads}</td>
                    <td>{c.open}</td>
                    <td className="chart">
                      {c.answered ? (
                        <span className="report-meter end">
                          <Bar value={rate} tone={rate < 70 ? 'slow' : ''} />
                          <span>
                            <b>{rate}%</b> {c.onTime}/{c.answered}
                          </span>
                        </span>
                      ) : (
                        'No replies yet'
                      )}
                    </td>
                    <td>
                      <b>{c.admitted}</b>
                    </td>
                    <td>{percent(c.admitted, c.leads)}%</td>
                    <td>{c.lateTasks}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <dl className="report-facts">
        {facts.map(([name, main, more]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{main}</dd>
            <dd>{more}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function Reports({ model }: { model: CRMModel }) {
  const { data, token, period, filter, setYears } = model
  const [report, setReport] = useState<CRMReport>()
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(true)
  const query = reportQuery(period, filter)
  const read = useRef({ query: '', at: 0 })
  useEffect(() => {
    // A live connector refreshes the workspace every ten seconds. Totals do not need to keep up.
    if (read.current.query === query && Date.now() - read.current.at < 60000) return
    const mine = { query, at: Date.now() }
    read.current = mine
    setBusy(true)
    request<CRMReport>('crm/reports?' + query, token)
      .then((next) => {
        if (read.current !== mine) return
        setReport(next)
        setYears(next.years)
        setFailure('')
      })
      .catch((e: Error) => {
        if (read.current !== mine) return
        // Figures for the previous choice would be wrong under the new one.
        setReport(undefined)
        setFailure(e.message)
      })
      .finally(() => {
        if (read.current === mine) setBusy(false)
      })
  }, [query, token, data, setYears])
  if (failure && !busy)
    return (
      <div className="panel">
        <div className="blank" role="alert">
          The reports could not be loaded. Refresh the page to try again. {failure}
        </div>
      </div>
    )
  if (!report) return <LoadingPanel />
  if (!report.total)
    return (
      <div className="panel">
        <div className="blank">
          {query === 'period=all'
            ? 'Add your first lead to see reports.'
            : 'No leads match this period and counsellor. Choose a longer period.'}
        </div>
      </div>
    )
  const lostSteps = report.funnel
    .slice(0, 4)
    .map((f, i) => ({ name: funnelNames[i], leads: f.lost }))
  return (
    <div className="reports" aria-busy={busy}>
      <Summary report={report} />
      <Attention report={report} />
      <div className="report-pair">
        <ReportForecast report={report} />
        <section className="report-block">
          <header>
            <h2>
              {report.lost
                ? 'Top reason for losing leads: ' + report.lostReasons[0].name
                : 'Lost leads'}
            </h2>
            <p>
              {report.lost
                ? plural(report.lost, 'lead') + ' lost, by the reason recorded.'
                : 'Why families did not join.'}
            </p>
          </header>
          <Bars rows={report.lostReasons} empty="No leads have been lost." />
          {report.lost > 0 && (
            <>
              <header>
                <h3>Where lost leads stopped</h3>
                <p>The last stage each one reached.</p>
              </header>
              <Bars rows={lostSteps} empty="" />
            </>
          )}
        </section>
      </div>
      <Prospects data={data} report={report} />
      <Sources report={report} />
      <div className="report-pair">
        <Campaigns report={report} />
        <Referrals report={report} />
      </div>
      <Team data={data} report={report} />
      <p className="report-aside">
        Dates are in India time. A period covers the leads that arrived in it, with their deals,
        tasks and messages. Leads merged as duplicates are left out. Messages and calls include
        simulated ones.
      </p>
    </div>
  )
}
