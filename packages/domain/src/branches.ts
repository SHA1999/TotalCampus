import { randomUUID } from 'node:crypto'
import { branchCommand, type Branch, type PublicBranch } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, Problem, requireAccess } from './base'
import { changeOwner } from './assignment'
import { conflict } from './conflict'

export async function listBranches(tx: Tx): Promise<Branch[]> {
  const { rows } = await tx.execute(
    sql`SELECT id,name,address,phone,main,active,version,
      coalesce(id=ANY(campus.my_branches()),true) AS mine FROM campus.branches ORDER BY NOT main,NOT active,lower(name)`,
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

// A route or a notice for one branch. Somebody limited to some branches can choose only those.
export async function checkBranch(tx: Tx, id: string) {
  const branch = (await listBranches(tx)).find((b) => b.id === id)
  if (!branch) throw invalid('Choose a branch of this school.')
  if (!branch.mine) throw new Problem(403, `You do not work at ${branch.name}.`)
}

// Checks a branch that somebody chose. Nothing chosen is fine: somebody who works at one branch gets
// that one, and otherwise the database fills in the only branch, or leaves it open when there are several.
export async function chosenBranch(tx: Tx, id: string | null | undefined) {
  if (id === null) return null
  const all = await listBranches(tx)
  if (!id) {
    const own = all.filter((b) => b.mine)
    return own.length === 1 && all.length > 1 ? own[0] : null
  }
  const branch = all.find((b) => b.id === id)
  if (!branch) throw invalid('Choose a branch of this school.')
  if (!branch.mine)
    throw new Problem(
      403,
      `You do not work at ${branch.name}. Ask an administrator to make this change.`,
    )
  if (!branch.active) throw new Problem(409, `${branch.name} is closed. Choose another branch.`)
  return branch
}

// Somebody limited to some branches sees only a part of what covers the school.
export const wholeSchool = async (tx: Tx) =>
  !!(await tx.execute(sql`SELECT WHERE campus.my_branches() IS NULL`)).rowCount
export async function needsWholeSchool(tx: Tx, message: string) {
  if (!(await wholeSchool(tx))) throw new Problem(403, message)
}

// The branch that a cost or an entry belongs to. Null is Shared, for the whole school. Nothing sent is
// fine only when there is no choice to make.
export async function costBranch(tx: Tx, id: string | null | undefined) {
  const all = await listBranches(tx)
  if (id) return (await chosenBranch(tx, id))!.id
  const open = all.filter((b) => b.active && b.mine)
  if ((id === undefined || all.length === 1) && open.length === 1) return open[0].id
  if (all.some((b) => !b.mine))
    throw new Problem(
      403,
      'Choose one of your branches. Shared entries need somebody who works at every branch.',
    )
  if (id === undefined) throw invalid('Choose a branch, or Shared for the whole school.')
  return null
}

// The branch a family's child joins. Fees and class sections depend on it, so it has to be known by then.
export async function joiningBranch(tx: Tx, lead: string) {
  const [row] = (await tx.execute(sql`SELECT branch_id FROM campus.enquiries WHERE id=${lead}`))
    .rows
  if (!row?.branch_id) throw new Problem(409, 'Choose the branch the student joins first.')
  return String(row.branch_id)
}

// Replaces the branches that somebody works at. An empty list means every branch.
export async function saveStaffBranches(tx: Tx, login: string, ids: string[]) {
  const all = await listBranches(tx)
  if (ids.some((id) => !all.some((b) => b.id === id)))
    throw invalid('Choose branches of this school.')
  const list = sql`${sql.param([...new Set(ids)])}::uuid[]`
  await tx.execute(
    sql`DELETE FROM campus.staff_branches WHERE login=${login} AND NOT branch_id=ANY(${list})`,
  )
  await tx.execute(sql`INSERT INTO campus.staff_branches(school_id,login,branch_id)
    SELECT campus.school_ctx(),${login},unnest(${list}) ON CONFLICT DO NOTHING`)
  // Open leads they can no longer see go to somebody who can.
  const { rows } = await tx.execute(sql`SELECT c.lead FROM campus.contacts c
    JOIN campus.enquiries e ON (e.school_id,e.id)=(c.school_id,c.lead)
    WHERE c.owner=${login} AND e.stage NOT IN ('Admitted','Lost') AND NOT campus.opens_lead(c.owner,c.lead) ORDER BY c.lead`)
  for (const row of rows) await passOn(tx, String(row.lead), 'The owner works at other branches')
}

// Gives a lead to somebody who works at its branch, when its owner does not.
async function passOn(tx: Tx, lead: string, note: string) {
  const [next] = (
    await tx.execute(sql`SELECT p.owner FROM campus.contacts c CROSS JOIN LATERAL campus.pick_owner(c.school_id,c.lead,c.owner) p
      WHERE c.lead=${lead} AND NOT campus.opens_lead(c.owner,c.lead)`)
  ).rows
  if (next) await changeOwner(tx, lead, String(next.owner), 'Redistribution', note)
}

// Moves a lead, and its admission case if there is one, to a branch.
export async function changeLeadBranch(tx: Tx, lead: string, id: string) {
  const branch = (await chosenBranch(tx, id))!
  const moved = await tx.execute(
    sql`UPDATE campus.enquiries SET branch_id=${id} WHERE id=${lead} AND branch_id IS DISTINCT FROM ${id}`,
  )
  if (!moved.rowCount) return branch
  // The lead decides the branch of its case, so a section chosen earlier may no longer fit.
  await tx.execute(sql`UPDATE campus.onboardings o SET section_id=NULL,version=version+1,updated=now()
    WHERE id=${lead} AND EXISTS(SELECT FROM campus.sections s
      WHERE (s.school_id,s.id)=(o.school_id,o.section_id) AND s.branch_id<>${id})`)
  // The fee can differ by branch, so a case that already has one works it out again.
  await tx.execute(sql`INSERT INTO campus.workflow_jobs(school_id,instance_id,key,action,args,state,entry)
    SELECT i.school_id,i.id,${'branch:' + randomUUID()},'onboarding.requote','{}'::jsonb,i.state,i.entry
    FROM campus.onboardings o JOIN campus.workflow_instances i ON (i.school_id,i.subject_id)=(o.school_id,o.id)
    WHERE o.lead_id=${lead} AND o.fee_quote IS NOT NULL AND i.state IN ('Submitted','Verifying','Review','AwaitingPayment')`)
  // Somebody who does not work at the branch could no longer open the lead.
  await passOn(tx, lead, branch.name)
  return branch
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
