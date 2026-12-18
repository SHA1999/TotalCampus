import { sql, type Tx } from '@campus/database'
import { type Workspace } from '@campus/contracts'
import { dashboard } from './dashboard'

export async function workspace(tx: Tx): Promise<Workspace> {
  const [meta] = (
    await tx.execute(sql`SELECT s.id AS school,s.name,m.display_name AS operator
     FROM campus.schools s JOIN campus.memberships m ON m.school_id=s.id`)
  ).rows
  const enquiries = (
    await tx.execute(sql`SELECT id,student,guardian,phone,grade,source,follow_up::text AS "followUp",note,stage,version,created,updated
     FROM campus.enquiries ORDER BY updated DESC,id`)
  ).rows
  const crm = await dashboard(tx, String(meta.school))
  const students =
    crm.role !== 'Admin'
      ? []
      : (
          await tx.execute(sql`SELECT x.id, x.enquiry_id AS "enquiryId", e.student, x.grade, x.enrolled::text,
    'TC-'||lpad(x.admission_no::text,greatest(4,length(x.admission_no::text)),'0') AS "admissionNo",
    c.title AS course, i.amount, r.issued IS NOT NULL AS paid, l.completed_at IS NOT NULL AS "lessonComplete"
    FROM campus.enrolments x JOIN campus.enquiries e ON (e.school_id,e.id)=(x.school_id,x.enquiry_id)
    JOIN campus.courses c ON (c.school_id,c.grade)=(x.school_id,x.grade)
    JOIN campus.invoices i ON (i.school_id,i.enrolment_id)=(x.school_id,x.id)
    LEFT JOIN campus.receipts r ON (r.school_id,r.enrolment_id)=(x.school_id,x.id)
    LEFT JOIN campus.lesson_completions l ON (l.school_id,l.enrolment_id)=(x.school_id,x.id)
    ORDER BY x.admission_no DESC`)
        ).rows
  return {
    ...meta,
    enquiries,
    students,
    crm,
  } as unknown as Workspace
}
