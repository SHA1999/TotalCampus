import { sql, type Tx } from '@campus/database'
import {
  automationLogin,
  classLabel,
  leadDownload,
  leadDownloadLimit,
  leadFixDownload,
  leadImportCheck,
  leadImportCommand,
  leadImportDaily,
  type LeadDownloadRow,
  type LeadImport,
  type LeadImportCheck,
  type LeadImportResult,
  type LeadImportRowResult,
  type LeadImportCommand,
} from '@campus/contracts'
import { denied, invalid, member, missing, Problem, writable } from './base'
import { classFrom, mobileNumber } from './capture'
import { logDownload } from './downloads'
import { rowId } from './imports'

async function manager(tx: Tx) {
  const me = await member(tx)
  if (!me.permissions.crmAdmin && !me.permissions.profiles.includes('CRM Manager')) throw denied()
  return me
}
const tidy = (s: string, n: number) => s.trim().replace(/\s+/g, ' ').slice(0, n)
const digits = (s: string) => s.replace(/\D/g, '')

type Row = LeadImportCommand['rows'][number]
type Clean = {
  index: number
  student: string
  // Whether the list named the child, or the name was made up from the guardian's.
  named: boolean
  guardian: string
  phone: string
  email: string
  grade: number | null
  note: string
}

// Turns one row of any list into a lead, or says what to fix.
export function cleanLeadRow(row: Row, index: number): Clean | string {
  const phoneText = (row.phone ?? '').trim()
  const phone = mobileNumber(phoneText)
  const email = (row.email ?? '').trim().toLowerCase()
  const guardian = tidy(row.guardian ?? '', 80)
  const student = tidy(row.student ?? '', 80)
  const problems: string[] = []
  if (guardian.length < 2 && student.length < 2) problems.push('no name')
  if (/^\d(?:\.\d+)?e\+?\d+$/i.test(phoneText))
    problems.push('Excel shortened this mobile number, so its digits are lost')
  else if (phoneText && !phone)
    problems.push(
      digits(phoneText).length > 12
        ? 'more than one number in the mobile column'
        : 'mobile must be a 10-digit Indian number',
    )
  if (email && (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
    problems.push('email is not valid')
  if (!phoneText && !email) problems.push('no mobile number or email')
  if (problems.length) {
    const text = problems.join('; ')
    return text[0].toUpperCase() + text.slice(1)
  }
  const gradeText = (row.grade ?? '').trim()
  const grade = classFrom(gradeText) || null
  return {
    index,
    guardian: guardian.length >= 2 ? guardian : tidy('Parent of ' + student, 80),
    student: student.length >= 2 ? student : tidy('Child of ' + guardian, 80),
    named: student.length >= 2,
    phone,
    email,
    grade,
    note: tidy(
      (gradeText && !grade ? 'Class in the list: ' + gradeText + '. ' : '') + (row.note ?? ''),
      500,
    ),
  }
}

// Sorts the rows into ready, already known and to fix. Two indexed reads, however long the list is.
async function review(tx: Tx, rows: Row[], includeClosed: boolean) {
  const problems: LeadImportRowResult[] = []
  const clean: Clean[] = []
  rows.forEach((row, index) => {
    const result = cleanLeadRow(row, index)
    if (typeof result === 'string') problems.push({ index, status: 'Fix', reason: result })
    else clean.push(result)
  })
  const phones = [...new Set(clean.map((r) => r.phone).filter(Boolean))]
  const emails = [...new Set(clean.map((r) => r.email).filter(Boolean))]
  const columns = sql`k.lead,k.phone,lower(k.email) AS email,e.student,e.stage`
  const from = sql`FROM campus.contacts k JOIN campus.enquiries e ON (e.school_id,e.id)=(k.school_id,k.lead)`
  const known = (
    await tx.execute(sql`SELECT ${columns} ${from}
        WHERE k.school_id=campus.school_ctx() AND k.phone=ANY(${sql.param(phones)}::text[])
      UNION SELECT ${columns} ${from}
        WHERE k.school_id=campus.school_ctx() AND lower(k.email)=ANY(${sql.param(emails)}::text[])`)
  ).rows as { lead: string; phone: string; email: string; student: string; stage: string }[]
  const index = new Map<string, typeof known>()
  const add = (key: string, item: (typeof known)[number]) =>
    index.set(key, [...(index.get(key) ?? []), item])
  for (const k of known) {
    if (k.phone) add(k.phone, k)
    if (k.email) add(k.email, k)
  }
  const earlier = new Map<string, Clean[]>()
  const ready: Clean[] = []
  for (const row of clean) {
    const keys = [row.phone, row.email].filter(Boolean)
    // Another child in the same family is a new lead. Without a child's name it is the same enquiry.
    const same = (student: string) =>
      !row.named ||
      student.toLowerCase() === row.student.toLowerCase() ||
      /^(child of |name not given)/i.test(student)
    const twin = keys.flatMap((k) => earlier.get(k) ?? []).find((r) => !r.named || same(r.student))
    const matches = keys.flatMap((k) => index.get(k) ?? []).filter((k) => same(k.student))
    const open = matches.find((k) => k.stage !== 'Lost' && k.stage !== 'Admitted')
    if (twin) {
      problems.push({
        index: row.index,
        status: 'Repeat',
        reason: 'Same contact as an earlier row',
        twin: twin.index,
      })
      continue
    }
    if (open) {
      problems.push({
        index: row.index,
        status: 'Repeat',
        reason: 'Already a lead: ' + open.student + ' (' + open.stage + ')',
        lead: open.lead,
      })
      continue
    }
    if (matches.length && !includeClosed) {
      problems.push({
        index: row.index,
        status: 'Closed',
        reason: matches[0].student + ' was ' + matches[0].stage.toLowerCase() + ' earlier',
        lead: matches[0].lead,
      })
      continue
    }
    for (const k of keys) earlier.set(k, [...(earlier.get(k) ?? []), row])
    ready.push(row)
  }
  problems.sort((a, b) => a.index - b.index)
  return { ready, problems }
}

// Shows what an upload would do. Reads only.
export async function checkLeadImport(tx: Tx, input: unknown): Promise<LeadImportCheck> {
  await manager(tx)
  const c = leadImportCheck.parse(input)
  const { ready, problems } = await review(tx, c.rows, false)
  return { total: c.rows.length, ready: ready.length, rows: problems }
}

export async function saveLeadImport(tx: Tx, input: unknown): Promise<LeadImportResult> {
  const me = await manager(tx)
  const c = leadImportCommand.parse(input)
  // A stuck upload gives up instead of holding the database.
  await tx.execute(sql`SELECT set_config('statement_timeout','20s',true)`)
  const [lock] = (
    await tx.execute(
      sql`SELECT pg_try_advisory_xact_lock(45,hashtext(campus.school_ctx())) AS free`,
    )
  ).rows
  if (!lock.free) throw new Problem(409, 'Another list is being saved. Try again in a few seconds.')
  // The same request sent twice saves once.
  const [before] = (
    await tx.execute(
      sql`SELECT saved,total,created_by FROM campus.lead_imports WHERE id=${c.requestId}`,
    )
  ).rows
  if (before) {
    if (before.created_by !== me.login) throw new Problem(409, 'This upload ID is already in use.')
    return { total: Number(before.total), ready: 0, rows: [], saved: Number(before.saved) }
  }
  // Enquiry forms and webhooks take this lock too, so none can add the same family in between.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(26,hashtext(campus.school_ctx()))`)
  if (c.owner) {
    const found = await tx.execute(
      sql`SELECT 1 FROM campus.directory() WHERE login=${c.owner} AND active AND role<>'Viewer' AND login<>${automationLogin}`,
    )
    if (!found.rowCount) throw invalid('Choose an active counsellor as the owner.')
  }
  const { ready, problems } = await review(tx, c.rows, c.includeClosed)
  if (!ready.length) throw invalid('No row in this list can be added.')
  const [today] = (
    await tx.execute(
      sql`SELECT coalesce(sum(saved-coalesce(removed,0)),0)::int AS n FROM campus.lead_imports WHERE created>now()-interval '1 day'`,
    )
  ).rows
  if (Number(today.n) + ready.length > leadImportDaily)
    throw new Problem(
      429,
      `Your school can upload ${leadImportDaily.toLocaleString('en-IN')} leads in 24 hours. Upload the rest tomorrow.`,
    )
  const leads = ready.map(({ index, named: _, ...r }) => ({
    ...r,
    id: rowId(c.requestId, 'leads', index),
  }))
  const list = {
    id: c.requestId,
    fileName: c.fileName,
    origin: c.origin,
    source: c.source,
    campaign: c.campaign,
    owner: c.owner,
    replyDays: c.replyDays,
    automate: c.automate,
    total: c.rows.length,
  }
  const [done] = (
    await tx.execute(
      sql`SELECT campus.save_lead_import(${JSON.stringify(list)}::jsonb,${JSON.stringify(leads)}::jsonb) AS n`,
    )
  ).rows
  return { total: c.rows.length, ready: ready.length, rows: problems, saved: Number(done.n) }
}

export async function leadImports(tx: Tx): Promise<LeadImport[]> {
  await manager(tx)
  const { rows } =
    await tx.execute(sql`SELECT i.id,i.file_name AS "fileName",i.origin,i.source,i.campaign,
      i.total,i.saved,coalesce(d.name,i.created_by) AS by,i.created,i.undone,i.removed,
      i.undone IS NULL AND i.created>now()-interval '7 days' AS "canUndo"
    FROM campus.lead_imports i LEFT JOIN campus.directory() d ON d.login=i.created_by
    ORDER BY i.created DESC LIMIT 20`)
  return rows as unknown as LeadImport[]
}

const undoErrors: Record<string, () => Problem> = {
  P0002: missing,
  P0001: () => new Problem(409, 'This upload can no longer be undone.'),
}
export async function undoLeadImport(tx: Tx, id: string) {
  await manager(tx)
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw missing()
  try {
    const [row] = (await tx.execute(sql`SELECT * FROM campus.undo_lead_import(${id}::uuid)`)).rows
    return { removed: Number(row.removed), kept: Number(row.kept) }
  } catch (err) {
    const code = (err as { cause?: { code?: string } }).cause?.code
    if (code && undoErrors[code]) throw undoErrors[code]()
    throw err
  }
}

// The contact details of the chosen leads. Each download is written to the audit log.
export async function downloadLeads(
  tx: Tx,
  input: unknown,
  address: string,
): Promise<LeadDownloadRow[]> {
  await writable(tx, true)
  const { leads, filter: f } = leadDownload.parse(input)
  const chosen = leads.length
    ? sql`e.id=ANY(${sql.param(leads)}::uuid[])`
    : sql`(${f.stage}='' OR e.stage=${f.stage}) AND (${f.source}='' OR e.source=${f.source})
      AND (${f.owner}='' OR k.owner=${f.owner})
      AND (${f.grade}::int IS NULL OR coalesce(e.grade,0)=${f.grade}::int)
      AND (${f.q}='' OR position(lower(${f.q}) IN lower(concat_ws(' ',e.student,e.guardian,e.phone,e.source,k.email,
        (SELECT string_agg(p.value,' ') FROM jsonb_each_text(e.profile) p))))>0)
      AND (NOT ${f.ready}::boolean OR (e.stage<>'Admitted' AND EXISTS(SELECT FROM campus.deals w
        WHERE w.school_id=e.school_id AND w.lead=e.id AND w.stage='Won')))`
  // One row more than the limit shows that the list is too long.
  const { rows } =
    await tx.execute(sql`SELECT e.student,e.guardian,e.phone,k.email,e.grade,e.stage,e.source,
      coalesce(e.profile->>'campaign','') AS campaign,coalesce(d.name,k.owner) AS owner,
      (e.created AT TIME ZONE 'Asia/Kolkata')::date::text AS created,e.follow_up::text AS "followUp",e.note
    FROM campus.enquiries e JOIN campus.contacts k ON (k.school_id,k.lead)=(e.school_id,e.id)
    LEFT JOIN campus.directory() d ON d.login=k.owner
    WHERE e.school_id=campus.school_ctx() AND ${chosen}
    ORDER BY e.created DESC,e.id LIMIT ${leadDownloadLimit + 1}`)
  if (!rows.length) throw missing()
  if (rows.length > leadDownloadLimit)
    throw invalid(
      `Download up to ${leadDownloadLimit.toLocaleString('en-IN')} leads at a time. Use the filters first.`,
    )
  const used = [
    f.stage,
    f.source,
    f.owner && 'owner ' + f.owner,
    f.grade === null ? '' : classLabel(f.grade),
    f.q && 'search: ' + f.q,
    f.ready && 'ready to admit',
  ].filter(Boolean)
  const filters = leads.length ? 'Ticked leads' : used.join(', ') || 'All leads'
  await logDownload(tx, 'Leads', rows.length, filters, address)
  return rows as unknown as LeadDownloadRow[]
}

// The rows of an upload that need fixing are only in the browser, so this checks the role and logs.
export async function downloadRowsToFix(tx: Tx, input: unknown, address: string) {
  await writable(tx, true)
  const { rows, fileName } = leadFixDownload.parse(input)
  await logDownload(tx, 'Rows to fix', rows, 'From ' + fileName, address)
  return { logged: true }
}
