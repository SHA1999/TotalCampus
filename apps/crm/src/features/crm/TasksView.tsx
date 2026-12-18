import { Check, RotateCcw } from 'lucide-react'
import { Button } from '@campus/ui'
import { day, pretty } from '@campus/workspace/lib/format'
import { contains } from './format'
import type { CRMModel } from './useCRM'

export function TasksView({ model }: { model: CRMModel }) {
  const { crm, write, query, tab, busy, action, name, owner, who, edit, open, group } = model
  const taskRows = crm.tasks.filter(
    (t) =>
      who(t.owner) &&
      contains(t.title + ' ' + name(t.lead) + ' ' + owner(t.owner), query) &&
      (tab === 'All' ||
        (tab === 'Completed'
          ? t.done
          : !t.done && (tab === 'Open' || (tab === 'Overdue' ? t.due < day() : t.due === day())))),
  )

  return group(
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
}
