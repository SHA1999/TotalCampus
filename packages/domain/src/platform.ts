import {
  activityQuery,
  id as validId,
  schoolAccountCommand,
  accountStateCommand,
  invoiceCommand,
  invoicePaid,
  newSchool,
  operatorCommand,
  planCommand,
  platformSettingsCommand,
  schoolId,
  type AccountState,
  type Growth,
  type PlatformInvoice,
  type PlatformLogEntry,
  type PlatformOperator,
  type PlatformOverview,
  type PlatformPlan,
  type PlatformRole,
  type PlatformSettings,
  type SchoolAccount,
  type SchoolAdded,
  type SchoolDetail,
} from '@campus/contracts'
import { randomBytes } from 'node:crypto'
import { sql, type Tx } from '@campus/database'
import { accounts } from './accounts'
import { denied, invalid, member, Problem } from './base'
import { conflict } from './conflict'
import { identityMode } from './identity'
import { hashPassword } from './security'
import { serverOfSchool } from './fleet'

// The owner portal: the company's view of every school. Migration 093 repeats each of these checks.
export async function team(tx: Tx, ...roles: PlatformRole[]) {
  const { login, permissions } = await member(tx)
  const role = permissions.platform
  if (!role || (roles.length && !roles.includes(role))) throw denied()
  return { login, role }
}
const manages = (tx: Tx) => team(tx, 'Owner', 'Manager')
export const logTeam = (tx: Tx, action: string, school: string | null = null) =>
  tx.execute(sql`INSERT INTO campus.platform_log(actor,school_id,action)
    VALUES(campus.user_ctx(),${school},${action.slice(0, 300)})`)
const none = () => new Problem(404, 'That record no longer exists.')
const iso = (value: unknown) => (value ? new Date(String(value)).toISOString() : null)

// The price is per school and month plus an amount for each student, less the school's discount.
export const monthlyPrice = (
  plan: { base: number; perStudent: number },
  students: number,
  discount: number,
) => Math.round(((plan.base + plan.perStudent * students) * (100 - discount)) / 100)

