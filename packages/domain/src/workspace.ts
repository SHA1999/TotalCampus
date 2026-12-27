import { sql, type Tx } from '@campus/database'
import { type Workspace } from '@campus/contracts'
import { member } from './base'
import { listBranches } from './branches'
import { dashboard } from './dashboard'
import { waitingWork } from './leadLists'
import { photoLinks } from './photos'
import { logoId, schoolProfile } from './schoolProfile'

// What every screen needs. Lists of leads, students and CRM records load on their own, a page at a time.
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
  const sections = p.roster
    ? (
        await tx.execute(sql`SELECT s.id,s.year,s.grade,s.name,s.branch_id AS "branchId",
            campus.section_label(s.name,s.branch_id) AS label,s.capacity,s.version,
            coalesce(n.enrolled,0)::int AS enrolled,coalesce(n.archived,0)::int AS archived
          FROM campus.sections s LEFT JOIN (
            SELECT q.section_id,count(*) AS enrolled,count(*) FILTER(WHERE NOT h.active) AS archived
            FROM campus.placements q JOIN campus.annual_enrolments h ON (h.school_id,h.id)=(q.school_id,q.enrolment_id)
            GROUP BY q.section_id
          ) n ON n.section_id=s.id ORDER BY s.year DESC,s.grade,s.name,s.id`)
      ).rows
    : []
  const {
    version: _,
    ownAdmissionNumbers,
    sharedClassTeachers,
    parentsHelpTo,
    certificateParents: _parents,
    ...letterhead
  } = await schoolProfile(tx)
  return {
    ...meta,
    letterhead: { ...letterhead, logo: await logoId(tx) },
    rules: { ownAdmissionNumbers, sharedClassTeachers, parentsHelpTo },
    permissions: p,
    assignments,
    sections,
    branches: await listBranches(tx),
    crm: await dashboard(tx, String(meta.school)),
    waiting: p.crmRead
      ? await waitingWork(tx)
      : { followUps: 0, tasks: 0, late: 0, emails: 0, support: 0, supportLate: 0 },
    photo: (await photoLinks(tx, ['login:' + login]))['login:' + login],
  } as unknown as Workspace
}
