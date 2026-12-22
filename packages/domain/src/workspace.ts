import { sql, type Tx } from '@campus/database'
import { type Workspace } from '@campus/contracts'
import { member } from './base'
import { dashboard } from './dashboard'
import { photoLinks } from './photos'

export async function workspace(tx: Tx): Promise<Workspace> {
  const [meta] = (
    await tx.execute(sql`SELECT s.id AS school,s.name,m.display_name AS operator
     FROM campus.schools s JOIN campus.memberships m ON m.school_id=s.id`)
  ).rows
  const { permissions: p, login } = await member(tx)
  const assignments =
    !p.crmRead && p.apps.includes('CRM')
      ? (
          await tx.execute(
            sql`SELECT title,due::text,done FROM campus.tasks WHERE owner=${login} ORDER BY done,due`,
          )
        ).rows
      : []
  const enquiries = !p.crmRead
    ? []
    : (
        await tx.execute(sql`SELECT e.profile,e.id,e.student,e.guardian,e.phone,c.email,c.revision AS "contactRevision",e.grade,e.source,follow_up::text AS "followUp",e.note,e.stage,e.lost_reason AS "lostReason",e.utm_source AS "utmSource",e.utm_medium AS "utmMedium",e.referred_by AS "referredBy",e.referral_reward AS "referralReward",e.version,e.created,e.updated
     FROM campus.enquiries e JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id) ORDER BY e.updated DESC,e.id`)
      ).rows
  const visible = new Set(enquiries.map((e) => e.id))
  const crm = await dashboard(tx, String(meta.school))
  const students =
    !p.roster && !p.fees && !p.lessons
      ? []
      : (
          await tx.execute(sql`SELECT a.id, x.enquiry_id AS "enquiryId", s.id AS "studentId", s.name AS student, a.grade, x.enrolled::text,
    'TC-'||lpad(x.admission_no::text,greatest(4,length(x.admission_no::text)),'0') AS "admissionNo",
    c.title AS course, coalesce(i.amount,o.amount,0)::float8 AS amount, coalesce(r.outstanding,o.outstanding,0)::float8 AS due, l.completed_at IS NOT NULL AS "lessonComplete",
    CASE WHEN p.enrolment_id IS NOT NULL THEN jsonb_build_object('sectionId',p.section_id,'roll',p.roll,'version',p.version) END AS placement,
    CASE WHEN ${p.roster} THEN (
      SELECT jsonb_agg(jsonb_build_object('id',h.id,'year',h.year,'grade',h.grade,'kind',h.kind,'active',h.active,
        'sectionId',q.section_id,'roll',q.roll) ORDER BY h.year DESC NULLS LAST,h.created DESC,h.id)
      FROM campus.annual_enrolments h LEFT JOIN campus.placements q ON (q.school_id,q.enrolment_id)=(h.school_id,h.id)
      WHERE (h.school_id,h.student_id)=(a.school_id,a.student_id)
    ) END AS history
    FROM campus.annual_enrolments a JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
    JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
    JOIN campus.courses c ON (c.school_id,c.grade)=(a.school_id,a.grade)
    LEFT JOIN campus.invoices i ON (i.school_id,i.enrolment_id)=(x.school_id,x.id)
    LEFT JOIN LATERAL (SELECT outstanding FROM campus.fee_balances b
      WHERE (b.school_id,b.admission_id)=(x.school_id,x.id) OFFSET 0) r ON true
    -- Students admitted through online onboarding have no demo invoice; their admission bill comes from a fee plan.
    LEFT JOIN LATERAL (SELECT sum(b.amount) AS amount,sum(b.outstanding) AS outstanding FROM campus.fee_balances b
      WHERE i.enrolment_id IS NULL AND (b.school_id,b.student_id)=(s.school_id,s.id) AND NOT b.cancelled OFFSET 0) o ON true
    LEFT JOIN campus.lesson_completions l ON (l.school_id,l.enrolment_id)=(a.school_id,a.id)
    LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
    WHERE a.active ORDER BY x.admission_no DESC`)
        ).rows
  const sections = p.roster
    ? (
        await tx.execute(
          sql`SELECT id,year,grade,name,capacity FROM campus.sections ORDER BY year DESC,grade,name,id`,
        )
      ).rows
    : []
  return {
    ...meta,
    permissions: p,
    assignments,
    enquiries,
    sections,
    students: students.map(
      ({ amount, due, lessonComplete, enquiryId, placement, studentId, history, ...student }) => ({
        ...student,
        ...(p.crmRead && visible.has(enquiryId) ? { enquiryId } : {}),
        ...(p.fees ? { amount, due, paid: due === 0 } : {}),
        ...(p.lessons ? { lessonComplete } : {}),
        ...(p.roster && placement ? { placement } : {}),
        ...(p.roster ? { studentId, history } : {}),
      }),
    ),
    crm,
    photos: await photoLinks(tx),
  } as unknown as Workspace
}
