import type { Growth } from '@campus/contracts'
import { count, plural } from './Shared'

const named = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' })
const month = (iso: string) => named(iso, { month: 'long' })
const date = (iso: string) => named(iso, { day: 'numeric', month: 'long' })

// "12 more than November", or that nothing changed.
const against = (now: number, before: number, what: string) =>
  now === before
    ? `the same as ${what}`
    : `${count(Math.abs(now - before))} ${now > before ? 'more' : 'fewer'} than ${what}`

// New students by month. Every column carries its number, so no list of months is needed, and the
// chart starts at the first month that has any.
export function Joined({ points, id }: { points: Growth['joined']; id: string }) {
  const first = points.findIndex((p) => p.count)
  const now = points.at(-1)!
  const before = points.at(-2)
  const shown = points.slice(Math.max(0, Math.min(first, points.length - 6)))
  const most = points.reduce((a, b) => (b.count > a.count ? b : a))
  return (
    <>
      <h2 id={id}>
        {now.count
          ? `${plural(now.count, 'new student')} this month`
          : 'No new students this month'}
      </h2>
      {first < 0 ? (
        <p>No school has added a student in the last 12 months.</p>
      ) : first === points.length - 1 ? (
        <p>These are the first. From next month you can compare the months here.</p>
      ) : (
        <>
          <p>
            {before && `That is ${against(now.count, before.count, month(before.month))} so far. `}
            {most !== now && `${month(most.month)} was the busiest month.`}
          </p>
          <ol className="owner-months">
            {shown.map((p) => (
              <li
                key={p.month}
                data-now={p === now || undefined}
                data-none={!p.count || undefined}
                style={{ '--share': p.count / most.count } as React.CSSProperties}
              >
                <b>{count(p.count)}</b>
                <i />
                <time dateTime={p.month.slice(0, 7)}>{named(p.month, { month: 'short' })}</time>
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  )
}

const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const average = (points: { count: number }[]) =>
  Math.round(points.reduce((sum, p) => sum + p.count, 0) / Math.max(1, points.length))

// People signing in, as a calendar with one row for each week, so weekdays line up. The darker the
// day, the more people. Weeks before the first sign-in are left out.
export function SignIns({ points, id }: { points: Growth['signIns']; id: string }) {
  const first = points.findIndex((p) => p.count)
  const today = points.at(-1)!
  const peak = Math.max(...points.map((p) => p.count))
  const lead = (new Date(points[0].day).getUTCDay() + 6) % 7
  const cells = [...Array<undefined>(lead), ...points]
  const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) =>
    Array.from({ length: 7 }, (_, d) => cells[i * 7 + d]),
  ).slice(Math.floor((lead + Math.max(0, first)) / 7))
  const recent = average(points.slice(-7))
  const earlier = average(points.slice(-14, -7))
  return (
    <>
      <h2 id={id}>
        {today.count
          ? `${plural(today.count, 'person', 'people')} signed in today`
          : 'Nobody has signed in today'}
      </h2>
      {first < 0 ? (
        <p>No staff, parents or students signed in during the last 30 days.</p>
      ) : (
        <>
          <p>
            {first > points.length - 7
              ? `The first sign-in of the last 30 days was on ${date(points[first].day)}.`
              : `The last 7 days had ${count(recent)} a day on average${
                  first <= points.length - 14
                    ? ', ' + against(recent, earlier, 'the week before')
                    : ''
                }.`}
          </p>
          <table className="owner-weeks">
            <thead>
              <tr>
                <th scope="col">Week of</th>
                {week.map((d) => (
                  <th key={d} scope="col">
                    {d}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((days) => {
                const start = days.find((p) => p)!
                return (
                  <tr key={start.day}>
                    <th scope="row">{named(start.day, { day: 'numeric', month: 'short' })}</th>
                    {days.map((p, d) =>
                      p ? (
                        <td
                          key={d}
                          title={`${date(p.day)}: ${plural(p.count, 'person', 'people')}`}
                          data-now={p === today || undefined}
                          data-none={!p.count || undefined}
                          style={{ '--share': p.count / peak } as React.CSSProperties}
                        >
                          {count(p.count)}
                        </td>
                      ) : (
                        <td key={d} />
                      ),
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </>
      )}
    </>
  )
}
