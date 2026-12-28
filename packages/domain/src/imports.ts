import { createHash } from 'node:crypto'
import { sql, type Tx } from '@campus/database'
import {
  classNumbers,
  employeeCommand,
  classTitle,
  bloodGroups,
  categories,
  employmentTypes,
  genders,
  importColumns,
  importCommand,
  nextRoll,
  ownAdmissionNo,
  parentSide,
  staffCategories,
  type EmployeeCommand,
  type ImportResult,
  type StudentDetails,
} from '@campus/contracts'
import { preschoolFrom } from './capture'
import { denied, member, Problem } from './base'
import { placeStudent } from './academics'
import { fiscalYear, schoolToday } from './ledger'
import { admitFamily, type Admission } from './onlineAdmissions'
import { listBranches } from './branches'
import { lockMatching, parentsByPhone } from './onboarding/matches'
import { schoolProfile } from './schoolProfile'
import { addStudentDetails } from './studentRecords'
import { saveEmployee } from './staff'

// Row IDs come from the request, so sending the same import again saves nothing new.
export const rowId = (request: string, kind: string, row: number) => {
  const h = createHash('sha256').update(`${request}:${kind}:${row}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}
const get = (row: Record<string, string>, key: string) => {
  const found = Object.keys(row).find(
    (k) => k.trim().toLowerCase().replace(/[\s_]/g, '') === key.toLowerCase(),
  )
  return found ? row[found].trim() : ''
}
// Accepts 2014-06-30, 30/06/2014 and 30-06-2014.
export function csvDate(value: string) {
  const local = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value)
  const iso = local
    ? `${local[3]}-${local[2].padStart(2, '0')}-${local[1].padStart(2, '0')}`
    : value
  const [y, m, d] = iso.split('-').map(Number)
  const day = new Date(Date.UTC(y, m - 1, d))
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && day.getUTCDate() === d && day.getUTCMonth() === m - 1
    ? iso
    : ''
}

// What the school office may add to each student in the file.
type Office = {
  own: string | null
  place: { sectionId: string; roll: number } | null
  details: StudentDetails
}
type StudentRow = Admission & { office?: Office }
type Checked<T> = { rows: { row: number; value: T }[]; errors: ImportResult['errors'] }

// The class written in a row, or nothing. Preschool classes are below zero.
function gradeOf(raw: Record<string, string>) {
  const written = get(raw, 'grade').replace(/^class\s*/i, '')
  const number = Number(written)
  return number > 0 && classNumbers.includes(number) ? number : preschoolFrom(written)
}
const squash = (text: string) => text.toLowerCase().replace(/\s+/g, '')

// Reads the office columns of one row at a time, and keeps count of seats, rolls and numbers in the file.
async function officeReader(
  tx: Tx,
  allowed: boolean,
  input: Record<string, string>[],
  findBranch: (raw: Record<string, string>) => string,
) {
  const written = (raw: Record<string, string>) =>
    importColumns.office.some((column) => column !== 'address' && get(raw, column))
  const used = input.some(written)
  const { ownAdmissionNumbers } = await schoolProfile(tx)
  const year = fiscalYear(await schoolToday(tx))
  const sections = new Map<
    string,
    { id: string; name: string; capacity: number; rolls: Set<number>; seats: number }
  >()
  const taken = new Set<string>()
  if (used && allowed) {
    const { rows } =
      await tx.execute(sql`SELECT s.id,s.grade,s.name,s.branch_id,s.capacity,coalesce(array_agg(p.roll) FILTER(WHERE p.roll IS NOT NULL),'{}') AS rolls
        FROM campus.sections s LEFT JOIN campus.placements p ON (p.school_id,p.section_id)=(s.school_id,s.id)
        WHERE s.year=${year} GROUP BY s.school_id,s.id`)
    for (const s of rows) {
      const rolls = (s.rolls as number[]).map(Number)
      sections.set(`${s.branch_id}|${s.grade}|${squash(String(s.name))}`, {
        id: String(s.id),
        name: String(s.name),
        capacity: Number(s.capacity),
        rolls: new Set(rolls),
        seats: rolls.length,
      })
    }
    const own = input.map((raw) => get(raw, 'admissionNo').toUpperCase()).filter(Boolean)
    const found = await tx.execute(
      sql`SELECT own_admission_no FROM campus.students WHERE own_admission_no=ANY(${sql.param(own)}::text[])`,
    )
    for (const s of found.rows) taken.add(String(s.own_admission_no))
  }
  // Students with a roll number in the file keep it, whatever order the rows are in.
  const claimed = new Map<string, Set<number>>()
  for (const raw of input) {
    const key = `${findBranch(raw)}|${gradeOf(raw)}|${squash(get(raw, 'section'))}`
    const roll = Number(get(raw, 'roll'))
    if (!roll) continue
    if (!claimed.has(key)) claimed.set(key, new Set())
    claimed.get(key)!.add(roll)
  }
  const numbers = new Set<string>()

  return (
    raw: Record<string, string>,
    grade: number,
    branch: string,
    problems: string[],
  ): Office | undefined => {
    if (!allowed) {
      if (written(raw))
        problems.push(
          'only an ERP administrator can import admission numbers, sections and student details',
        )
      return
    }
    const pick = <T extends string>(
      column: string,
      list: readonly T[],
      message: string,
    ): T | '' => {
      const value = get(raw, column)
      const match = list.find((x) => x.toLowerCase() === value.toLowerCase())
      if (value && !match) problems.push(message)
      return match ?? ''
    }
    const gender = pick('gender', genders, 'gender must be Female, Male or Other')
    const details = {
      gender,
      bloodGroup: pick('bloodGroup', bloodGroups, 'blood group must be like A+ or O-'),
      address: get(raw, 'address'),
      category: pick('category', categories, `category must be ${categories.join(', ')}`),
      medicalNotes: get(raw, 'medicalNotes'),
    }

    let own: string | null = null
    const number = get(raw, 'admissionNo')
    if (number) {
      const parsed = ownAdmissionNo.safeParse(number)
      if (!ownAdmissionNumbers)
        problems.push('the school’s own admission numbers are turned off under School profile')
      else if (!parsed.success)
        problems.push(
          'admission number can have up to 20 letters, digits, / . or - and cannot look like TC-0001',
        )
      else if (taken.has(parsed.data))
        problems.push(`another student has admission number ${parsed.data}`)
      else if (numbers.has(parsed.data)) problems.push('admission number repeats in the file')
      else own = parsed.data
      if (parsed.success) numbers.add(parsed.data)
    }

    const wanted = get(raw, 'section')
    const rollText = get(raw, 'roll')
    let place: Office['place'] = null
    if (!wanted && rollText) problems.push('a roll number needs a section')
    if (wanted && grade && branch) {
      const key = `${branch}|${grade}|${squash(wanted)}`
      const section = sections.get(key)
      const roll = Number(rollText)
      if (!section)
        problems.push(
          `${classTitle(grade)} has no section ${wanted} this academic year; create it first`,
        )
      else if (rollText && (!Number.isInteger(roll) || roll < 1 || roll > 999))
        problems.push('roll number must be a whole number from 1 to 999')
      else if (rollText && section.rolls.has(roll))
        problems.push(`roll number ${roll} is already used in section ${section.name}`)
      else if (section.seats >= section.capacity)
        problems.push(`section ${section.name} has only ${section.capacity} seats`)
      else {
        const free = roll || nextRoll(new Set([...section.rolls, ...(claimed.get(key) ?? [])]))
        if (!free) problems.push(`section ${section.name} has no free roll number`)
        else {
          section.rolls.add(free)
          section.seats++
          place = { sectionId: section.id, roll: free }
        }
      }
    }
    return { own, place, details }
  }
}

// Empty when the list says that there is no name to give, and null when it says nothing.
function parentOf(raw: Record<string, string>, side: 'Mother' | 'Father', problems: string[]) {
  const column = side.toLowerCase()
  const name = get(raw, column + 'Name') || get(raw, column)
  if (/^(-|na|n\/a|not available)$/i.test(name)) return ''
  if (name && (name.length < 2 || name.length > 80))
    problems.push(`${column}’s name must be 2 to 80 characters`)
  if (name) return name
  return parentSide(get(raw, 'relationship')) === side ? get(raw, 'guardian') : null
}

async function checkStudents(
  tx: Tx,
  input: Record<string, string>[],
  request: string,
  office: boolean,
) {
  const branches = await listBranches(tx)
  const open = branches.filter((b) => b.active && b.mine)
  // Empty when the row does not say which of several branches the student is at.
  const findBranch = (raw: Record<string, string>) => {
    const written = squash(get(raw, 'branch'))
    if (!written) return open.length === 1 ? open[0].id : ''
    return open.find((b) => squash(b.name) === written)?.id ?? ''
  }
  const readOffice = await officeReader(tx, office, input, findBranch)
  const [{ today, year }] = (
    await tx.execute(sql`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS today,
      extract(year FROM now() AT TIME ZONE 'Asia/Kolkata')::int AS year`)
  ).rows
  const out: Checked<StudentRow> = { rows: [], errors: [] }
  const seen = new Set<string>()
  for (const [i, raw] of input.entries()) {
    const row = i + 2 // The header is line 1 of the file.
    const problems: string[] = []
    const student = get(raw, 'student') || get(raw, 'name')
    const guardian = get(raw, 'guardian')
    const birthDate = csvDate(get(raw, 'birthDate') || get(raw, 'dob'))
    const grade = gradeOf(raw)
    const phone = get(raw, 'phone')
      .replace(/[\s-]/g, '')
      .replace(/^(\+91|0)/, '')
    const email = get(raw, 'email')
    if (student.length < 2 || student.length > 80) problems.push('student name is missing')
    if (guardian.length < 2 || guardian.length > 80) problems.push('guardian name is missing')
    if (!birthDate || birthDate > String(today)) problems.push('birth date is not a valid date')
    if (!grade) problems.push('class must be Playgroup, Nursery, LKG, UKG or 1 to 12')
    if (!/^[6-9]\d{9}$/.test(phone)) problems.push('phone must be a 10 digit mobile number')
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push('email is not valid')
    if (get(raw, 'address').length > 300) problems.push('address must be under 300 characters')
    const branch = findBranch(raw)
    if (!branch) problems.push('branch must be ' + open.map((b) => b.name).join(' or '))
    const parents = {
      mother: parentOf(raw, 'Mother', problems),
      father: parentOf(raw, 'Father', problems),
    }
    const extra = readOffice(raw, grade || 0, branch, problems)
    const key = `${student.toLowerCase()}|${birthDate}`
    if (!problems.length && seen.has(key))
      problems.push('the same student appears earlier in the file')
    seen.add(key)
    if (problems.length) {
      out.errors.push({ row, message: problems.join('; ') })
      continue
    }
    out.rows.push({
      row,
      value: {
        id: rowId(request, 'students', i),
        student,
        guardian,
        phone,
        email,
        grade,
        birthDate,
        branchId: branch,
        relationship: get(raw, 'relationship') || 'Guardian',
        parents,
        previousSchool: get(raw, 'previousSchool'),
        address: get(raw, 'address'),
        academicYear: String(year),
        note: 'Imported from a student list',
        source: 'Walk-in',
        office: extra,
      },
    })
  }
  // A lead with the same child and phone is probably this student already.
  for (const r of out.rows) {
    const dup = await tx.execute(sql`SELECT 1 FROM campus.enquiries WHERE id<>${r.value.id}
      AND lower(student)=lower(${r.value.student}) AND phone=${r.value.phone} LIMIT 1`)
    if (dup.rowCount)
      out.errors.push({ row: r.row, message: 'a lead with this student and phone already exists' })
    // Twins share a birth date and a number, so another first name is another child.
    const [same] = (
      await tx.execute(sql`SELECT name FROM campus.same_child(NULL,${r.value.student},${r.value.birthDate}::date,ARRAY[${r.value.phone}]::text[])
        WHERE NOT 'Different name'=ANY(facts) LIMIT 1`)
    ).rows
    if (same && !dup.rowCount)
      out.errors.push({
        row: r.row,
        message: `${same.name} is already a student and looks like the same child`,
      })
  }
  out.rows = out.rows.filter((r) => !out.errors.some((e) => e.row === r.row))
  return out
}

async function checkStaff(tx: Tx, input: Record<string, string>[], request: string) {
  const out: Checked<EmployeeCommand> = { rows: [], errors: [] }
  const codes = new Set<string>()
  const branches = await listBranches(tx)
  const pick = <T extends string>(options: readonly T[], written: string) =>
    options.find((x) => x.toLowerCase() === written.toLowerCase()) ?? (written ? undefined : null)
  for (const [i, raw] of input.entries()) {
    const row = i + 2
    const category = pick(staffCategories, get(raw, 'category'))
    const employment = pick(employmentTypes, get(raw, 'employment'))
    const written = get(raw, 'branch')
    const branch = branches.find(
      (b) => b.active && b.mine && b.name.toLowerCase() === written.toLowerCase(),
    )
    const value = {
      id: rowId(request, 'staff', i),
      category: category ?? null,
      employment: employment ?? null,
      branchId: branch?.id,
      workPhone: get(raw, 'workPhone'),
      workEmail: get(raw, 'workEmail'),
      code: get(raw, 'code').toUpperCase(),
      name: get(raw, 'name'),
      designation: get(raw, 'designation'),
      department: get(raw, 'department'),
      joined: csvDate(get(raw, 'joined')),
      left: null,
      login: null,
      version: 0,
    }
    const parsed = employeeCommand.safeParse(value)
    const problems = parsed.success
      ? []
      : [...new Set(parsed.error.issues.map((x) => String(x.path[0])))].map((f) =>
          f === 'code'
            ? 'staff number must be letters, digits, / or -'
            : f === 'joined'
              ? 'joining date is not a valid date'
              : f === 'workPhone'
                ? 'work phone must be a 10-digit mobile number'
                : f === 'workEmail'
                  ? 'work email is not a valid address'
                  : `${f} must be 2 to ${f === 'name' ? 80 : 60} characters`,
        )
    if (category === undefined) problems.push(`category must be ${staffCategories.join(' or ')}`)
    if (employment === undefined)
      problems.push(`employment must be one of ${employmentTypes.join(', ')}`)
    if (written && !branch) problems.push('branch is not an open branch where you work')
    if (!written && branches.filter((b) => b.mine).length > 1 && branches.some((b) => !b.mine))
      problems.push('branch is missing')
    if (!problems.length && codes.has(value.code)) problems.push('staff number repeats in the file')
    codes.add(value.code)
    if (!problems.length) {
      const taken = await tx.execute(
        sql`SELECT 1 WHERE campus.staff_taken(${value.id},${value.code},NULL)='code'`,
      )
      if (taken.rowCount) problems.push('another staff member has this staff number')
    }
    if (problems.length) out.errors.push({ row, message: problems.join('; ') })
    else out.rows.push({ row, value })
  }
  return out
}

async function saveStudent(tx: Tx, { office, ...family }: StudentRow) {
  // A brother or sister with the same number and the same parent's name shares that parent's record.
  const [parent] = await parentsByPhone(tx, family.phone, family.guardian)
  const student = await admitFamily(tx, {
    ...family,
    knownParent: parent?.alike ? parent.id : null,
  })
  if (!student || !office) return
  await addStudentDetails(tx, student, office.details, office.own)
  if (!office.place) return
  const [annual] = (
    await tx.execute(
      sql`SELECT id FROM campus.annual_enrolments WHERE student_id=${student} AND active`,
    )
  ).rows
  await placeStudent(tx, String(annual.id), { ...office.place, version: 0 })
}

export async function importRecords(tx: Tx, input: unknown): Promise<ImportResult> {
  const c = importCommand.parse(input)
  const { permissions: p } = await member(tx)
  if (c.kind === 'students' ? !p.crmWrite : !p.hrManage) throw denied()
  await tx.execute(sql`SELECT pg_advisory_xact_lock(23,hashtext(campus.school_ctx()))`)
  if (c.kind === 'students') await lockMatching(tx)
  // A repeated student import finds its own leads and reports what was saved before.
  if (c.kind === 'students') {
    const ids = c.rows.map((_, i) => rowId(c.requestId, 'students', i))
    const done = await tx.execute(
      sql`SELECT count(*)::int AS n FROM campus.enquiries WHERE id = ANY(${sql.param(ids)}::uuid[])`,
    )
    const n = Number(done.rows[0].n)
    if (n) return { total: c.rows.length, valid: n, errors: [], saved: n }
  }
  const checked =
    c.kind === 'students'
      ? await checkStudents(tx, c.rows, c.requestId, p.manageAcademics)
      : await checkStaff(tx, c.rows, c.requestId)
  const result = {
    total: c.rows.length,
    valid: checked.rows.length,
    errors: checked.errors.sort((x, y) => x.row - y.row),
    saved: 0,
  }
  if (!c.commit) return result
  if (result.errors.length)
    throw new Problem(400, 'Fix the rows with errors, or remove them, before importing.')
  for (const r of checked.rows) {
    if (c.kind === 'students') await saveStudent(tx, r.value as StudentRow)
    else await saveEmployee(tx, r.value)
  }
  return { ...result, saved: checked.rows.length }
}
