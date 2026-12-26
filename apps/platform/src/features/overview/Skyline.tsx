import type { SchoolAccount } from '@campus/contracts'
import { count, plural } from '../shared/Shared'

const most = 10

// Every school as a building, as tall as it has students. The smallest share one block at the end.
export function Skyline({
  schools,
  open,
  openAll,
}: {
  schools: SchoolAccount[]
  open: (school: string) => void
  openAll: () => void
}) {
  const own = schools.length > most ? schools.slice(0, most - 1) : schools
  const rest = schools.slice(own.length)
  const others = rest.reduce((sum, x) => sum + x.students, 0)
  const tallest = Math.max(1, others, ...own.map((x) => x.students))
  const height = (n: number) => ({ '--share': n / tallest }) as React.CSSProperties
  const states = (['Active', 'Trial', 'Paused'] as const).filter((state) =>
    schools.some((x) => x.status === state),
  )
  return (
    <>
      <ol className="skyline">
        {own.map((x) => (
          <li key={x.school} style={height(x.students)}>
            <button
              data-state={x.status}
              onClick={() => open(x.school)}
              aria-label={`${x.name}, ${plural(x.students, 'student')}, ${x.status}`}
            >
              <strong>{count(x.students)}</strong>
              <i />
              <span>{x.name}</span>
            </button>
          </li>
        ))}
        {rest.length > 0 && (
          <li style={height(others)}>
            <button onClick={openAll}>
              <strong>{count(others)}</strong>
              <i />
              <span>{rest.length} smaller schools</span>
            </button>
          </li>
        )}
      </ol>
      <ul className="skyline-key" aria-label="Account states">
        {states.map((state) => (
          <li key={state} data-state={state}>
            <i />
            {schools.filter((x) => x.status === state).length} {state.toLowerCase()}
          </li>
        ))}
      </ul>
    </>
  )
}
