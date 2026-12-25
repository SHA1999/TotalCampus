import { stages, type Enquiry, sources, type Stage } from '@campus/contracts'
import {
  CalendarClock,
  FileUp,
  Globe2,
  MapPin,
  Megaphone,
  MessageCircle,
  MousePointerClick,
  Phone,
  Search,
  UsersRound,
} from 'lucide-react'
import { day, pretty } from '../../lib/format'

// A won lead keeps its stage until the student is admitted, but it reads as won from the start.
export function StageBadge({ stage, won }: { stage: Stage; won?: boolean }) {
  if (won && stage !== 'Admitted' && stage !== 'Lost')
    return (
      <span className="badge s4">
        <i />
        Won
      </span>
    )
  return (
    <span className={'badge s' + stages.indexOf(stage)}>
      <i />
      {stage}
    </span>
  )
}
export function Source({ source }: { source: Enquiry['source'] }) {
  const Icon =
    [
      Globe2,
      UsersRound,
      MapPin,
      Phone,
      Megaphone,
      MousePointerClick,
      Search,
      MessageCircle,
      FileUp,
    ][sources.indexOf(source)] ?? Globe2
  return (
    <span className="source">
      <Icon size={15} />
      {source}
    </span>
  )
}
export function DateText({ entry: e }: { entry: Enquiry }) {
  if (!e.followUp || e.stage === 'Admitted') return <span className="muted">—</span>
  const overdue = e.followUp < day()
  return (
    <span className={'due ' + (overdue ? 'overdue' : e.followUp === day() ? 'today' : '')}>
      <CalendarClock size={15} />
      {e.followUp === day() ? 'Today' : pretty(e.followUp)}
      {overdue ? ' · Late' : ''}
    </span>
  )
}
// Leads added on each of the last 16 days, oldest first.
export function Sparkline({ days, idx }: { days: number[]; idx: number }) {
  const counts = Array.from({ length: 16 }, (_, i) => days[i] ?? 0)
  const series = counts.slice(2).map((_, i) => counts.slice(i, i + 3).reduce((a, b) => a + b, 0))
  const peak = Math.max(1, ...series)
  let path = 'M1 ' + (34 - (28 * series[0]) / peak)
  for (let i = 1; i < 14; i++) {
    const x = 1 + 7 * i,
      y = 34 - (28 * series[i]) / peak,
      p = 34 - (28 * series[i - 1]) / peak
    path += ' C' + (x - 3.5) + ' ' + p + ' ' + (x - 3.5) + ' ' + y + ' ' + x + ' ' + y
  }
  return (
    <svg
      viewBox="0 0 94 41"
      className="spark"
      role="img"
      aria-label="Enquiries in this group by creation date, 3-day rolling counts within 14 days"
    >
      <defs>
        <linearGradient id={'fill' + idx} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity=".24" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path + ' V41 H1Z'} fill={'url(#fill' + idx + ')'} />
      <path d={path} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" fill="none" />
    </svg>
  )
}
