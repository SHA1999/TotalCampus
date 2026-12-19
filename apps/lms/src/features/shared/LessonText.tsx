import { ExternalLink } from 'lucide-react'

export function OutsideLink({ href }: { href: string }) {
  return (
    <a className="lms-link" href={href} target="_blank" rel="noopener noreferrer">
      <ExternalLink size={15} />
      <span>{href.replace(/^https:\/\//i, '')}</span>
    </a>
  )
}

// Plain text with the writer's line breaks, then an optional link.
export function LessonText({ body, link }: { body: string; link: string }) {
  return (
    <div className="lms-text">
      {body && <p>{body}</p>}
      {link && <OutsideLink href={link} />}
    </div>
  )
}
