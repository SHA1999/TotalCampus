import { classTitle, type CertificateStudent } from '@campus/contracts'
import { IdCard as Card } from '@campus/workspace/features/forms/IdCard'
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
  return (
    <Card
      who={'student:' + student.id}
      name={student.name}
      school={school}
      title={'Student identity card ' + year}
      facts={[
        ['Admission', student.admissionNo],
        ['Class', classOf(student) + (student.roll ? `, roll ${student.roll}` : '')],
        ['Born', student.birthDate && pretty(student.birthDate, true)],
        ['Contact', student.guardianPhone],
      ]}
    />
  )
}
