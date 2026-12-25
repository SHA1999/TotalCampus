import { dealStages } from '@campus/contracts'
import { MessageCircle } from 'lucide-react'
import { pretty } from '@campus/workspace/lib/format'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { price } from './format'
import type { CRMModel } from './useCRM'

export function DealsView({ model }: { model: CRMModel }) {
  const { crm, name, go, edit, rows, counts, amounts, more, loaded, loadError } = model
  if (!loaded) return loadError ? null : <LoadingPanel />
  const deals = rows(crm.deals)
  const admitted = (lead: string) =>
    model.data.enquiries.find((e) => e.id === lead)?.stage === 'Admitted'
  return (
    <div className="pipeline">
      {dealStages.map((stage, i) => {
        const list = deals.filter((d) => d.stage === stage)
        return (
          <section key={stage}>
            <div className="flex">
              <span className={'badge s' + [0, 1, 2, 4, 3][i]}>{stage}</span>
              <small className="push">{counts[stage] ?? 0}</small>
            </div>
            <strong>{price(amounts[stage] ?? 0)}</strong>
            {list.map((d) => (
              <article className="panel" key={d.id}>
                <b>{d.title}</b>
                <a className="text-action" href={'/admissions?lead=' + d.lead}>
                  {name(d.lead)}
                </a>
                {stage === 'Won' &&
                  (admitted(d.lead) ? (
                    <small>Admitted</small>
                  ) : (
                    <a className="text-action" href={'/admissions/onboarding?case=' + d.lead}>
                      Open admission case →
                    </a>
                  ))}
                {d.amount ? (
                  <strong>{price(d.amount)}</strong>
                ) : (
                  <small>
                    {stage !== 'Won'
                      ? 'No value set'
                      : admitted(d.lead)
                        ? 'No fee asked at admission'
                        : 'Fee not worked out yet'}
                  </small>
                )}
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
            {(counts[stage] ?? 0) > list.length &&
              (more ? (
                <button className="text-action" onClick={more}>
                  Show more of {counts[stage]}
                </button>
              ) : (
                <small>Search to find the rest.</small>
              ))}
          </section>
        )
      })}
    </div>
  )
}
