import { Check, RotateCcw } from 'lucide-react'
import { Button } from '@campus/ui'
import { day, pretty } from '@campus/workspace/lib/format'
import { NeedsSending } from './NeedsSending'
import type { CRMModel } from './useCRM'

export function TasksView({ model }: { model: CRMModel }) {
  const { crm, write, tab, busy, action, name, owner, edit, open, paged, rows, setTab } = model
  const waiting = crm.messaging.waiting
  const today = day()
  const behind = (due: string) => {
    const days = Math.round((Date.parse(today) - Date.parse(due)) / 86_400_000)
    return days === 1 ? '1 day overdue' : days + ' days overdue'
  }
  const overdue = model.counts.Overdue ?? 0
  if (tab === 'Needs sending') return <NeedsSending model={model} />
  const list = paged(
    rows(crm.tasks).map((t) => (
      <div className={!t.done && t.due < today ? 'entry behind' : 'entry'} key={t.id}>
        <span className={'badge ' + (t.done ? 's4' : t.due < today ? 's3' : 's1')}>
          {t.done ? 'Completed' : t.due < today ? 'Overdue' : 'Open'}
        </span>
        <div className="cell">
          <b>{t.title}</b>
          <small>
            <a className="text-action" href={'/admissions?lead=' + t.lead}>
              {name(t.lead)}
            </a>{' '}
            · {owner(t.owner)}
          </small>
        </div>
        <span className={'badge ' + (t.priority === 'High' ? 's2' : 's0')}>{t.priority}</span>
        <span className={!t.done && t.due < today ? 'late task-due' : 'task-due'}>
          {pretty(t.due, true)}
          {!t.done && t.due < today && <small className="late">{behind(t.due)}</small>}
          {!t.done && t.due === today && <small>Today</small>}
        </span>
        {open(t.lead)}
        {edit({ kind: 'task', key: t.id })}
        {write && (
          <Button
            className="task-action"
            variant="secondary"
            disabled={busy}
            aria-label={(t.done ? 'Reopen' : 'Mark as completed') + ' · ' + t.title}
            onClick={() =>
              action(
                { action: 'toggle', id: t.id, done: !t.done },
                t.done ? 'Task reopened' : 'Task marked as completed',
              )
            }
          >
            {t.done ? <RotateCcw size={15} /> : <Check size={15} />}
            {t.done ? 'Reopen' : 'Mark as completed'}
          </Button>
        )}
      </div>
    )),
    'No tasks in this view.',
  )
  return (
    <>
      {overdue > 0 && !['Overdue', 'Completed'].includes(tab) && (
        <p className="crm-hint late" role="status">
          {overdue} {overdue === 1 ? 'task is' : 'tasks are'} overdue.
          <button className="text-action" onClick={() => setTab('Overdue')}>
            Show overdue
          </button>
        </p>
      )}
      {waiting > 0 && (
        <p className="crm-hint" role="status">
          {waiting} {waiting === 1 ? 'message' : 'messages'} to families could not go out
          automatically.
          <button className="text-action" onClick={() => setTab('Needs sending')}>
            Send by hand
          </button>
        </p>
      )}
      {list}
    </>
  )
}
