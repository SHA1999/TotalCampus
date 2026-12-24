import { sql, type Tx } from '@campus/database'
import {
  id as validId,
  studentQuery,
  type StudentPage,
  type StudentSummary,
} from '@campus/contracts'
import { denied, member, requireAccess } from './base'

type SQL = ReturnType<typeof sql>
const admissionNo = sql`campus.admission_label(x.admission_no,s.own_admission_no)`
const current = sql`campus.annual_enrolments a JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
  JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
  JOIN campus.courses c ON (c.school_id,c.grade)=(a.school_id,a.grade)
  LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)`

async function reader(tx: Tx) {
  const { permissions: p } = await member(tx)
  if (!p.roster && !p.fees && !p.lessons) throw denied()
  return p
}

export async function listStudents(tx: Tx, input: unknown): Promise<StudentPage> {
  const p = await reader(tx)
  const f = studentQuery.parse(input)
  const conditions: SQL[] = [sql`a.active`]
  if (f.grade) conditions.push(sql`a.grade=${f.grade}`)
  // Placements are part of the roster, so other roles cannot search by them.
  if (f.section) {
    if (!p.roster) throw denied()
    conditions.push(
      f.section === 'pending' ? sql`p.enrolment_id IS NULL` : sql`p.section_id=${f.section}`,
    )
  }
  if (f.branch) {
    if (!p.roster) throw denied()
    conditions.push(sql`a.branch_id=${f.branch}`)
  }
  if (f.year) conditions.push(sql`(a.year IS NULL OR a.year=${f.year})`)
  if (f.q)
    conditions.push(
      sql`strpos(lower(concat_ws(' ',s.name,${admissionNo},c.title${p.roster ? sql`,s.id::text` : sql``})),${f.q.toLowerCase()})>0`,
    )
  const where = sql.join(conditions, sql` AND `)
  // One section reads like its register. Every other list starts with the newest admission.
  const register = f.section && f.section !== 'pending'
  const [{ total }] = (
    await tx.execute(sql`SELECT count(*)::int AS total FROM ${current} WHERE ${where}`)
  ).rows
  const { rows } = await tx.execute(sql`WITH shown AS MATERIALIZED (
      SELECT a.school_id,a.id,a.student_id,a.grade,a.branch_id,x.id AS admission,x.enquiry_id,x.enrolled,x.admission_no,s.name,c.title,
        ${admissionNo} AS number,p.section_id,p.roll,p.version,p.enrolment_id
      FROM ${current} WHERE ${where} ORDER BY ${register ? sql`p.roll` : sql`x.admission_no DESC`} LIMIT ${f.size} OFFSET ${f.page * f.size})
    SELECT a.id,a.student_id AS "studentId",a.name AS student,a.grade,a.enrolled::text,a.number AS "admissionNo",a.title AS course,a.branch_id AS "branchId",
      CASE WHEN ${p.crmRead} THEN (SELECT e.id FROM campus.enquiries e JOIN campus.contacts k ON (k.school_id,k.lead)=(e.school_id,e.id)
        WHERE (e.school_id,e.id)=(a.school_id,a.enquiry_id)) END AS "enquiryId",
      coalesce(i.amount,o.amount,0)::float8 AS amount,coalesce(r.outstanding,o.outstanding,0)::float8 AS due,
      CASE WHEN a.enrolment_id IS NOT NULL THEN jsonb_build_object('sectionId',a.section_id,'roll',a.roll,'version',a.version) END AS placement,
      CASE WHEN ${p.roster} THEN (
        SELECT jsonb_agg(jsonb_build_object('id',h.id,'year',h.year,'grade',h.grade,'kind',h.kind,'active',h.active,
          'sectionId',q.section_id,'roll',q.roll) ORDER BY h.year DESC NULLS LAST,h.created DESC,h.id)
        FROM campus.annual_enrolments h LEFT JOIN campus.placements q ON (q.school_id,q.enrolment_id)=(h.school_id,h.id)
        WHERE (h.school_id,h.student_id)=(a.school_id,a.student_id)
      ) END AS history
    FROM shown a
    LEFT JOIN campus.invoices i ON (i.school_id,i.enrolment_id)=(a.school_id,a.admission)
    LEFT JOIN LATERAL (SELECT outstanding FROM campus.fee_balances b
      WHERE (b.school_id,b.admission_id)=(a.school_id,a.admission) OFFSET 0) r ON true
    -- Students admitted through online onboarding have no demo invoice; their admission bill comes from a fee plan.
    LEFT JOIN LATERAL (SELECT sum(b.amount) AS amount,sum(b.outstanding) AS outstanding FROM campus.fee_balances b
      WHERE i.enrolment_id IS NULL AND (b.school_id,b.student_id)=(a.school_id,a.student_id) AND NOT b.cancelled OFFSET 0) o ON true
    ORDER BY ${register ? sql`a.roll` : sql`a.admission_no DESC`}`)
  return {
    total: Number(total),
    rows: rows.map(
      ({ amount, due, enquiryId, placement, studentId, history, branchId, ...student }) => ({
        ...student,
        ...(enquiryId ? { enquiryId } : {}),
        ...(p.fees ? { amount, due, paid: due === 0 } : {}),
        ...(p.roster && placement ? { placement } : {}),
        ...(p.roster ? { studentId, history, branchId } : {}),
      }),
    ) as unknown as StudentPage['rows'],
  }
}

