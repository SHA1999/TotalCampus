import { classLabel } from '@campus/contracts'
import { Building2, Phone, MessageCircle } from 'lucide-react'
import { PersonAvatar } from '@campus/workspace/features/photos/Photos'
import { firstReply, openChannels, replyLate } from './format'
import type { CRMModel } from './useCRM'

export function ContactsView({ model }: { model: CRMModel }) {
  const { crm, data, write, tab, name, owner, go, edit, group, paged, rows, counts } = model
  const { query } = model
  const calls = openChannels(crm).includes('Call')
  const stage = (lead?: string | null) => data.enquiries.find((e) => e.id === lead)?.stage
  if (tab === 'Duplicates')
    return paged(
      crm.duplicates.map((d) => {
        const one = data.enquiries.find((e) => e.id === d.lead),
          two = data.enquiries.find((e) => e.id === d.match)
        return (
          <div className="entry" key={d.lead + d.match}>
            <div className="cell">
              <b>{one?.student}</b>
              <small>{d.reason}</small>
            </div>
            {[one, two].map(
              (e) =>
                e && (
                  <div className="cell" key={e.id}>
                    <a className="text-action" href={'/admissions?lead=' + e.id}>
                      {e.stage} · {classLabel(e.grade)}
                    </a>
                    <small>
                      {owner(crm.contacts.find((c) => c.lead === e.id)?.owner ?? '')} · added{' '}
                      {e.created.slice(0, 10)}
                    </small>
                  </div>
                ),
            )}
            {edit({ kind: 'merge', key: d.lead + '|' + d.match }, 'Merge')}
          </div>
        )
      }),
      'No possible duplicates. Leads with the same student name and the same mobile number or email show here.',
    )
  return tab === 'People'
    ? paged(
        rows(crm.contacts).map((p) => (
          <div className="entry" key={p.id}>
            <PersonAvatar name={p.name} who={'contact:' + p.id} />
            <div className="cell">
              <b>{p.name}</b>
              <small>
                {p.lead ? name(p.lead) : 'Independent contact'} · {owner(p.owner)}
              </small>
            </div>
            <div className="cell">
              {p.phone && <span>+91 {p.phone}</span>}
              <small>{p.email || 'No email'}</small>
            </div>
            <div className="cell">
              <span>{crm.orgs.find((o) => o.id === p.org)?.name || 'No organisation'}</span>
              <small className={replyLate(p, stage(p.lead)) ? 'late' : ''}>
                {firstReply(p, stage(p.lead))}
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
                  {write && calls && p.phone && (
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
          .filter((o) => (o.name + ' ' + o.city).toLowerCase().includes(query.trim().toLowerCase()))
          .map((o) => (
            <div className="entry" key={o.id}>
              <Building2 size={20} />
              <div className="cell">
                <b>{o.name}</b>
                <small>{o.website}</small>
              </div>
              <span>{o.city}</span>
              <small>{counts[o.id] ?? 0} contacts</small>
              {edit({ kind: 'org', key: o.id })}
            </div>
          )),
        'No organisations. Add a partner school or referral agency.',
      )
}
