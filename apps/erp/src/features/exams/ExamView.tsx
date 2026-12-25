'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { classTitle, type Exam, type ExamPaper, type Subject } from '@campus/contracts'
import { Button, useConfirmation, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { LoadingOverlay } from '@campus/workspace/layouts/Loading'
import { pretty } from '@campus/workspace/lib/format'

const PaperDialog = dynamic(() => import('./ExamDialogs').then((m) => m.PaperDialog), {
  loading: () => <LoadingOverlay />,
})

export function ExamView({
  exam,
  today,
  subjects,
  canManage,
  back,
  openMarks,
  openResults,
  done,
}: {
  exam: Exam
  today: string
  subjects: Subject[]
  canManage: boolean
  back: () => void
  openMarks: (paperId: string, sectionId: string) => void
  openResults: () => void
  done: (message: string) => unknown
}) {
  const { data, token } = useWorkspace()
  const [editing, setEditing] = useState<ExamPaper | 'new'>()
  const [problem, setProblem] = useState('')
  const { working, run } = useWork()
  const { ask, confirmation } = useConfirmation()
  const sectionName = new Map(data.sections.map((s) => [s.id, s.label]))
  const editable = canManage && !exam.published

  async function remove(paper?: ExamPaper) {
    const label = paper ? `the ${paper.subject} paper` : exam.name
    const sure = await ask({
      title: paper ? 'Remove paper?' : 'Delete exam?',
      description: `This deletes ${label}. It cannot be undone.`,
      action: paper ? 'Remove paper' : 'Delete exam',
      destructive: true,
    })
    if (!sure) return
    await run((paper ?? exam).id, async () => {
      setProblem('')
      try {
        const path = paper ? `erp/papers/${paper.id}/remove` : `erp/exams/${exam.id}/remove`
        await request(path, token, { version: (paper ?? exam).version })
        if (!paper) back()
        await done(paper ? 'Paper removed' : 'Exam deleted')
      } catch (err) {
        setProblem((err as Error).message)
      }
    })
  }
  return (
    <section className="panel" aria-label={exam.name}>
      <div className="finance-heading">
        <div>
          <button className="text-action" onClick={back}>
            ← All exams
          </button>
          <h2>{exam.name}</h2>
          <p>
            {classTitle(exam.grade)} ·{' '}
            {exam.published ? `Published, issue ${exam.issue}` : 'In progress'}
          </p>
        </div>
        <div className="finance-actions">
          {editable && (
            <Button variant="secondary" onClick={() => setEditing('new')}>
              <Plus size={16} /> Add paper
            </Button>
          )}
          {(exam.published || canManage) && !!exam.papers.length && (
            <Button onClick={openResults}>{exam.published ? 'Report cards' : 'Results'}</Button>
          )}
        </div>
      </div>
      {problem && <div role="alert">{problem}</div>}
      {exam.papers.length ? (
        <div className="table-wrap finance-table">
          <table>
            <thead>
              <tr>
                <th>Subject</th>
                <th>Held</th>
                <th>Marks</th>
                <th>Marks entry</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {exam.papers.map((paper) => {
                const sheets = exam.sheets.filter((s) => s.paperId === paper.id && s.students)
                return (
                  <tr key={paper.id}>
                    <td>
                      <strong>{paper.subject}</strong>
                    </td>
                    <td data-label="Held">
                      {pretty(paper.held, true)}, {paper.starts}–{paper.ends}
                    </td>
                    <td data-label="Marks">
                      {paper.maximum}, pass {paper.pass}
                    </td>
                    <td data-label="Marks entry">
                      <span className="exam-sheets">
                        {sheets.map((s) => (
                          <button
                            key={s.sectionId}
                            className="text-action"
                            aria-label={`Marks for ${paper.subject}, section ${sectionName.get(s.sectionId)}`}
                            onClick={() => openMarks(paper.id, s.sectionId)}
                          >
                            {sectionName.get(s.sectionId)} · {s.entered} of {s.students}
                          </button>
                        ))}
                        {!sheets.length && '–'}
                      </span>
                    </td>
                    <td>
                      {editable && (
                        <>
                          <button
                            className="text-action"
                            aria-label={'Edit paper ' + paper.subject}
                            onClick={() => setEditing(paper)}
                          >
                            Edit
                          </button>
                          <button
                            className="text-action"
                            aria-label={'Remove paper ' + paper.subject}
                            disabled={!!working}
                            onClick={() => void remove(paper)}
                          >
                            {working === paper.id ? <Working>Removing…</Working> : 'Remove'}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="finance-empty">
          No papers yet.{' '}
          {editable && (
            <button className="text-action" disabled={!!working} onClick={() => void remove()}>
              {working ? <Working>Deleting…</Working> : 'Delete this exam'}
            </button>
          )}
        </p>
      )}
      {editing && (
        <PaperDialog
          exam={exam}
          paper={editing === 'new' ? undefined : editing}
          subjects={subjects}
          today={today}
          close={() => setEditing(undefined)}
          done={() => {
            setEditing(undefined)
            done('Paper saved')
          }}
        />
      )}
      {confirmation}
    </section>
  )
}
