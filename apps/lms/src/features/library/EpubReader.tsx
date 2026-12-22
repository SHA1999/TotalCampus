import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AArrowDown, AArrowUp, List, Moon, Sun, Sunset } from 'lucide-react'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { Listen } from '../shared/Listen'
import { anchorId, BookText } from './BookText'
import { openEpub, type Epub } from './epub'
import { IconButton, ReaderFrame } from './ReaderFrame'
import type { Keep } from './usePlace'

const sizes = [15, 17, 19, 22, 26]
const tones = [
  { tone: 'paper', label: 'White page', Icon: Sun },
  { tone: 'sepia', label: 'Warm page', Icon: Sunset },
  { tone: 'night', label: 'Dark page', Icon: Moon },
]
// The place is a chapter and how far down it, in thousandths.
const parse = (place: string) => {
  const [chapter, down] = place.split(':').map(Number)
  return { chapter: chapter || 0, down: (down || 0) / 1000 }
}

export function EpubReader({
  src,
  title,
  place,
  keep,
}: {
  src: string
  title: string
  place: string
  keep: Keep
}) {
  const [start] = useState(() => parse(place))
  const [book, setBook] = useState<Epub>()
  const [at, setAt] = useState({ chapter: start.chapter, anchor: '', down: start.down })
  const [size, setSize] = useState(1)
  const [tone, setTone] = useState(0)
  const [listing, setListing] = useState(false)
  const [problem, setProblem] = useState('')
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let closed = false
    let opened: Epub | undefined
    void (async () => {
      try {
        const response = await fetch(src)
        if (!response.ok) throw Error('This book could not be loaded. Open it again.')
        const bytes = new Uint8Array(await response.arrayBuffer())
        if (closed) return
        opened = openEpub(bytes)
        const last = opened.chapters - 1
        setAt((x) => ({ ...x, chapter: Math.min(x.chapter, last) }))
        setBook(opened)
      } catch (err) {
        if (!closed) setProblem((err as Error).message)
      }
    })()
    return () => {
      closed = true
      opened?.close()
    }
  }, [src])

  const chapter = useMemo(() => {
    try {
      return book?.open(at.chapter)
    } catch {
      return
    }
  }, [book, at.chapter])
  // Moves to the saved position or the linked heading once the chapter is on the page.
  useEffect(() => {
    const page = box.current
    if (!chapter || !page) return
    const target = at.anchor && document.getElementById(anchorId(at.anchor))
    if (target) target.scrollIntoView({ block: 'start' })
    else page.scrollTo(0, at.down * (page.scrollHeight - page.clientHeight))
  }, [chapter, at])

  const save = useCallback(
    (index: number, down: number) => {
      if (!book) return
      const part = Math.min(1, Math.max(0, down))
      keep(`${index}:${Math.round(part * 1000)}`, ((index + part) * 100) / book.chapters)
    },
    [book, keep],
  )
  function go(index: number, anchor = '') {
    setListing(false)
    setAt({ chapter: index, anchor, down: 0 })
    save(index, 0)
  }
  const last = (book?.chapters ?? 1) - 1
  const { Icon, label } = tones[(tone + 1) % tones.length]
  const name = book?.contents.findLast((x) => x.chapter <= at.chapter)?.label
  return (
    <ReaderFrame
      title={title}
      tone={tones[tone].tone}
      unit="chapter"
      page={box}
      scrolled={() => {
        const page = box.current
        if (!page || !chapter || listing) return
        const room = page.scrollHeight - page.clientHeight
        // A chapter that fits on the screen counts as read.
        save(at.chapter, room > 4 ? page.scrollTop / room : 1)
      }}
      previous={at.chapter > 0 ? () => go(at.chapter - 1) : undefined}
      next={book && at.chapter < last ? () => go(at.chapter + 1) : undefined}
      tools={
        <>
          {!!book?.contents.length && (
            <IconButton
              label={listing ? 'Close contents' : 'Contents'}
              onClick={() => setListing(!listing)}
            >
              <List size={18} />
            </IconButton>
          )}
          <IconButton label="Smaller text" disabled={!size} onClick={() => setSize(size - 1)}>
            <AArrowDown size={18} />
          </IconButton>
          <IconButton
            label="Larger text"
            disabled={size === sizes.length - 1}
            onClick={() => setSize(size + 1)}
          >
            <AArrowUp size={18} />
          </IconButton>
          <IconButton label={label} onClick={() => setTone((tone + 1) % tones.length)}>
            <Icon size={16} />
          </IconButton>
          <Listen key={at.chapter} text={chapter?.body.textContent ?? ''} />
        </>
      }
      middle={
        <span className="lms-read-at" title={name}>
          {book ? `${at.chapter + 1} of ${book.chapters}` : '…'}
        </span>
      }
    >
      {problem && <div role="alert">{problem}</div>}
      {!book && !problem && <LoadingPanel label="book" />}
      {book && !chapter && <div role="alert">This chapter is damaged. Try the next one.</div>}
      {listing && book && (
        <nav className="lms-book-contents" aria-label="Contents">
          {book.contents.map((x, i) => (
            <button
              type="button"
              key={i}
              aria-current={x.chapter === at.chapter ? 'true' : undefined}
              onClick={() => go(x.chapter, x.anchor)}
            >
              {x.label}
            </button>
          ))}
        </nav>
      )}
      {book && chapter && (
        <div className="lms-book" hidden={listing} style={{ fontSize: sizes[size] }}>
          <BookText key={at.chapter} book={book} chapter={chapter} go={go} />
        </div>
      )}
    </ReaderFrame>
  )
}
