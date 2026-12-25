import { noticeCommand, type Notices } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, requireAccess } from './base'
import { checkBranch } from './branches'
import { conflict } from './conflict'
import { schoolToday } from './ledger'

const columns = sql`id,title,body,audience,grade,starts::text,ends::text,active,kind,pinned,event_on::text AS "eventOn",branch_id AS "branchId",version`

// Everything the school has published, for the people who write notices.
export async function noticeList(tx: Tx): Promise<Notices> {
  await requireAccess(tx, 'manageAcademics')
  const { rows } = await tx.execute(
    sql`SELECT ${columns} FROM campus.notices ORDER BY starts DESC,created DESC,id LIMIT 200`,
  )
  return { today: await schoolToday(tx), notices: rows } as unknown as Notices
}

// Notices this person should see today. Row security decides who that includes.
export async function currentNotices(tx: Tx): Promise<Notices> {
  const today = await schoolToday(tx)
  const { rows } = await tx.execute(sql`SELECT ${columns} FROM campus.notices
    WHERE active AND audience IN ('Everyone','Staff') AND ${today}::date BETWEEN starts AND coalesce(ends,'infinity')
      AND (branch_id IS NULL OR coalesce(branch_id=ANY(campus.my_branches()),true))
    ORDER BY pinned DESC,starts DESC,created DESC,id LIMIT 50`)
  return { today, notices: rows } as unknown as Notices
}

export async function saveNotice(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = noticeCommand.parse(input)
  if (c.ends && c.ends < c.starts) throw invalid('The last day cannot be before the first day.')
  if (c.grade && c.audience !== 'Families')
    throw invalid('Only a notice for families can be for one class.')
  if (c.branchId) await checkBranch(tx, c.branchId)
  if (c.eventOn && c.kind !== 'Event') throw invalid('Only an event can have an event day.')
  const same =
    await tx.execute(sql`SELECT 1 FROM campus.notices WHERE id=${c.id} AND title=${c.title} AND body=${c.body}
      AND audience=${c.audience} AND grade IS NOT DISTINCT FROM ${c.grade}::int AND starts=${c.starts}
      AND ends IS NOT DISTINCT FROM ${c.ends}::date AND active=${c.active} AND kind=${c.kind} AND pinned=${c.pinned}
      AND event_on IS NOT DISTINCT FROM ${c.eventOn}::date AND branch_id IS NOT DISTINCT FROM ${c.branchId}::uuid AND version IN (${c.version},${c.version + 1})`)
  if (same.rowCount) return { id: c.id }
  const saved = c.version
    ? await tx.execute(sql`UPDATE campus.notices SET title=${c.title},body=${c.body},audience=${c.audience},grade=${c.grade},
        starts=${c.starts},ends=${c.ends},active=${c.active},kind=${c.kind},pinned=${c.pinned},event_on=${c.eventOn},branch_id=${c.branchId},
        version=version+1 WHERE id=${c.id} AND version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.notices(school_id,id,title,body,audience,grade,starts,ends,active,kind,pinned,event_on,branch_id,actor)
        VALUES(campus.school_ctx(),${c.id},${c.title},${c.body},${c.audience},${c.grade},${c.starts},${c.ends},${c.active},
          ${c.kind},${c.pinned},${c.eventOn},${c.branchId},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return { id: c.id }
}
