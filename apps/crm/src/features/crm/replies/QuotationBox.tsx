import { Checkbox, DatePicker } from '@campus/ui'
import { day } from '@campus/workspace/lib/format'
import { price } from '../format'
import type { ReplyModel } from './useReply'

// The amounts come from the fee plans. Staff choose the concession and how long the offer stands.
export function QuotationBox({ model }: { model: ReplyModel }) {
  const { draft, admission, off } = model
  if (!draft) return null
  const { limit } = draft
  const most = limit === null ? admission : Math.min(admission, limit)
  return (
    <section className="reply-quotation" aria-label="Quotation">
      <h3>Quotation</h3>
      <div className="reply-class">
        {most > 0 && (
          <label>
            Concession (₹)
            <input
              type="number"
              min={0}
              max={most / 100}
              step="0.01"
              inputMode="decimal"
              value={model.concession}
              onChange={(e) => model.setConcession(e.target.value)}
            />
          </label>
        )}
        <DatePicker
          label="Valid until"
          name="validUntil"
          today={day()}
          required
          defaultValue={model.validUntil}
          onChange={model.setValidUntil}
        />
      </div>
      {off > 0 && (
        <label>
          Reason for the concession
          <input
            required
            maxLength={80}
            placeholder="Early admission"
            value={model.reason}
            onChange={(e) => model.setReason(e.target.value)}
          />
        </label>
      )}
      {admission > 0 && limit !== null && limit < admission && (
        <small className="muted">
          {limit
            ? `You can take off up to ${price(limit)}. A CRM Manager can give more.`
            : 'Ask a CRM Manager if the family should get a concession.'}
        </small>
      )}
      {draft.branchMissing && (
        <small className="late">
          Fees of a single branch are left out, because this lead has no branch yet. Choose it in
          Edit lead.
        </small>
      )}
      <dl>
        {draft.plans.map((p) => (
          <div key={p.id}>
            <dt>
              {draft.plans.length > 1 ? (
                <label className="check">
                  <Checkbox
                    checked={!model.skipped.includes(p.id)}
                    // A quotation needs one plan at least.
                    disabled={
                      !model.skipped.includes(p.id) &&
                      model.skipped.length === draft.plans.length - 1
                    }
                    onCheckedChange={(v) => model.skip(p.id, v === true)}
                  />
                  {p.name}
                </label>
              ) : (
                p.name
              )}
            </dt>
            <dd>{price(p.total)}</dd>
          </div>
        ))}
        {off > 0 && (
          <div>
            <dt>Concession</dt>
            <dd>−{price(off)}</dd>
          </div>
        )}
        <div className="reply-total">
          <dt>Total</dt>
          <dd>{price(model.total)}</dd>
        </div>
      </dl>
    </section>
  )
}
