import { autoTopics, classList, classNumbers, commonTopics } from '@campus/contracts'
import type { CRMModel } from './useCRM'

const preview = (body: string) => body.replace(/\s*\n\s*/g, ' ')

// The school's own answers to what families ask, and the ones the system fills in.
export function AnswersTab({ model }: { model: CRMModel }) {
  const { crm, admin, edit, remove } = model
  const { unpriced } = crm.answering
  const missing = commonTopics.filter(
    (t) => !crm.answers.some((a) => a.topic.toLowerCase() === t.toLowerCase()),
  )
  const automatic = [
    { topic: autoTopics.open, from: 'Filled in from Application settings' },
    { topic: autoTopics.documents, from: 'Filled in from the documents each class needs' },
    {
      topic: autoTopics.fees,
      from: 'Filled in from the fee plans of the class and year',
      warning: unpriced.length
        ? unpriced.length === classNumbers.length
          ? 'No fee plans yet'
          : 'No fee plan for ' + classList(unpriced)
        : '',
    },
  ]
  return (
    <div className="settings-stack">
      <div className="section-head">
        <div>
          <h3>Answers to enquiries</h3>
          <p className="muted">Write each answer once. Staff add it to a reply with one tick.</p>
        </div>
      </div>
      <section className="panel stack" aria-label="Answers to enquiries">
        {crm.answers.map((a) => (
          <div key={a.id} className="entry answer-row">
            <b>{a.topic}</b>
            <span className="answer-text">{preview(a.body)}</span>
            <small>{a.grades.length ? classList(a.grades) : 'All classes'}</small>
            <div className="entry-actions">
              {admin && (
                <>
                  {edit({ kind: 'answer', key: a.id })}
                  {remove({ action: 'removeEnquiryAnswer', id: a.id })}
                </>
              )}
            </div>
          </div>
        ))}
        {missing.map((topic) => (
          <div key={topic} className="entry answer-row">
            <b>{topic}</b>
            <span className="muted">No answer yet</span>
            <small />
            <div className="entry-actions">
              {admin && edit({ kind: 'answer', topic }, 'Write answer')}
            </div>
          </div>
        ))}
        {automatic.map((a) => (
          <div key={a.topic} className="entry answer-row">
            <b>{a.topic}</b>
            <span className="muted">{a.from}</span>
            <span className={'badge ' + (a.warning ? 's2' : 's4')}>{a.warning || 'Automatic'}</span>
            <div />
          </div>
        ))}
      </section>
    </div>
  )
}
