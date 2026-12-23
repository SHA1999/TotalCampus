import { useState } from 'react'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { ReportCards, resultOf } from '@campus/workspace/features/exams/ReportCards'
import { academicLabel } from '@campus/workspace/features/forms/shared'
import { installed, website } from '../start/server'
import { classOf, firstName, shortDay, times, usePhone } from './phone'
import { Card, Empty, Icon, Meter, Pill, Row, Screen } from './ui'

export function ResultsScreen() {
  const { record, child, parent } = usePhone()
  const { data } = useWorkspace()
  const [chosen, setChosen] = useState<string>()
  const [printing, setPrinting] = useState(false)
  const report = record.reports.find((x) => x.examId === chosen) ?? record.reports[0]
  const card = report?.card
  return (
    <Screen
      title="Results"
      sub={[parent && firstName(child.name), classOf(child)].filter(Boolean).join(', ')}
    >
      {record.reports.length > 1 && (
        <Card label="Choose an exam" className="m-tight">
          <div className="m-chips scroll">
            {record.reports.map((x) => (
              <button
                key={x.examId}
                aria-pressed={x === report}
                onClick={() => setChosen(x.examId)}
              >
                {x.exam} {academicLabel(x.year)}
              </button>
            ))}
          </div>
        </Card>
      )}
      {!card ? (
        <Empty icon="results">Report cards appear here when the school publishes them.</Empty>
      ) : (
        <div className="m-swap" key={report.examId}>
          <Card label="Total">
            <div className="m-score">
              <Icon name="results" size={64} />
              <div>
                <strong>
                  {card.total} of {card.maximum}
                </strong>
                <small>
                  {card.percent}%, grade {card.grade}
                </small>
              </div>
            </div>
          </Card>
          <Card
            title={report.exam}
            aside={<Pill tone={card.passed ? 'good' : 'warn'}>{resultOf(card)}</Pill>}
          >
            <ul className="m-marks">
              {card.papers.map((x) => (
                <li key={x.subject}>
                  <span>
                    <strong>{x.subject}</strong>
                    <span>
                      {x.absent
                        ? 'Absent'
                        : x.marks === null
                          ? 'Not marked'
                          : `${x.marks} of ${x.maximum}`}
                      {x.grade && <b>{x.grade}</b>}
                    </span>
                  </span>
                  <Meter
                    value={x.marks ?? 0}
                    max={x.maximum}
                    label={`Pass mark ${x.pass} of ${x.maximum}`}
                  />
                </li>
              ))}
            </ul>
            <button
              className="m-button soft"
              onClick={() => (installed ? website('/portal') : setPrinting(true))}
            >
              {/* An app has no print window, so the website does it. */}
              {installed ? 'Save or print on the website' : 'Save or print report card'}
            </button>
          </Card>
        </div>
      )}
      <Card title="Coming exams">
        {record.papers.length ? (
          <ul className="m-list">
            {record.papers.map((x) => (
              <Row
                key={x.exam + x.subject}
                start={<Icon name="timetable" />}
                title={x.subject}
                sub={`${x.exam}, ${shortDay(x.held)}, ${times(x.starts, x.ends)}`}
              />
            ))}
          </ul>
        ) : (
          <p className="m-note">No exams planned.</p>
        )}
      </Card>
      {printing && card && (
        <ReportCards
          cards={[card]}
          school={data.name}
          exam={{ name: report.exam, grade: report.grade, issue: report.issue }}
          year={report.year}
          done={() => setPrinting(false)}
        />
      )}
    </Screen>
  )
}
