import { Check } from 'lucide-react'
import { day, pretty } from '@/lib/format'
import { contains } from '@/features/crm/format'
import type { CRMModel } from '@/features/crm/useCRM'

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
        <button
          className={'task-check ' + (t.done ? 'checked' : '')}
          aria-label={(t.done ? 'Reopen ' : 'Complete ') + t.title}
          disabled={!write || busy}
          onClick={() => action({ action: 'toggle', id: t.id, done: !t.done })}
        >
          {t.done && <Check size={14} />}
        </button>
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
      </div>
    )),
    'No tasks in this view.',
  )
}
