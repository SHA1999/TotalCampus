import { mailParts } from '@campus/contracts'

// What the family wrote. The earlier email below it stays closed until someone opens it.
export function MailBody({
  body,
  subject,
  most,
}: {
  body: string
  subject: string
  most?: number
}) {
  return mailParts(body, subject).map((part, i) =>
    part.quoted ? (
      <details className="quoted" key={i}>
        <summary>Earlier email</summary>
        <p>{part.text}</p>
      </details>
    ) : (
      <p key={i}>
        {most && part.text.length > most ? part.text.slice(0, most).trimEnd() + '…' : part.text}
      </p>
    ),
  )
}
