import { Select, Checkbox, DatePicker } from '@campus/ui'
import {
  classOptions,
  firstClass,
  lastClass,
  stages,
  sources,
  assignmentMethods,
} from '@campus/contracts'
import { day } from '@campus/workspace/lib/format'
import type { EditorModel } from './useEditor'

const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const methodHelp = {
  Fixed: 'Always the first available person in the pool, in the order ticked.',
  'Round robin': 'Each new lead goes to the next available person in turn.',
  'Load balanced': 'The available person with the fewest open leads gets the next one.',
}

export function AutomationFields({ model }: { model: EditorModel }) {
  const { kind, crm, data, rule, stageTask, template, agents, counsellors, member, modal } = model
  const group = (
    name: string,
    legend: string,
    items: { value: string; label: string }[],
    on: (v: string) => boolean,
  ) => (
    <fieldset className="full role-grid">
      <legend>{legend}</legend>
      {items.map((i) => (
        <label key={i.value} className="check">
          <Checkbox name={name} value={i.value} defaultChecked={on(i.value)} />
          {i.label}
        </label>
      ))}
    </fieldset>
  )
  const nextPriority = Math.min(999, Math.max(0, ...crm.rules.map((r) => r.priority)) + 10)
  return (
    <>
      {kind === 'rule' && (
        <>
          <label>
            Rule name
            <input name="name" required maxLength={80} defaultValue={rule?.name} />
          </label>
          <label>
            Priority (lower runs first)
            <input
              type="number"
              name="priority"
              min={1}
              max={999}
              required
              defaultValue={rule?.priority ?? nextPriority}
            />
          </label>
          <strong className="full">Which leads</strong>
          {group(
            'sources',
            'Sources (none ticked matches all)',
            sources.map((s) => ({ value: s, label: s })),
            (v) => !!rule?.sources.includes(v),
          )}
          <label>
            From class
            <Select
              name="gradeFrom"
              defaultValue={String(rule?.gradeFrom ?? firstClass)}
              options={classOptions}
            />
          </label>
          <label>
            To class
            <Select
              name="gradeTo"
              defaultValue={String(rule?.gradeTo ?? lastClass)}
              options={classOptions}
            />
          </label>
          <label>
            Campaign contains (optional)
            <input name="campaign" maxLength={80} defaultValue={rule?.campaign} />
          </label>
          {group(
            'days',
            'Days (none ticked means every day)',
            days.map((d, i) => ({ value: String(i + 1), label: d })),
            (v) => !!rule?.days.includes(Number(v)),
          )}
          <label>
            From hour (India time)
            <input
              type="number"
              name="hourFrom"
              min={0}
              max={23}
              required
              defaultValue={rule?.hourFrom ?? 0}
            />
          </label>
          <label>
            Until hour
            <input
              type="number"
              name="hourTo"
              min={1}
              max={24}
              required
              defaultValue={rule?.hourTo ?? 24}
            />
          </label>
          <strong className="full">Who gets them</strong>
          {group(
            'pool',
            'Counsellors in the pool',
            counsellors.map((u) => ({ value: u.login, label: u.name })),
            (v) => !!rule?.pool.includes(v),
          )}
          <label>
            Method
            <Select
              name="method"
              defaultValue={rule?.method ?? 'Round robin'}
              options={assignmentMethods}
            />
          </label>
          <label>
            Open-lead limit per person
            <input
              type="number"
              name="cap"
              min={1}
              max={10000}
              placeholder="No limit"
              defaultValue={rule?.cap ?? ''}
            />
          </label>
          <label>
            First response (hours)
            <input
              type="number"
              name="hours"
              min={1}
              max={720}
              required
              defaultValue={rule?.hours ?? 24}
            />
          </label>
          <label>
            Backup owner
            <Select
              name="fallback"
              defaultValue={rule?.fallback ?? 'none'}
              options={[
                { value: 'none', label: 'School administrator' },
                ...counsellors.map((u) => ({ value: u.login, label: u.name })),
              ]}
            />
          </label>
          <label>
            If the first response is missed
            <Select
              name="escalation"
              defaultValue={rule?.escalation ?? 'None'}
              options={[
                { value: 'None', label: 'Tell the owner only' },
                { value: 'Alert managers', label: 'Also alert CRM managers' },
                { value: 'Reassign', label: 'Move it to the next person' },
              ]}
            />
          </label>
          {model.check('active', 'Rule is on', rule?.active ?? true)}
          <small className="full muted">
            {Object.entries(methodHelp)
              .map(([k, v]) => k + ': ' + v)
              .join(' ')}{' '}
            People who are away, on approved leave or at their limit are skipped. A family that
            already has a counsellor keeps them.
          </small>
        </>
      )}
      {kind === 'stageTask' && (
        <>
          <label>
            When a lead enters
            <Select name="stage" defaultValue={stageTask?.stage ?? 'New'} options={stages} />
          </label>
          <label>
            Priority
            <Select
              name="priority"
              defaultValue={stageTask?.priority ?? 'Normal'}
              options={['High', 'Normal', 'Low']}
            />
          </label>
          <label className="full">
            Automatic task title
            <input name="title" required maxLength={120} defaultValue={stageTask?.title} />
          </label>
          <label>
            Due after (days)
            <input
              type="number"
              name="dueDays"
              min={0}
              max={60}
              required
              defaultValue={stageTask?.dueDays ?? 0}
            />
          </label>
          {group(
            'sources',
            'Only for sources (none ticked means all)',
            sources.map((s) => ({ value: s, label: s })),
            (v) => !!stageTask?.sources.includes(v),
          )}
          {model.check('active', 'Automation is on', stageTask?.active ?? true)}
          <small className="full muted">
            The task goes to the lead’s owner on the day the lead reaches this stage, plus the days
            above.
          </small>
        </>
      )}
      {kind === 'away' && (
        <>
          <p className="full">
            {crm.team.find((t) => t.login === modal.key)?.name} gets no new leads while away.
            Existing leads stay with them.
          </p>
          <DatePicker
            label="Away until"
            today={day()}
            required
            name="until"
            defaultValue={member?.awayUntil ?? day()}
          />
        </>
      )}
      {kind === 'reassign' && (
        <>
          <p className="full">
            {modal.leads && modal.leads.length > 1
              ? modal.leads.length + ' leads move to the new owner.'
              : (data.enquiries.find((e) => e.id === (modal.lead ?? modal.leads?.[0]))?.student ??
                  'This lead') + ' moves to the new owner.'}{' '}
            Their open tasks move too.
          </p>
          {agents}
          <label className="full">
            Reason (optional)
            <input name="note" maxLength={140} placeholder="For example, covering leave" />
          </label>
        </>
      )}
      {kind === 'hours' && (
        <>
          {model.check(
            'businessHours',
            'Count response time in office hours only',
            crm.hours.businessHours,
          )}
          {group(
            'days',
            'Working days',
            days.map((d, i) => ({ value: String(i + 1), label: d })),
            (v) => crm.hours.days.includes(Number(v)),
          )}
          <label>
            Opens at (hour)
            <input
              type="number"
              name="opens"
              min={0}
              max={23}
              required
              defaultValue={crm.hours.opens}
            />
          </label>
          <label>
            Closes at (hour)
            <input
              type="number"
              name="closes"
              min={1}
              max={24}
              required
              defaultValue={crm.hours.closes}
            />
          </label>
          <small className="full muted">
            A lead that arrives on Saturday evening with a 4-hour target is then due 4 office hours
            later, not at midnight. Applies to new leads.
          </small>
        </>
      )}
      {kind === 'support' && (
        <>
          <label className="full">
            Who handles new requests
            <Select
              name="owner"
              defaultValue={crm.support.owner ?? 'none'}
              options={[
                { value: 'none', label: 'Any manager' },
                ...counsellors.map((t) => ({ value: t.login, label: t.name })),
              ]}
            />
          </label>
          <label className="full">
            Resolve within
            <Select
              name="days"
              defaultValue={String(crm.support.days)}
              options={[1, 2, 3, 4, 5].map((n) => ({
                value: String(n),
                label: n === 1 ? 'One school day' : n + ' school days',
              }))}
            />
          </label>
          <small className="full muted">
            A request is due at the same time on a later school day. Weekly offs and holidays do not
            count. Applies to new requests, also those written to teachers.
          </small>
        </>
      )}
      {kind === 'merge' && (
        <>
          <p className="full">
            The conversation, files, tasks and any deal move to the lead you keep. The other lead
            closes as lost and stays in the history.
          </p>
          <label className="full">
            Lead to keep
            <Select
              name="keep"
              defaultValue={modal.key?.split('|')[0]}
              options={(modal.key ?? '').split('|').map((id) => {
                const e = data.enquiries.find((x) => x.id === id)
                const c = crm.contacts.find((x) => x.lead === id)
                return {
                  value: id,
                  label: e
                    ? `${e.student} · ${e.stage} · ${c ? (model.data.crm.team.find((t) => t.login === c.owner)?.name ?? c.owner) : ''} · added ${e.created.slice(0, 10)}`
                    : id,
                }
              })}
            />
          </label>
        </>
      )}
      {kind === 'field' && (
        <label className="full">
          Contact field label
          <input name="name" required maxLength={50} placeholder="Previous school" />
        </label>
      )}
      {kind === 'template' && (
        <>
          <label>
            Template name
            <input required name="name" defaultValue={template?.name} />
          </label>
          <label>
            Channel
            <Select
              name="channel"
              defaultValue={template?.channel}
              options={['Email', 'WhatsApp']}
            />
          </label>
          <label className="full">
            Email subject or approved WhatsApp template name
            <input name="subject" defaultValue={template?.subject} />
          </label>
          <label className="full">
            Message
            <textarea required name="body" rows={5} defaultValue={template?.body} />
          </label>
          <small className="full muted">
            Use {'{{guardian}}'} or {'{{student}}'} to personalise local templates.
          </small>
        </>
      )}
    </>
  )
}
