import type { IdCard } from '@campus/contracts'
import { academicLabel, pretty } from '@campus/workspace/lib/format'

// The digital ID card issued when the student is activated. Print it from the browser.
export function IdCardView({ card }: { card: IdCard }) {
  return (
    <figure className="id-card" aria-label={`ID card of ${card.name}`}>
      <header>
        <b>{card.school}</b>
        <small>Student ID card · {academicLabel(card.year)}</small>
      </header>
      <strong>{card.name}</strong>
      <dl>
        <dt>Student ID</dt>
        <dd>{card.studentNumber}</dd>
        <dt>Admission</dt>
        <dd>{card.admissionNo}</dd>
        <dt>Class</dt>
        <dd>{card.grade}</dd>
        <dt>Guardian</dt>
        <dd>{card.guardianPhone}</dd>
      </dl>
      <figcaption>Issued {pretty(card.issued, true)}</figcaption>
    </figure>
  )
}
