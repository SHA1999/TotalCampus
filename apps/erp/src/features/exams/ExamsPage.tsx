'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import { classTitle, type ExamList, type SchoolDay } from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { academicLabel, useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { ExamView } from './ExamView'
import { MarksView } from './MarksView'
import { ResultsView } from './ResultsView'
import './exams.css'

const loading = () => <LoadingOverlay />
const ExamDialog = dynamic(() => import('./ExamDialogs').then((m) => m.ExamDialog), { loading })
const GradesDialog = dynamic(() => import('./ExamDialogs').then((m) => m.GradesDialog), { loading })
const views = ['Exams', 'Grades'] as const
type Place =
  | { at: 'exam'; examId: string }
  | { at: 'marks'; examId: string; paperId: string; sectionId: string }
  | { at: 'results'; examId: string }

export function ExamsPage() {
  const { data: workspace } = useWorkspace()
  const canManage = workspace.permissions.manageAcademics
  const [view, setView] = useState<string>('Exams')
  const [place, setPlace] = useState<Place>()
  const [dialog, setDialog] = useState<'exam' | 'grades'>()
  const { setNotice, toast } = useNotice()
  const { data, error, reload } = useReport<ExamList>('erp/exams')
  const { data: setup } = useReport<SchoolDay>('erp/school-day')
  function done(message: string) {
    setDialog(undefined)
    setNotice(message)
    return reload()
  }
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="exams" />
    )
  const exam = data.exams.find((x) => x.id === place?.examId)
  const paper = place?.at === 'marks' ? exam?.papers.find((p) => p.id === place.paperId) : undefined
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Exams</h1>
          <p>Papers, marks and report cards for {academicLabel(data.year)}.</p>
        </div>
        {canManage && !exam && view === 'Exams' && (
          <Button onClick={() => setDialog('exam')}>
            <Plus size={17} /> New exam
          </Button>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      {exam && place?.at === 'marks' && paper ? (
        <MarksView
          key={place.paperId + place.sectionId}
          exam={exam}
          paper={paper}
          sectionId={place.sectionId}
          back={() => setPlace({ at: 'exam', examId: exam.id })}
          saved={() => {
            setPlace({ at: 'exam', examId: exam.id })
            done('Marks saved')
          }}
        />
      ) : exam && place?.at === 'results' ? (
        <ResultsView
          key={exam.version}
          exam={exam}
          year={data.year}
          back={() => setPlace({ at: 'exam', examId: exam.id })}
          done={done}
        />
      ) : exam ? (
        <ExamView
          exam={exam}
          today={data.today}
          subjects={setup?.subjects ?? []}
          canManage={canManage}
          back={() => setPlace(undefined)}
          openMarks={(paperId, sectionId) =>
            setPlace({ at: 'marks', examId: exam.id, paperId, sectionId })
          }
          openResults={() => setPlace({ at: 'results', examId: exam.id })}
          done={done}
        />
      ) : (
        <section className="panel" aria-label={view}>
          <div className="toolbar">
            <Tabs values={views} value={view} select={setView} />
            {view === 'Grades' && canManage && (
              <div className="tools">
                <Button variant="secondary" onClick={() => setDialog('grades')}>
                  Edit grades
                </Button>
              </div>
            )}
          </div>
          {view === 'Grades' && (
            <div className="table-wrap finance-table">
              <table>
                <thead>
                  <tr>
                    <th>Grade</th>
                    <th>From</th>
                  </tr>
                </thead>
                <tbody>
                  {data.scale.bands.map((band) => (
                    <tr key={band.grade}>
                      <td>
                        <strong>{band.grade}</strong>
                      </td>
                      <td data-label="From">{band.minimum}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {view === 'Exams' &&
            (data.exams.length ? (
              <div className="table-wrap finance-table">
                <table>
                  <thead>
                    <tr>
                      <th>Exam</th>
                      <th>Class</th>
                      <th>Papers</th>
                      <th>Status</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.exams.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <strong>{row.name}</strong>
                        </td>
                        <td data-label="Class">{classTitle(row.grade)}</td>
                        <td data-label="Papers">{row.papers.length}</td>
                        <td data-label="Status">{row.published ? 'Published' : 'In progress'}</td>
                        <td>
                          <button
                            className="text-action"
                            aria-label={`Open ${row.name} for ${classTitle(row.grade)}`}
                            onClick={() => setPlace({ at: 'exam', examId: row.id })}
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="finance-empty">No exams yet this year.</p>
            ))}
        </section>
      )}
      {dialog === 'exam' && (
        <ExamDialog
          year={data.year}
          close={() => setDialog(undefined)}
          done={(examId) => {
            done('Exam created')
            setPlace({ at: 'exam', examId })
          }}
        />
      )}
      {dialog === 'grades' && (
        <GradesDialog
          scale={data.scale}
          close={() => setDialog(undefined)}
          done={() => done('Grades saved')}
        />
      )}
      {toast}
    </div>
  )
}