async function schoolAccounts(tx: Tx, school: string | null = null): Promise<SchoolAccount[]> {
  const { rows } = await tx.execute(sql`SELECT u.*,
      -- A school on its own server keeps its code, which the directory then sends there.
      CASE WHEN u.codes='{}' THEN coalesce((SELECT ARRAY[f.code] FROM campus.fleet_setups f
        JOIN campus.fleet_servers s ON s.id=f.server_id AND NOT s.retired
        WHERE f.school_id=u.school LIMIT 1),'{}') ELSE u.codes END AS codes,a.status,a.reason,a.discount,a.trial_ends::text,
      a.own_server,EXISTS(SELECT FROM campus.fleet_schools l WHERE l.school_id=u.school) AS placed,
      a.manager,t.name AS manager_name,a.contact,a.phone,a.email,a.city,a.note,a.joined,a.version,
      p.id AS plan_id,p.name AS plan_name,p.base,p.per_student,p.student_limit
    FROM campus.platform_usage(${school}::text) u
    JOIN campus.school_accounts a ON a.school_id=u.school
    LEFT JOIN campus.platform_plans p ON p.id=a.plan_id
    LEFT JOIN campus.platform_team() t ON t.login=a.manager
    ORDER BY u.students DESC,u.name`)
  return rows.map((r) => ({
    school: String(r.school),
    name: String(r.name),
    codes: r.codes as string[],
    status: r.status as AccountState,
    reason: String(r.reason),
    plan: r.plan_id
      ? {
          id: String(r.plan_id),
          name: String(r.plan_name),
          studentLimit: r.student_limit as number | null,
        }
      : null,
    discount: Number(r.discount),
    monthly: r.plan_id
      ? monthlyPrice(
          { base: Number(r.base), perStudent: Number(r.per_student) },
          Number(r.students),
          Number(r.discount),
        )
      : 0,
    trialEnds: r.trial_ends as string | null,
    ownServer: !!r.own_server,
    placed: !!r.placed,
    manager: r.manager as string | null,
    managerName: r.manager_name as string | null,
    contact: String(r.contact),
    phone: String(r.phone),
    email: String(r.email),
    city: String(r.city),
    note: String(r.note),
    joined: iso(r.joined),
    version: Number(r.version),
    students: Number(r.students),
    staff: Number(r.staff),
    families: Number(r.families),
    leads: Number(r.leads),
    branches: Number(r.branches),
    bytes: Number(r.bytes),
    activeWeek: Number(r.active_week),
    activeMonth: Number(r.active_month),
    seen: iso(r.seen),
  }))
}
export async function schoolAccount(tx: Tx, input: unknown) {
  const id = schoolId.safeParse(input)
  const [found] = id.success ? await schoolAccounts(tx, id.data) : []
  if (!found) throw none()
  return found
}
async function growth(tx: Tx, school: string | null = null): Promise<Growth> {
  const joined = await tx.execute(
    sql`SELECT month::text,joined FROM campus.platform_growth(${school}::text,12)`,
  )
  const signIns = await tx.execute(
    sql`SELECT day::text,people FROM campus.platform_signins(${school}::text)`,
  )
  return {
    joined: joined.rows.map((r) => ({ month: String(r.month), count: Number(r.joined) })),
    signIns: signIns.rows.map((r) => ({ day: String(r.day), count: Number(r.people) })),
  }
}
async function entries(tx: Tx, limit: number, school?: string, input?: unknown) {
  const older = activityQuery.parse(input)
  const { rows } = await tx.execute(sql`SELECT l.id,l.at,coalesce(t.name,l.actor) AS actor,
      l.school_id,u.name AS school_name,l.action
    FROM campus.platform_log l
    LEFT JOIN campus.platform_team() t ON t.login=l.actor
    LEFT JOIN campus.platform_names() u ON u.school=l.school_id
    WHERE true ${school ? sql`AND l.school_id=${school}` : sql``}
      ${older ? sql`AND l.id<${older}` : sql``}
    ORDER BY l.id DESC LIMIT ${limit}`)
  return rows.map((r): PlatformLogEntry => ({
    id: Number(r.id),
    at: iso(r.at)!,
    actor: String(r.actor),
    school: r.school_id as string | null,
    schoolName: r.school_name as string | null,
    action: String(r.action),
  }))
}
async function invoices(tx: Tx, school?: string) {
  const { rows } = await tx.execute(sql`SELECT i.id,i.number,i.school_id AS school,
      u.name AS "schoolName",to_char(i.period,'YYYY-MM') AS month,i.months,i.plan,i.students,i.base,
      i.per_student AS "perStudent",i.discount,i.amount,i.gst,i.tax,i.amount+i.tax AS total,
      i.issued::text,i.due::text,i.status='Issued' AND i.due<current_date AS overdue,i.status,
      i.paid::text,i.method,i.reference
    FROM campus.platform_invoices i JOIN campus.platform_names() u ON u.school=i.school_id
    ${school ? sql`WHERE i.school_id=${school}` : sql``}
    ORDER BY i.issued DESC,i.number DESC LIMIT 500`)
  return rows.map((r) => ({
    ...r,
    ...Object.fromEntries(
      ['base', 'perStudent', 'amount', 'tax', 'total'].map((k) => [k, Number(r[k])]),
    ),
  })) as unknown as PlatformInvoice[]
}

export async function platformOverview(tx: Tx): Promise<PlatformOverview> {
  const { role } = await team(tx)
  const [due] = (
    await tx.execute(sql`SELECT count(*)::int AS count,coalesce(sum(amount+tax),0) AS amount,
        count(*) FILTER (WHERE due<current_date)::int AS overdue,current_date::text AS today
      FROM campus.platform_invoices WHERE status='Issued'`)
  ).rows
  return {
    role,
    schools: await schoolAccounts(tx),
    growth: await growth(tx),
    activity: await entries(tx, 8),
    unpaid: { count: Number(due.count), amount: Number(due.amount), overdue: Number(due.overdue) },
    today: String(due.today),
  }
}
export async function platformSchool(tx: Tx, id: unknown): Promise<SchoolDetail> {
  await team(tx)
  const account = await schoolAccount(tx, id)
  const { school } = account
  const [set] = (
    await tx.execute(sql`SELECT payments,ai FROM campus.platform_usage(${school}::text)`)
  ).rows
  const keys = accounts(school)
  const one = (...names: (keyof typeof keys)[]) => names.find((name) => keys[name]) ?? null
  return {
    account,
    growth: await growth(tx, school),
    connected: [
      { name: 'Online payment', provider: set.payments as string | null },
      { name: 'Email', provider: one('Gmail', 'Outlook') },
      { name: 'WhatsApp', provider: one('WhatsApp') },
      { name: 'Calls and SMS', provider: one('Twilio', 'Exotel', 'MSG91') },
      { name: 'AI', provider: set.ai as string | null },
    ],
    server: await serverOfSchool(tx, school),
    invoices: await invoices(tx, school),
    activity: await entries(tx, 20, school),
  }
}

