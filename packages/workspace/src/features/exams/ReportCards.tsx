'use client'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import type { ReportCard } from '@campus/contracts'
import { academicLabel } from '../forms/shared'
import './reportCards.css'

export function resultOf(card: ReportCard) {
  if (card.papers.some((p) => p.marks === null && !p.absent)) return 'Incomplete'
  return card.passed ? 'Pass' : 'Needs improvement'
}

export function ReportCards({
  cards,
  school,
  exam,
  year,
  done,
}: {
  cards: ReportCard[]
  school: string
  exam: { name: string; grade: number; issue: number }
  year: number
  done: () => void
}) {
  useEffect(() => {
    window.addEventListener('afterprint', done, { once: true })
    window.print()
    return () => window.removeEventListener('afterprint', done)
  }, [])
  return createPortal(
    <section className="receipt-sheet" aria-label="Printable report cards">
      {cards.map((card) => (
        <article className="report-card" key={card.enrolmentId}>
          <h1>{school}</h1>
          <h2>
            Report card · {exam.name} {academicLabel(year)} · Demo record
          </h2>
          <dl>
            <dt>Student</dt>
            <dd>{card.student}</dd>
            <dt>Admission number</dt>
            <dd>{card.admissionNo}</dd>
            <dt>Class and section</dt>
            <dd>
              Class {exam.grade} · {card.section}
            </dd>
            <dt>Roll number</dt>
            <dd>{card.roll ?? '–'}</dd>
            {card.attendance && (
              <>
                <dt>Attendance</dt>
                <dd>
                  {card.attendance.attended} of {card.attendance.days} days
                </dd>
              </>
            )}
          </dl>
          <table>
            <thead>
              <tr>
                <th>Subject</th>
                <th>Maximum</th>
                <th>Pass mark</th>
                <th>Marks</th>
                <th>Grade</th>
              </tr>
            </thead>
            <tbody>
              {card.papers.map((p) => (
                <tr key={p.subject}>
                  <td>{p.subject}</td>
                  <td>{p.maximum}</td>
                  <td>{p.pass}</td>
                  <td>{p.absent ? 'Absent' : p.marks}</td>
                  <td>{p.grade ?? '–'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td>{card.maximum}</td>
                <td />
                <td>{card.total}</td>
                <td>{card.grade}</td>
              </tr>
            </tfoot>
          </table>
          <p>
            {card.percent}% · {resultOf(card)} · Issue {exam.issue}
          </p>
          <div className="report-signatures">
            <span>Class teacher</span>
            <span>Principal</span>
            <span>Parent or guardian</span>
          </div>
        </article>
      ))}
    </section>,
    document.body,
  )
}
