import { isEveryClass, type LibraryCard, type LibraryKind } from '@campus/contracts'
import { classRange } from '../courses/labels'

export const kindTabs: Record<string, LibraryKind | undefined> = {
  All: undefined,
  Books: 'Book',
  Documents: 'Document',
  Videos: 'Video',
  Audio: 'Audio',
  Articles: 'Article',
}
const formats: [string, string][] = [
  ['application/pdf', 'PDF'],
  ['application/epub', 'EPUB'],
  ['wordprocessingml', 'Word'],
  ['presentationml', 'PowerPoint'],
  ['spreadsheetml', 'Excel'],
  ['image/', 'Picture'],
  ['text/', 'Text'],
]
// What the item is, such as "Book, PDF" or "Video".
export function formatLabel({ kind, fileKind }: Pick<LibraryCard, 'kind' | 'fileKind'>) {
  const format = fileKind && formats.find(([part]) => fileKind.includes(part))?.[1]
  return format ? `${kind}, ${format}` : kind
}
export const audience = (x: Pick<LibraryCard, 'firstGrade' | 'lastGrade'>) =>
  isEveryClass(x.firstGrade, x.lastGrade) ? 'All classes' : classRange(x)

// The ID in a YouTube address, so that the video can play on our page.
export function youtubeId(link: string) {
  if (!link) return
  const url = new URL(link)
  const host = url.hostname.replace(/^(www|m)\./, '')
  const id =
    host === 'youtu.be'
      ? url.pathname.slice(1)
      : host === 'youtube.com' || host === 'youtube-nocookie.com'
        ? (url.searchParams.get('v') ?? /^\/(?:embed|shorts|live)\/([^/]+)/.exec(url.pathname)?.[1])
        : undefined
  return id && /^[\w-]{11}$/.test(id) ? id : undefined
}
