import { useState } from 'react'
import { classTitle, type FamilyRecord } from '@campus/contracts'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ReportCards } from '@campus/workspace/features/exams/ReportCards'
import { resultOf } from '@campus/workspace/lib/format'
import { academicLabel } from '@campus/workspace/features/forms/shared'
import { pretty } from '@campus/workspace/lib/format'
import { Rows } from '@campus/workspace/features/forms/Rows'

export function ExamsView({ record }: { record: FamilyRecord }) {
  const { data } = useWorkspace()
  const [printing, setPrinting] = useState<FamilyRecord['reports'][number]>()
  return (
    <>
      <section className="panel" aria-label="Coming exams">
        <div className="finance-heading">
          <h2>Coming exams</h2>
        </div>
        <Rows
          empty="No exams planned."
          columns={['Subject', 'Exam', 'Date', 'Time', 'Maximum marks']}
          rows={record.papers.map((x) => ({
            key: x.exam + x.subject,
            cells: [x.subject, x.exam, pretty(x.held, true), `${x.starts} to ${x.ends}`, x.maximum],
          }))}
        />
      </section>
      <section className="panel" aria-label="Report cards">
        <div className="finance-heading">
          <h2>Report cards</h2>
        </div>
        {!record.reports.length && <p className="finance-empty">No report cards published yet.</p>}
        {record.reports.map((report) => (
          <article className="portal-report" key={report.examId}>
            <div className="finance-heading">
              <div>
                <h3>
                  {report.exam} {academicLabel(report.year)}
                </h3>
                <p>
                  {classTitle(report.grade)} · {report.card.percent}% · Grade {report.card.grade} ·{' '}
                  {resultOf(report.card)}
                </p>
              </div>
              <button
                className="text-action"
                aria-label={'Print report card for ' + report.exam}
                onClick={() => setPrinting(report)}
              >
                Print report card
              </button>
            </div>
            <Rows
              empty="No papers in this exam."
              columns={['Subject', 'Marks', 'Pass mark', 'Grade']}
              rows={report.card.papers.map((x) => ({
                key: x.subject,
                cells: [
                  x.subject,
                  x.absent ? 'Absent' : `${x.marks} of ${x.maximum}`,
                  x.pass,
                  x.grade ?? '–',
                ],
              }))}
            />
          </article>
        ))}
      </section>
      {printing && (
        <ReportCards
          cards={[printing.card]}
          school={data.name}
          exam={{ name: printing.exam, grade: printing.grade, issue: printing.issue }}
          year={printing.year}
          done={() => setPrinting(undefined)}
        />
      )}
    </>
  )
}
