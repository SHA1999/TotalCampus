import type { ReplyModel } from './useReply'

// The words of this one reply. The school's own answers stay as they are in CRM settings.
export function ReplyWording({ model }: { model: ReplyModel }) {
  return (
    <>
      <label className="full">
        Subject
        <input
          required
          minLength={3}
          maxLength={140}
          value={model.subject}
          onChange={(e) => model.setSubject(e.target.value)}
        />
      </label>
      <label className="full">
        Opening
        <textarea
          rows={4}
          maxLength={1000}
          value={model.opening}
          onChange={(e) => model.setOpening(e.target.value)}
        />
      </label>
      {model.answers.map((a) => (
        <label className="full" key={a.topic}>
          {a.topic}
          <textarea
            required
            minLength={3}
            maxLength={1500}
            rows={Math.min(10, a.text.split('\n').length + 2)}
            value={a.text}
            onChange={(e) => model.setText(a.topic, e.target.value)}
          />
        </label>
      ))}
      <small className="full muted">
        This changes only this reply. Fees, documents and the application link are filled in by the
        system.
      </small>
    </>
  )
}
