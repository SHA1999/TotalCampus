import { dealStages } from '@campus/contracts'
import { MessageCircle } from 'lucide-react'
import { pretty } from '@campus/workspace/lib/format'
import { price, contains } from './format'
import type { CRMModel } from './useCRM'

export function DealsView({ model }: { model: CRMModel }) {
  const { crm, query, name, go, who, edit } = model
  return (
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
                <a className="text-action" href={'/admissions?lead=' + d.lead}>
                  {name(d.lead)}
                </a>
                {stage === 'Won' &&
                  (model.data.enquiries.find((e) => e.id === d.lead)?.stage === 'Admitted' ? (
                    <small>Admitted</small>
                  ) : (
                    <a className="text-action" href={'/admissions?lead=' + d.lead}>
                      Review admission →
                    </a>
                  ))}
                <strong>{price(d.amount)}</strong>
                <small>
                  {pretty(d.due)} · {d.probability}%
                </small>
                {stage === 'Lost' && <p>{d.reason}</p>}
                <div className="flex">
                  {edit({ kind: 'deal', key: d.id }, 'Edit deal')}
                  <button aria-label="Open inbox" className="icon push" onClick={() => go(d.lead)}>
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
  )
}
