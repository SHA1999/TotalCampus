import { Plus, Phone, MessageCircle, Mail, Settings2 } from 'lucide-react'
import { automationLogin } from '@campus/contracts'
import { Button } from '@campus/ui'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { PersonAvatar } from '@campus/workspace/features/photos/Photos'
import { pretty } from '@campus/workspace/lib/format'
import type { CRMModel } from './useCRM'
import { MessagingTab } from './MessagingTab'
import { RulesTab } from './RulesTab'
import { CaptureTab } from './CaptureTab'

export function SettingsView({ model }: { model: CRMModel }) {
  const { data, crm, admin, tab, edit, remove, group } = model
  const { name: branchName } = useBranches()
  const manager =
    admin || crm.team.some((t) => t.login === crm.login && t.profiles?.includes('CRM Manager'))
  return (
    <>
      {!admin && <p className="crm-hint">Only administrators can change these settings.</p>}
      {tab === 'Connectors' && (
        <>
          <div className="connections">
            {crm.connections.map((p, i) => {
              const Icon = [Mail, MessageCircle, Phone, Phone, Mail, MessageCircle][i] ?? Mail
              return (
                <article key={p.provider} className="panel">
                  <div className="flex">
                    <span className={'metric-icon tone' + i}>
                      <Icon size={20} />
                    </span>
                    <h3>{p.provider}</h3>
                    <span className={'badge push ' + (p.enabled ? (p.live ? 's4' : 's1') : 's3')}>
                      {!p.enabled
                        ? 'Disabled'
                        : p.live
                          ? 'Live'
                          : crm.staffOnly
                            ? p.configured
                              ? 'Saved'
                              : 'Unconfigured'
                            : 'Demo'}
                    </span>
                  </div>
                  <p>
                    {
                      [
                        'Send email and import recent inbox messages.',
                        'Receive replies and send messages or approved templates.',
                        'Bridge calls and track outcomes and recordings.',
                        crm.messaging.settings.smsProvider === 'Twilio'
                          ? 'Connect counsellors to guardians, keep a call log and send SMS.'
                          : 'Connect counsellors to guardians and keep a call log. Calls only, no SMS.',
                        'Send email from a Microsoft 365 mailbox and import replies.',
                        'Send SMS to families in India and record what was delivered.',
                      ][i]
                    }
                  </p>
                  <div className="flex">
                    <small>
                      {p.provider === 'Twilio' || p.provider === 'Exotel'
                        ? p.retention + ' day recording retention'
                        : p.live
                          ? 'Account configured'
                          : p.configured
                            ? 'Live delivery is off'
                            : 'Server credentials required for live use'}
                    </small>
                    {admin && edit({ kind: 'preference', key: p.provider }, 'Configure')}
                  </div>
                </article>
              )
            })}
          </div>
          <div className="crm-hint icon-hint">
            <Settings2 size={17} />
            {crm.staffOnly
              ? 'Live delivery requires server configuration and school-specific credentials.'
              : 'Demo mode keeps all messages and calls local. Use fictional information only.'}
          </div>
        </>
      )}
      {tab === 'Templates' &&
        group(
          crm.templates.map((t) => (
            <div key={t.id} className="entry">
              <div className="cell">
                <b>{t.name}</b>
                <small>{t.body}</small>
              </div>
              <div className="entry-actions">
                <span className="badge s1">{t.channel}</span>
                {admin && (
                  <>
                    {edit({ kind: 'template', key: t.id })}
                    {remove({ action: 'removeTemplate', id: t.id })}
                  </>
                )}
              </div>
            </div>
          )),
          'No templates yet.',
        )}
      {tab === 'Fields' &&
        group(
          crm.fields.map((f) => (
            <div className="entry" key={f}>
              <div className="cell">
                <b>{f}</b>
                <small>Contact · Text</small>
              </div>
            </div>
          )),
          'No custom contact fields yet.',
        )}
      {tab === 'Messaging' && <MessagingTab model={model} />}
      {tab === 'Rules' && <RulesTab model={model} />}
      {tab === 'Lead capture' && <CaptureTab model={model} />}
      {tab === 'Campaigns' &&
        group(
          crm.campaigns.map((c) => {
            const leads = model.counts[c.id] ?? 0
            return (
              <div key={c.id} className="entry">
                <div className="cell">
                  <b>{c.name}</b>
                  <small>
                    {c.source} · from {pretty(c.starts, true)}
                    {c.ends ? ' to ' + pretty(c.ends, true) : ''} · ₹
                    {c.spend.toLocaleString('en-IN')} spent · {leads} leads
                  </small>
                </div>
                <div className="entry-actions">
                  <span className={'badge ' + (c.active ? 's4' : 's3')}>
                    {c.active ? 'Running' : 'Ended'}
                  </span>
                  {manager && (
                    <>
                      {edit({ kind: 'campaign', key: c.id })}
                      {remove({ action: 'removeCampaign', id: c.id })}
                    </>
                  )}
                </div>
              </div>
            )
          }),
          'No campaigns yet. Add one to see its leads and cost per admission in Reports.',
        )}
      {tab === 'Automation' && (
        <>
          <div className="section-head">
            <h3>Nurture sequences</h3>
            {manager && (
              <Button variant="secondary" onClick={() => model.setModal({ kind: 'sequence' })}>
                <Plus size={16} />
                New sequence
              </Button>
            )}
          </div>
          {group(
            crm.sequences.map((q) => (
              <div key={q.id} className="entry">
                <div className="cell">
                  <b>
                    {q.stage} → {q.name}
                  </b>
                  <small>
                    {q.steps
                      .map((st) => 'day ' + st.days + ' ' + st.channel.toLowerCase())
                      .join(', ')}{' '}
                    · {model.counts[q.id] ?? 0} running
                  </small>
                </div>
                <div className="entry-actions">
                  <span className={'badge ' + (q.active ? 's4' : 's3')}>
                    {q.active ? 'On' : 'Off'}
                  </span>
                  {manager && (
                    <>
                      {edit({ kind: 'sequence', key: q.id })}
                      {remove({ action: 'removeSequence', id: q.id })}
                    </>
                  )}
                </div>
              </div>
            )),
            'No sequences yet. A sequence sends timed messages and tasks until the family replies.',
          )}
          <div className="section-head">
            <h3>Stage tasks</h3>
            {admin && (
              <Button variant="secondary" onClick={() => model.setModal({ kind: 'stageTask' })}>
                <Plus size={16} />
                New automation
              </Button>
            )}
          </div>
        </>
      )}
      {tab === 'Automation' &&
        group(
          crm.stageTasks.map((t) => (
            <div key={t.id} className="entry">
              <div className="cell">
                <b>
                  {t.stage} → {t.title}
                </b>
                <small>
                  {t.priority} priority · due{' '}
                  {t.dueDays ? 'after ' + t.dueDays + ' days' : 'the same day'}
                  {t.sources.length ? ' · ' + t.sources.join(', ') : ' · all sources'}
                </small>
              </div>
              <div className="entry-actions">
                <span className={'badge ' + (t.active ? 's4' : 's3')}>
                  {t.active ? 'On' : 'Off'}
                </span>
                {admin && (
                  <>
                    {edit({ kind: 'stageTask', key: t.id })}
                    {remove({ action: 'removeStageTask', id: t.id })}
                  </>
                )}
              </div>
            </div>
          )),
          'No stage automations yet. Add one to create a task when a lead reaches a stage.',
        )}
      {tab === 'Team' &&
        group(
          crm.team.map((t) => (
            <div className="entry" key={t.login}>
              <PersonAvatar name={t.name} who={'login:' + t.login} />
              <div className="cell">
                <b>{t.name}</b>
                <small>
                  {t.login}
                  {t.login === automationLogin &&
                    ' · Runs school workflows. Nobody can sign in as it.'}
                  {t.branches?.length
                    ? ' · ' + t.branches.map((id) => branchName(id)).join(', ')
                    : ''}
                </small>
              </div>
              <div className="entry-actions member-actions">
                <span className="badge s0">
                  {t.profiles?.map((r) => (r === 'Admin' ? 'School admin' : r)).join(' · ') ||
                    t.role}
                </span>
                <span className={'badge ' + (t.active ? 's4' : 's3')}>
                  {t.active ? 'Active' : 'Disabled'}
                </span>
                <span className="member-edit">
                  {data.permissions.schoolAdmin &&
                    t.login !== crm.login &&
                    t.login !== 'staff-' + data.school &&
                    t.login !== automationLogin &&
                    edit({ kind: 'staff', key: t.login })}
                </span>
              </div>
            </div>
          )),
        )}
    </>
  )
}
