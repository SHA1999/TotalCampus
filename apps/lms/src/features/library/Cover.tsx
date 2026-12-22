import { useState } from 'react'
import { BookOpen, FileText, Headphones, Newspaper, Play } from 'lucide-react'
import type { LibraryCard, LibraryKind } from '@campus/contracts'

export const kindIcons: Record<LibraryKind, typeof BookOpen> = {
  Book: BookOpen,
  Document: FileText,
  Video: Play,
  Audio: Headphones,
  Article: Newspaper,
}

// The file's own first page or frame, or a drawn cover with the title.
export function Cover({
  item: { kind, title, cover },
}: {
  item: Pick<LibraryCard, 'kind' | 'title' | 'cover'>
}) {
  const [broken, setBroken] = useState(false)
  const Icon = kindIcons[kind]
  return (
    <span className="lms-shelf-cover" data-kind={kind} aria-hidden>
      {cover && !broken ? (
        <img src={'/api/' + cover} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <span className="lms-drawn">
          <Icon size={22} />
          <span>{title}</span>
        </span>
      )}
      {kind === 'Video' && (
        <i>
          <Play size={18} fill="currentColor" />
        </i>
      )}
    </span>
  )
}
