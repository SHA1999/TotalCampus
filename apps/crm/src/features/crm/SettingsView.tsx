import { Phone, MessageCircle, Mail, Settings2 } from 'lucide-react'
import { Avatar } from '@campus/ui'
import type { CRMModel } from './useCRM'

export function SettingsView({ model }: { model: CRMModel }) {
  const { data, crm, admin, tab, owner, edit, remove, group } = model
  return (
    <>
      {!admin && <p className="crm-hint">Only administrators can change these settings.</p>}
      {tab === 'Connectors' && (
        <>
          <div className="connections">
            {crm.connections.map((p, i) => {
              const Icon = [Mail, MessageCircle, Phone, Phone][i]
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
                        'Connect counsellors to guardians and keep a call log.',
                      ][i]
                    }
                  </p>
                  <div className="flex">
                    <small>
                      {i > 1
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
          <div className="crm-hint">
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
              <span className="badge s1">{t.channel}</span>
              {admin && (
                <>
                  {edit({ kind: 'template', key: t.id })}
                  {remove({ action: 'removeTemplate', id: t.id })}
                </>
              )}
            </div>
          )),
          'No templates yet.',
        )}
      {tab === 'Fields' &&
        group(
          crm.fields.map((f) => (
            <div className="entry" key={f}>
              <b>{f}</b>
              <small>Contact · Text</small>
            </div>
          )),
          'No custom contact fields yet.',
        )}
      {tab === 'Rules' &&
        group(
          crm.rules.map((r) => (
            <div key={r.source} className="entry">
              <div className="cell">
                <b>
                  {r.source} → {owner(r.owner)}
                </b>
                <small>Respond within {r.hours} hours</small>
              </div>
              {r.task && (
                <span>
                  {r.trigger_stage} → {r.task}
                </span>
              )}
              {admin && (
                <>
                  {edit({ kind: 'rule', key: r.source })}
                  {remove({ action: 'removeRule', source: r.source })}
                </>
              )}
            </div>
          )),
          'New leads default to the school administrator with a 24-hour deadline.',
        )}
      {tab === 'Team' &&
        group(
          crm.team.map((t) => (
            <div className="entry" key={t.login}>
              <Avatar name={t.name} />
              <div className="cell">
                <b>{t.name}</b>
                <small>{t.login}</small>
              </div>
              <span className="badge s0">
                {t.profiles?.map((r) => (r === 'Admin' ? 'School admin' : r)).join(' · ') || t.role}
              </span>
              <span>{t.active ? 'Active' : 'Disabled'}</span>
              {data.permissions.schoolAdmin &&
                t.login !== crm.login &&
                t.login !== 'staff-' + data.school &&
                edit({ kind: 'staff', key: t.login })}
            </div>
          )),
        )}
    </>
  )
}
