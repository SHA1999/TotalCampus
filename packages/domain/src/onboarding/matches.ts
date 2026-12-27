// Is this child already here, and is this parent already known? Likely matches become questions on the
// case. The rules for what is likely are in the database (072), so every caller compares the same way.
import type {
  CaseMatch,
  FamilyApplication,
  FamilyLookup,
  KnownParent,
  OnboardingAction,
  ParentNames,
} from '@campus/contracts'
import { classTitle, findFamily } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, Problem } from '../base'
import { fiscalLabel } from '../ledger'
import type { CaseRow } from './common'

type Form = FamilyApplication['guardians'][number]
type Wanted = {
  kind: 'Student' | 'Parent'
  target: string
  student: string | null
  case: string | null
  guardian: string | null
  phone: string
  facts: string[]
  compared: Record<string, unknown>
  // The answer, and why, when nobody has to be asked.
  known?: { answer: string; note: string }
}
type Row = {
  id: string
  kind: 'Student' | 'Parent'
  target: string
  student_id: string | null
  guardian_id: string | null
  phone: string
  answer: string | null
  compared: Record<string, unknown>
}

export const formOf = (c: CaseRow) => c.submitted as unknown as FamilyApplication
export const mainGuardian = (c: CaseRow) => {
  const { guardians } = formOf(c)
  return guardians.find((g) => g.phone === c.phone) ?? guardians[0]
}
// Two parents may give one number. It belongs to the first of them, so one record holds it.
const byPhone = (c: CaseRow) => {
  const main = mainGuardian(c)
  const out = new Map<string, Form>([[main.phone, main]])
  for (const g of formOf(c).guardians) if (!out.has(g.phone)) out.set(g.phone, g)
  return [...out.values()]
}

