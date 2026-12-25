import { Person } from '../photos/Photos'
import { classLabel, stages } from '@campus/contracts'
import { StageBadge, DateText } from '../admissions/EnquiryDetails'
import type { RecordsModel } from './useRecords'

export function EnquiryBoard({ model }: { model: RecordsModel }) {
  const { setEditing, stage, list, lanes, more } = model
  const hidden = Object.values(lanes).reduce((sum, n) => sum + n, 0) - list.length
  return (
    <>
      <div className="board">
        {stages
          .filter((s) => stage === 'All stages' || stage === s)
          .map((s) => {
            const col = list.filter((e) => e.stage === s)
            return (
              <div key={s} className="lane">
                <div>
                  <StageBadge stage={s} />
                  <span>{lanes[s] ?? 0}</span>
                </div>
                {col.map((e) => (
                  <button key={e.id} onClick={() => setEditing(e)}>
                    <Person name={e.student} who={'lead:' + e.id}>
                      <b>{e.student}</b>
                    </Person>
                    <small>
                      {classLabel(e.grade)} · {e.source}
                    </small>
                    {e.won && s !== 'Admitted' && s !== 'Lost' ? (
                      <StageBadge stage={s} won />
                    ) : (
                      <DateText entry={e} />
                    )}
                  </button>
                ))}
              </div>
            )
          })}
      </div>
      {hidden > 0 && (
        <p className="board-more">
          {hidden} more leads are not shown.{' '}
          {more ? (
            <button className="text-action" onClick={more}>
              Show more
            </button>
          ) : (
            'Search or filter to find them, or use the list view.'
          )}
        </p>
      )}
    </>
  )
}
