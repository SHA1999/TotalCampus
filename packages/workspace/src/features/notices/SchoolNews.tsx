'use client'
import { useState } from 'react'
import { CalendarDays, Megaphone, Newspaper, Pin } from 'lucide-react'
import type { Notice, NoticeKind, Notices } from '@campus/contracts'
import { Button } from '@campus/ui'
import { pretty } from '../../lib/format'
import { allowed } from '../../layouts/navigation'
import { useWorkspace } from '../../layouts/workspace'
import { useReport } from '../forms/shared'
import './notices.css'

const kinds: Record<NoticeKind, { icon: typeof Megaphone; tone: string }> = {
  Announcement: { icon: Megaphone, tone: 's0' },
  News: { icon: Newspaper, tone: 's4' },
  Event: { icon: CalendarDays, tone: 's2' },
}
// Longer messages open in place, so the cards stay a similar height.
const preview = 220

function when(notice: Notice) {
  return notice.eventOn
    ? 'Event on ' + pretty(notice.eventOn, true)
    : 'Posted ' + pretty(notice.starts, true)
}

function Body({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const long = text.length > preview
  return (
    <>
      <p>{open || !long ? text : text.slice(0, preview).trimEnd() + '…'}</p>
      {long && (
        <button className="text-action" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </>
  )
}

// School-wide announcements, news and events on the My apps page. Staff publish them in ERP → Notices.
export function SchoolNews() {
  const { data: workspace, open } = useWorkspace()
  const { data, error, reload } = useReport<Notices>('notices')
  const manage = allowed('Notices', workspace.permissions)
  const pinned = data?.notices.filter((n) => n.pinned) ?? []
  const rest = data?.notices.filter((n) => !n.pinned) ?? []
  return (
    <section className="school-news" aria-labelledby="school-news-title">
      <header className="news-head">
        <div>
          <h2 id="school-news-title">School news</h2>
          <p>Announcements, news and events at {workspace.name}.</p>
        </div>
        {manage && (
          <Button variant="secondary" onClick={() => open('Notices')}>
            Manage notices
          </Button>
        )}
      </header>
      {error && !data && (
        <div role="alert" className="panel news-empty">
          School news could not be loaded.
          <button className="text-action" onClick={() => void reload()}>
            Try again
          </button>
        </div>
      )}
      {!data && !error && <p className="news-loading">Loading school news…</p>}
      {pinned.map((notice) => (
        <article key={notice.id} className="news-banner" aria-label={notice.title}>
          <span className="news-pin">
            <Pin size={13} /> {notice.kind}
          </span>
          <h3>{notice.title}</h3>
          <Body text={notice.body} />
          <small>{when(notice)}</small>
        </article>
      ))}
      {rest.length > 0 && (
        <div className="news-grid">
          {rest.map((notice) => {
            const { icon: Icon, tone } = kinds[notice.kind]
            return (
              <article key={notice.id} className="panel news-card" aria-label={notice.title}>
                <span className={'badge ' + tone}>
                  <Icon size={12} /> {notice.kind}
                </span>
                <h3>{notice.title}</h3>
                <Body text={notice.body} />
                <small>{when(notice)}</small>
              </article>
            )
          })}
        </div>
      )}
      {data && !data.notices.length && (
        <div className="panel news-empty">
          <span className="metric-icon tone0">
            <Megaphone size={18} />
          </span>
          <p>
            Nothing posted yet.{' '}
            {manage
              ? 'Publish an announcement, news or an event in Notices and it shows here.'
              : 'Announcements from your school will show here.'}
          </p>
        </div>
      )}
    </section>
  )
}
