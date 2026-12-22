import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, FileText } from 'lucide-react'
import type { FileRef } from '@campus/contracts'
import { fileSize, useOpenFile } from '@campus/workspace/features/files/files'
import mark from '@campus/workspace/layouts/campus-weave.svg'
import arrival from './art/arrival.svg'
import attendance from './art/attendance.svg'
import bus from './art/bus.svg'
import fees from './art/fees.svg'
import homework from './art/homework.svg'
import leave from './art/leave.svg'
import lessons from './art/lessons.svg'
import messages from './art/messages.svg'
import notices from './art/notices.svg'
import quiz from './art/quiz.svg'
import results from './art/results.svg'
import school from './art/school.svg'
import student from './art/student.svg'
import wave from './art/student-wave.svg'
import timetable from './art/timetable.svg'
import { firstName, usePhone } from './phone'

const icons = {
  arrival,
  attendance,
  bus,
  fees,
  homework,
  leave,
  lessons,
  messages,
  notices,
  quiz,
  results,
  timetable,
}
export type IconName = keyof typeof icons
export function Icon({ name, size = 40 }: { name: IconName; size?: number }) {
  return <img className="m-icon" src={icons[name].src} width={size} height={size} alt="" />
}

export function Initial({ name }: { name: string }) {
  return (
    <span className="m-initial" aria-hidden>
      {firstName(name)[0]?.toUpperCase()}
    </span>
  )
}

// A page of the app: the green header, then cards that overlap it.
export function Screen({
  title,
  sub,
  home,
  aside,
  lead,
  children,
}: {
  title: string
  sub?: ReactNode
  home?: boolean
  // Replaces the profile button, such as with the time left in a quiz.
  aside?: ReactNode
  // Sits in the header under the title.
  lead?: ReactNode
  children: ReactNode
}) {
  const { route, tab, back, go, parent, person, unread, messages } = usePhone()
  const heading = useRef<HTMLHeadingElement>(null)
  const count = unread + messages
  // Screen readers start at the title of the new screen.
  useEffect(() => {
    if (route.move !== 'first') heading.current?.focus({ preventScroll: true })
  }, [])
  const scene = parent ? school : home ? wave : student
  return (
    <main className={'m-screen' + (home ? ' home' : '')} data-move={route.move}>
      <header className="m-header">
        <img className="m-scene" src={scene.src} alt="" />
        <div className="m-shade" />
        <div className="m-top">
          {tab ? (
            <span className="m-logo">
              <img src={mark.src} alt="CampusWeave" />
            </span>
          ) : (
            <button className="m-round" aria-label="Back" onClick={back}>
              <ChevronLeft size={22} aria-hidden />
            </button>
          )}
          {aside ?? (
            <button
              className="m-me"
              aria-label={count ? `Profile, ${count} new` : 'Profile'}
              onClick={() => go('profile')}
            >
              {firstName(person)[0]?.toUpperCase()}
              {count > 0 && <i />}
            </button>
          )}
        </div>
        <div className="m-title">
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {sub && <div className="m-sub">{sub}</div>}
          {lead}
        </div>
      </header>
      <div className="m-cards">{children}</div>
    </main>
  )
}

