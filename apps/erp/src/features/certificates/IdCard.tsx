import { grades, type CertificateStudent } from '@campus/contracts'
import { pretty } from '@campus/workspace/lib/format'

export const classOf = (s: Pick<CertificateStudent, 'grade' | 'section'>) =>
  s.grade ? grades[s.grade - 1] + (s.section ? ' ' + s.section : '') : 'Not placed'

export function IdCard({
  student,
  school,
  year,
}: {
  student: CertificateStudent
  school: string
  year: string
}) {
  return (
    <article className="id-card">
      <header>
        <strong>{school}</strong>
        <small>Student identity card {year}</small>
      </header>
      <div className="id-photo" aria-hidden>
        {student.name
          .split(' ')
          .map((w) => w[0])
          .slice(0, 2)
          .join('')}
      </div>
      <dl>
        <dt>Name</dt>
        <dd>{student.name}</dd>
        <dt>Admission</dt>
        <dd>{student.admissionNo}</dd>
        <dt>Class</dt>
        <dd>
          {classOf(student)}
          {student.roll && `, roll ${student.roll}`}
        </dd>
        {student.birthDate && (
          <>
            <dt>Born</dt>
            <dd>{pretty(student.birthDate, true)}</dd>
          </>
        )}
        {student.guardianPhone && (
          <>
            <dt>Contact</dt>
            <dd>{student.guardianPhone}</dd>
          </>
        )}
      </dl>
    </article>
  )
}
