import { deadline } from '../../lib/format'

// Red when the deadline has passed, amber when it is later today.
export function DueBadge({ at, day }: { at: string; day?: string | null }) {
  const { late, soon, text } = deadline(at, day)
  return <span className={'badge due ' + (late ? 's3' : soon ? 's2' : 's0')}>{text}</span>
}