// Everything that adds a student compares and saves behind this lock, so two people who add the same
// family at once can not miss each other.
export const lockMatching = (tx: Tx) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(72,hashtext(campus.school_ctx()))`)

type Parent = { id: string; name: string; login: boolean; children: KnownParent['children'] }
export async function parentsByPhone(tx: Tx, phone: string, name = '') {
  const { rows } = await tx.execute(sql`SELECT id,name,alike,login,children
    FROM campus.parents_by_phone(${phone},${name})
    ORDER BY alike DESC,login DESC,jsonb_array_length(children) DESC,name,id`)
  return rows as unknown as (Parent & { alike: boolean })[]
}

async function wanted(tx: Tx, c: CaseRow): Promise<Wanted[]> {
  const form = formOf(c)
  const phones = [...new Set(form.guardians.map((g) => g.phone))].sort()
  const { name, birthDate } = form.student
  const out: Wanted[] = []
  const { rows } = await tx.execute(sql`SELECT student_id,case_id,facts
    FROM campus.same_child(${c.id}::uuid,${name},${birthDate}::date,${sql.param(phones)}::text[])`)
  for (const r of rows) {
    const student = r.student_id ? String(r.student_id) : null
    const other = r.case_id ? String(r.case_id) : null
    out.push({
      kind: 'Student',
      target: other ?? student!,
      student,
      case: other,
      guardian: null,
      phone: '',
      facts: r.facts as string[],
      compared: { name, birthDate, phones, facts: r.facts },
    })
  }
  const [lead] = (
    await tx.execute(sql`SELECT known_parent FROM campus.enquiries WHERE id=${c.lead_id}`)
  ).rows
  for (const g of byPhone(c)) {
    const [best] = await parentsByPhone(tx, g.phone, g.name)
    if (!best) continue
    const back =
      c.returning_student && best.children.some((child) => child.id === c.returning_student)
    // Two facts agree: the name, and somebody or something that vouches for the number.
    const note = !best.alike
      ? ''
      : lead?.known_parent === best.id
        ? 'Staff chose this parent when the number was entered.'
        : c.phone_proved === g.phone
          ? 'The name matches and the family proved the number with a code.'
          : back
            ? ownParent
            : ''
    out.push({
      kind: 'Parent',
      target: best.id,
      student: null,
      case: null,
      guardian: best.id,
      phone: g.phone,
      facts: [await nameFact(tx, best.name, g.name), 'Same mobile number'],
      compared: { name: g.name, phone: g.phone, parent: best.name },
      ...(note ? { known: { answer: 'Same parent', note } } : {}),
    })
  }
  return out
}
async function nameFact(tx: Tx, a: string, b: string) {
  const [r] = (
    await tx.execute(
      sql`SELECT CASE WHEN campus.same_name(${a},${b}) THEN 'Same name' WHEN campus.like_name(${a},${b}) THEN 'Similar name' ELSE 'Different name' END AS fact`,
    )
  ).rows
  return String(r.fact)
}

const stable = (value: unknown): string =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as object).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  )
const unanswered = sql`(answer IS NULL OR answer='Not related')`

// Compares the case with everybody the school knows now. A question keeps its answer until what was
// compared changes. "asked" says that staff have not seen some of the open questions yet.
export async function refreshMatches(tx: Tx, c: CaseRow) {
  if (!c.submitted) return { open: 0, asked: false }
  await lockMatching(tx)
  const now = await wanted(tx, c)
  const { rows } = await tx.execute(sql`SELECT id,kind,target,phone,answer,compared
    FROM campus.onboarding_matches WHERE onboarding_id=${c.id}`)
  const old = rows as unknown as Row[]
  const key = (m: { kind: string; target: string; phone: string }) =>
    `${m.kind}:${m.target}:${m.phone}`
  const had = new Map(old.map((m) => [key(m), m]))
  let asked = false
  for (const m of now) {
    const before = had.get(key(m))
    had.delete(key(m))
    const same = before && stable(before.compared) === stable(m.compared)
    if (same && (before.answer || !m.known)) {
      // The other case may have made its student since.
      if (m.student)
        await tx.execute(sql`UPDATE campus.onboarding_matches SET student_id=${m.student}
          WHERE id=${before.id} AND student_id IS NULL`)
      continue
    }
    if (!m.known) asked = true
    const by = m.known ? sql`campus.user_ctx()` : sql`NULL`
    await tx.execute(sql`INSERT INTO campus.onboarding_matches(school_id,onboarding_id,kind,target,student_id,case_id,guardian_id,
        phone,facts,compared,answer,answered_by,answered,note)
      VALUES(campus.school_ctx(),${c.id},${m.kind},${m.target},${m.student},${m.case},${m.guardian},${m.phone},
        ${sql.param(m.facts)}::text[],${JSON.stringify(m.compared)}::jsonb,${m.known?.answer ?? null},${by},
        ${m.known ? sql`now()` : sql`NULL`},${m.known?.note ?? ''})
      ON CONFLICT(school_id,onboarding_id,kind,target,phone) DO UPDATE SET student_id=excluded.student_id,case_id=excluded.case_id,
        facts=excluded.facts,compared=excluded.compared,answer=excluded.answer,answered_by=excluded.answered_by,
        answered=excluded.answered,note=excluded.note`)
    if (before?.answer === 'Same child') await comesBack(tx, c, null)
  }
  for (const m of had.values()) {
    await tx.execute(sql`DELETE FROM campus.onboarding_matches WHERE id=${m.id}`)
    if (m.answer === 'Same child') await comesBack(tx, c, null)
  }
  const [{ open }] = (
    await tx.execute(sql`SELECT count(*)::int AS open FROM campus.onboarding_matches
      WHERE onboarding_id=${c.id} AND ${unanswered}`)
  ).rows
  return { open: Number(open), asked }
}
// The answer given for a parent of a child who comes back. It ends with that decision.
const ownParent = 'Already a parent of this student.'
async function comesBack(tx: Tx, c: CaseRow, student: string | null) {
  if (!student)
    await tx.execute(sql`UPDATE campus.onboarding_matches SET answer=NULL,answered_by=NULL,answered=NULL,note=''
      WHERE onboarding_id=${c.id} AND kind='Parent' AND note=${ownParent}`)
  await tx.execute(
    sql`UPDATE campus.onboardings SET returning_student=${student}::uuid WHERE id=${c.id}`,
  )
  c.returning_student = student
}

const say = (n: number) => (n === 1 ? 'a question' : `${n} questions`)
export const questions = (n: number) =>
  `There ${n === 1 ? 'is' : 'are'} ${say(n)} about this family to answer.`

// The questions of a case, with who each one is about.
export async function caseMatches(tx: Tx, id: string): Promise<CaseMatch[]> {
  const { rows } =
    await tx.execute(sql`SELECT m.id,m.kind,m.phone,m.facts,m.answer,m.note,m.compared,m.answered::text,
      u.display_name AS "answeredBy",m.guardian_id,t.name,t.number,t.reference,t.grade,t.section,t.branch,t."left"::text,
      coalesce(t.closed,false) AS closed,g.name AS parent,g.children
    FROM campus.onboarding_matches m LEFT JOIN campus.memberships u ON (u.school_id,u.user_id)=(m.school_id,m.answered_by)
    LEFT JOIN LATERAL campus.match_target(m.student_id,m.case_id) t ON m.kind='Student'
    LEFT JOIN LATERAL (SELECT p.name,p.children FROM campus.parents_by_phone(m.phone,'') p WHERE p.id=m.guardian_id) g ON m.kind='Parent'
    WHERE m.onboarding_id=${id} ORDER BY m.kind DESC,m.created,m.phone,t.name,m.id`)
  return rows
    .filter((r) => (r.kind === 'Parent' ? r.parent : !r.closed))
    .map((r) => {
      const common = {
        id: String(r.id),
        facts: r.facts as string[],
        answer: r.answer,
        answeredBy: r.answeredBy,
        note: String(r.note),
      }
      return (
        r.kind === 'Parent'
          ? {
              ...common,
              kind: 'Parent',
              name: r.parent,
              phone: r.phone,
              given: (r.compared as { name: string }).name,
              children: r.children,
            }
          : {
              ...common,
              kind: 'Student',
              name: r.name,
              number: r.number,
              reference: r.reference,
              grade: r.grade,
              section: r.section,
              branch: r.branch,
              left: r.left,
            }
      ) as CaseMatch
    })
}

export type Answer = Extract<OnboardingAction, { action: 'answer_match' }>
// Saves an answer. A child who is already here ends the case, which the caller does with "end".
export async function answerMatch(tx: Tx, c: CaseRow, a: Answer, manager: boolean) {
  const [m] = (
    await tx.execute(sql`SELECT m.kind,m.student_id,t.name,t.number,t.reference,t.grade,t."left"
      FROM campus.onboarding_matches m LEFT JOIN LATERAL campus.match_target(m.student_id,m.case_id) t ON m.kind='Student'
      WHERE m.id=${a.match} AND m.onboarding_id=${c.id}`)
  ).rows
  if (!m) throw new Problem(409, 'This question is out of date. Refresh the case.')
  const allowed = {
    Student: ['Different child', 'Same child'],
    Parent: ['Same parent', 'Same family', 'Not related'],
  }[m.kind as 'Student' | 'Parent']
  if (!allowed.includes(a.answer)) throw new Problem(400, 'Choose one of the answers.')
  if (m.kind === 'Student' && !manager)
    throw new Problem(403, 'A CRM Manager or Admin decides whether it is the same child.')
  const who = [m.name, m.number || m.reference].filter(Boolean).join(', ')
  const back = a.answer === 'Same child' && !!m.left
  if (back) {
    const student = String(m.student_id)
    const [last] = (
      await tx.execute(sql`SELECT grade,year FROM campus.last_class(${student}::uuid)`)
    ).rows
    if (Number(last?.year) > c.year || (Number(last?.year) === c.year && last.grade !== c.grade))
      throw new Problem(
        409,
        `${m.name} was in ${classTitle(Number(last.grade))} in ${fiscalLabel(Number(last.year))}. Cancel this admission and admit the child again for the same class or a later year.`,
      )
    // Two cases can not bring the same child back.
    const [other] = (
      await tx.execute(sql`SELECT reference FROM campus.onboardings WHERE returning_student=${student} AND id<>${c.id}
        AND state NOT IN ('Completed','Cancelled','Rejected') LIMIT 1`)
    ).rows
    if (other) throw new Problem(409, `${other.reference} already readmits this student.`)
  }
  if (m.kind === 'Student') {
    const [was] = (
      await tx.execute(
        sql`SELECT FROM campus.onboarding_matches WHERE id=${a.match} AND answer='Same child'`,
      )
    ).rows
    if (back) await comesBack(tx, c, String(m.student_id))
    else if (was) await comesBack(tx, c, null)
  }
  await tx.execute(sql`UPDATE campus.onboarding_matches SET answer=${a.answer},answered_by=campus.user_ctx(),answered=now(),
    note=${a.note} WHERE id=${a.match}`)
  // The parents of a child who comes back are known, so nobody is asked about them.
  if (back) await refreshMatches(tx, { ...c, returning_student: String(m.student_id) })
  await tx.execute(
    sql`UPDATE campus.onboardings SET version=version+1,updated=now() WHERE id=${c.id}`,
  )
  const summary =
    m.kind === 'Parent'
      ? `Parent question answered: ${a.answer}`
      : back
        ? `Same child as ${who}, who left. The student record continues.`
        : `${a.answer}: ${who}`
  return {
    summary: summary + (a.note ? ` (${a.note})` : ''),
    end: a.answer === 'Same child' && !back ? `Already here: ${who}` : '',
  }
}

// Links the family's parents to the new student, using the records the school has for them.
export async function linkParents(tx: Tx, c: CaseRow, student: string) {
  const { rows } =
    await tx.execute(sql`SELECT phone,guardian_id,answer FROM campus.onboarding_matches
    WHERE onboarding_id=${c.id} AND kind='Parent'`)
  const known = new Map(rows.map((r) => [String(r.phone), r]))
  const revoked: string[] = []
  const link = async (guardian: string, relationship: string) => {
    await tx.execute(sql`INSERT INTO campus.student_guardians AS l(school_id,student_id,guardian_id,relationship,status)
      VALUES(campus.school_ctx(),${student},${guardian},${relationship},'Verified')
      ON CONFLICT(school_id,student_id,guardian_id) DO UPDATE SET status='Verified',version=l.version+1 WHERE l.status='Pending'`)
    // Somebody took this parent's access away before. An admission does not give it back.
    const [r] = (
      await tx.execute(sql`SELECT g.name FROM campus.student_guardians l JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
        WHERE l.student_id=${student} AND l.guardian_id=${guardian} AND l.status='Revoked'`)
    ).rows
    if (r) revoked.push(String(r.name))
  }
  const added = async (g: Form, phone: string) => {
    const [r] = (
      await tx.execute(sql`INSERT INTO campus.guardians(school_id,id,name,phone,email)
        VALUES(campus.school_ctx(),gen_random_uuid(),${g.name},${phone},${g.email}) RETURNING id`)
    ).rows
    await link(String(r.id), g.relationship)
  }
  const owners = byPhone(c)
  for (const g of formOf(c).guardians) {
    const m = known.get(g.phone)
    const first = owners.includes(g)
    if (!m) {
      // The admission itself made the main parent.
      const [made] = first
        ? (
            await tx.execute(sql`SELECT l.guardian_id FROM campus.student_guardians l
              JOIN campus.guardians x ON (x.school_id,x.id)=(l.school_id,l.guardian_id)
              WHERE l.student_id=${student} AND x.phone=${g.phone} AND x.name=${g.name} LIMIT 1`)
          ).rows
        : []
      if (made) await link(String(made.guardian_id), g.relationship)
      else await added(g, first ? g.phone : '')
      continue
    }
    if (first && m.answer === 'Same parent') {
      await link(String(m.guardian_id), g.relationship)
      continue
    }
    // Another parent of the family has this number. They are linked as they are to the other children.
    const [other] = (
      await tx.execute(sql`SELECT relationship FROM campus.student_guardians WHERE guardian_id=${m.guardian_id}
        AND student_id<>${student} AND status<>'Revoked' ORDER BY status='Verified' DESC LIMIT 1`)
    ).rows
    if (first) {
      const relationship = String(other?.relationship ?? 'Guardian')
      await link(String(m.guardian_id), relationship)
      await tx.execute(sql`UPDATE campus.student_guardians SET relationship=${relationship}
        WHERE student_id=${student} AND guardian_id=${m.guardian_id}`)
    }
    await added(g, '')
  }
  return revoked
}

// While staff type a number: whose it is, that parent's children, and whether this child is here already.
export async function lookUpFamily(tx: Tx, input: unknown): Promise<FamilyLookup> {
  const [{ ok }] = (await tx.execute(sql`SELECT campus.matching_staff() AS ok`)).rows
  if (!ok) throw denied()
  const { phone, student } = findFamily.parse(input)
  const parents = (await parentsByPhone(tx, phone)).map(({ id, name, children }) => ({
    id,
    name,
    children,
  }))
  const { rows: same } = student
    ? await tx.execute(sql`SELECT t.name,t.number,t.grade,t.section,t.branch,t."left"::text
        FROM campus.same_child(NULL,${student},NULL,ARRAY[${phone}]::text[]) c
        CROSS JOIN LATERAL campus.match_target(c.student_id,NULL) t`)
    : { rows: [] }
  const { rows: cases } =
    await tx.execute(sql`SELECT id,reference,student,grade FROM campus.onboardings
    WHERE phone=${phone} AND student_id IS NULL AND state NOT IN ('Completed','Cancelled','Rejected')
      AND campus.onboarding_staff() ORDER BY student LIMIT 10`)
  return { parents, same, cases } as unknown as FamilyLookup
}

// The parent that staff picked for a lead must still have the lead's number.
export async function chooseParent(tx: Tx, lead: string, parent: string | null | undefined) {
  if (parent === undefined) return
  const saved =
    await tx.execute(sql`UPDATE campus.enquiries e SET known_parent=${parent}::uuid WHERE e.id=${lead}
    AND (${parent}::uuid IS NULL OR EXISTS(SELECT FROM campus.parents_by_phone(e.phone,'') p WHERE p.id=${parent}::uuid))`)
  if (!saved.rowCount)
    throw new Problem(409, 'That parent no longer has this mobile number. Check the number again.')
}
// The parents' names wait on the lead until the student is made.
export const nameParents = (tx: Tx, lead: string, parents: ParentNames) =>
  tx.execute(
    sql`UPDATE campus.enquiries SET parents=${JSON.stringify(parents)}::jsonb WHERE id=${lead}`,
  )
export async function siblingsOf(tx: Tx, student: string) {
  return (
    await tx.execute(
      sql`SELECT id,name,number,grade,section,branch,"left"::text FROM campus.siblings(${student}::uuid)`,
    )
  ).rows as unknown as KnownParent['children']
}
