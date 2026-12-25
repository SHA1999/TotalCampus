import { ChevronRight } from 'lucide-react'
import { classLabel } from '@campus/contracts'
import { Checkbox } from '@campus/ui'
import { useBranches } from '../branches/Branches'
import { PersonAvatar } from '../photos/Photos'
import { StageBadge, Source, DateText } from '../admissions/EnquiryDetails'
import type { RecordsModel } from './useRecords'

export type Selection = { ids: Set<string>; toggle: (ids: string[], on: boolean) => void }
export function RecordTable({ model, selection }: { model: RecordsModel; selection?: Selection }) {
  const { setEditing, list: page } = model
  const sel = selection
  const { several, name: branchName } = useBranches()
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {['Student', 'Class', 'Guardian', 'Source', 'Stage', 'Follow-up', ''].map((c, i) => (
              <th key={c} className={i === 0 && sel ? 'with-select' : undefined}>
                {i === 0 && sel && (
                  <Checkbox
                    aria-label="Select all leads on this page"
                    checked={page.length > 0 && page.every((e) => sel.ids.has(e.id))}
                    onCheckedChange={(on) =>
                      sel.toggle(
                        page.map((e) => e.id),
                        on === true,
                      )
                    }
                  />
                )}
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {page.map((e) => (
            <tr key={e.id} onClick={() => setEditing(e)}>
              <td className={sel ? 'with-select' : undefined}>
                {sel && (
                  <Checkbox
                    aria-label={'Select ' + e.student}
                    checked={sel.ids.has(e.id)}
                    onClick={(ev) => ev.stopPropagation()}
                    onCheckedChange={(on) => sel.toggle([e.id], on === true)}
                  />
                )}
                <button className="person">
                  <PersonAvatar name={e.student} who={'lead:' + e.id} />
                  {e.student}
                </button>
              </td>
              <td>
                <span className="guardian">
                  {classLabel(e.grade)}
                  {several && <small>{branchName(e.branchId)}</small>}
                </span>
              </td>
              <td>
                <span className="guardian">
                  {e.guardian}
                  {e.phone && (
                    <small>
                      +91 {e.phone.slice(0, 5)} {e.phone.slice(5)}
                    </small>
                  )}
                  {e.email && (
                    <small className="lead-email" title={e.email}>
                      {e.email}
                    </small>
                  )}
                </span>
              </td>
              <td>
                <Source source={e.source} />
              </td>
              <td>
                <StageBadge stage={e.stage} won={e.won} />
              </td>
              <td>
                <DateText entry={e} />
              </td>
              <td>
                <ChevronRight size={17} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
