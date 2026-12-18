import { Building2, Phone, MessageCircle } from 'lucide-react'
import { Avatar } from '@campus/ui'
import { deadline, contains } from '@/features/crm/format'
import type { CRMModel } from '@/features/crm/useCRM'

export function ContactsView({ model }: { model: CRMModel }) {
  const { crm, write, query, tab, name, owner, go, who, edit, group } = model
  return tab === 'People'
    ? group(
        crm.contacts
          .filter(
            (p) =>
              who(p.owner) &&
              contains(
                [p.name, p.phone, p.email, p.lead && name(p.lead), ...Object.values(p.fields)].join(
                  ' ',
                ),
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
      )
}
