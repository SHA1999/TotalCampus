import type { ReactNode } from 'react'

const bullet = /^\s*[-•*]\s+/
const numbered = /^\s*\d{1,3}[.)]\s+/
// A short line on its own, without an end mark, reads as a heading.
const heading = (x: string) => x.length < 60 && !/[.!?:;,…”")]$/.test(x)

// Teachers write plain text. This shows its lists and short headings the way a page would.
export function Prose({ text }: { text: string }) {
  const parts: ReactNode[] = []
  const blocks = text.split(/\n\s*\n/)
  blocks.forEach((block, key) => {
    const lines = block.split('\n').filter((x) => x.trim())
    if (!lines.length) return
    let first = 0
    const listed = (x: string) => bullet.test(x) || numbered.test(x)
    if (
      (lines.length === 1 && blocks.length > 1 && heading(lines[0].trim())) ||
      (lines.length > 1 && !listed(lines[0]) && listed(lines[1]) && lines[0].length < 60)
    ) {
      parts.push(<h3 key={key + '-title'}>{lines[0].trim().replace(/^#+\s*/, '')}</h3>)
      first = 1
    }
    const rest = lines.slice(first)
    if (!rest.length) return
    if (rest.every((x) => bullet.test(x)))
      parts.push(
        <ul key={key}>
          {rest.map((x, i) => (
            <li key={i}>{x.replace(bullet, '')}</li>
          ))}
        </ul>,
      )
    else if (rest.every((x) => numbered.test(x)))
      parts.push(
        <ol key={key} start={parseInt(rest[0], 10)}>
          {rest.map((x, i) => (
            <li key={i}>{x.replace(numbered, '')}</li>
          ))}
        </ol>,
      )
    else parts.push(<p key={key}>{rest.join('\n')}</p>)
  })
  return <div className="lms-prose">{parts}</div>
}
