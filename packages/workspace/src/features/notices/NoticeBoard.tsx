'use client'
import type { Notice, Notices } from '@campus/contracts'
import { pretty } from '../../lib/format'
import { useReport } from '../forms/shared'
import './notices.css'

export function NoticeBoardList({ notices }: { notices: Notice[] }) {
  return (
    <section className="panel notice-board" aria-labelledby="notices-title">
      <h2 id="notices-title">Notices</h2>
      {notices.map((notice) => (
        <article key={notice.id}>
          <h3>{notice.title}</h3>
          <p>{notice.body}</p>
          <small>{pretty(notice.starts, true)}</small>
        </article>
      ))}
    </section>
  )
}

// Shows nothing when there are no notices, or when they cannot be loaded.
export function NoticeBoard() {
  const { data } = useReport<Notices>('notices')
  return data?.notices.length ? <NoticeBoardList notices={data.notices} /> : null
}
