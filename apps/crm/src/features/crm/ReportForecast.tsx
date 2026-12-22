import { useState } from 'react'
import type { CRMReport } from '@campus/contracts'
import { price } from './format'
import { compact, gridStep } from './reportFormat'

const label = (key: string, month: 'short' | 'long') =>
  new Date(key + '-01T00:00:00Z').toLocaleDateString('en-IN', { month, timeZone: 'UTC' })
const count = (n: number) => n + (n === 1 ? ' deal' : ' deals')

function describe(m: CRMReport['months'][number]) {
  const parts = []
  if (m.wonDeals) parts.push(`${compact(m.won)} won from ${count(m.wonDeals)}`)
  if (m.openDeals)
    parts.push(
      `${count(m.openDeals)} open for ${compact(m.open)}, with ${compact(m.likely)} likely` +
        (m.late ? ` (${m.late} past the closing date)` : ''),
    )
  return label(m.key, 'long') + ': ' + (parts.join('. ') || 'no deals') + '.'
}

export function ReportForecast({ report }: { report: CRMReport }) {
  const { months, money } = report
  const best = months.reduce((x, y) => (y.open > x.open ? y : x))
  const [picked, setPicked] = useState<string>()
  const shown = months.find((m) => m.key === (picked ?? best.key)) ?? best
  const step = gridStep(Math.max(...months.map((m) => m.won + m.open)))
  const peak = Math.max(step, ...months.map((m) => m.won + m.open)) * 1.08
  const lines = Array.from({ length: Math.floor(peak / step) }, (_, i) => (i + 1) * step)
  const part = (name: string, amount: number) =>
    amount > 0 && <i className={name} style={{ height: (100 * amount) / peak + '%' }} />
  return (
    <section id="report-forecast" className="report-block wide">
      <header>
        <h2>
          {best.open ? label(best.key, 'long') + ' has the most still to win' : 'Revenue by month'}
        </h2>
        <p>
          {best.open
            ? `${compact(best.open)} of open deals are due to close then.`
            : 'Deals by the month they were won or should close.'}
        </p>
      </header>
      {report.dealStages.some((d) => d.deals) ? (
        <>
          <ul className="report-legend">
            <li className="won">Won</li>
            <li className="likely">Likely, weighted by chance</li>
            <li className="rest">Rest of open deals</li>
          </ul>
          <div className="report-chart">
            {lines.map((v) => (
              <span key={v} style={{ bottom: (100 * v) / peak + '%' }}>
                {compact(v)}
              </span>
            ))}
            <div>
              {months.map((m) => (
                <button
                  key={m.key}
                  aria-label={describe(m)}
                  aria-pressed={m === shown}
                  onClick={() => setPicked(m.key)}
                  onFocus={() => setPicked(m.key)}
                  onMouseEnter={() => setPicked(m.key)}
                >
                  {part('rest', m.open - m.likely)}
                  {part('likely', m.likely)}
                  {part('won', m.won)}
                </button>
              ))}
            </div>
          </div>
          <div className="report-months" aria-hidden>
            {months.map((m) => (
              <span key={m.key}>{label(m.key, 'short')}</span>
            ))}
          </div>
          <p className="report-note" aria-live="polite">
            {describe(shown)}
          </p>
          {money.laterDeals > 0 && (
            <p className="report-aside">
              {count(money.laterDeals)} worth {compact(money.later)} should close later than these
              months.
            </p>
          )}
          <div className="report-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Deal stage</th>
                  <th scope="col">Deals</th>
                  <th scope="col">Value</th>
                  <th scope="col">Likely</th>
                </tr>
              </thead>
              <tbody>
                {report.dealStages.map((d) => (
                  <tr key={d.stage}>
                    <th scope="row">{d.stage}</th>
                    <td>{d.deals}</td>
                    <td>{price(d.value)}</td>
                    <td>
                      <b>{price(Math.round(d.likely / 100) * 100)}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="report-note">
          No deals yet. Use Convert to deal on a lead to forecast its fees here.
        </p>
      )}
    </section>
  )
}
