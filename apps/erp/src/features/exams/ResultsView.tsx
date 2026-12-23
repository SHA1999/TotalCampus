'use client'
import { useState } from 'react'
import { Printer } from 'lucide-react'
import { classTitle, type Exam, type ExamResults, type ReportCard } from '@campus/contracts'
import { Button, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useReport } from '@campus/workspace/features/forms/shared'
import { ReportCards } from '@campus/workspace/features/exams/ReportCards'
import { resultOf } from '@campus/workspace/lib/format'

export function ResultsView({
  exam,
  year,
  back,
  done,
}: {
  exam: Exam
  year: number
  back: () => void
  done: (message: string) => void
}) {
  const { data: workspace, token } = useWorkspace()
  const canManage = workspace.permissions.manageAcademics
  const { data, error, reload } = useReport<ExamResults>(`erp/exams/${exam.id}/results`)
  const [printing, setPrinting] = useState<ReportCard[]>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const { ask, confirmation } = useConfirmation()

  async function change(action: 'publish' | 'withdraw') {
    const publish = action === 'publish'
    const sure = await ask({
      title: publish ? 'Publish results?' : 'Withdraw results?',
      description: publish
        ? 'Report cards are fixed as they are now, and marks are locked. Class teachers can open the cards for their section.'
        : 'Marks open again for corrections. The issued report cards stay on file, and publishing again creates a new issue.',
      action: publish ? 'Publish' : 'Withdraw',
      destructive: !publish,
    })
    if (!sure) return
    setBusy(true)
    setProblem('')
    try {
      await request(`erp/exams/${exam.id}/${action}`, token, { version: exam.version })
      done(publish ? 'Results published' : 'Results withdrawn')
    } catch (err) {
      setProblem((err as Error).message)
    }
    setBusy(false)
  }
  return (
    <section className="panel" aria-label="Results">
      <div className="finance-heading">
        <div>
          <button className="text-action" onClick={back}>
            ← {exam.name}
          </button>
          <h2>{exam.published ? 'Report cards' : 'Results so far'}</h2>
          <p>
            {classTitle(exam.grade)}
            {exam.published && ` · Issue ${exam.issue}`}
          </p>
        </div>
        {data && (
          <div className="finance-actions">
            {data.published && !!data.cards.length && (
              <Button variant="secondary" onClick={() => setPrinting(data.cards)}>
                <Printer size={16} /> Print all
              </Button>
            )}
            {canManage &&
              (data.published ? (
                <Button variant="secondary" disabled={busy} onClick={() => void change('withdraw')}>
                  Withdraw
                </Button>
              ) : (
                <Button
                  disabled={busy || !!data.missing || !data.cards.length}
                  onClick={() => void change('publish')}
                >
                  Publish
                </Button>
              ))}
          </div>
        )}
      </div>
      {(error || problem) && (
        <div role="alert">
          {error || problem} {error && <button onClick={() => void reload()}>Try again</button>}
        </div>
      )}
      {!data && !error && <LoadingPanel label="results" />}
      {!!data?.missing && (
        <p className="exam-note">
          {data.missing} {data.missing === 1 ? 'mark is' : 'marks are'} still missing. Enter a mark
          or absent for every student before publishing.
        </p>
      )}
      {data && !data.cards.length && (
        <p className="finance-empty">
          {data.published
            ? 'No report cards for your section.'
            : 'No students are placed in this class yet.'}
        </p>
      )}
      {!!data?.cards.length && (
        <div className="table-wrap finance-table">
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Total</th>
                <th>Percentage</th>
                <th>Grade</th>
                <th>Result</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {data.cards.map((card) => (
                <tr key={card.enrolmentId}>
                  <td>
                    <strong>{card.student}</strong>
                    <small>
                      Section {card.section} · Roll {card.roll ?? '–'}
                    </small>
                  </td>
                  <td data-label="Total">
                    {card.total} of {card.maximum}
                  </td>
                  <td data-label="Percentage">{card.percent}%</td>
                  <td data-label="Grade">{card.grade}</td>
                  <td data-label="Result">{resultOf(card)}</td>
                  <td>
                    {data.published && (
                      <button
                        className="text-action"
                        aria-label={'Print report card for ' + card.student}
                        onClick={() => setPrinting([card])}
                      >
                        Print report card
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {printing && (
        <ReportCards
          cards={printing}
          school={workspace.name}
          exam={exam}
          year={year}
          done={() => setPrinting(undefined)}
        />
      )}
      {confirmation}
    </section>
  )
}
