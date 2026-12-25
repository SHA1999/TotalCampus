// The verification engine: automated checks on a submitted case. Each check returns Pass, Fail or Review.
import { createHash } from 'node:crypto'
import type { CheckKind, DocumentRequirement, FamilyApplication } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { sandboxKyc, type KycProvider } from '@campus/integrations'
import { unseal } from '../cipher'
import { schoolToday } from '../ledger'
import { requirementsFor, type CaseRow } from './common'

export type CheckResult = {
  kind: CheckKind
  result: 'Pass' | 'Fail' | 'Review'
  detail: string
  document?: string
}
type Doc = {
  id: string
  requirement_id: string
  name: string
  kind: string
  bytes: number
  sha256: string
  expires_on: string | null
  status: string
}
const typeOf: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  png: 'image/png',
}
const plus = (day: string, days: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10)
const same = (a: unknown, b: unknown) =>
  String(a ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ') ===
  String(b ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')

// The provider can be replaced by an authorised one behind the same interface.
let provider: KycProvider = sandboxKyc()
export function useKycProvider(p: KycProvider) {
  provider = p
}

export async function runChecks(tx: Tx, c: CaseRow, school: string) {
  const data = c.submitted as unknown as FamilyApplication
  const results: CheckResult[] = []
  const requirements = await requirementsFor(tx, c)
  const { rows } =
    await tx.execute(sql`SELECT id,requirement_id,name,kind,bytes,sha256,expires_on::text,status
    FROM campus.onboarding_documents WHERE onboarding_id=${c.id} AND status<>'Superseded'`)
  const docs = rows as unknown as Doc[]
  const byRequirement = new Map(docs.map((d) => [d.requirement_id, d]))
  const today = await schoolToday(tx)

  // Completeness: every mandatory requirement has a current upload that was not rejected.
  const missing = requirements.filter((r) => {
    const d = byRequirement.get(r.id)
    return r.mandatory && (!d || d.status === 'Rejected' || d.status === 'Correction requested')
  })
  results.push(
    missing.length
      ? {
          kind: 'Completeness',
          result: 'Fail',
          detail: 'Missing: ' + missing.map((r) => r.name).join(', '),
        }
      : {
          kind: 'Completeness',
          result: 'Pass',
          detail: requirements.some((r) => r.mandatory)
            ? 'Every required document is present.'
            : 'The school asks for no required documents for this class.',
        },
  )

  for (const r of requirements) {
    const d = byRequirement.get(r.id)
    if (!d || d.status === 'Verified') continue
    // Format: type sniffed at upload, checked again against the requirement as it is now.
    const allowed = (r.formats as string[]).map((f) => typeOf[f])
    if (!allowed.includes(d.kind) || d.bytes > r.maxBytes)
      results.push({
        kind: 'Format',
        result: 'Fail',
        detail: `${r.name}: ${!allowed.includes(d.kind) ? 'this file type is not accepted' : 'the file is too large'}.`,
        document: d.id,
      })
    else
      results.push({
        kind: 'Format',
        result: 'Pass',
        detail: `${r.name}: accepted type and size.`,
        document: d.id,
      })
    // Expiry.
    if (r.needsExpiry) {
      if (!d.expires_on)
        results.push({
          kind: 'Expiry',
          result: 'Fail',
          detail: `${r.name}: no expiry date was given.`,
          document: d.id,
        })
      else if (d.expires_on < today)
        results.push({
          kind: 'Expiry',
          result: 'Fail',
          detail: `${r.name}: expired on ${d.expires_on}.`,
          document: d.id,
        })
      else if (d.expires_on < plus(today, 30))
        results.push({
          kind: 'Expiry',
          result: 'Review',
          detail: `${r.name}: expires within 30 days, on ${d.expires_on}.`,
          document: d.id,
        })
      else
        results.push({
          kind: 'Expiry',
          result: 'Pass',
          detail: `${r.name}: valid until ${d.expires_on}.`,
          document: d.id,
        })
    }
    // Provider: an authorised third party matches the identity number to the document.
    if (r.verification === 'Provider') {
      let identity = ''
      if (c.identity_sealed)
        identity = unseal(`${school}:onboarding:${c.id}:identity`, c.identity_sealed).toString()
      const answer = await provider.verify({
        kind: r.name,
        identityNumber: identity,
        name: data.student.name,
        birthDate: data.student.birthDate,
        sha256: d.sha256,
      })
      results.push({
        kind: 'Provider',
        result: answer.result,
        detail: `${r.name}: ${answer.detail}`,
        document: d.id,
      })
    }
  }

  // Consistency with what the CRM and the online application already hold.
  const [lead] = (
    await tx.execute(sql`SELECT e.student,e.phone,e.profile->>'birthDate' AS birth,a.birth_date::text AS applied
      FROM campus.enquiries e LEFT JOIN campus.applications a ON (a.school_id,a.id)=(e.school_id,e.id)
      WHERE e.id=${c.lead_id}`)
  ).rows
  const issues: string[] = []
  if (lead && !same(lead.student, data.student.name))
    issues.push('the child’s name differs from the name the school already has')
  const birth = lead?.applied || lead?.birth
  if (birth && birth !== data.student.birthDate)
    issues.push('the birth date differs from what the family gave earlier')
  if (!data.guardians.some((g) => g.phone === c.phone))
    issues.push('no guardian has the mobile number the school has been using')
  results.push(
    issues.length
      ? { kind: 'Consistency', result: 'Review', detail: 'Check: ' + issues.join('; ') + '.' }
      : { kind: 'Consistency', result: 'Pass', detail: 'Matches what the school already has.' },
  )

  // Possible duplicate students. Nothing is merged automatically.
  const { rows: dupes } = await tx.execute(sql`SELECT s.student_number,s.name,
      CASE WHEN lower(s.name)=lower(${data.student.name}) AND campus.student_record_birth_date(s.id)=${data.student.birthDate}::date
        THEN 'same name and birth date' ELSE 'same first name and guardian mobile' END AS why
    FROM campus.students s
    WHERE (lower(s.name)=lower(${data.student.name}) AND campus.student_record_birth_date(s.id)=${data.student.birthDate}::date)
      OR (lower(split_part(s.name,' ',1))=lower(split_part(${data.student.name},' ',1)) AND EXISTS(
        SELECT FROM campus.student_guardians l JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
        WHERE (l.school_id,l.student_id)=(s.school_id,s.id) AND g.phone=ANY(${sql.param(data.guardians.map((g) => g.phone))}::text[])))
    LIMIT 3`)
  const known = dupes.filter((d) => d.student_number || d.name)
  results.push(
    known.length
      ? {
          kind: 'Duplicate student',
          result: 'Review',
          detail:
            'Possible existing student: ' +
            known
              .map(
                (d) =>
                  `${d.name}${d.student_number ? ' (' + d.student_number + ')' : ''}, ${d.why}`,
              )
              .join('; ') +
            '.',
        }
      : { kind: 'Duplicate student', result: 'Pass', detail: 'No matching student found.' },
  )
  return { results, requirements, docs }
}

// Records the results and marks documents that need no person as verified.
export async function recordChecks(
  tx: Tx,
  c: CaseRow,
  run: { results: CheckResult[]; requirements: DocumentRequirement[]; docs: Doc[] },
) {
  const exists = await tx.execute(
    sql`SELECT 1 FROM campus.onboarding_checks WHERE onboarding_id=${c.id} AND round=${c.round} LIMIT 1`,
  )
  if (!exists.rowCount)
    for (const r of run.results)
      await tx.execute(sql`INSERT INTO campus.onboarding_checks(school_id,onboarding_id,round,kind,document_id,result,detail)
        VALUES(campus.school_ctx(),${c.id},${c.round},${r.kind},${r.document ?? null},${r.result},${r.detail.slice(0, 300)})`)
  let manual = 0
  for (const d of run.docs) {
    if (d.status !== 'Submitted') continue
    const own = run.results.filter((r) => r.document === d.id)
    const requirement = run.requirements.find((r) => r.id === d.requirement_id)
    const clean = own.every((r) => r.result === 'Pass')
    const automatic =
      requirement &&
      clean &&
      (requirement.verification === 'Auto' || requirement.verification === 'Provider')
    await tx.execute(sql`UPDATE campus.onboarding_documents SET checks=${JSON.stringify(own.map(({ document: _, ...r }) => r))}::jsonb,
      status=${automatic ? 'Verified' : 'Submitted'},reviewed=${automatic ? sql`now()` : null},version=version+1
      WHERE id=${d.id}`)
    if (requirement?.mandatory && !automatic) manual++
  }
  const exceptions = run.results.filter((r) => r.result !== 'Pass')
  return { exceptions, manual }
}

export const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
