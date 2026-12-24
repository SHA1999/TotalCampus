import { useState } from 'react'
import { Select, Checkbox, DatePicker } from '@campus/ui'
import { leadOwners, sources, sequenceChannels, visitKinds, visitStatuses } from '@campus/contracts'
import { day } from '@campus/workspace/lib/format'
import type { EditorModel } from './useEditor'

const india = (iso: string) => {
  const t = new Date(new Date(iso).getTime() + 330 * 60000).toISOString()
  return { date: t.slice(0, 10), time: t.slice(11, 16) }
}

// Campaigns, nurture sequences and visits.
export function GrowthFields({ model }: { model: EditorModel }) {
  const { kind, crm, modal, check } = model
  const campaign = crm.campaigns.find((c) => c.id === modal.key)
  const sequence = crm.sequences.find((s) => s.id === modal.key)
  const visit = crm.visits.find((v) => v.id === modal.key)
  const [steps, setSteps] = useState(() =>
    (sequence?.steps ?? [{ days: 0, channel: 'WhatsApp', subject: '', body: '' }]).map((s, i) => ({
      ...s,
      key: i,
    })),
  )
  const hosts = leadOwners(crm.team).filter((u) => u.active)
  // New visits default to tomorrow morning.
  const when = visit
    ? india(visit.starts)
    : { date: india(new Date(Date.now() + 86400000).toISOString()).date, time: '10:00' }
  return (
    <>
      {kind === 'campaign' && (
        <>
          <label>
            Campaign name
            <input name="name" required maxLength={80} defaultValue={campaign?.name} />
          </label>
          <label>
            Channel
            <input
              name="source"
              required
              maxLength={40}
              list="campaign-sources"
              defaultValue={campaign?.source ?? 'Facebook ads'}
            />
            <datalist id="campaign-sources">
              {[...sources, 'Newspaper', 'Hoarding', 'Event'].map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </label>
          <DatePicker
            label="Starts"
            name="starts"
            today={day()}
            required
            defaultValue={campaign?.starts ?? day()}
          />
          <DatePicker
            label="Ends (optional)"
            name="ends"
            today={day()}
            defaultValue={campaign?.ends ?? undefined}
          />
          <label>
            Spend so far (₹)
            <input
              type="number"
              name="spend"
              min={0}
              max={1000000000}
              required
              defaultValue={campaign?.spend ?? 0}
            />
          </label>
          {check('active', 'Running', campaign?.active ?? true)}
          <small className="full muted">
            Leads join this campaign when their Campaign field has the same name. The enquiry form
            fills it from utm_campaign in the link.
          </small>
        </>
      )}
      {kind === 'sequence' && (
        <>
          <label>
            Sequence name
            <input name="name" required maxLength={80} defaultValue={sequence?.name} />
          </label>
          <label>
            Starts when a lead reaches
            <Select
              name="stage"
              defaultValue={sequence?.stage ?? 'New'}
              options={['New', 'Contacted', 'Visit scheduled', 'Applied']}
            />
          </label>
          <fieldset className="full role-grid">
            <legend>Only for sources (none ticked means all)</legend>
            {sources.map((s) => (
              <label key={s} className="check">
                <Checkbox name="sources" value={s} defaultChecked={sequence?.sources.includes(s)} />
                {s}
              </label>
            ))}
          </fieldset>
          {steps.map((s, i) => (
            <fieldset className="full sequence-step" key={s.key}>
              <legend>Step {i + 1}</legend>
              <input type="hidden" name="step" value={s.key} />
              <label>
                Day
                <input
                  type="number"
                  name={'days-' + s.key}
                  min={0}
                  max={90}
                  required
                  defaultValue={s.days}
                />
              </label>
              <label>
                Send by
                <Select
                  name={'channel-' + s.key}
                  label={'Step ' + (i + 1) + ' channel'}
                  defaultValue={s.channel}
                  options={sequenceChannels}
                />
              </label>
              <label className="full">
                Subject, template name or task title
                <input name={'subject-' + s.key} maxLength={140} defaultValue={s.subject} />
              </label>
              <label className="full">
                Message
                <textarea name={'body-' + s.key} rows={3} maxLength={4000} defaultValue={s.body} />
              </label>
              {steps.length > 1 && (
                <button
                  type="button"
                  className="text-action danger"
                  onClick={() => setSteps((all) => all.filter((x) => x.key !== s.key))}
                >
                  Remove step {i + 1}
                </button>
              )}
            </fieldset>
          ))}
          {steps.length < 8 && (
            <button
              type="button"
              className="text-action"
              onClick={() =>
                setSteps((all) => [
                  ...all,
                  {
                    key: Math.max(...all.map((x) => x.key)) + 1,
                    days: (all.at(-1)?.days ?? 0) + 2,
                    channel: 'WhatsApp',
                    subject: '',
                    body: '',
                  },
                ])
              }
            >
              Add a step
            </button>
          )}
          {check('active', 'On', sequence?.active ?? true)}
          <small className="full muted">
            Days count from when the lead reaches the stage. The sequence stops when the family
            replies, or the lead is admitted or lost. {'{{guardian}}'} and {'{{student}}'} are
            filled in.
          </small>
        </>
      )}
      {kind === 'visit' && (
        <>
          <label>
            Visit type
            <Select name="kind" defaultValue={visit?.kind ?? 'Campus tour'} options={visitKinds} />
          </label>
          <label>
            Host
            <Select
              name="host"
              defaultValue={visit?.host ?? crm.login}
              options={hosts.map((u) => ({ value: u.login, label: u.name }))}
            />
          </label>
          <DatePicker
            label="Visit date"
            name="date"
            today={day()}
            required
            defaultValue={when.date}
          />
          <label>
            Time
            <input type="time" name="time" required defaultValue={when.time} />
          </label>
          {visit && (
            <label>
              Status
              <Select name="status" defaultValue={visit.status} options={visitStatuses} />
            </label>
          )}
          <label className="full">
            Note (optional)
            <input name="note" maxLength={140} defaultValue={visit?.note} />
          </label>
        </>
      )}
    </>
  )
}
