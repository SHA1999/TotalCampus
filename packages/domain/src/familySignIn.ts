// Sign-in for students and parents: ready-made passwords, one-time codes and the message that carries
// the details. A password exists in the clear only in the answer to the family that opened its link.
import { randomInt } from 'node:crypto'
import {
  detailsLink,
  fillMessage,
  signInQuery,
  type DetailsCheck,
  type LinkedSignIn,
  type SignInDetails,
  type SignInPage,
  type SignInStatus,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { Problem, requireAccess } from './base'
import { identityMode, keycloakUsername } from './identity'
import { messageRule, placeMessage } from './messaging'
import { detailsUrl } from './onboarding/family'
import { activationToken, tokenHash } from './onboarding/links'
import { passwordWords } from './passwordWords'

type SQL = ReturnType<typeof sql>
// What a parent types to sign in: their mobile number, or their email, as long as nobody else at the
// school has it. Otherwise the username.
export const parentName = (login: SQL, phone: SQL, email: SQL) => sql`CASE
  WHEN ${phone}<>'' AND campus.family_login(${phone})=${login} THEN ${phone}
  WHEN ${email}<>'' AND campus.family_login(${email})=${login} THEN ${email} ELSE ${login} END`
// The name with its school where one Keycloak serves every school.
export const signInName = (school: string, login: string) =>
  identityMode() === 'keycloak' ? keycloakUsername(school, login) : login

export type Ways = { school: string; password: boolean; code: boolean }
// What the school lets families use. Readable before anybody signs in.
export async function familyWays(tx: Tx): Promise<Ways> {
  const [ways] = (await tx.execute(sql`SELECT school,password,code FROM campus.family_ways()`)).rows
  if (!ways) throw new Problem(404, 'Record not found for this school.')
  return ways as Ways
}
// The one family sign-in behind a mobile number, an email or a username, if there is exactly one.
export async function familyLogin(tx: Tx, school: string, who: string) {
  const [name, ending, ...extra] = who.split('@')
  const plain = ending === school && !extra.length ? name : who
  const [row] = (await tx.execute(sql`SELECT campus.family_login(${plain}) AS login`)).rows
  return row?.login ? String(row.login) : undefined
}
// Families in a school that uses only codes have no password sign-in, whatever was set before.
export async function passwordAllowed(tx: Tx) {
  const [row] = (
    await tx.execute(sql`SELECT w.password OR NOT campus.is_family(m.profiles) AS ok
      FROM campus.memberships m CROSS JOIN campus.family_ways() w WHERE m.user_id=campus.user_ctx()`)
  ).rows
  return row?.ok !== false
}

// Like River-Mango-4827-Sky: easy for a child to read and type. About 43 bits, which holds because an
// account locks after a few wrong tries.
export function newPassword() {
  const word = () => {
    const picked = passwordWords[randomInt(passwordWords.length)]
    return picked[0].toUpperCase() + picked.slice(1)
  }
  return [word(), word(), randomInt(1000, 10000), word()].join('-')
}

const hidden = (phone: string) => (phone ? '••••••' + phone.slice(-4) : '')
const hiddenEmail = (email: string) => email.replace(/^(.)[^@]*/, '$1•••')

// The adult a sign-in belongs to: the parent, or for a student the guardian who gets their messages.
const adult = sql`LEFT JOIN LATERAL (SELECT x.name,x.phone,x.email FROM campus.guardians x
  WHERE x.school_id=p.school_id AND x.merged_into IS NULL AND (x.id=p.guardian_id OR (p.guardian_id IS NULL AND EXISTS(
   SELECT FROM campus.student_guardians l WHERE (l.school_id,l.guardian_id)=(x.school_id,x.id)
    AND l.student_id=p.student_id AND l.status='Verified')))
  ORDER BY EXISTS(SELECT FROM campus.portal_logins o WHERE (o.school_id,o.guardian_id)=(x.school_id,x.id)) DESC,
   x.phone<>'' DESC,x.id LIMIT 1) g ON true`

// What is behind an open link. A parent's link also covers their children who have not seen theirs.
async function behind(tx: Tx, token: string) {
  const [a] = (
    await tx.execute(sql`SELECT a.login,a.tries,p.guardian_id,coalesce(g.phone,'') AS phone,coalesce(g.email,'') AS email
      FROM campus.account_activations a JOIN campus.portal_logins p ON (p.school_id,p.login)=(a.school_id,a.login)
      ${adult} WHERE a.token_hash=${tokenHash(token)} AND a.used IS NULL AND a.expires>now() AND a.tries<5
      FOR UPDATE OF a`)
  ).rows
  if (!a)
    throw new Problem(
      410,
      'This link no longer works. Sign in with a code, use Forgot password, or ask the school office for a new link.',
    )
  const { rows } =
    await tx.execute(sql`SELECT m.login,m.name,m.profiles,p.guardian_id IS NULL AS student
      FROM campus.account_security() m JOIN campus.portal_logins p ON p.login=m.login
      JOIN campus.account_activations a ON a.login=m.login AND a.used IS NULL
      WHERE m.active AND (m.login=${a.login} OR p.student_id IN (SELECT l.student_id FROM campus.student_guardians l
        WHERE l.guardian_id=${a.guardian_id}::uuid AND l.status='Verified'))
      ORDER BY m.login<>${a.login},m.name`)
  const people = rows
    .filter((r) => (r.profiles as string[]).every((x) => x === 'Parent' || x === 'Student'))
    .map((r) => ({
      login: String(r.login),
      name: String(r.name),
      role: r.student ? ('Student' as const) : ('Parent' as const),
    }))
  if (!people.length) throw new Problem(410, 'This link no longer works. Ask the school office.')
  return {
    login: String(a.login),
    tries: Number(a.tries),
    phone: String(a.phone),
    email: String(a.email),
    people,
  }
}
export async function checkDetails(tx: Tx, input: unknown): Promise<DetailsCheck> {
  const found = await behind(tx, detailsLink.parse(input).token)
  const { school } = await familyWays(tx)
  return { school, people: found.people.map((p) => p.name), digits: !!found.phone }
}
type Opened = { wrong: number } | { wrong?: undefined; details: SignInDetails }
// Uses up the link and makes the passwords. The caller sets them, or gives the link back.
export async function openDetails(tx: Tx, input: unknown): Promise<Opened> {
  const { token, digits } = detailsLink.parse(input)
  const found = await behind(tx, token)
  if (found.phone && digits !== found.phone.slice(-4)) {
    await tx.execute(
      sql`UPDATE campus.account_activations SET tries=tries+1 WHERE login=${found.login}`,
    )
    return { wrong: 4 - found.tries }
  }
  const ways = await familyWays(tx)
  for (const { login } of found.people)
    await tx.execute(
      sql`UPDATE campus.account_activations SET used=now(),send=false WHERE login=${login}`,
    )
  return {
    details: {
      school: ways.school,
      code: ways.code,
      people: found.people.map((p) => ({ ...p, password: ways.password ? newPassword() : null })),
      phone: hidden(found.phone),
      email: hiddenEmail(found.email),
    },
  }
}
export async function returnDetails(tx: Tx, logins: string[]) {
  for (const login of logins)
    await tx.execute(sql`UPDATE campus.account_activations SET used=NULL WHERE login=${login}`)
}

const seconds = () => Math.floor(Date.now() / 1000)
// A new link for a family sign-in, sent by the school's channels when `deliver` is on.
export async function issueSignIn(tx: Tx, school: string, login: string, deliver: boolean) {
  const issued = seconds()
  const { token, hash } = activationToken(school, login, issued)
  const [{ ok }] = (
    await tx.execute(
      sql`SELECT campus.issue_sign_in(${login},${hash},to_timestamp(${issued}),${deliver}) AS ok`,
    )
  ).rows
  if (!ok)
    throw new Problem(
      409,
      'This sign-in is off, or belongs to a member of staff. Change it in Team access.',
    )
  return detailsUrl(school, token)
}

// The Student IDs and the parent's username, for the welcome message. A mobile number is shown in part,
// because an email can be forwarded.
function identities(school: string, r: Record<string, unknown>) {
  const names = r.names as string[]
  const numbers = r.numbers as string[]
  const name = String(r.username)
  return {
    student_id: names
      .map((child, i) => numbers[i] && (names.length > 1 ? `${child} ${numbers[i]}` : numbers[i]))
      .filter(Boolean)
      .join(', '),
    username: r.student
      ? ''
      : name === r.login
        ? signInName(school, name)
        : name === r.phone
          ? name.slice(0, 5) + 'XXXXX'
          : name,
  }
}
// The details that wait for their message. Runs as the school's automation member.
export async function placeSignIns(tx: Tx, school: string) {
  const { rows } =
    await tx.execute(sql`SELECT a.login,extract(epoch FROM a.created)::bigint AS issued,
      to_char(a.expires AT TIME ZONE 'Asia/Kolkata','FMDD Month YYYY') AS until,
      p.guardian_id IS NULL AS student,coalesce(g.name,'Parent') AS guardian,coalesce(g.phone,'') AS phone,
      coalesce(g.email,'') AS email,kids.names,kids.numbers,kids.lead,
      ${parentName(sql`a.login`, sql`coalesce(g.phone,'')`, sql`coalesce(g.email,'')`)} AS username,
      p.guardian_id IS NULL AND EXISTS(SELECT FROM campus.student_guardians l
       JOIN campus.portal_logins o ON (o.school_id,o.guardian_id)=(l.school_id,l.guardian_id)
       WHERE (l.school_id,l.student_id)=(p.school_id,p.student_id) AND l.status='Verified') AS parent_ready
    FROM campus.account_activations a JOIN campus.portal_logins p ON (p.school_id,p.login)=(a.school_id,a.login)
    ${adult}
    CROSS JOIN LATERAL (SELECT array_agg(s.name ORDER BY s.name) AS names,array_agg(coalesce(s.student_number,'') ORDER BY s.name) AS numbers,(array_agg(x.enquiry_id ORDER BY s.name))[1] AS lead
     FROM campus.students s JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
     WHERE s.school_id=p.school_id AND (s.id=p.student_id OR s.id IN (SELECT l.student_id FROM campus.student_guardians l
      WHERE (l.school_id,l.guardian_id)=(p.school_id,p.guardian_id) AND l.status='Verified'))) kids
    WHERE a.send AND a.used IS NULL ORDER BY a.created,a.login LIMIT 20 FOR UPDATE OF a SKIP LOCKED`)
  if (!rows.length) return
  const rule = await messageRule(tx, 'Sign-in details')
  const ways = await familyWays(tx)
  for (const r of rows) {
    const login = String(r.login)
    await tx.execute(sql`UPDATE campus.account_activations SET send=false WHERE login=${login}`)
    if (!rule.enabled || !r.lead) continue
    const names = r.names as string[]
    const facts = {
      guardian: String(r.guardian),
      students:
        names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0],
      first_name: names[0].split(' ')[0],
      school: ways.school,
      ...identities(school, r),
      sign_in: r.parent_ready
        ? `This sign-in is for ${names[0].split(' ')[0]}. You keep the one you already have.`
        : ways.code
          ? 'Your mobile number or email also works, with a one-time code.'
          : r.student
            ? ''
            : 'Your mobile number or email works in place of the username.',
      details_link: `{activation:${login}}`,
      until: String(r.until),
    }
    await placeMessage(
      tx,
      school,
      {
        kind: 'Sign-in details',
        lead: String(r.lead),
        phone: String(r.phone),
        email: String(r.email),
        login,
      },
      {
        key: `sign-in:${login}:${r.issued}`,
        onboarding: null,
        subject: fillMessage(rule.subject, facts),
        body: fillMessage(rule.body, facts),
        facts,
      },
    )
  }
}

