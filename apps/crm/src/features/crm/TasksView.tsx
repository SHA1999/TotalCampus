import { Check, RotateCcw } from 'lucide-react'
import { Button } from '@campus/ui'
import { day, pretty } from '@campus/workspace/lib/format'
import { contains } from './format'
import { NeedsSending } from './NeedsSending'
import type { CRMModel } from './useCRM'

export function TasksView({ model }: { model: CRMModel }) {
  const { crm, write, query, tab, busy, action, name, owner, who, edit, open, group, setTab } =
    model
  const waiting = crm.messaging.waiting
  const taskRows = crm.tasks.filter(
    (t) =>
      who(t.owner) &&
      contains(t.title + ' ' + name(t.lead) + ' ' + owner(t.owner), query) &&
      (tab === 'All' ||
        (tab === 'Completed'
          ? t.done
          : !t.done && (tab === 'Open' || (tab === 'Overdue' ? t.due < day() : t.due === day())))),
  )

  if (tab === 'Needs sending') return <NeedsSending model={model} />
  const list = group(
    taskRows.map((t) => (
      <div className="entry" key={t.id}>
        <span className={'badge ' + (t.done ? 's4' : 's1')}>{t.done ? 'Completed' : 'Open'}</span>
        <div className="cell">
          <b>{t.title}</b>
          <small>
            {name(t.lead)} · {owner(t.owner)}
          </small>
        </div>
        <span className={'badge ' + (t.priority === 'High' ? 's2' : 's0')}>{t.priority}</span>
        <span className={!t.done && t.due < day() ? 'late' : ''}>{pretty(t.due, true)}</span>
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