const password = () => randomBytes(12).toString('base64url')
export async function addSchool(tx: Tx, input: unknown): Promise<SchoolAdded> {
  await manages(tx)
  const c = newSchool.parse(input)
  await planOf(tx, c.planId)
  const taken = await tx.execute(sql`SELECT
      EXISTS(SELECT FROM campus.platform_names() WHERE school=${c.id}) AS id,
      campus.code_taken(${c.code}) AS code`)
  if (taken.rows[0].id) throw new Problem(409, 'Another school already has this ID.')
  if (taken.rows[0].code) throw new Problem(409, 'Another school already uses this code.')
  const trial = c.trialDays !== null
  const secret = password()
  // With Keycloak the password belongs to the account there, which the API makes next.
  const hashed = !trial || identityMode() === 'keycloak' ? null : await hashPassword(secret)
  await tx.execute(
    trial
      ? sql`SELECT campus.add_school(${c.id},${c.name},${c.code},${c.admin},${hashed})`
      : sql`SELECT campus.add_own_server_school(${c.id},${c.name},${c.code})`,
  )
  await tx.execute(sql`UPDATE campus.school_accounts SET plan_id=${c.planId},contact=${c.admin},
      phone=${c.phone},email=${c.email},city=${c.city},trial_ends=current_date+${c.trialDays}::int
    WHERE school_id=${c.id}`)
  await logTeam(
    tx,
    trial
      ? `Added the school with a ${c.trialDays}-day trial`
      : 'Added the school without a trial, for its own server',
    c.id,
  )
  return { school: c.id, account: trial ? { login: 'staff-' + c.id, password: secret } : null }
}
async function planOf(tx: Tx, id: string | null, kept?: string) {
  if (!id) return
  const [plan] = (
    await tx.execute(sql`SELECT name,active FROM campus.platform_plans WHERE id=${id}`)
  ).rows
  if (!plan) throw none()
  if (!plan.active && id !== kept) throw invalid(`${plan.name} is no longer offered.`)
  return String(plan.name)
}
export async function saveSchoolAccount(tx: Tx, id: unknown, input: unknown) {
  await manages(tx)
  const c = schoolAccountCommand.parse(input)
  const old = await schoolAccount(tx, id)
  const plan = await planOf(tx, c.planId, old.plan?.id)
  const people = await operators(tx)
  if (
    c.manager !== old.manager &&
    c.manager &&
    !people.some((p) => p.login === c.manager && p.active)
  )
    throw invalid('Choose an active member of your team to look after this school.')
  const saved = await tx.execute(sql`UPDATE campus.school_accounts SET plan_id=${c.planId},
      discount=${c.discount},trial_ends=${c.trialEnds}::date,manager=${c.manager},contact=${c.contact},
      phone=${c.phone},email=${c.email},city=${c.city},note=${c.note},version=version+1
    WHERE school_id=${old.school} AND version=${c.version}`)
  if (!saved.rowCount) throw conflict()
  const changes = [
    c.planId !== (old.plan?.id ?? null) &&
      (plan ? `Moved to the ${plan} plan` : 'Removed the plan'),
    c.discount !== old.discount && `Set the discount to ${c.discount}%`,
    c.trialEnds !== old.trialEnds &&
      (c.trialEnds ? `Set the trial to end on ${c.trialEnds}` : 'Removed the trial end date'),
    c.manager !== old.manager &&
      (c.manager
        ? `Gave the account to ${people.find((p) => p.login === c.manager)!.name}`
        : 'Left the account without a manager'),
  ].filter((x): x is string => !!x)
  for (const change of changes.length ? changes : ['Changed the contact details'])
    await logTeam(tx, change, old.school)
  return platformSchool(tx, old.school)
}
// Pausing closes every door of the school at its next request. Records stay as they are.
export async function setSchoolState(tx: Tx, id: unknown, input: unknown) {
  await manages(tx)
  const c = accountStateCommand.parse(input)
  const old = await schoolAccount(tx, id)
  if (c.status !== 'Active' && !c.reason) throw invalid('Give a reason, so your team knows why.')
  if (c.status === old.status) return platformSchool(tx, old.school)
  if (c.status === 'Closed') await team(tx, 'Owner')
  if (old.status === 'Closed') await team(tx, 'Owner')
  const saved = await tx.execute(sql`UPDATE campus.school_accounts
    SET status=${c.status},reason=${c.status === 'Active' ? '' : c.reason},version=version+1
    WHERE school_id=${old.school} AND version=${c.version}`)
  if (!saved.rowCount) throw conflict()
  const done = {
    Active:
      old.status === 'Trial'
        ? 'Ended the trial and made the account active'
        : 'Opened the school again',
    Paused: 'Paused the school: ' + c.reason,
    Closed: 'Closed the account: ' + c.reason,
  }[c.status]
  await logTeam(tx, done, old.school)
  return platformSchool(tx, old.school)
}

