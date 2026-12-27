import { useState } from 'react'
import { Select } from '@campus/ui'
import {
  classOptions,
  classRange,
  isEveryClass,
  classLabel,
  sources,
  type AssignmentRule,
} from '@campus/contracts'
import { day, pretty } from '@campus/workspace/lib/format'
import { previewAssignment } from './assignmentPreview'
import type { CRMModel } from './useCRM'

const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
function when(r: AssignmentRule) {
  const days = r.days.length ? r.days.map((d) => dayNames[d - 1]).join(', ') : 'Every day'
  const hours =
    r.hourFrom === 0 && r.hourTo === 24 ? 'all day' : r.hourFrom + ':00–' + r.hourTo + ':00'
  return days + ', ' + hours
}

export function RulesTab({ model }: { model: CRMModel }) {
  const { data, crm, admin, owner, edit, remove, action } = model
  const manager = admin || data.permissions.profiles.includes('CRM Manager')
  const [source, setSource] = useState<string>(sources[0])
  const [grade, setGrade] = useState('1')
  const [campaign, setCampaign] = useState('')
  const result = previewAssignment(crm.rules, crm.availability, {
    source,
    grade: Number(grade) || null,
    campaign,
  })
  const today = day()
  return (
    <div className="settings-stack">
      <section className="panel stack">
        {crm.rules.length ? (
          crm.rules.map((r) => (
            <div key={r.id} className="entry rule-entry">
              <span className="badge s0" title="Priority">
                {r.priority}
              </span>
              <div className="cell">
                <b>{r.name}</b>
                <small>
                  {r.sources.length ? r.sources.join(', ') : 'Any source'} ·{' '}
                  {isEveryClass(r.gradeFrom, r.gradeTo)
                    ? 'Any class'
                    : classRange(r.gradeFrom, r.gradeTo)}
                  {r.campaign ? ' · campaign “' + r.campaign + '”' : ''} · {when(r)}
                </small>
                <small>
                  {r.method} among {r.pool.map(owner).join(', ')}
                  {r.cap ? ' · up to ' + r.cap + ' open leads each' : ''} · reply within {r.hours}{' '}
                  hours{r.fallback ? ' · backup ' + owner(r.fallback) : ''}
                  {r.escalation === 'Reassign'
                    ? ' · moves on if missed'
                    : r.escalation === 'Alert managers'
                      ? ' · alerts managers if missed'
                      : ''}
                </small>
              </div>
              <div className="entry-actions">
                <span className={'badge ' + (r.active ? 's4' : 's3')}>
                  {r.active ? 'On' : 'Off'}
                </span>
                {admin && (
                  <>
                    {edit({ kind: 'rule', key: r.id })}
                    {remove({ action: 'removeRule', id: r.id })}
                  </>
                )}
              </div>
            </div>
          ))
        ) : (
          <div className="blank">
            No assignment rules. New leads go to the school administrator with a 24-hour deadline.
          </div>
        )}
      </section>
      {crm.rules.length > 0 && (
        <section className="panel rule-test">
          <h3>Test with a lead</h3>
          <div className="flex">
            <Select label="Test source" value={source} onChange={setSource} options={sources} />
            <Select
              label="Test class"
              value={grade}
              onChange={setGrade}
              options={[...classOptions, { value: '0', label: classLabel(null) }]}
            />
            <input
              aria-label="Test campaign"
              placeholder="Campaign (optional)"
              value={campaign}
              onChange={(e) => setCampaign(e.target.value)}
            />
          </div>
          <p role="status">
            {result.rule
              ? `Right now this lead matches “${result.rule.name}” and goes to ${
                  result.owner ? owner(result.owner) : 'the school administrator'
                } (${result.why}).`
              : 'Right now no rule matches, so this lead goes to the school administrator.'}{' '}
            A family that already has a counsellor keeps them.
          </p>
        </section>
      )}
      <section className="panel entry">
        <div className="cell">
          <h3>Response hours</h3>
          <small>
            {crm.hours.businessHours
              ? 'Deadlines count office hours only: ' +
                crm.hours.days.map((d) => dayNames[d - 1]).join(', ') +
                ', ' +
                crm.hours.opens +
                ':00–' +
                crm.hours.closes +
                ':00'
              : 'Deadlines count every hour, day and night.'}
          </small>
        </div>
        {admin && edit({ kind: 'hours' }, 'Change')}
      </section>
      <section className="panel entry">
        <div className="cell">
          <h3>Requests from families</h3>
          <small>
            {crm.support.owner
              ? 'New messages to the school office go to ' + owner(crm.support.owner)
              : 'New messages to the school office wait for any manager'}
            , to resolve within{' '}
            {crm.support.days === 1 ? 'one school day' : crm.support.days + ' school days'}.
          </small>
        </div>
        {admin && edit({ kind: 'support' }, 'Change')}
      </section>
      <section className="panel stack">
        <div className="entry">
          <h3>Team availability</h3>
        </div>
        {crm.availability.map((m) => {
          const away = m.awayUntil && m.awayUntil >= today
          const mine = m.login === crm.login
          return (
            <div key={m.login} className="entry">
              <div className="cell">
                <b>{owner(m.login)}</b>
                <small>{m.openLeads} open leads</small>
              </div>
              <div className="entry-actions">
                <span className={'badge ' + (m.onLeave || away ? 's2' : 's4')}>
                  {m.onLeave
                    ? 'On leave today'
                    : away
                      ? 'Away until ' + pretty(m.awayUntil!, true)
                      : 'Available'}
                </span>
                {(mine || manager) &&
                  (away ? (
                    <button
                      className="text-action"
                      onClick={() =>
                        action({ action: 'away', login: m.login, until: null }, 'Marked available')
                      }
                    >
                      Mark available
                    </button>
                  ) : (
                    edit({ kind: 'away', key: m.login }, 'Set away')
                  ))}
              </div>
            </div>
          )
        })}
      </section>
    </div>
  )
}
