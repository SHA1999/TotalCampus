import { classTitle } from '@campus/contracts'
import { Button } from '@campus/ui'
import { firstName, topicName, type Asked } from './enquiry'

// What the family's email asks about, above the box where staff would answer it by hand.
export function EnquiryStrip({
  guardian,
  asked,
  grade,
  prepare,
}: {
  guardian: string
  asked: NonNullable<Asked>
  grade: number | null
  prepare: () => void
}) {
  const { topics } = asked
  return (
    <section className="enquiry-strip" aria-label="What the email asks">
      <div>
        <b>
          {firstName(guardian)} asks about{' '}
          {topics.length === 1 ? 'one thing' : topics.length + ' things'}
          {grade ? ' for ' + classTitle(grade) : ''}
        </b>
        <ul>
          {topics.map((t) => (
            <li key={t}>{topicName(t)}</li>
          ))}
        </ul>
      </div>
      <Button type="button" onClick={prepare}>
        Prepare reply
      </Button>
    </section>
  )
}
