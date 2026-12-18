import { useState, useEffect, useRef, type ReactNode } from 'react'
import {
  Building2,
  Plus,
  Phone,
  Check,
  Search,
  MessageCircle,
  Paperclip,
  Mail,
  Download,
  ChevronRight,
  Settings2,
  PhoneIncoming,
  PhoneOutgoing,
} from 'lucide-react'
import { type Workspace, type Command, type CRM, sources, dealStages } from '@campus/contracts'
import { day, Avatar, request, pretty } from './ui'
import { CRMEditor, type Modal } from './crm-editor'
import { Inbox, CallPopup, Recording, stamp, deadline, leadName, operator } from './inbox'

export const crmPages = [
  'Inbox',
  'Contacts',
  'Deals',
  'Tasks',
  'Calls',
  'Reports',
  'CRM settings',
] as const
type Page = (typeof crmPages)[number]
const descriptions = [
  'Conversations and files for each admission enquiry.',
  'Guardian contacts, school partners and first-response deadlines.',
  'Track opportunities and forecast enrolment revenue.',
  'Plan work, assign owners and follow up on deadlines.',
  'Review calls, durations and private recordings.',
  'Monitor the admissions funnel and team performance.',
  'Manage connectors, templates, rules and school access.',
]
const price = (amount: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount / 100)
const contains = (s: string, q: string) => s.toLowerCase().includes(q.trim().toLowerCase())
function Tabs({
  values,
  value,
  select,
}: {
  values: readonly string[]
  value: string
  select: (s: string) => void
}) {
  return (
    <div className="flex tabs">
      {values.map((v) => (
        <button key={v} aria-pressed={value === v} onClick={() => select(v)}>
          {v}
        </button>
      ))}
    </div>
  )
}
function csv(data: Workspace) {
  const rows = [
    ['Student', 'Guardian', 'Source', 'Stage', 'Owner', 'Response SLA', 'Deals INR', 'Open tasks'],
    ...data.enquiries.map((e) => {
      const c = data.crm.contacts.find((x) => x.lead === e.id)!
      return [
        e.student,
        e.guardian,
        e.source,
        e.stage,
        operator(data, c.owner),
        deadline(c),
        String(
          data.crm.deals.filter((d) => d.lead === e.id).reduce((v, d) => v + d.amount, 0) / 100,
        ),
        String(data.crm.tasks.filter((t) => t.lead === e.id && !t.done).length),
      ]
    }),
  ]
  const text = rows
    .map((row) =>
      row
        .map((s) => '"' + (/^[=+@\-\t\r]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"')
        .join(','),
    )
    .join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }))
  link.download = data.school + '-admissions.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 3000)
}
function Reports({ data }: { data: Workspace }) {
  const { crm, enquiries } = data
  const leads = crm.contacts.filter((c) => c.lead)
  const open = crm.deals.filter((d) => !['Won', 'Lost'].includes(d.stage))
  const won = crm.deals.filter((d) => d.stage === 'Won')
  const responded = leads.filter((c) => c.responded)
  const admitted = enquiries.filter((e) => e.stage === 'Admitted').length
  const calls = crm.log.filter((i) => i.channel === 'Call')
  const met = responded.filter((c) => c.responded! <= c.deadline!).length
  function bars(title: string, values: [string, number][], base?: number) {
    const peak = base || Math.max(1, ...values.map((v) => v[1]))
    return (
      <article className="panel">
        <h3>{title}</h3>
        {values.map(([name, value]) => (
          <div className="barline" key={name}>
            <span>{name}</span>
            <div>
              <i style={{ width: (100 * value) / peak + '%' }} />
            </div>
            <b>{value}</b>
          </div>
        ))}
      </article>
    )
  }
  return (
    <div className="reports">
      <div className="stats">
        {[
          ['Admission rate', Math.round((100 * admitted) / Math.max(1, enquiries.length)) + '%'],
          ['Open pipeline', price(open.reduce((v, d) => v + d.amount, 0))],
          [
            'Weighted forecast',
            price(open.reduce((v, d) => v + (d.amount * d.probability) / 100, 0)),
          ],
          ['Won value', price(won.reduce((v, d) => v + d.amount, 0))],
        ].map(([name, value]) => (
          <div className="panel" key={name}>
            <small>{name}</small>
            <b>{value}</b>
          </div>
        ))}
      </div>
      {bars(
        'Enquiries by source',
        sources.map((s) => [s, enquiries.filter((e) => e.source === s).length]),
      )}
      {bars(
        'Deal stages',
        dealStages.map((s) => [s, crm.deals.filter((d) => d.stage === s).length]),
      )}
      {bars(
        'First response',
        [
          ['On time', met],
          ['Late', responded.length - met],
          ['Awaiting reply', leads.length - responded.length],
          ['Overdue', leads.filter((c) => deadline(c).startsWith('Overdue')).length],
        ],
        leads.length,
      )}
      {bars('Communications', [
        ['Gmail', crm.log.filter((x) => x.provider === 'Gmail').length],
        ['WhatsApp', crm.log.filter((x) => x.channel === 'WhatsApp').length],
        ['Calls', calls.length],
        ['Missed calls', calls.filter((x) => x.status === 'Missed').length],
      ])}
      {bars(
        'Enquiries by owner',
        crm.team
          .filter((m) => m.role !== 'Viewer')
          .map((m) => [m.name, leads.filter((c) => c.owner === m.login).length]),
      )}
      {bars('Team tasks', [
        ['Open', crm.tasks.filter((t) => !t.done).length],
        ['Overdue', crm.tasks.filter((t) => !t.done && t.due < day()).length],
        ['Completed', crm.tasks.filter((t) => t.done).length],
      ])}
      <p>
        All dates · India time. Forecasts use open deals and their recorded probabilities.
        Communications include simulated activity.
      </p>
    </div>
  )
}
export function CRMPage({
  page,
  data,
  token,
  refresh,
  initial,
}: {
  page: Page
  data: Workspace
  token: string
  refresh: () => Promise<void>
  initial?: string
}) {
  const { crm } = data
  const admin = crm.role === 'Admin',
    write = crm.role !== 'Viewer'
  const [modal, setModal] = useState<Modal>(),
    [query, setQuery] = useState(''),
    [notice, setNotice] = useState(''),
    [failure, setFailure] = useState('')
  const [tab, setTab] = useState(
    page === 'Contacts'
      ? 'People'
      : page === 'CRM settings'
        ? 'Connectors'
        : page === 'Tasks'
          ? 'Open'
          : 'All',
  )
  const [focus, setFocus] = useState(initial || crm.log[0]?.lead || data.enquiries[0]?.id || '')
  const [linked, setLinked] = useState<'Call' | 'Email' | undefined>()
  const [filter, setFilter] = useState('All owners')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const send = async (cmd: Command, msg?: string) => {
    if (pending.current) throw Error('A change is being saved. Try again in a moment.')
    pending.current = true
    setBusy(true)
    setFailure('')
    try {
      await request('crm', token, cmd)
      await refresh()
      if (msg) setNotice(msg)
      return true
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  function action(cmd: Command, msg?: string) {
    void send(cmd, msg).catch((e) => setFailure(e.message))
  }
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])
  const polling = crm.connections.some((c) => c.live)
  useEffect(() => {
    if (!polling) return
    const poll = setInterval(() => {
      if (!document.hidden && !pending.current) void refresh()
    }, 10000)
    return () => clearInterval(poll)
  }, [polling, refresh])
  const name = (lead: string) => leadName(data, lead)
  const owner = (id: string) => operator(data, id)
  const go = (id: string, call = false) => {
    setFocus(id)
    setLinked(call ? 'Call' : 'Email')
    setQuery('')
  }
  const who = (id: string) => filter === 'All owners' || filter === id
  const add = (kind: Modal['kind'], label: string) => (
    <button className="primary" onClick={() => setModal({ kind })}>
      <Plus size={16} />
      {label}
    </button>
  )
  const edit = (m: Modal, label = 'Edit') =>
    write && (
      <button className="text-action" onClick={() => setModal(m)}>
        {label}
      </button>
    )
  const open = (lead: string) => (
    <button className="text-action" onClick={() => go(lead)}>
      <MessageCircle size={15} />
      Open inbox
    </button>
  )
  const remove = (cmd: Command) => (
    <button
      className="text-action danger"
      onClick={() => {
        if (confirm('Remove this item?')) action(cmd, 'Removed')
      }}
    >
      Remove
    </button>
  )
  const group = (rows: ReactNode[], empty = 'No matching records') => (
    <section className="panel stack">
      {rows.length ? rows : <div className="blank">{empty}</div>}
    </section>
  )
  const inbound = crm.log.find(
    (i) => i.status === 'Incoming' && Date.now() - Date.parse(i.created) < 120000,
  )
  const call = crm.log.find(
    (l) =>
      l.channel === 'Call' && ['Connected', 'Ringing'].includes(l.status) && l.actor === crm.login,
  )
  const taskRows = crm.tasks.filter(
    (t) =>
      who(t.owner) &&
      contains(t.title + ' ' + name(t.lead) + ' ' + owner(t.owner), query) &&
      (tab === 'All' ||
        (tab === 'Completed'
          ? t.done
          : !t.done && (tab === 'Open' || (tab === 'Overdue' ? t.due < day() : t.due === day())))),
  )
  const extra = page === 'CRM settings' && admin
  const sub = linked ? 'Inbox' : page
  const count = crm.contacts.filter((c) => c.lead && deadline(c).startsWith('Overdue')).length
  return (
    <section className="crm">
      <header className="heading">
        <div>
          {linked && (
            <button className="text-action" onClick={() => setLinked(undefined)}>
              ← Back to {page}
            </button>
          )}
          <h1>{sub}</h1>
          <p>{descriptions[crmPages.indexOf(sub)]}</p>
        </div>
        {write &&
          sub === 'Contacts' &&
          (tab === 'People' ? add('contact', 'New contact') : add('org', 'New organisation'))}
        {write && sub === 'Tasks' && add('task', 'New task')}
        {write && sub === 'Deals' && add('deal', 'New deal')}
        {sub === 'Reports' && admin && (
          <button className="secondary" onClick={() => csv(data)}>
            <Download size={16} />
            Export CSV
          </button>
        )}
        {sub === 'Inbox' &&
          admin &&
          crm.connections.some((c) => c.provider === 'Gmail' && c.live && c.enabled) && (
            <button
              className="secondary"
              onClick={async () => {
                try {
                  const r = await request<{ imported: number; checked: number }>(
                    'gmail/sync',
                    token,
                    {},
                  )
                  await refresh()
                  setNotice('Imported ' + r.imported + ' of ' + r.checked + ' messages')
                } catch (e) {
                  setFailure((e as Error).message)
                }
              }}
            >
              Sync Gmail
            </button>
          )}
        {extra && tab === 'Templates' && add('template', 'New template')}
        {extra && tab === 'Rules' && crm.rules.length < sources.length && add('rule', 'New rule')}
        {extra && tab === 'Fields' && add('field', 'New field')}
        {extra && tab === 'Team' && add('staff', 'New member')}
      </header>
      {failure && <div role="alert">{failure}</div>}
      {sub !== 'Reports' && (
        <div className="flex crm-bar">
          {sub === 'Contacts' && (
            <Tabs values={['People', 'Organisations']} value={tab} select={setTab} />
          )}
          {sub === 'Tasks' && (
            <Tabs
              values={['Open', 'Today', 'Overdue', 'Completed', 'All']}
              value={tab}
              select={setTab}
            />
          )}
          {sub === 'Calls' && (
            <Tabs
              values={['All', 'Inbound', 'Outbound', 'Missed', 'Recordings']}
              value={tab}
              select={setTab}
            />
          )}
          {sub === 'CRM settings' ? (
            <Tabs
              values={['Connectors', 'Templates', 'Rules', 'Fields', 'Team']}
              value={tab}
              select={setTab}
            />
          ) : (
            <label className="search">
              <Search size={16} />
              <input
                type="search"
                aria-label="Search CRM"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={'Search ' + sub.toLowerCase() + '…'}
              />
            </label>
          )}
          {((sub === 'Contacts' && tab === 'People') || sub === 'Tasks' || sub === 'Deals') && (
            <select
              aria-label="Filter owner"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option>All owners</option>
              {crm.team
                .filter((t) => t.role !== 'Viewer')
                .map((t) => (
                  <option key={t.login} value={t.login}>
                    {t.name}
                  </option>
                ))}
            </select>
          )}
          {sub === 'Inbox' && (
            <small className="push">
              {count} overdue responses · {data.enquiries.length} enquiries
            </small>
          )}
        </div>
      )}
      {sub === 'Inbox' && (
        <Inbox
          {...{
            data,
            token,
            send,
            edit: setModal,
            lead: focus,
            select: setFocus,
            query,
            initial: linked === 'Call' ? 'Call' : undefined,
          }}
        />
      )}
      {sub === 'Reports' && <Reports data={data} />}
      {sub === 'Contacts' &&
        (tab === 'People'
          ? group(
              crm.contacts
                .filter(
                  (p) =>
                    who(p.owner) &&
                    contains(
                      [
                        p.name,
                        p.phone,
                        p.email,
                        p.lead && name(p.lead),
                        ...Object.values(p.fields),
                      ].join(' '),
                      query,
                    ),
                )
                .map((p) => (
                  <div className="entry" key={p.id}>
                    <Avatar name={p.name} />
                    <div className="cell">
                      <b>{p.name}</b>
                      <small>
                        {p.lead ? name(p.lead) : 'Independent contact'} · {owner(p.owner)}
                      </small>
                    </div>
                    <div className="cell">
                      <span>+91 {p.phone}</span>
                      <small>{p.email || 'No email'}</small>
                    </div>
                    <div className="cell">
                      <span>{crm.orgs.find((o) => o.id === p.org)?.name || 'No organisation'}</span>
                      <small className={deadline(p).startsWith('Overdue') ? 'late' : ''}>
                        {deadline(p)}
                      </small>
                    </div>
                    <div className="flex">
                      {p.lead && (
                        <>
                          <button
                            aria-label={'Message ' + p.name}
                            className="icon"
                            onClick={() => go(p.lead!)}
                          >
                            <MessageCircle size={16} />
                          </button>
                          {write && (
                            <button
                              className="icon"
                              aria-label={'Call ' + p.name}
                              onClick={() => go(p.lead!, true)}
                            >
                              <Phone size={16} />
                            </button>
                          )}
                        </>
                      )}
                      {edit({ kind: 'contact', key: p.id })}
                    </div>
                  </div>
                )),
            )
          : group(
              crm.orgs
                .filter((o) => contains(o.name + ' ' + o.city, query))
                .map((o) => (
                  <div className="entry" key={o.id}>
                    <Building2 size={20} />
                    <div className="cell">
                      <b>{o.name}</b>
                      <small>{o.website}</small>
                    </div>
                    <span>{o.city}</span>
                    <small>{crm.contacts.filter((c) => c.org === o.id).length} contacts</small>
                    {edit({ kind: 'org', key: o.id })}
                  </div>
                )),
              'No organisations. Add a partner school or referral agency.',
            ))}
      {sub === 'Tasks' &&
        group(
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
        )}
      {sub === 'Deals' && (
        <div className="pipeline">
          {dealStages.map((stage, i) => {
            const list = crm.deals.filter(
              (d) =>
                d.stage === stage &&
                who(crm.contacts.find((c) => c.lead === d.lead)?.owner || '') &&
                contains(d.title + ' ' + name(d.lead), query),
            )
            return (
              <section key={stage}>
                <div className="flex">
                  <span className={'badge s' + [0, 1, 2, 4, 3][i]}>{stage}</span>
                  <small className="push">{list.length}</small>
                </div>
                <strong>{price(list.reduce((v, d) => v + d.amount, 0))}</strong>
                {list.map((d) => (
                  <article className="panel" key={d.id}>
                    <b>{d.title}</b>
                    <small>{name(d.lead)}</small>
                    <strong>{price(d.amount)}</strong>
                    <small>
                      {pretty(d.due)} · {d.probability}%
                    </small>
                    {stage === 'Lost' && <p>{d.reason}</p>}
                    <div className="flex">
                      {edit({ kind: 'deal', key: d.id }, 'Edit deal')}
                      <button
                        aria-label="Open inbox"
                        className="icon push"
                        onClick={() => go(d.lead)}
                      >
                        <MessageCircle size={16} />
                      </button>
                    </div>
                  </article>
                ))}
                {!list.length && <small>No deals</small>}
              </section>
            )
          })}
        </div>
      )}
      {sub === 'Calls' &&
        group(
          crm.log
            .filter(
              (item) =>
                item.channel === 'Call' &&
                contains(name(item.lead) + ' ' + item.provider + ' ' + item.destination, query) &&
                (tab === 'All' ||
                  tab === item.direction ||
                  tab === item.status ||
                  (tab === 'Recordings' && crm.media.some((f) => f.call_id === item.id))),
            )
            .map((item) => (
              <div key={item.id} className="entry">
                {item.direction === 'Inbound' ? (
                  <PhoneIncoming size={19} />
                ) : (
                  <PhoneOutgoing size={19} />
                )}
                <div className="cell">
                  <b>{name(item.lead)}</b>
                  <small>
                    +91 {item.destination} · {item.provider}
                  </small>
                  <small>
                    {stamp(item.created)} · {item.seconds}s
                  </small>
                  {item.body && <p>{item.body}</p>}
                </div>
                <span className="badge s1">{item.status}</span>
                <Recording {...{ item, data, token, send }} />
                {open(item.lead)}
              </div>
            )),
          'No calls here. Start a call from Contacts or the Inbox.',
        )}
      {sub === 'CRM settings' && (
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
                        <span
                          className={'badge push ' + (p.enabled ? (p.live ? 's4' : 's1') : 's3')}
                        >
                          {!p.enabled
                            ? 'Disabled'
                            : p.live
                              ? 'Live'
                              : crm.staffOnly
                                ? 'Unconfigured'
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
              'New enquiries default to the school administrator with a 24-hour deadline.',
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
                  <span className="badge s0">{t.role}</span>
                  <span>{t.active ? 'Active' : 'Disabled'}</span>
                  {admin &&
                    t.login !== crm.login &&
                    t.login !== 'staff-' + data.school &&
                    edit({ kind: 'staff', key: t.login })}
                </div>
              )),
            )}
        </>
      )}
      {modal && <CRMEditor {...{ modal, data, send, close: () => setModal(undefined) }} />}
      {inbound && (
        <button className="toast" onClick={() => go(inbound.lead)}>
          <PhoneIncoming size={18} />
          Incoming call · {name(inbound.lead)} · Open enquiry
        </button>
      )}
      {call && <CallPopup key={call.id} {...{ item: call, data, send }} />}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </section>
  )
}
