import { branchCommand, type Branch, type PublicBranch } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, Problem, requireAccess } from './base'
import { conflict } from './conflict'

export async function listBranches(tx: Tx): Promise<Branch[]> {
  const { rows } = await tx.execute(
    sql`SELECT id,name,address,phone,main,active,version FROM campus.branches ORDER BY NOT main,NOT active,lower(name)`,
  )
  return rows as Branch[]
}

export async function saveBranch(tx: Tx, input: unknown) {
  await requireAccess(tx, 'schoolAdmin')
  const { version, ...c } = branchCommand.parse(input)
  await tx.execute(sql`SELECT pg_advisory_xact_lock(68,hashtext(campus.school_ctx()))`)
  const all = await listBranches(tx)
  const old = all.find((b) => b.id === c.id)
  const same = old && (Object.keys(c) as (keyof typeof c)[]).every((key) => c[key] === old[key])
  // A retry finds its own change already saved.
  if (same && [version, version + 1].includes(old.version)) return { id: c.id }
  if ((old?.version ?? 0) !== version) throw conflict()
  if (all.some((b) => b.id !== c.id && b.name.toLowerCase() === c.name.toLowerCase()))
    throw new Problem(409, 'Another branch already has this name.')
  if (!old) {
    if (!c.active) throw invalid('A new branch starts open.')
    await tx.execute(sql`INSERT INTO campus.branches(school_id,id,name,address,phone)
      VALUES(campus.school_ctx(),${c.id},${c.name},${c.address},${c.phone})`)
    return { id: c.id }
  }
  if (old.active && !c.active) await checkEmpty(tx, old)
  await tx.execute(sql`UPDATE campus.branches SET name=${c.name},address=${c.address},phone=${c.phone},
    active=${c.active},version=version+1 WHERE id=${c.id}`)
  return { id: c.id }
}

async function checkEmpty(tx: Tx, branch: Branch) {
  if (branch.main) throw new Problem(409, 'The first branch of a school cannot be closed.')
  const [{ students }] = (
    await tx.execute(
      sql`SELECT count(*)::int AS students FROM campus.annual_enrolments WHERE active AND branch_id=${branch.id}`,
    )
  ).rows
  if (Number(students))
    throw new Problem(
      409,
      `${branch.name} still has ${students === 1 ? '1 student' : `${students} students`}. Move them to a section in another branch first.`,
    )
}

// Checks a branch that somebody chose. Nothing chosen is fine, because the database then fills in
// the only branch, or leaves it open when there are several.
export async function chosenBranch(tx: Tx, id: string | null | undefined) {
  if (!id) return null
  const branch = (await listBranches(tx)).find((b) => b.id === id)
  if (!branch) throw invalid('Choose a branch of this school.')
  if (!branch.active) throw new Problem(409, `${branch.name} is closed. Choose another branch.`)
  return branch
}

// The branch a family's child joins. Fees and class sections depend on it, so it has to be known by then.
export async function joiningBranch(tx: Tx, lead: string) {
  const [row] = (await tx.execute(sql`SELECT branch_id FROM campus.enquiries WHERE id=${lead}`))
    .rows
  if (!row?.branch_id) throw new Problem(409, 'Choose the branch the student joins first.')
  return String(row.branch_id)
}

// Moves a lead, and its admission case if there is one, to a branch.
export async function changeLeadBranch(tx: Tx, lead: string, id: string) {
  const branch = await chosenBranch(tx, id)
  await tx.execute(sql`UPDATE campus.enquiries SET branch_id=${id} WHERE id=${lead}`)
  // The lead decides the branch of its case, so a section chosen earlier may no longer fit.
  await tx.execute(sql`UPDATE campus.onboardings o SET section_id=NULL,version=version+1,updated=now()
    WHERE id=${lead} AND EXISTS(SELECT FROM campus.sections s
      WHERE (s.school_id,s.id)=(o.school_id,o.section_id) AND s.branch_id<>${id})`)
  return branch!
}

// Public forms have no session, so the school comes from the address of the page.
export async function publicBranches(tx: Tx, school: string): Promise<PublicBranch[]> {
  const { rows } = await tx.execute(
    sql`SELECT id,name,address FROM campus.public_branches(${school})`,
  )
  return rows as PublicBranch[]
}
export async function checkPublicBranch(tx: Tx, school: string, id: string | undefined) {
  const open = await publicBranches(tx, school)
  if (id ? !open.some((b) => b.id === id) : open.length > 1) throw invalid('Choose a branch.')
}
