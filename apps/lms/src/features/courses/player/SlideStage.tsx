import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Maximize2 } from 'lucide-react'
import type { AskedStep, Slide } from '@campus/contracts'
import { Button } from '@campus/ui'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { Pending } from '../../shared/Frame'
import { drawPage, openPdf, type Pdf } from '../../library/pdf'
import { QuestionCard, type Answer, type Asked } from './QuestionCard'
import { SlideFace } from './SlideFace'
import { useFile } from './useFile'

type Shared = {
  title: string
  answer?: Answer
  // The slide to open at, from 0.
  place: number
  keep: (place: number, percent: number) => void
  ended: () => void
  // The words on the last button.
  endLabel: string
  pictures?: Record<string, string>
}
type Frame = { slide: Slide } | { page: number } | { question: Asked }

export function SlideStage({
  mediaId,
  local,
  steps,
  ...shared
}: Shared & {
  mediaId: string | null
  // The address of a PDF that is being uploaded.
  local?: string
  steps: AskedStep[]
}) {
  if (mediaId) return <PdfDeck {...shared} mediaId={mediaId} local={local} steps={steps} />
  return (
    <Deck
      {...shared}
      frames={steps.map((x) => (x.kind === 'Slide' ? { slide: x } : { question: x }))}
    />
  )
}

function PdfDeck({
  mediaId,
  local,
  steps,
  ...shared
}: Shared & { mediaId: string; local?: string; steps: AskedStep[] }) {
  const file = useFile(local ? null : mediaId)
  const src = local ?? file.src
  const [pdf, setPdf] = useState<Pdf>()
  const [problem, setProblem] = useState('')
  useEffect(() => {
    if (!src) return
    let closed = false
    const task = openPdf({ url: src })
    task.promise.then(
      (x) => !closed && setPdf(x),
      () =>
        !closed &&
        setProblem('These slides could not be opened. Ask the teacher to upload them again.'),
    )
    return () => {
      closed = true
      void task.destroy()
    }
  }, [src])
  if (problem) return <div role="alert">{problem}</div>
  if (!pdf) return <Pending error={file.error} reload={file.reload} label="slides" />
  const frames: Frame[] = []
  const questions = steps.filter((x) => x.kind === 'Question')
  for (let page = 1; page <= pdf.numPages; page++) {
    frames.push({ page })
    // A question past the last page follows the last page.
    for (const question of questions)
      if (Math.min(Math.max(1, question.at ?? pdf.numPages), pdf.numPages) === page)
        frames.push({ question })
  }
  return <Deck {...shared} frames={frames} pdf={pdf} />
}

function Deck({
  title,
  frames,
  pdf,
  answer,
  place,
  keep,
  ended,
  endLabel,
  pictures,
}: Shared & { frames: Frame[]; pdf?: Pdf }) {
  const box = useRef<HTMLDivElement>(null)
  // Nothing past the first question without an answer opens.
  const stop = answer ? frames.findIndex((x) => 'question' in x && !x.question.done) : -1
  const open = stop < 0 ? frames.length - 1 : stop
  const [at, setAt] = useState(() => Math.min(Math.max(0, place), Math.max(0, open)))
  const frame = frames[at]
  const last = at === frames.length - 1
  const waiting = !!answer && !!frame && 'question' in frame && !frame.question.done
  const go = (to: number) => {
    const next = Math.min(open, Math.max(0, to))
    if (next !== at) setAt(next)
  }
  useEffect(() => {
    keep(at, Math.round(((at + 1) * 100) / frames.length))
  }, [at])
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || event.altKey || event.metaKey) return
      if (event.key === 'ArrowRight') go(at + 1)
      if (event.key === 'ArrowLeft') go(at - 1)
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  })
  if (!frame) return <p className="finance-empty">These slides are empty.</p>
  return (
    <div className="course-deck" ref={box} role="group" aria-label={title + ' slides'}>
      <div className="course-segments" aria-hidden>
        {frames.map((x, i) => (
          <i
            key={i}
            data-done={i <= at || undefined}
            data-question={'question' in x || undefined}
          />
        ))}
      </div>
      <div className="course-frame" key={at}>
        {'question' in frame ? (
          <QuestionCard key={frame.question.id} question={frame.question} answer={answer} />
        ) : 'slide' in frame ? (
          <SlideFace
            slide={frame.slide}
            picture={frame.slide.fileId ? pictures?.[frame.slide.fileId] : undefined}
          />
        ) : (
          pdf && <PdfPage pdf={pdf} page={frame.page} />
        )}
      </div>
      <div className="course-deck-end">
        <Button type="button" variant="secondary" disabled={!at} onClick={() => go(at - 1)}>
          <ArrowLeft size={16} aria-hidden /> Back
        </Button>
        <span aria-live="polite">
          {at + 1} of {frames.length}
        </span>
        <button
          type="button"
          className="icon"
          aria-label="Full screen"
          onClick={() =>
            document.fullscreenElement
              ? void document.exitFullscreen()
              : void box.current?.requestFullscreen?.().catch(() => {})
          }
        >
          <Maximize2 size={16} />
        </button>
        <Button
          type="button"
          disabled={waiting}
          onClick={() => {
            if (!last) return go(at + 1)
            if (document.fullscreenElement) void document.exitFullscreen()
            ended()
          }}
        >
          {last ? endLabel : 'Next'} <ArrowRight size={16} aria-hidden />
        </Button>
      </div>
    </div>
  )
}

function PdfPage({ pdf, page }: { pdf: Pdf; page: number }) {
  const sheet = useRef<HTMLDivElement>(null)
  const [text, setText] = useState('')
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let stale = false
    let stop = () => {}
    void (async () => {
      try {
        const shown = await pdf.getPage(page)
        if (stale) return
        const { canvas, task } = drawPage(shown, 1280, Math.min(1.5, devicePixelRatio || 1))
        stop = () => task.cancel()
        await task.promise
        if (stale) return
        canvas.setAttribute('aria-hidden', 'true')
        sheet.current?.replaceChildren(canvas)
        setReady(true)
        const { items } = await shown.getTextContent()
        if (!stale) setText(items.map((x) => ('str' in x ? x.str + ' ' : '')).join(''))
      } catch {
        // A page that is turned before it is drawn.
      }
    })()
    return () => {
      stale = true
      stop()
    }
  }, [pdf, page])
  return (
    <div className="course-pdf">
      {!ready && <LoadingPanel label="slide" />}
      <div ref={sheet} />
      <p className="lms-spoken">{text}</p>
    </div>
  )
}
