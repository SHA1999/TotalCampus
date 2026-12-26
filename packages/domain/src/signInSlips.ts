// Printed sign-in slips, for families the school does not reach by email. A password is made when its
// slip is printed. It is not kept, so a lost slip is printed again with a new one.
import { randomInt } from 'node:crypto'
import { classTitle, printSlips, slipQuery, type Slip, type SlipList } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { missing, Problem, requireAccess } from './base'
import { familyWays, newPassword, parentName, signInName } from './familySignIn'
import { activationToken } from './onboarding/links'

type Person = {
  student_id: string
  guardian_id: string | null
  name: string
  login: string | null
  family: boolean
  phone: string
  email: string
  opened: string | null
  printed: string | null
  signed_in: boolean
}
async function peopleOf(tx: Tx, students: string[]) {
  const { rows } =
    await tx.execute(sql`SELECT * FROM campus.slip_people(${sql.param(students)}::uuid[])
    ORDER BY student_id,guardian_id NULLS FIRST`)
  return rows as unknown as Person[]
}
const stateOf = (p: Person) =>
  p.signed_in
    ? 'Signed in'
    : p.printed
      ? 'Slip printed'
      : p.opened
        ? 'Details opened'
        : 'Not printed'

// The students of a section, in register order, and whose details they already have.
export async function slipList(tx: Tx, input: unknown): Promise<SlipList> {
  await requireAccess(tx, 'manageAcademics')
  const { section } = slipQuery.parse(input)
  const { rows } =
    await tx.execute(sql`SELECT a.student_id AS id,s.name,p.roll,now() AS run FROM campus.placements p
      JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(p.school_id,p.enrolment_id) AND a.active
      JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
      WHERE p.section_id=${section} ORDER BY p.roll`)
  const people = await peopleOf(
    tx,
    rows.map((r) => String(r.id)),
  )
  return {
    run: new Date(rows.length ? String(rows[0].run) : Date.now()).toISOString(),
    students: rows.flatMap((r) => {
      const own = people.filter((p) => p.student_id === r.id)
      const student = own.find((p) => !p.guardian_id)
      const guardians = own.filter((p) => p.guardian_id)
      // A student whose sign-in is off gets no slip.
      if (!student?.family) return []
      return {
        id: String(r.id),
        name: String(r.name),
        roll: Number(r.roll),
        state: stateOf(student),
        email: guardians.some((g) => g.email),
        guardian: guardians.length > 0,
      }
    }),
  }
}