export async function platformPlans(tx: Tx): Promise<PlatformPlan[]> {
  await team(tx)
  const { rows } = await tx.execute(sql`SELECT p.id,p.name,p.about,p.base,
      p.per_student AS "perStudent",p.student_limit AS "studentLimit",p.active,p.version,
      (SELECT count(*)::int FROM campus.school_accounts a WHERE a.plan_id=p.id AND a.status<>'Closed') AS schools
    FROM campus.platform_plans p ORDER BY NOT p.active,p.base+p.per_student*500,p.name`)
  return rows.map((r) => ({
    ...r,
    base: Number(r.base),
    perStudent: Number(r.perStudent),
  })) as unknown as PlatformPlan[]
}
export async function savePlan(tx: Tx, input: unknown) {
  await manages(tx)
  const c = planCommand.parse(input)
  if (!c.base && !c.perStudent)
    throw invalid('Enter a monthly price, a price per student, or both.')
  const [twin] = (
    await tx.execute(
      sql`SELECT 1 FROM campus.platform_plans WHERE lower(name)=lower(${c.name}) AND id<>${c.id}`,
    )
  ).rows
  if (twin) throw new Problem(409, 'Another plan already has this name.')
  const saved = c.version
    ? await tx.execute(sql`UPDATE campus.platform_plans SET name=${c.name},about=${c.about},
        base=${c.base},per_student=${c.perStudent},student_limit=${c.studentLimit},active=${c.active},
        version=version+1 WHERE id=${c.id} AND version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.platform_plans(id,name,about,base,per_student,student_limit)
        VALUES(${c.id},${c.name},${c.about},${c.base},${c.perStudent},${c.studentLimit})
        ON CONFLICT DO NOTHING`)
  if (saved.rowCount) await logTeam(tx, `${c.version ? 'Changed' : 'Added'} the ${c.name} plan`)
  // A retry of a new plan finds it already there.
  else if (c.version) throw conflict()
  return platformPlans(tx)
}

export async function platformInvoices(tx: Tx) {
  await team(tx)
  return invoices(tx)
}
export async function issueInvoice(tx: Tx, input: unknown): Promise<PlatformInvoice> {
  await manages(tx)
  const c = invoiceCommand.parse(input)
  // One at a time, so numbers have no gaps and a month is never billed twice.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('campus.platform_invoices'))`)
  const again = (await invoices(tx, c.school)).find((x) => x.id === c.id)
  if (again) return again
  const account = await schoolAccount(tx, c.school)
  if (!account.plan) throw invalid('Choose a plan for this school first.')
  if (account.status === 'Closed') throw invalid('This account is closed.')
  if (!account.monthly)
    throw invalid('This school pays nothing on its plan, so there is no invoice.')
  const period = c.month + '-01'
  const [twin] = (
    await tx.execute(sql`SELECT number FROM campus.platform_invoices
      WHERE school_id=${c.school} AND status<>'Cancelled'
        AND daterange(period,(period+make_interval(months=>months))::date)
          && daterange(${period}::date,(${period}::date+make_interval(months=>${c.months}::int))::date)`)
  ).rows
  if (twin) throw new Problem(409, `Invoice ${twin.number} already covers part of this time.`)
  const settings = await platformSettings(tx)
  const amount = account.monthly * c.months
  const tax = Math.round((amount * settings.gst) / 100)
  await tx.execute(sql`INSERT INTO campus.platform_invoices(id,number,school_id,period,months,plan,students,
      base,per_student,discount,amount,gst,tax,issued,due)
    SELECT ${c.id},y.prefix||lpad((1+(SELECT count(*) FROM campus.platform_invoices
        WHERE number LIKE y.prefix||'%'))::text,4,'0'),${c.school},${period},${c.months},p.name,
      ${account.students},p.base,p.per_student,${account.discount},${amount},${settings.gst},${tax},
      current_date,current_date+${settings.dueDays}::int
    FROM campus.platform_plans p,(SELECT 'CW-'||to_char(current_date-interval '3 months','YYYY')||'-' AS prefix) y
    WHERE p.id=${account.plan.id}`)
  const made = (await invoices(tx, c.school)).find((x) => x.id === c.id)!
  await logTeam(tx, `Issued invoice ${made.number}`, c.school)
  return made
}
async function changeInvoice(tx: Tx, id: unknown, set: ReturnType<typeof sql>, action: string) {
  const parsed = validId.safeParse(id)
  if (!parsed.success) throw none()
  const [row] = (
    await tx.execute(sql`UPDATE campus.platform_invoices SET ${set}
      WHERE id=${parsed.data} AND status='Issued' RETURNING number,school_id`)
  ).rows
  if (!row) throw new Problem(409, 'This invoice is already paid or cancelled.')
  await logTeam(tx, `${action} invoice ${row.number}`, String(row.school_id))
  return (await invoices(tx, String(row.school_id))).find((x) => x.id === parsed.data)!
}
export async function payInvoice(tx: Tx, id: unknown, input: unknown) {
  await manages(tx)
  const c = invoicePaid.parse(input)
  const [{ today }] = (await tx.execute(sql`SELECT current_date::text AS today`)).rows
  if (c.paid > String(today)) throw invalid('The payment date cannot be in the future.')
  return changeInvoice(
    tx,
    id,
    sql`status='Paid',paid=${c.paid},method=${c.method},reference=${c.reference}`,
    'Recorded payment of',
  )
}
export async function cancelInvoice(tx: Tx, id: unknown) {
  await manages(tx)
  return changeInvoice(tx, id, sql`status='Cancelled'`, 'Cancelled')
}

