import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { ChevronLeft, ChevronRight, Maximize, Minimize } from 'lucide-react'

export function IconButton({
  label,
  children,
  ...props
}: {
  label: string
  children: ReactNode
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button type="button" className="lms-read-icon" aria-label={label} title={label} {...props}>
      {children}
    </button>
  )
}

// The bar and the scrolling page that both book readers share. Arrow keys turn the page.
export function ReaderFrame({
  title,
  tone,
  tools,
  middle,
  previous,
  next,
  unit,
  page,
  scrolled,
  children,
}: {
  title: string
  tone?: string
  tools: ReactNode
  middle: ReactNode
  previous?: () => void
  next?: () => void
  unit: 'page' | 'chapter'
  page: Ref<HTMLDivElement>
  scrolled?: () => void
  children: ReactNode
}) {
  const frame = useRef<HTMLElement>(null)
  const [full, setFull] = useState(false)
  const [able, setAble] = useState(false)
  useEffect(() => {
    setAble(document.fullscreenEnabled)
    const change = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])
  return (
    <section className="lms-read" ref={frame} data-tone={tone} aria-label={'Read ' + title}>
      <div className="lms-read-bar">
        <div>{tools}</div>
        <div>
          <IconButton label={'Previous ' + unit} disabled={!previous} onClick={() => previous?.()}>
            <ChevronLeft size={18} />
          </IconButton>
          {middle}
          <IconButton label={'Next ' + unit} disabled={!next} onClick={() => next?.()}>
            <ChevronRight size={18} />
          </IconButton>
        </div>
        <div>
          {able && (
            <IconButton
              label={full ? 'Leave full screen' : 'Full screen'}
              onClick={() =>
                void (full ? document.exitFullscreen() : frame.current?.requestFullscreen())
              }
            >
              {full ? <Minimize size={17} /> : <Maximize size={17} />}
            </IconButton>
          )}
        </div>
      </div>
      <div
        className="lms-read-page"
        ref={page}
        tabIndex={0}
        role="document"
        aria-label={title}
        onScroll={scrolled}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey) return
          const box = event.currentTarget
          // A zoomed page scrolls sideways first.
          if (box.scrollWidth > box.clientWidth + 2) return
          if (event.key === 'ArrowLeft') previous?.()
          else if (event.key === 'ArrowRight') next?.()
        }}
      >
        {children}
      </div>
    </section>
  )
}
