import { Person } from '../photos/Photos'
import { classLabel, stages } from '@campus/contracts'
import { StageBadge, DateText } from '../admissions/EnquiryDetails'
import type { RecordsModel } from './useRecords'

export function EnquiryBoard({ model }: { model: RecordsModel }) {
  const { setEditing, stage, list } = model
  return (
    <div className="board">
      {stages
        .filter((s) => stage === 'All stages' || stage === s)
        .map((s) => {
          const col = list.filter((e) => e.stage === s)
          return (
            <div key={s} className="lane">
              <div>
                <StageBadge stage={s} />
                <span>{col.length}</span>
              </div>
              {col.map((e) => (
                <button key={e.id} onClick={() => setEditing(e)}>
                  <Person name={e.student} who={'lead:' + e.id}>
                    <b>{e.student}</b>
                  </Person>
                  <small>
                    {classLabel(e.grade)} · {e.source}
                  </small>
                  <DateText entry={e} />
                </button>
              ))}
            </div>
          )
        })}
    </div>
  )
}
