import { useEffect, useRef, useState } from 'react'
import { ZoomIn, ZoomOut } from 'lucide-react'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { Listen } from '../shared/Listen'
import { drawPage, openPdf, type Pdf } from './pdf'
import { IconButton, ReaderFrame } from './ReaderFrame'
import type { Keep } from './usePlace'

const zooms = [1, 1.25, 1.5, 2, 3]

export function PdfReader({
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
  const [pdf, setPdf] = useState<Pdf>()
  const [page, setPage] = useState(1)
  const [typed, setTyped] = useState('1')
  const [zoom, setZoom] = useState(0)
  const [width, setWidth] = useState(0)
  const [text, setText] = useState('')
  const [problem, setProblem] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const start = useRef(Number(place) || 1)

  useEffect(() => {
    let closed = false
    const task = openPdf({ url: src })
    task.promise
      .then((x) => {
        if (closed) return
        const at = Math.min(x.numPages, Math.max(1, start.current))
        setPdf(x)
        setPage(at)
        setTyped(String(at))
      })
      .catch((err: Error) => {
        if (!closed)
          setProblem(
            err.name === 'PasswordException'
              ? 'This PDF is locked with a password. Ask the teacher to upload it without one.'
              : 'This PDF could not be opened. Try again, or ask the teacher to upload it again.',
          )
      })
    return () => {
      closed = true
      void task.destroy()
    }
  }, [src])
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)))
    watch.observe(box.current!)
    return () => watch.disconnect()
  }, [])
  // A new page replaces the old one only when it is drawn, so turning the page does not flash.
  useEffect(() => {
    if (!pdf || !width) return
    let stale = false
    let stop = () => {}
    void (async () => {
      try {
        const sheetPage = await pdf.getPage(page)
        if (stale) return
        const size = Math.min(width, 900) * zooms[zoom]
        const { canvas, task } = drawPage(sheetPage, size, Math.min(2, devicePixelRatio || 1))
        stop = () => task.cancel()
        await task.promise
        if (stale) return
        canvas.style.width = size + 'px'
        canvas.setAttribute('aria-hidden', 'true')
        sheet.current?.replaceChildren(canvas)
        setProblem('')
        const { items } = await sheetPage.getTextContent()
        if (!stale)
          setText(items.map((x) => ('str' in x ? x.str + (x.hasEOL ? '\n' : '') : '')).join(''))
      } catch (err) {
        if (!stale && (err as Error).name !== 'RenderingCancelledException')
          setProblem('This page could not be shown. Check the connection and try again.')
      }
    })()
    return () => {
      stale = true
      stop()
    }
  }, [pdf, page, width, zoom])

  const last = pdf?.numPages ?? 0
  function go(to: number) {
    const at = Math.min(last, Math.max(1, to || page))
    setTyped(String(at))
    if (at === page) return
    setPage(at)
    setText('')
    box.current?.scrollTo(0, 0)
    keep(String(at), (at * 100) / last)
  }
  return (
    <ReaderFrame
      title={title}
      unit="page"
      page={box}
      previous={page > 1 ? () => go(page - 1) : undefined}
      next={page < last ? () => go(page + 1) : undefined}
      tools={
        <>
          <IconButton label="Zoom out" disabled={!zoom} onClick={() => setZoom(zoom - 1)}>
            <ZoomOut size={17} />
          </IconButton>
          <IconButton
            label="Zoom in"
            disabled={zoom === zooms.length - 1}
            onClick={() => setZoom(zoom + 1)}
          >
            <ZoomIn size={17} />
          </IconButton>
          {/* The words of a page arrive in short lines, which would be read with a stop after each. */}
          <Listen key={page} text={text.replace(/\s*\n\s*/g, ' ')} />
        </>
      }
      middle={
        <form
          className="lms-read-at"
          onSubmit={(event) => {
            event.preventDefault()
            go(Math.round(Number(typed)))
          }}
        >
          <input
            aria-label="Page"
            inputMode="numeric"
            value={typed}
            disabled={!last}
            onChange={(event) => setTyped(event.target.value.replace(/\D/g, ''))}
            onBlur={() => go(Math.round(Number(typed)))}
          />
          <span>of {last || '…'}</span>
        </form>
      }
    >
      {problem && <div role="alert">{problem}</div>}
      {!pdf && !problem && <LoadingPanel label="book" />}
      <div className="lms-sheet" ref={sheet} />
      <p className="lms-spoken">{text}</p>
    </ReaderFrame>
  )
}
