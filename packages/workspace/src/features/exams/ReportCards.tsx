'use client'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { classTitle, type ReportCard } from '@campus/contracts'
import { academicLabel, resultOf } from '../../lib/format'
import { Letterhead } from '../forms/Letterhead'
import './reportCards.css'

export function ReportCards({
  cards,
  exam,
  year,
  done,
}: {
  cards: ReportCard[]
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
          <Letterhead />
          <h2>
            Report card · {exam.name} {academicLabel(year)}
          </h2>
          <dl>
            <dt>Student</dt>
            <dd>{card.student}</dd>
            <dt>Admission number</dt>
            <dd>{card.admissionNo}</dd>
            <dt>Class and section</dt>
            <dd>
              {classTitle(exam.grade)} · {card.section}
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
