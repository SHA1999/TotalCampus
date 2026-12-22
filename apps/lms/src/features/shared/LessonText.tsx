import { ExternalLink } from 'lucide-react'
import type { FileRef } from '@campus/contracts'
import { Files } from './Files'
import { Prose } from './Prose'

export function OutsideLink({ href, label }: { href: string; label?: string }) {
  return (
    <a className="lms-link" href={href} target="_blank" rel="noopener noreferrer">
      <ExternalLink size={15} />
      <span>{label ?? href.replace(/^https:\/\//i, '')}</span>
    </a>
  )
}

// The lesson, then an optional link and files.
export function LessonText({
  body,
  link,
  files,
}: {
  body: string
  link: string
  files: FileRef[]
}) {
  return (
    <div className="lms-text">
      {body && <Prose text={body} />}
      {link && <OutsideLink href={link} />}
      <Files files={files} />
    </div>
  )
}