export function Card({
  title,
  aside,
  label,
  className = '',
  children,
}: {
  title?: string
  aside?: ReactNode
  label?: string
  className?: string
  children: ReactNode
}) {
  return (
    <section className={'m-card ' + className} aria-label={label ?? title}>
      {title && (
        <div className="m-card-top">
          <h2>{title}</h2>
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

export type Tone = 'good' | 'warn' | 'bad' | 'solid' | 'quiet'
export function Pill({ tone = 'good', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={'m-pill ' + tone}>{children}</span>
}

// One line of a list. It is a button when something happens on tap.
export function Row({
  start,
  title,
  sub,
  end,
  open,
  children,
}: {
  start?: ReactNode
  title: ReactNode
  sub?: ReactNode
  end?: ReactNode
  open?: () => void
  children?: ReactNode
}) {
  const body = (
    <>
      {start}
      <span className="m-row-text">
        <strong>{title}</strong>
        {sub && <small>{sub}</small>}
        {children}
      </span>
      {end}
      {open && !end && <ChevronRight className="m-chevron" size={20} aria-hidden />}
    </>
  )
  return (
    <li>
      {open ? (
        <button className="m-row" onClick={open}>
          {body}
        </button>
      ) : (
        <div className="m-row">{body}</div>
      )}
    </li>
  )
}

export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const part = max ? Math.min(1, value / max) : 0
  return (
    <span className="m-meter" role="img" aria-label={label}>
      <i style={{ transform: `scaleX(${part})` }} />
    </span>
  )
}

export function Empty({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <Card label="Nothing here" className="m-empty">
      <Icon name={icon} size={72} />
      <p>{children}</p>
    </Card>
  )
}

// While a screen loads for the first time, or when it cannot load.
export function Pending({ error, reload }: { error: string; reload: () => Promise<void> }) {
  if (error)
    return (
      <Card label="Problem" className="m-empty">
        <p role="alert">{error}</p>
        <button className="m-button soft" onClick={() => void reload()}>
          Try again
        </button>
      </Card>
    )
  return (
    <section className="m-card m-skeleton" role="status" aria-label="Loading">
      {[0, 1, 2].map((x) => (
        <span key={x}>
          <i />
          <b />
        </span>
      ))}
    </section>
  )
}

export function Problem({ children }: { children: string }) {
  return children ? (
    <p className="m-problem" role="alert">
      {children}
    </p>
  ) : null
}

export function OutsideLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="m-file" href={href} target="_blank" rel="noopener noreferrer">
      <ExternalLink size={18} aria-hidden />
      <span>{children}</span>
    </a>
  )
}

export function FileList({ files }: { files: FileRef[] }) {
  const { shown, open, problem, setProblem } = useOpenFile()
  if (!files.length) return null
  return (
    <div className="m-files">
      {files.map((file) => (
        <div key={file.id}>
          <button type="button" className="m-file" onClick={() => void open(file)}>
            <FileText size={18} aria-hidden />
            <span>{file.name}</span>
            <small>{fileSize(file.bytes)}</small>
          </button>
          {shown?.id === file.id &&
            (file.kind.startsWith('video/') ? (
              <video
                src={shown.src}
                controls
                autoPlay
                playsInline
                aria-label={file.name}
                onError={() => setProblem('This video cannot play here. Open the page again.')}
              />
            ) : file.kind.startsWith('audio/') ? (
              <audio src={shown.src} controls autoPlay aria-label={file.name} />
            ) : (
              <img src={shown.src} alt={file.name} />
            ))}
        </div>
      ))}
      <Problem>{problem}</Problem>
    </div>
  )
}

// Two or three choices with a pill that slides to the chosen one.
export function Segments<T extends string>({
  label,
  options,
  value,
  choose,
}: {
  label: string
  options: { value: T; label: string }[]
  value: T
  choose: (value: T) => void
}) {
  const at = options.findIndex((x) => x.value === value)
  return (
    <div className="m-segments" role="group" aria-label={label}>
      <i
        style={{
          width: `calc((100% - 8px) / ${options.length})`,
          transform: `translateX(${at * 100}%)`,
        }}
      />
      {options.map((x) => (
        <button
          key={x.value}
          type="button"
          aria-pressed={x.value === value}
          onClick={() => choose(x.value)}
        >
          {x.label}
        </button>
      ))}
    </div>
  )
}

const closing = 220
const rubber = (distance: number) => Math.sqrt(distance) * 2

// A sheet from the bottom of the screen. It follows the finger and closes on a flick or a long pull.
export function Sheet({
  label,
  close,
  busy = false,
  children,
}: {
  label: string
  close: () => void
  // Stops the sheet from closing while something is being saved.
  busy?: boolean
  children: (dismiss: () => void) => ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const dim = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; y: number; at: number; moved: number } | null>(null)
  const [state, setState] = useState<'start' | 'open' | 'closing'>('start')
  useEffect(() => {
    const element = dialog.current!
    if (!element.open) element.showModal()
    // Focus starts on the sheet, so a phone does not open its keyboard at once.
    panel.current!.focus({ preventScroll: true })
    // The first frame paints the sheet below the screen, so it has somewhere to come from.
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setState('open')))
    return () => cancelAnimationFrame(frame)
  }, [])
  useEffect(() => {
    if (state !== 'closing') return
    const timer = setTimeout(close, closing)
    return () => clearTimeout(timer)
  }, [state])
  const dismiss = () => {
    if (!busy) setState('closing')
  }
  const move = (moved: number, live: boolean) => {
    const height = panel.current!.offsetHeight
    panel.current!.style.transition = live ? 'none' : ''
    dim.current!.style.transition = live ? 'none' : ''
    panel.current!.style.transform = live
      ? `translateY(${moved > 0 ? moved : -rubber(-moved)}px)`
      : ''
    dim.current!.style.opacity = live ? String(1 - Math.max(0, moved) / height) : ''
  }
  const release = (event: React.PointerEvent) => {
    const from = drag.current
    if (!from || from.id !== event.pointerId) return
    drag.current = null
    const speed = from.moved / Math.max(1, event.timeStamp - from.at)
    move(0, false)
    if (event.type === 'pointerup' && (from.moved > 120 || (from.moved > 12 && speed > 0.11)))
      dismiss()
  }
  return (
    <dialog
      ref={dialog}
      className="m-sheet"
      aria-label={label}
      data-state={state}
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
    >
      <div ref={dim} className="m-dim" onClick={dismiss} />
      <div ref={panel} className="m-panel" tabIndex={-1}>
        <div
          className="m-grip"
          onPointerDown={(event) => {
            if (busy || drag.current) return
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = { id: event.pointerId, y: event.clientY, at: event.timeStamp, moved: 0 }
          }}
          onPointerMove={(event) => {
            const from = drag.current
            if (!from || from.id !== event.pointerId) return
            from.moved = event.clientY - from.y
            move(from.moved, true)
          }}
          onPointerUp={release}
          onPointerCancel={release}
        >
          <i />
        </div>
        <div className="m-panel-body">{children(dismiss)}</div>
      </div>
    </dialog>
  )
}

// The tick that draws itself when something important is done.
export function Done({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="m-done" role="status">
      <span>
        <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden>
          <path d="M13 25l8 8 15-17" pathLength={1} />
        </svg>
      </span>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </div>
  )
}

// Runs one change at a time and keeps what went wrong for the screen to show.
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  async function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setProblem('')
    try {
      await task()
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, problem, run }
}