// How far the details have come. The newest link decides, whoever signed in before it.
const state = sql`CASE
  WHEN x.opened IS NULL AND x.issued IS NOT NULL THEN CASE
   WHEN x.ends<=now() THEN 'Link ended'
   WHEN x.waiting OR x.status IN ('Queued','Sending','Scheduled') THEN 'Sending'
   WHEN x.status IN ('Sent','Delivered','Sent by hand') THEN x.status
   WHEN x.status IS NOT NULL THEN 'Not delivered' ELSE 'Not sent' END
  WHEN x.last_sign_in IS NOT NULL THEN 'Signed in'
  WHEN x.printed IS NOT NULL THEN 'Slip printed' WHEN x.opened IS NOT NULL THEN 'Details opened' ELSE 'Not sent' END`
const listed = (pupil: string | null) =>
  sql`(SELECT x.*,${state} AS state FROM (SELECT i.*,campus.slip_printed(i.login) AS printed FROM campus.sign_ins(${pupil}::uuid) i) x) s`
const time = (value: unknown) => (value ? new Date(String(value)).toISOString() : null)
const asStatus = (r: Record<string, unknown>): SignInStatus => {
  const state = r.state as SignInStatus['state']
  const messaged = ['Sent', 'Delivered', 'Sent by hand', 'Not delivered', 'Sending'].includes(state)
  return {
    login: String(r.login),
    name: String(r.name),
    role: r.role as SignInStatus['role'],
    guardianId: r.guardian_id ? String(r.guardian_id) : null,
    studentId: r.student_id ? String(r.student_id) : null,
    students: r.students as string[],
    state,
    channel: messaged && r.channel && r.channel !== 'By hand' ? String(r.channel) : null,
    detail: state === 'Not delivered' ? String(r.detail || 'No channel could carry it') : '',
    at: time(
      state === 'Signed in'
        ? r.last_sign_in
        : state === 'Details opened' || state === 'Slip printed'
          ? r.opened
          : state === 'Link ended'
            ? r.ends
            : messaged
              ? r.sent
              : null,
    ),
    ends: r.opened ? null : time(r.ends),
    lastSignIn: time(r.last_sign_in),
  }
}
// The sign-ins of one student and their guardians, with the links that are still open.
export async function studentSignIns(tx: Tx, pupil: string): Promise<LinkedSignIn[]> {
  const { rows } = await tx.execute(
    sql`SELECT s.*,campus.school_ctx() AS school FROM ${listed(pupil)}`,
  )
  return rows.map((r) => {
    const status = asStatus(r)
    const open = status.ends && Date.parse(status.ends) > Date.now()
    const token = () => activationToken(String(r.school), status.login, Number(r.issued)).token
    return { ...status, link: open ? detailsUrl(String(r.school), token()) : null }
  })
}
export async function signInList(tx: Tx, input: unknown): Promise<SignInPage> {
  await requireAccess(tx, 'manageAcademics')
  const { q, show, page } = signInQuery.parse(input)
  const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%'
  const { rows } =
    await tx.execute(sql`SELECT s.*,count(*) OVER()::int AS total FROM ${listed(null)}
    WHERE (${q}='' OR s.name ILIKE ${like} OR s.login ILIKE ${like} OR array_to_string(s.students,' ') ILIKE ${like})
     AND (${show}='All' OR (${show}='Not signed in' AND s.last_sign_in IS NULL)
      OR (${show}='Needs attention' AND s.state IN ('Not sent','Not delivered','Link ended')))
    ORDER BY s.name,s.login LIMIT 10 OFFSET ${page * 10}`)
  return { rows: rows.map(asStatus), total: Number(rows[0]?.total ?? 0) }
}
export async function sendSignInDetails(tx: Tx, login: string) {
  await requireAccess(tx, 'manageAcademics')
  const [{ school }] = (await tx.execute(sql`SELECT campus.school_ctx() AS school`)).rows
  await issueSignIn(tx, String(school), login, true)
  return { sent: true }
}
