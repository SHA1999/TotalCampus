import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import type { CourseCertificate as Award } from '@campus/contracts'
import { pretty } from '@campus/workspace/lib/format'
import { useWorkspace } from '@campus/workspace/layouts/workspace'

export function Certificate({
  code,
  student,
  course,
  finished,
  done,
}: Award & { done: () => void }) {
  const school = useWorkspace().data.name
  useEffect(() => {
    window.addEventListener('afterprint', done, { once: true })
    window.print()
    return () => window.removeEventListener('afterprint', done)
  }, [])
  return createPortal(
    <section className="receipt-sheet" aria-label="Printable certificate">
      <article className="lms-certificate">
        <p>{school}</p>
        <h1>Certificate of completion</h1>
        <p>This is to certify that</p>
        <h2>{student}</h2>
        <p>completed the course</p>
        <h2>{course}</h2>
        <p>on {pretty(finished, true)}</p>
        <small>Certificate {code} · Demo record</small>
      </article>
    </section>,
    document.body,
  )
}
