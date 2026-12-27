'use client'
import { createPortal } from 'react-dom'
import { classTitle, type Certificate, type CertificateStudent } from '@campus/contracts'
import { Letterhead } from '@campus/workspace/features/forms/Letterhead'
import { usePrint } from '@campus/workspace/features/forms/usePrint'
import { pretty } from '@campus/workspace/lib/format'
import { IdCard } from './IdCard'
import { familyLine } from './familyLine'

const long = (date: string) =>
  new Date(date).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })

const parentLine = (name: string | null) =>
  name === '' ? 'Not available' : (name ?? 'Not recorded')

function CertificateText({ c }: { c: Certificate }) {
  const d = c.details
  const klass = d.grade ? classTitle(d.grade) + (d.section ? ', section ' + d.section : '') : ''
  // Certificates issued earlier keep the names they were issued with.
  const earlier = d.guardians?.length ? d.guardians.join(', ') : 'not recorded'
  const family = d.names ? familyLine(d.names, d.gender) : 'child of ' + earlier
  if (c.kind === 'Bonafide')
    return (
      <>
        <h2>Bonafide certificate</h2>
        <p>
          This is to certify that <strong>{d.student}</strong>, admission number {d.admissionNo},
          {family && ` ${family},`} is a bonafide student of this school
          {klass && <>, studying in {klass}</>}
          {d.year && <> in the academic year {d.year}</>}.
          {d.birthDate && <> The date of birth in our records is {long(d.birthDate)}.</>}
        </p>
        {c.purpose && <p>This certificate is issued for: {c.purpose}.</p>}
      </>
    )
  return (
    <>
      <h2>Transfer certificate</h2>
      <dl>
        <dt>Name of student</dt>
        <dd>{d.student}</dd>
        <dt>Admission number</dt>
        <dd>{d.admissionNo}</dd>
        {d.names ? (
          <>
            {d.names.father !== undefined && (
              <>
                <dt>Father’s name</dt>
                <dd>{parentLine(d.names.father)}</dd>
              </>
            )}
            {d.names.mother !== undefined && (
              <>
                <dt>Mother’s name</dt>
                <dd>{parentLine(d.names.mother)}</dd>
              </>
            )}
            {d.names.guardian && (
              <>
                <dt>Guardian</dt>
                <dd>
                  {d.names.guardian.name} ({d.names.guardian.relationship})
                </dd>
              </>
            )}
          </>
        ) : (
          <>
            <dt>Parent or guardian</dt>
            <dd>{earlier}</dd>
          </>
        )}
        <dt>Date of birth</dt>
        <dd>{d.birthDate ? long(d.birthDate) : 'Not recorded'}</dd>
        <dt>Date of admission</dt>
        <dd>{long(d.admitted)}</dd>
        <dt>Class last studied</dt>
        <dd>{klass || 'Not recorded'}</dd>
        <dt>Date of leaving</dt>
        <dd>{d.leftOn ? long(d.leftOn) : ''}</dd>
        <dt>Reason for leaving</dt>
        <dd>{d.reason}</dd>
        <dt>Conduct</dt>
        <dd>{d.conduct}</dd>
        <dt>Fees</dt>
        <dd>All dues paid</dd>
        {c.purpose && (
          <>
            <dt>Joining</dt>
            <dd>{c.purpose}</dd>
          </>
        )}
      </dl>
    </>
  )
}

export function PrintSheet({
  certificates,
  cards,
  school,
  year,
  done,
}: {
  certificates?: Certificate[]
  cards?: CertificateStudent[]
  school: string
  year: string
  done: () => void
}) {
  usePrint(done)
  return createPortal(
    <section className="receipt-sheet" aria-label="Printable certificates">
      {certificates?.map((c) => (
        <article className="certificate-page" key={c.id}>
          <Letterhead />
          <p className="certificate-serial">
            No. {c.serial} · Issued {pretty(c.issued, true)}
          </p>
          <CertificateText c={c} />
          <div className="report-signatures certificate-signatures">
            <span>Class teacher</span>
            <span>Principal</span>
          </div>
        </article>
      ))}
      {cards && (
        <div className="id-sheet">
          {cards.map((s) => (
            <IdCard key={s.id} student={s} school={school} year={year} />
          ))}
        </div>
      )}
    </section>,
    document.body,
  )
}
