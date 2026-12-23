import { classTitle, type CertificateStudent } from '@campus/contracts'
import { short } from '@campus/ui'
import { usePhotoId } from '@campus/workspace/features/photos/links'
import { usePhoto } from '@campus/workspace/features/photos/usePhoto'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { pretty } from '@campus/workspace/lib/format'

export const classOf = (s: Pick<CertificateStudent, 'grade' | 'section'>) =>
  s.grade ? classTitle(s.grade) + (s.section ? ' ' + s.section : '') : 'Not placed'

export function IdCard({
  student,
  school,
  year,
}: {
  student: CertificateStudent
  school: string
  year: string
}) {
  const { token } = useWorkspace()
  const photo = usePhoto(usePhotoId('student:' + student.id, token), token)
  return (
    <article className="id-card">
      <header>
        <strong>{school}</strong>
        <small>Student identity card {year}</small>
      </header>
      <div className="id-photo" aria-hidden>
        {photo ? <img src={photo} alt="" /> : short(student.name)}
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