export async function studentSummary(tx: Tx): Promise<StudentSummary> {
  const p = await reader(tx)
  const [counts] = (
    await tx.execute(sql`SELECT count(*)::int AS students,count(p.enrolment_id)::int AS placed,
      count(DISTINCT c.title)::int AS courses FROM ${current} WHERE a.active`)
  ).rows
  const summary: StudentSummary = {
    students: Number(counts.students),
    placed: p.roster ? Number(counts.placed) : 0,
    courses: Number(counts.courses),
  }
  if (!p.fees) return summary
  // The same amounts as listStudents, added up in one pass over the bills.
  const [money] = (
    await tx.execute(sql`WITH paid AS (
        SELECT school_id,bill_id,sum(amount) AS settled FROM campus.fee_payments WHERE reversal_entry IS NULL
        AND kind IN ('Payment','Concession') GROUP BY 1,2
      ), bills AS MATERIALIZED (
        SELECT b.school_id,b.admission_id,b.student_id,b.cancel_entry IS NOT NULL AS cancelled,b.amount,
          CASE WHEN b.cancel_entry IS NULL THEN b.amount-coalesce(p.settled,0) ELSE 0 END AS outstanding
        FROM campus.fee_bills b LEFT JOIN paid p ON (p.school_id,p.bill_id)=(b.school_id,b.id)
      ), others AS (
        SELECT school_id,student_id,sum(amount) AS amount,sum(outstanding) AS outstanding FROM bills WHERE NOT cancelled GROUP BY 1,2
      ), charges AS (
        SELECT coalesce(i.amount,o.amount,0) AS amount,coalesce(r.outstanding,o.outstanding,0) AS due
        FROM campus.annual_enrolments a JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
        LEFT JOIN campus.invoices i ON (i.school_id,i.enrolment_id)=(s.school_id,s.origin_enrolment_id)
        LEFT JOIN bills r ON (r.school_id,r.admission_id)=(s.school_id,s.origin_enrolment_id)
        LEFT JOIN others o ON i.enrolment_id IS NULL AND (o.school_id,o.student_id)=(s.school_id,s.id)
        WHERE a.active
      ) SELECT count(*) FILTER(WHERE due<>0)::int AS unpaid,coalesce(sum(amount),0)::float8 AS billed,
        coalesce(sum(due),0)::float8 AS due,coalesce(sum(amount) FILTER(WHERE due<>0),0)::float8 AS "unpaidFees" FROM charges`)
  ).rows
  return { ...summary, ...money }
}

// Roll numbers in use, so a form can warn before saving.
export async function sectionRolls(tx: Tx, key: string) {
  await requireAccess(tx, 'manageAcademics')
  const { rows } = await tx.execute(
    sql`SELECT enrolment_id AS id,roll FROM campus.placements WHERE section_id=${validId.parse(key)} ORDER BY roll`,
  )
  return rows as { id: string; roll: number }[]
}
