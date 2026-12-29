import type { AccountState, PlatformInvoice, PlatformLogEntry } from '@campus/contracts'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { when } from '@campus/workspace/lib/format'

const stateTone: Record<AccountState, string> = {
  Trial: 's2',
  Active: 's4',
  Paused: 's5',
  Closed: 's1',
}
export const StateBadge = ({ state }: { state: AccountState }) => (
  <span className={'badge ' + stateTone[state]}>
    <i />
    {state}
  </span>
)
export function InvoiceBadge({ invoice }: { invoice: PlatformInvoice }) {
  const [tone, label] = invoice.overdue
    ? ['s5', 'Overdue']
    : { Issued: ['s2', 'Unpaid'], Paid: ['s4', 'Paid'], Cancelled: ['s1', 'Cancelled'] }[
        invoice.status
      ]
  return <span className={'badge ' + tone}>{label}</span>
}
export const Loading = ({
  error,
  reload,
  label,
}: {
  error: string
  reload: () => unknown
  label: string
}) =>
  error ? (
    <div role="alert">
      {error} <button onClick={() => void reload()}>Try again</button>
    </div>
  ) : (
    <LoadingPanel label={label} />
  )

export const count = (n: number) => n.toLocaleString('en-IN')
export const plural = (n: number, one: string, many = one + 's') =>
  `${count(n)} ${n === 1 ? one : many}`
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86400000)
export const size = (bytes: number) =>
  bytes < 1e6
    ? `${Math.ceil(bytes / 1e3)} KB`
    : bytes < 1e9
      ? `${(bytes / 1e6).toFixed(1)} MB`
      : `${(bytes / 1e9).toFixed(1)} GB`

export function Log({ entries, school }: { entries: PlatformLogEntry[]; school?: boolean }) {
  if (!entries.length) return <p className="owner-none">Nothing has happened yet.</p>
  return (
    <ol className="owner-log">
      {entries.map((x) => (
        <li key={x.id}>
          <span>
            {school && x.schoolName && <b>{x.schoolName}: </b>}
            {x.action}
          </span>
          <small>
            {x.actor}, {when(x.at)}
          </small>
        </li>
      ))}
    </ol>
  )
}