async function operators(tx: Tx): Promise<PlatformOperator[]> {
  const { rows } = await tx.execute(sql`SELECT * FROM campus.platform_team()`)
  return rows.map((r) => ({
    login: String(r.login),
    name: String(r.name),
    role: r.role as PlatformRole,
    active: !!r.active,
    twoStep: !!r.two_step,
    seen: iso(r.seen),
    schools: Number(r.schools),
  }))
}
export async function platformTeam(tx: Tx) {
  await team(tx)
  return operators(tx)
}
export async function saveOperator(tx: Tx, input: unknown) {
  await team(tx, 'Owner')
  const c = operatorCommand.parse(input)
  if (c.login === 'automation') throw invalid('Choose another username.')
  const people = await operators(tx)
  const old = people.find((p) => p.login === c.login)
  if (!old && !c.password)
    throw invalid('Give the new member a password of at least 12 characters.')
  const others = people.filter((p) => p.login !== c.login && p.role === 'Owner' && p.active)
  if (!others.length && (c.role !== 'Owner' || !c.active))
    throw new Problem(409, 'The portal needs an owner. Make someone else an owner first.')
  const hashed = c.password && identityMode() !== 'keycloak' ? await hashPassword(c.password) : null
  await tx.execute(
    sql`SELECT campus.save_operator(${c.login},${c.name},${c.role},${c.active},${hashed})`,
  )
  await logTeam(
    tx,
    !old
      ? `Added ${c.name} to the team as ${c.role}`
      : !c.active && old.active
        ? `Stopped the access of ${c.name}`
        : c.role !== old.role
          ? `Made ${c.name} ${c.role === 'Owner' ? 'an owner' : 'a ' + c.role.toLowerCase()}`
          : `Changed the account of ${c.name}`,
  )
  return operators(tx)
}
export async function platformActivity(tx: Tx, older?: unknown) {
  await team(tx)
  const found = await entries(tx, 51, undefined, older)
  return { entries: found.slice(0, 50), more: found.length > 50 }
}
export async function platformSettings(tx: Tx): Promise<PlatformSettings> {
  await team(tx)
  const [row] = (
    await tx.execute(sql`SELECT company,address,gstin,gst,trial_days AS "trialDays",
      due_days AS "dueDays",version FROM campus.platform_settings`)
  ).rows
  return row as PlatformSettings
}
export async function savePlatformSettings(tx: Tx, input: unknown) {
  await team(tx, 'Owner')
  const c = platformSettingsCommand.parse(input)
  const saved = await tx.execute(sql`UPDATE campus.platform_settings SET company=${c.company},
      address=${c.address},gstin=${c.gstin},gst=${c.gst},trial_days=${c.trialDays},due_days=${c.dueDays},
      version=version+1 WHERE version=${c.version}`)
  if (!saved.rowCount) throw conflict()
  await logTeam(tx, 'Changed the portal settings')
  return platformSettings(tx)
}