// Makes the sign-ins that are missing and new passwords for the slips. The caller sets the passwords,
// or gives every sign-in back.
export async function makeSlips(tx: Tx, school: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const { students, run, only } = printSlips.parse(input)
  const wanted: string[] = [...new Set<string>(students)]
  const ways = await familyWays(tx)
  const issued = Math.floor(Date.now() / 1000)
  const [{ now }] = (await tx.execute(sql`SELECT now() AS now`)).rows
  const started = new Date(run ?? String(now)).getTime()
  const before = await peopleOf(tx, wanted)
  const { rows } = await tx.execute(sql`SELECT s.id,s.name,a.grade,q.name AS section,p.roll,
      campus.admission_label(x.admission_no,s.own_admission_no) AS number
    FROM campus.students s JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
    JOIN campus.annual_enrolments a ON (a.school_id,a.student_id)=(s.school_id,s.id) AND a.active
    LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
    LEFT JOIN campus.sections q ON (q.school_id,q.id)=(p.school_id,p.section_id)
    WHERE s.id=ANY(${sql.param(wanted)}::uuid[])`)
  const slips: Slip[] = []
  const passwords: { login: string; password: string | null }[] = []
  // Parents who got a password for an earlier slip of this same call.
  const given = new Set<string>()
  for (const id of wanted) {
    const about = rows.find((r) => r.id === id)
    const own = before.filter((p) => p.student_id === id)
    const student = own.find((p) => !p.guardian_id)
    if (!about || !student) throw missing()
    if (!student.family)
      throw new Problem(409, `The sign-in of ${student.name} is off. Change it in Team access.`)
    const slip: Slip = {
      id,
      student: String(about.name),
      class: classTitle(Number(about.grade)) + (about.section ? ' · ' + String(about.section) : ''),
      roll: about.roll === null ? null : Number(about.roll),
      admissionNo: String(about.number),
      people: [],
      keep: [],
    }
    const add = async (login: string, name: string, role: 'Parent' | 'Student') => {
      const { hash } = activationToken(school, login, issued)
      const [{ ok }] = (
        await tx.execute(
          sql`SELECT campus.print_sign_in(${login},${hash},to_timestamp(${issued})) AS ok`,
        )
      ).rows
      if (!ok) throw new Problem(409, `The sign-in of ${name} is off. Change it in Team access.`)
      const password = ways.password ? newPassword() : null
      // A Student ID is written in capitals, and works either way.
      const id = /^[a-z][a-z0-9]*-\d{4}-\d+$/.test(login)
      const shown =
        role === 'Parent' ? await parentShown(tx, login) : id ? login.toUpperCase() : login
      passwords.push({ login, password })
      slip.people.push({
        name,
        role,
        login: shown === login || role === 'Student' ? signInName(school, shown) : shown,
        password,
      })
    }

    if (only) {
      const one = own.find((p) => p.login === only)
      if (!one) throw missing()
      await add(only, one.name, one.guardian_id ? 'Parent' : 'Student')
      slips.push(slip)
      continue
    }
    const [{ login }] = (
      await tx.execute(sql`SELECT campus.start_student_sign_in(${id}::uuid) AS login`)
    ).rows
    if (!login)
      throw new Problem(409, `The Student ID of ${student.name} is already someone else’s sign-in.`)
    const guardians = own.filter((p) => p.guardian_id)
    for (const g of guardians) {
      if (!g.login) continue
      // A parent keeps the password from an earlier slip or link, unless this slip replaces a lost one.
      const lost = student.printed && g.printed && new Date(g.printed).getTime() < started
      const has = g.signed_in || !g.family || (g.opened && !lost) || given.has(g.login)
      if (has) slip.keep.push(g.name)
      else {
        given.add(g.login)
        await add(g.login, g.name, 'Parent')
      }
    }
    // The first verified guardian gets a sign-in when none has one.
    const first = guardians[0]
    if (first && !guardians.some((g) => g.login)) {
      const made = await startParent(tx, school, first.guardian_id!, issued)
      first.login = made
      for (const p of before) if (p.guardian_id === first.guardian_id) p.login = made
      given.add(made)
      await add(made, first.name, 'Parent')
    }
    await add(String(login), slip.student, 'Student')
    slips.push(slip)
  }
  return { school: ways.school, code: ways.code, slips, passwords }
}
async function parentShown(tx: Tx, login: string) {
  const [row] = (
    await tx.execute(sql`SELECT ${parentName(sql`p.login`, sql`coalesce(g.phone,'')`, sql`coalesce(g.email,'')`)} AS name
      FROM campus.portal_logins p JOIN campus.guardians g ON (g.school_id,g.id)=(p.school_id,p.guardian_id)
      WHERE p.login=${login}`)
  ).rows
  return String(row?.name ?? login)
}
// Also used for the invitation of one parent.
export async function startParent(tx: Tx, school: string, guardian: string, issued: number) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const login = 'parent-' + randomInt(100000, 1000000)
    const { hash } = activationToken(school, login, issued)
    const [{ ok }] = (
      await tx.execute(
        sql`SELECT campus.invite_parent(${guardian},${login},${hash},to_timestamp(${issued})) AS ok`,
      )
    ).rows
    if (ok) return login
  }
  throw new Problem(503, 'The sign-in could not be made. Try again.')
}
