import { useState } from 'react'
import { gridStep } from '@campus/workspace/lib/format'
import { count } from './Shared'

type Point = { key: string; label: string; full: string; count: number }

// One series over time. The line under the plot reads out the column under the pointer or the focus,
// and the same numbers are in a table for anyone who cannot use the picture.
export function Columns({
  points,
  unit,
  every = 1,
}: {
  points: Point[]
  unit: string
  every?: number
}) {
  const [at, setAt] = useState<number>()
  const peak = Math.max(...points.map((p) => p.count))
  const step = Math.max(1, gridStep(peak))
  const top = Math.max(step, Math.ceil(peak / step) * step)
  const lines = Array.from({ length: Math.round(top / step) }, (_, i) => (i + 1) * step)
  const total = points.reduce((sum, p) => sum + p.count, 0)
  const shown = at === undefined ? undefined : points[at]
  if (!total) return <p className="owner-none">No {unit} in this time.</p>
  return (
    <figure className="owner-chart">
      <div className="owner-plot" aria-hidden onPointerLeave={() => setAt(undefined)}>
        {lines.map((n) => (
          <span key={n} className="owner-grid" style={{ bottom: (100 * n) / top + '%' }}>
            {count(n)}
          </span>
        ))}
        <div className="owner-columns">
          {points.map((p, i) => (
            <div key={p.key} data-at={at === i || undefined} onPointerEnter={() => setAt(i)}>
              <i style={{ height: (100 * p.count) / top + '%' }} />
            </div>
          ))}
        </div>
      </div>
      <div className="owner-ticks" data-sparse={every > 1 || undefined} aria-hidden>
        {points.map((p, i) => (
          <span key={p.key}>{(points.length - 1 - i) % every === 0 && p.label}</span>
        ))}
      </div>
      <figcaption>
        {shown ? `${shown.full}: ${count(shown.count)} ${unit}` : `${count(total)} ${unit} in all`}
      </figcaption>
      <details>
        <summary>Show as a table</summary>
        <table>
          <tbody>
            {points.map((p) => (
              <tr key={p.key}>
                <th scope="row">{p.full}</th>
                <td>{count(p.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}

const month = (iso: string, style: 'short' | 'long') =>
  new Date(iso).toLocaleDateString('en-GB', {
    month: style,
    ...(style === 'long' ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  })
const date = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export const Joined = ({ points }: { points: { month: string; count: number }[] }) => (
  <Columns
    unit="new students"
    points={points.map((p) => ({
      key: p.month,
      label: month(p.month, 'short'),
      full: month(p.month, 'long'),
      count: p.count,
    }))}
  />
)
export const SignIns = ({ points }: { points: { day: string; count: number }[] }) => (
  <Columns
    unit="sign-ins"
    every={7}
    points={points.map((p) => ({
      key: p.day,
      label: date(p.day),
      full: date(p.day),
      count: p.count,
    }))}
  />
)
