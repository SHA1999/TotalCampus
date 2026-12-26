// Admissions staff: the dashboard, one case with its timeline, decisions and settings.
import {
  documentDecision,
  onboardingAction,
  onboardingSettingsCommand,
  requirementCommand,
  startOnboarding,
  walkInAdmission,
  classTitle,
  needsForm,
  needsStudent,
  id as validId,
  type CaseCheck,
  type CaseWork,
  type CaseDocument,
  type CaseMessage,
  type CasePayment,
  type OnboardingCase,
  type OnboardingDashboard,
  type OnboardingMetrics,
  type OnboardingRow,
  type OnboardingSettings,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, event, invalid, missing, Problem } from '../base'
import { readObject } from '../objects'
import { canSendCode } from '../messaging'
import { conflict } from '../conflict'
import {
  recordHistory,
  instanceFor,
  isManager,
  moveManually,
  moveTo,
  pauseInstance,
  retryInstance,
  activeDefinition,
  workflowTasks,
  workflowTimeline,
  type Instance,
} from '../workflow'
import { create as createLead, findTwin } from '../admissions'
import { closeLead, leadWon } from '../leadCase'
import { reopenCase } from './reopen'
import { connectedChannels, createCase, queueMessage } from './actions'
import { changeLeadBranch, chosenBranch, joiningBranch, listBranches } from '../branches'
import { recordOfficePayment } from './office'
import {
  admissionNumber,
  caseOf,
  ended,
  familyEditable,
  pad,
  requirementsFor,
  rupees,
  settingsOf,
  type CaseRow,
} from './common'
import { onboardingWorkflow } from './definition'
import {
  answerMatch,
  caseMatches,
  chooseParent,
  parentsByPhone,
  questions,
  refreshMatches,
  siblingsOf,
} from './matches'
import { completeness } from './checks'
import { activationUrl, linkUrl, newCode, saveDocument } from './family'
import { activationToken, familySession } from './links'

async function role(tx: Tx) {
  const [r] = (
    await tx.execute(sql`SELECT campus.onboarding_reader() AS reader,campus.onboarding_staff() AS staff,
      campus.onboarding_manager() AS manager,campus.has_role(ARRAY['Admin','CRM Admin']) AS admin,
      campus.school_ctx() AS school`)
  ).rows
  return {
    reader: !!r.reader,
    staff: !!r.staff,
    manager: !!r.manager,
    admin: !!r.admin,
    school: String(r.school),
  }
}
const need = async (tx: Tx, level: 'reader' | 'staff' | 'manager' | 'admin') => {
  const r = await role(tx)
  if (!r[level]) throw denied()
  return r
}

const rowColumns = sql`o.origin,o.id,o.reference,o.student,o.guardian,o.grade,o.year,o.state,coalesce(i.status,'Running') AS status,
  coalesce(i.error,'') AS error,coalesce(i.escalated,false) AS escalated,i.sla_due::text AS "slaDue",
  (SELECT count(*)::int FROM campus.workflow_tasks t WHERE (t.school_id,t.instance_id)=(i.school_id,i.id) AND t.status='Open') AS "openTasks",
  o.student_number AS "studentNumber",o.fee_net::float8 AS "feeNet",
  (o.state IN ('Invited','Collecting','Corrections','AwaitingPayment') AND o.opened IS NULL AND o.link_shared IS NULL
    AND NOT EXISTS(SELECT FROM campus.lead_messages m WHERE (m.school_id,m.onboarding_id)=(o.school_id,o.id)
      AND m.purpose='Invitation' AND m.status IN ('Sent','Delivered','Sent by hand'))) AS "linkPending",
  (o.state='Invited' AND o.opened IS NOT NULL) AS opening,
  (SELECT coalesce(jsonb_agg(q.name ORDER BY q.position,lower(q.name)),'[]') FROM campus.document_requirements q
    WHERE q.school_id=o.school_id AND q.active AND q.mandatory AND (q.year IS NULL OR q.year=o.year)
      AND (cardinality(q.grades)=0 OR o.grade=ANY(q.grades)) AND (q.admission_type IS NULL OR q.admission_type=o.admission_type)
      AND NOT EXISTS(SELECT FROM campus.onboarding_documents d WHERE (d.school_id,d.onboarding_id,d.requirement_id)=(o.school_id,o.id,q.id)
        AND d.status IN ('Submitted','Verified'))) AS "missingDocuments",
  (SELECT count(*)::int FROM campus.onboarding_documents d WHERE (d.school_id,d.onboarding_id)=(o.school_id,o.id)
    AND d.status='Submitted') AS "toVerify",
  (SELECT count(*)::int FROM campus.onboarding_matches m WHERE (m.school_id,m.onboarding_id)=(o.school_id,o.id)
    AND (m.answer IS NULL OR m.answer='Not related')) AS questions,
  (o.state='Completed' AND EXISTS(SELECT FROM campus.annual_enrolments a
    WHERE (a.school_id,a.student_id,a.year)=(o.school_id,o.student_id,o.year) AND a.active
      AND NOT EXISTS(SELECT FROM campus.placements p WHERE (p.school_id,p.enrolment_id)=(a.school_id,a.id)))) AS unplaced,
  (o.state='Completed' AND o.student_id IS NULL AND EXISTS(SELECT FROM campus.enquiries e
    WHERE (e.school_id,e.id)=(o.school_id,o.lead_id) AND e.stage<>'Admitted')) AS "studentMissing",
  (SELECT e.branch_id FROM campus.enquiries e WHERE (e.school_id,e.id)=(o.school_id,o.lead_id)) AS branch,
  o.created::text,o.updated::text`
const joined = sql`campus.onboardings o LEFT JOIN campus.workflow_instances i
  ON (i.school_id,i.workflow,i.subject_id)=(o.school_id,${onboardingWorkflow},o.id)`

export async function onboardingDashboard(tx: Tx): Promise<OnboardingDashboard> {
  const r = await need(tx, 'reader')
  const [m] = (
    await tx.execute(sql`SELECT count(*)::int AS converted,
      count(*) FILTER(WHERE o.state IN ('Invited','Collecting','Corrections'))::int AS "pendingDocuments",
      count(*) FILTER(WHERE o.state='Verifying')::int AS "pendingVerification",
      count(*) FILTER(WHERE o.state='Review')::int AS exceptions,
      count(*) FILTER(WHERE o.state='AwaitingPayment')::int AS "pendingPayment",
      count(*) FILTER(WHERE o.state='Completed')::int AS admitted,
      count(*) FILTER(WHERE i.status='Failed')::int AS failed,
      count(*) FILTER(WHERE o.student_id IS NOT NULL)::int AS "studentsCreated",
      count(*) FILTER(WHERE o.state IN ('Cancelled','Rejected'))::int AS lost,
      round((avg(extract(epoch FROM o.completed-o.created)) FILTER(WHERE o.completed IS NOT NULL)/3600)::numeric,1)::float8 AS "averageHours"
      FROM ${joined}`)
  ).rows as unknown as (OnboardingMetrics & { lost: number })[]
  const [extra] = (
    await tx.execute(sql`SELECT (SELECT count(*)::int FROM campus.enquiries e WHERE EXISTS(SELECT FROM campus.deals d
          WHERE (d.school_id,d.lead)=(e.school_id,e.id) AND d.stage='Won')
        OR EXISTS(SELECT FROM campus.onboardings o WHERE (o.school_id,o.lead_id)=(e.school_id,e.id))) AS won,
      EXISTS(SELECT FROM campus.document_requirements WHERE active) AS documents,
      (SELECT count(*)::int FROM campus.workflow_tasks t JOIN campus.workflow_instances i ON (i.school_id,i.id)=(t.school_id,t.instance_id)
        WHERE i.workflow=${onboardingWorkflow} AND t.status='Open') AS tasks`)
  ).rows
  const rows = (
    await tx.execute(
      sql`SELECT ${rowColumns} FROM ${joined}
        ORDER BY o.state IN ('Completed','Cancelled','Rejected'),o.updated DESC,o.id LIMIT 300`,
    )
  ).rows as unknown as OnboardingRow[]
  const wonWithoutCase = r.staff
    ? ((
        await tx.execute(sql`SELECT DISTINCT e.id AS lead,e.student,e.grade,coalesce(i.error,'') AS error FROM campus.deals d
          JOIN campus.enquiries e ON (e.school_id,e.id)=(d.school_id,d.lead)
          LEFT JOIN campus.workflow_instances i ON (i.school_id,i.workflow,i.subject_id)=(e.school_id,${onboardingWorkflow},e.id)
          WHERE d.stage='Won' AND e.stage NOT IN ('Admitted','Lost')
            AND NOT EXISTS(SELECT FROM campus.onboardings o WHERE (o.school_id,o.lead_id)=(e.school_id,e.id))
            AND NOT EXISTS(SELECT FROM campus.workflow_events w WHERE w.dedupe='lead.won:'||e.id AND w.processed IS NULL)
          ORDER BY e.student LIMIT 20`)
      ).rows as unknown as OnboardingDashboard['wonWithoutCase'])
    : []
  const [admits] = (
    await tx.execute(sql`SELECT extract(year FROM now() AT TIME ZONE 'Asia/Kolkata'-interval '3 months')::int AS now,
      (SELECT year FROM campus.admission_settings) AS year`)
  ).rows
  // The school year starts in April.
  const now = Number(admits.now)
  const year = Number(admits.year ?? now)
  const won = Number(extra.won)
  const { lost, ...metrics } = m
  // A case that failed before it could be created, such as a lead with no mobile number, still counts.
  metrics.failed += wonWithoutCase.filter((w) => w.error).length
  return {
    metrics: {
      ...metrics,
      needsPerson: Number(extra.tasks),
      wonDeals: won,
      conversionRate: won ? Math.round((metrics.admitted / won) * 1000) / 10 : null,
      completionRate:
        metrics.admitted + lost
          ? Math.round((metrics.admitted / (metrics.admitted + lost)) * 1000) / 10
          : null,
    },
    rows,
    canWrite: r.staff,
    canManage: r.manager,
    canConfigure: r.admin,
    channels: await connectedChannels(tx),
    asksDocuments: Boolean(extra.documents),
    years: [...new Set([now, now + 1, year])].sort(),
    year,
    wonWithoutCase,
  }
}

async function instanceOf(tx: Tx, id: string, lock = true) {
  return instanceFor(tx, onboardingWorkflow, id, lock)
}

export async function onboardingCase(tx: Tx, key: string): Promise<OnboardingCase> {
  const r = await need(tx, 'reader')
  const id = validId.parse(key).toLowerCase()
  const c = await caseOf(tx, id)
  const instance = await instanceOf(tx, id, false)
  const [row] = (await tx.execute(sql`SELECT ${rowColumns} FROM ${joined} WHERE o.id=${id}`)).rows
  const documents = r.staff
    ? ((
        await tx.execute(sql`SELECT d.id,d.requirement_id AS "requirementId",q.name AS requirement,d.name,d.kind,d.bytes,
          d.expires_on::text AS "expiresOn",d.round,d.status,d.reason,d.checks,m.display_name AS reviewer,d.uploaded::text,
          d.purged IS NOT NULL AS purged,d.version
          FROM campus.onboarding_documents d JOIN campus.document_requirements q ON (q.school_id,q.id)=(d.school_id,d.requirement_id)
          LEFT JOIN campus.memberships m ON (m.school_id,m.user_id)=(d.school_id,d.reviewer)
          WHERE d.onboarding_id=${id} ORDER BY q.position,lower(q.name),d.uploaded DESC`)
      ).rows as unknown as CaseDocument[])
    : []
  const checks = (
    await tx.execute(sql`SELECT c.id,c.round,c.kind,c.document_id AS "documentId",c.result,c.detail,
      m.display_name AS "resolvedBy",c.resolution,c.created::text,
      (c.result='Pass' OR c.resolved_by IS NOT NULL OR EXISTS(SELECT FROM campus.onboarding_documents d
        JOIN campus.onboarding_documents v ON (v.school_id,v.onboarding_id,v.requirement_id)=(d.school_id,d.onboarding_id,d.requirement_id)
        WHERE (d.school_id,d.id)=(c.school_id,c.document_id) AND v.status='Verified')) AS settled
      FROM campus.onboarding_checks c
      LEFT JOIN campus.memberships m ON (m.school_id,m.user_id)=(c.school_id,c.resolved_by)
      WHERE c.onboarding_id=${id} AND (c.kind<>'Duplicate student' OR c.resolved_by IS NOT NULL)
      ORDER BY c.round DESC,c.created,c.kind`)
  ).rows as unknown as CaseCheck[]
  const requirements = await requirementsFor(tx, c)
  // The school may ask for another document, or staff may add one, after the checks ran.
  if (r.staff && c.state === 'Review')
    for (const check of checks)
      if (check.kind === 'Completeness' && check.round === c.round && !check.resolvedBy)
        Object.assign(
          check,
          completeness(
            (row as unknown as OnboardingRow).missingDocuments,
            requirements.some((q) => q.mandatory),
          ),
          { settled: !(row as unknown as OnboardingRow).missingDocuments.length },
        )
  const messages = (
    await tx.execute(sql`SELECT id,purpose,channel,
      CASE WHEN channel IN ('SMS','WhatsApp','By hand') THEN '••••••'||right(destination,4) ELSE destination END AS destination,
      subject,status,detail,created::text FROM campus.lead_messages WHERE onboarding_id=${id} ORDER BY created,channel`)
  ).rows as unknown as CaseMessage[]
  const [finance] = (
    await tx.execute(sql`SELECT campus.finance_reader() AS ok,campus.finance_writer() AS write`)
  ).rows
  // Online orders, and a fee received at the office.
  const payments = finance.ok
    ? ((
        await tx.execute(sql`SELECT id,gateway,amount::float8,
            CASE WHEN note='Order expired' THEN 'Closed' ELSE status END,
            CASE WHEN note='Order expired' THEN 'not paid' ELSE note END,created::text,paid::text,expires::text
          FROM campus.payment_orders WHERE onboarding_id=${id}
          UNION ALL SELECT r.id,'Office · '||r.method,r.amount::float8,
            CASE WHEN r.reversal_entry IS NULL THEN 'Paid' ELSE 'Reversed' END,r.reference,r.posted::text,r.posted::text,NULL
          FROM campus.fee_receipts r WHERE r.id=${c.receipt_id ?? null}::uuid
          ORDER BY 6`)
      ).rows as unknown as CasePayment[])
    : []
  const manager = await isManager(tx, instance)
  const actions: string[] = []
  const open = !ended(c.state)
  // Moved past the form before it was sent. Only the form gets such a case going again.
  const formMissing = !c.submitted && c.state !== 'Completed' && needsForm(c.state)
  const beforeStudent = [
    'Invited',
    'Collecting',
    'Verifying',
    'Review',
    'Corrections',
    'AwaitingPayment',
  ].includes(c.state)
  if (r.staff) {
    if (c.state === 'Review' && !formMissing) actions.push('approve', 'corrections', 'answer')
    if (
      c.state === 'Review' &&
      !formMissing &&
      // A missing document is added or asked for, not reviewed away. Earlier rounds are history.
      checks.some((x) => x.round === c.round && !x.settled && x.kind !== 'Completeness')
    )
      actions.push('resolve')
    if (beforeStudent) actions.push('cancel', 'concession')
    if (
      ['Invited', 'Collecting', 'Corrections', 'AwaitingPayment'].includes(c.state) &&
      !formMissing
    )
      actions.push('resend', 'share')
    if (['Invited', 'Collecting', 'Corrections'].includes(c.state) || formMissing)
      actions.push('fill_in')
    if (beforeStudent) actions.push('place', 'branch')
    if (takesDocuments(c)) actions.push('add_document', 'decide_document')
    if (instance.status === 'Failed' && !formMissing) actions.push('retry')
    if (['Cancelled', 'Rejected'].includes(c.state) && (c.state === 'Cancelled' || manager))
      actions.push('reopen')
    if (c.state === 'Completed' && c.student_number) actions.push('activation')
    if (row.studentMissing && manager) actions.push('reopen')
  }
  const codeUnavailable =
    (await settingsOf(tx)).identityCode && !(await canSendCode(tx, r.school, c))
  if (codeUnavailable && actions.includes('share')) actions.push('give_code')
  if (finance.write && c.state === 'AwaitingPayment' && !c.receipt_id && !formMissing)
    actions.push('record_payment')
  if (manager && open) {
    if (beforeStudent) actions.push('reject')
    actions.push(instance.status === 'Paused' ? 'resume' : 'pause', 'move')
  }
  const working = await workOn(tx, c, instance)
  return {
    ...(row as unknown as OnboardingRow),
    leadId: c.lead_id,
    applicationId: c.application_id,
    admissionType: c.admission_type as OnboardingCase['admissionType'],
    phone: r.staff ? c.phone : '••••••' + c.phone.slice(-4),
    email: r.staff ? c.email : '',
    submitted: r.staff ? (c.submitted as OnboardingCase['submitted']) : null,
    draft: {},
    round: c.round,
    identityLast4: c.identity_last4,
    consented: c.consented,
    consentBy: c.consent_by,
    linkExpires: c.link_expires,
    codeUnavailable,
    opened: c.opened,
    feeQuote: c.fee_quote
      ? { ...c.fee_quote, lines: c.fee_quote.lines.map(({ name, amount }) => ({ name, amount })) }
      : null,
    concession: Number(c.concession),
    concessionReason: c.concession_reason,
    admissionNo: c.admission_no ? admissionNumber(c.admission_no) : null,
    idCard: c.id_card as OnboardingCase['idCard'],
    ended: c.ended,
    section: c.section_id,
    sections: await sectionsFor(tx, c),
    version: c.version,
    requirements,
    documents,
    checks,
    matches: r.staff ? await caseMatches(tx, id) : [],
    // The parents are asked about above once the form is in.
    parents:
      r.staff && open && !c.submitted
        ? (await parentsByPhone(tx, c.phone)).map(({ id, name, children }) => ({
            id,
            name,
            children,
          }))
        : [],
    siblings: r.staff && c.student_id ? await siblingsOf(tx, c.student_id) : [],
    returning: !!c.returning_student,
    messages,
    payments,
    tasks: await workflowTasks(tx, instance),
    timeline: await workflowTimeline(tx, instance),
    // A manager can still step in when a step takes far too long.
    actions: working
      ? actions.filter((a) => working.seconds > 60 && ['pause', 'move'].includes(a))
      : actions,
    working,
  }
}

// The class sections a case can place its student in, with how full each is.
async function sectionsFor(tx: Tx, c: { year: number; grade: number }) {
  return (
    await tx.execute(sql`SELECT s.id,s.name,s.branch_id AS branch,s.capacity AS seats,count(p.*)::int AS filled FROM campus.sections s
      LEFT JOIN campus.placements p ON (p.school_id,p.section_id)=(s.school_id,s.id)
      WHERE s.year=${c.year} AND s.grade=${c.grade} GROUP BY s.school_id,s.id ORDER BY s.name`)
  ).rows as unknown as OnboardingCase['sections']
}

const noDetails = {
  birthDate: '',
  previousSchool: '',
  relationship: '',
  alternatePhone: '',
  city: '',
  address: '',
  temperature: 'Unrated' as const,
  campaign: '',
  interests: '',
}
// A family at the desk: make the lead for them, open the case straight away and win it,
// so the walk-in follows the same single admission case as every other route.
export async function admitWalkIn(tx: Tx, input: unknown) {
  await need(tx, 'staff')
  const w = walkInAdmission.parse(input)
  const [done] = (await tx.execute(sql`SELECT origin FROM campus.onboardings WHERE id=${w.id}`))
    .rows
  if (done) return { id: w.id, existing: false }
  const branch = await deskBranch(tx, w.branch, w.section)
  // Two people can enter the same family at once, here or as a new lead. One of them waits.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(26,hashtext(campus.school_ctx()))`)
  // A family that already enquired keeps its lead, and its case if it has one.
  let [twin] = (
    await tx.execute(sql`SELECT e.id,e.stage,e.grade,e.branch_id,
        EXISTS(SELECT FROM campus.contacts c WHERE c.lead=e.id) AS mine,
        coalesce(o.state NOT IN ('Cancelled','Rejected'),false) AS has_case,
        coalesce(o.state IN ('Cancelled','Rejected'),false) AS closed
      FROM campus.enquiries e LEFT JOIN campus.onboardings o ON o.id=e.id
      WHERE e.phone=${w.phone} AND lower(btrim(e.student))=lower(${w.student}) AND (e.stage<>'Lost' OR o.id IS NOT NULL)
      ORDER BY e.stage='Admitted',o.id IS NULL,o.state IN ('Cancelled','Rejected'),e.created DESC LIMIT 1`)
  ).rows
  // A child who left can come back. That is a new admission, which continues the old student record.
  if (twin?.stage === 'Admitted' && (await hasLeft(tx, w.student, w.phone))) twin = undefined!
  if (twin?.stage === 'Admitted')
    throw new Problem(409, `${w.student} is already admitted. Find the student under Students.`)
  if (twin) {
    const lead = String(twin.id)
    if (!twin.mine) {
      const other = await findTwin(tx, w)
      throw new Problem(
        409,
        `${w.student} is already a lead with ${other?.owner ?? 'a colleague'}. Ask them to open the admission.`,
      )
    }
    // The desk settles a branch that was still open. It never moves a case that has one.
    if (!twin.has_case || !twin.branch_id) await changeLeadBranch(tx, lead, branch)
    if (!twin.has_case) {
      // The class can be missing on the lead, or the family has changed its mind.
      if (twin.grade !== w.grade) {
        await tx.execute(sql`UPDATE campus.enquiries SET grade=${w.grade},version=version+1,updated=now()
          WHERE id=${lead}`)
        await event(tx, lead, 'Class updated')
      }
      if (w.year)
        await tx.execute(sql`UPDATE campus.enquiries
          SET profile=profile||jsonb_build_object('academicYear',${String(w.year)}::text) WHERE id=${lead}`)
      if (twin.closed) await bringBack(tx, lead)
      else {
        await createCase(tx, lead, 'Desk')
        await winLead(tx, lead)
      }
      if (w.section) await chooseSection(tx, lead, w.section)
    }
    if (w.knownParent) await chooseParent(tx, lead, w.knownParent)
    return { id: lead, existing: true }
  }
  // Somebody who works at one branch does not see the family's lead at another.
  const [{ limited }] = (await tx.execute(sql`SELECT campus.my_branches() IS NOT NULL AS limited`))
    .rows
  const elsewhere = limited ? await findTwin(tx, w) : undefined
  if (elsewhere)
    throw new Problem(
      409,
      `${w.student} is already a lead with ${elsewhere.owner} at another branch. Ask them to open the admission.`,
    )
  await createLead(tx, {
    id: w.id,
    student: w.student,
    guardian: w.guardian,
    phone: w.phone,
    grade: w.grade,
    source: 'Walk-in',
    branchId: branch,
    note: 'Came to the admissions desk.',
    ...(w.email ? { email: w.email } : {}),
    ...(w.year ? { profile: { ...noDetails, academicYear: String(w.year) } } : {}),
  })
  if (w.knownParent) await chooseParent(tx, w.id, w.knownParent)
  await createCase(tx, w.id, 'Desk')
  if (w.section) await chooseSection(tx, w.id, w.section)
  await winLead(tx, w.id)
  return { id: w.id, existing: false }
}

async function hasLeft(tx: Tx, student: string, phone: string) {
  const { rows } =
    await tx.execute(sql`SELECT t."left" FROM campus.same_child(NULL,${student},NULL,ARRAY[${phone}]::text[]) c
    CROSS JOIN LATERAL campus.match_target(c.student_id,NULL) t WHERE 'Same name'=ANY(c.facts)`)
  return rows.length > 0 && rows.every((r) => r.left)
}

// The lead of a closed case is open and won again, and the case continues.
async function bringBack(tx: Tx, lead: string) {
  const revived =
    await tx.execute(sql`UPDATE campus.enquiries SET stage='Applied',lost_reason='',version=version+1,updated=now()
      WHERE id=${lead} AND stage='Lost'`)
  if (revived.rowCount) await event(tx, lead, 'Stage changed to Applied · admission case reopened')
  await winLead(tx, lead)
  await reopenCase(tx, lead)
}

// The desk knows where the child will study, so a school with several branches always says which.
async function deskBranch(tx: Tx, branch: string | null, section: string | null) {
  if (branch) return (await chosenBranch(tx, branch))!.id
  if (section) {
    const [s] = (await tx.execute(sql`SELECT branch_id FROM campus.sections WHERE id=${section}`))
      .rows
    if (s) return (await chosenBranch(tx, String(s.branch_id)))!.id
  }
  const open = (await listBranches(tx)).filter((b) => b.active && b.mine)
  if (open.length > 1) throw invalid('Choose the branch the student joins.')
  return open[0].id
}

async function chooseSection(tx: Tx, id: string, section: string | null) {
  const c = await caseOf(tx, id)
  if (section) {
    const [s] = (
      await tx.execute(sql`SELECT campus.section_label(s.name,s.branch_id) AS name,s.branch_id,s.capacity-(SELECT count(*) FROM campus.placements p
          WHERE (p.school_id,p.section_id)=(s.school_id,s.id)) AS room
        FROM campus.sections s WHERE s.id=${section} AND s.year=${c.year} AND s.grade=${c.grade}`)
    ).rows
    if (!s) throw new Problem(409, `Choose a section of ${classTitle(c.grade)} for ${c.year}.`)
    if (Number(s.room) <= 0)
      throw new Problem(409, `Section ${String(s.name)} is full. Choose another.`)
    await changeLeadBranch(tx, c.lead_id, String(s.branch_id))
  }
  await tx.execute(
    sql`UPDATE campus.onboardings SET section_id=${section},version=version+1,updated=now() WHERE id=${id}`,
  )
  return c
}

// Starts onboarding for a lead with a won deal, for example one won before onboarding existed.
// Win: the lead's deal moves to Won, or one is made, so Deals and the case agree.
// The Won trigger raises lead.won, which opens the admission case.
export async function winLead(tx: Tx, lead: string) {
  await tx.execute(sql`SELECT FROM campus.enquiries WHERE id=${lead} FOR UPDATE`)
  const moved =
    await tx.execute(sql`UPDATE campus.deals SET stage='Won',probability=100,reason='',revision=revision+1
    WHERE lead=${lead} AND stage<>'Won'`)
  if (!moved.rowCount)
    await tx.execute(sql`INSERT INTO campus.deals(school_id,lead,title,amount,stage,probability,due,reason)
      SELECT campus.school_ctx(),${lead},'Admission',0,'Won',100,(now() AT TIME ZONE 'Asia/Kolkata')::date,''
      WHERE NOT EXISTS(SELECT FROM campus.deals WHERE lead=${lead})`)
  await event(tx, lead, 'Deal · Won')
  await leadWon(tx, lead)
}
export async function startOnboardingFor(tx: Tx, input: unknown) {
  await need(tx, 'staff')
  const { lead } = startOnboarding.parse(input)
  // Locked first, so that a colleague who closes the lead in the same moment comes before or after.
  const [l] = (
    await tx.execute(sql`SELECT stage,phone,grade FROM campus.enquiries WHERE id=${lead}
      AND EXISTS(SELECT FROM campus.contacts WHERE lead=${lead}) FOR UPDATE`)
  ).rows
  if (!l) throw missing()
  if (['Admitted', 'Lost'].includes(String(l.stage))) throw new Problem(409, 'This lead is closed.')
  const [won] = (await tx.execute(sql`SELECT FROM campus.deals WHERE lead=${lead} AND stage='Won'`))
    .rows
  // Said now, because the case could not be opened a moment later.
  const lacks = [!l.phone && 'a mobile number', !l.grade && 'a class'].filter(Boolean)
  if (lacks.length)
    throw new Problem(
      409,
      `Add ${lacks.join(' and ')} to the lead first. The admission case needs it.`,
    )
  if (!won) await winLead(tx, lead)
  else await leadWon(tx, lead)
  // The family had a case before. It continues instead of starting a second one.
  if (await reopenCase(tx, lead)) return { id: lead }
  if (!won) return { id: lead }
  // Starting again after the first step failed, once staff have fixed the lead, retries that step.
  const [failed] = (
    await tx.execute(sql`SELECT id FROM campus.workflow_instances WHERE workflow=${onboardingWorkflow} AND subject_id=${lead}
      AND status='Failed' AND NOT EXISTS(SELECT FROM campus.onboardings o WHERE o.id=${lead})`)
  ).rows
  if (failed) {
    await retryInstance(tx, await instanceOf(tx, lead))
    return { id: lead }
  }
  await tx.execute(sql`SELECT campus.raise_workflow_event(campus.school_ctx(),${onboardingWorkflow},'lead.won',${lead}::uuid,
    ${JSON.stringify({ lead, manual: true })}::jsonb,${'lead.won:' + lead})`)
  return { id: lead }
}

async function raise(
  tx: Tx,
  instance: Instance,
  kind: string,
  dedupe: string,
  payload: Record<string, unknown> = {},
) {
  const [r] = (
    await tx.execute(sql`SELECT campus.raise_workflow_event(campus.school_ctx(),${onboardingWorkflow},${kind},
      ${instance.subjectId}::uuid,${JSON.stringify(payload)}::jsonb,${dedupe}) AS added`)
  ).rows
  return !!r.added
}
// The case made the student, or the lead was admitted by hand before cases existed.
async function studentMade(tx: Tx, c: CaseRow) {
  if (c.student_id) return true
  const [lead] = (await tx.execute(sql`SELECT stage FROM campus.enquiries WHERE id=${c.lead_id}`))
    .rows
  return lead?.stage === 'Admitted'
}
// From the family's form until the case is approved. Before that, documents belong in the form, so
// there is one place to add them. Not while the automatic checks read them.
const takesDocuments = (c: CaseRow) => !!c.submitted && ['Review', 'Corrections'].includes(c.state)
// A decision or a payment the automation has not picked up yet, or a step it does by itself.
async function workOn(tx: Tx, c: CaseRow, instance: Instance): Promise<CaseWork | null> {
  if (!['Running', 'Waiting'].includes(instance.status)) return null
  const [event] = (
    await tx.execute(sql`SELECT kind,extract(epoch FROM now()-created)::int AS seconds FROM campus.workflow_events
      WHERE workflow=${onboardingWorkflow} AND subject_id=${c.id} AND processed IS NULL
        AND kind IN ('application.submitted','review.approved','review.corrections','payment.captured')
      ORDER BY created LIMIT 1`)
  ).rows
  const step = event
    ? (
        {
          'application.submitted': 'checks',
          'review.approved': 'approval',
          'review.corrections': 'corrections',
          'payment.captured': 'student',
        } as const
      )[String(event.kind)]
    : c.state === 'Verifying'
      ? 'checks'
      : c.state === 'CreatingStudent' || c.state === 'Activating'
        ? 'student'
        : undefined
  if (!step) return null
  const [at] = (
    await tx.execute(sql`SELECT extract(epoch FROM now()-i.state_since)::int AS seconds,j.last_error AS problem,
        j.run_at::text AS retry
      FROM campus.workflow_instances i LEFT JOIN LATERAL (SELECT last_error,run_at FROM campus.workflow_jobs
        WHERE (school_id,instance_id,entry)=(i.school_id,i.id,i.entry) AND status='Queued' AND attempts>0
        ORDER BY run_at LIMIT 1) j ON true
      WHERE i.id=${instance.id}`)
  ).rows
  return {
    step,
    seconds: Math.max(0, Number(event ? event.seconds : at.seconds)),
    problem: String(at.problem ?? ''),
    retryAt: (at.retry as string | null) ?? null,
  }
}
// Documents are settled with the decision, also in the moment before the case moves on.
async function openToDocuments(tx: Tx, c: CaseRow, instance: Instance) {
  if (!takesDocuments(c))
    throw new Problem(
      409,
      familyEditable(c.state)
        ? 'Add the documents in the form. Choose Fill in with the family.'
        : 'The documents can’t be changed at this stage of the admission.',
    )
  if (await workOn(tx, c, instance))
    throw new Problem(409, 'This case is moving to its next step. Look at it again in a moment.')
}
const noForm = () =>
  new Problem(
    409,
    'The admission form has not been sent yet. Choose Fill in with the family, or send them the link.',
  )
// The case moves on a moment after the decision. Until then a second decision is refused, not lost.
async function decided(tx: Tx, instance: Instance, kind: string) {
  if (!(await raise(tx, instance, kind, `review:${instance.id}:${instance.entry}`)))
    throw new Problem(
      409,
      'Someone else has just decided this case. Refresh to see what they chose.',
    )
}
async function setFacts(tx: Tx, instance: Instance, facts: Record<string, unknown>) {
  Object.assign(instance.facts, facts)
  await tx.execute(
    sql`UPDATE campus.workflow_instances SET facts=facts||${JSON.stringify(facts)}::jsonb WHERE id=${instance.id}`,
  )
}

export async function actOnCase(tx: Tx, key: string, input: unknown) {
  const r = await need(tx, 'staff')
  const id = validId.parse(key).toLowerCase()
  const a = onboardingAction.parse(input)
  // These steps change the lead as well. It is locked first, as it is when someone edits it.
  if (['cancel', 'reject', 'reopen', 'answer_match'].includes(a.action))
    await tx.execute(sql`SELECT FROM campus.enquiries WHERE id=${id} FOR UPDATE`)
  const instance = await instanceOf(tx, id)
  let c = await caseOf(tx, id, true)
  // A payment sent again after a lost answer is recognised by its request ID, before the version check.
  if (a.action === 'record_payment') return recordOfficePayment(tx, c, instance, a)
  if (a.version !== c.version) throw conflict()
  const manager = await isManager(tx, instance)
  const beforeStudent = [
    'Invited',
    'Collecting',
    'Verifying',
    'Review',
    'Corrections',
    'AwaitingPayment',
  ].includes(c.state)
  const inReview = () => {
    if (c.state !== 'Review') throw new Problem(409, 'This case is not waiting for a review.')
  }
  const { definition } = await activeDefinition(tx, onboardingWorkflow)
  const end = async (to: 'Rejected' | 'Cancelled', reason: string) => {
    await setFacts(tx, instance, { endReason: reason })
    await moveTo(tx, instance, definition, to, { summary: `${to}: ${reason}`, kind: 'Decision' })
    await tx.execute(sql`UPDATE campus.onboardings SET ended=${reason} WHERE id=${id}`)
    await closeLead(tx, id, reason)
    return { ok: true }
  }
  switch (a.action) {
    case 'approve': {
      inReview()
      if (!c.submitted) throw noForm()
      await joiningBranch(tx, c.lead_id)
      const requirements = (await requirementsFor(tx, c)).filter((q) => q.mandatory)
      const { rows: docs } =
        await tx.execute(sql`SELECT requirement_id,status FROM campus.onboarding_documents
        WHERE onboarding_id=${id} AND status<>'Superseded'`)
      const unverified = requirements.filter(
        (q) => !docs.some((d) => d.requirement_id === q.id && d.status === 'Verified'),
      )
      if (unverified.length)
        throw new Problem(
          409,
          'Verify every required document first: ' + unverified.map((q) => q.name).join(', ') + '.',
        )
      const { rows: open } = await tx.execute(sql`SELECT c.kind FROM campus.onboarding_checks c
        LEFT JOIN campus.onboarding_documents d ON (d.school_id,d.id)=(c.school_id,c.document_id)
        WHERE c.onboarding_id=${id} AND c.round=${c.round} AND c.result<>'Pass' AND c.resolved_by IS NULL
          AND c.kind NOT IN ('Completeness','Duplicate student')
          -- Settled when staff verify that document, or the file that replaced it.
          AND (d.id IS NULL OR NOT EXISTS(SELECT FROM campus.onboarding_documents v WHERE (v.school_id,v.onboarding_id,
            v.requirement_id)=(d.school_id,d.onboarding_id,d.requirement_id) AND v.status='Verified'))`)
      if (open.length)
        throw new Problem(
          409,
          'Resolve the open checks first: ' +
            [...new Set(open.map((x) => x.kind))].join(', ') +
            '.',
        )
      // Compared once more: a brother, sister or the same child may have come in since the first check.
      const { open: left, asked } = await refreshMatches(tx, c)
      if (asked) {
        await recordHistory(tx, instance, 'Check', questions(left))
        return { questions: left }
      }
      if (left) throw new Problem(409, questions(left) + ' See Same child or family on this case.')
      // Sent back for a question after the family had paid. The fee is not asked for again.
      const [paid] = (
        await tx.execute(
          sql`SELECT FROM campus.payment_orders WHERE onboarding_id=${id} AND status='Paid'`,
        )
      ).rows
      const settled = !!paid || !!c.receipt_id
      // Nobody should find out afterwards that the fee was never asked for.
      const noFee = !settled && !c.fee_quote?.plan
      if (noFee && !a.withoutFee)
        throw new Problem(
          409,
          `No admission fee is set for ${classTitle(c.grade)}. Set one up under Fee billing, or say that this child is admitted without an admission fee.`,
        )
      if (settled) await setFacts(tx, instance, { feeNet: 0 })
      await recordHistory(
        tx,
        instance,
        'Decision',
        (noFee ? 'Approved without an admission fee' : 'Approved') + (a.note ? ': ' + a.note : ''),
      )
      await decided(tx, instance, 'review.approved')
      return { ok: true }
    }
    case 'corrections': {
      inReview()
      const [asked] = (
        await tx.execute(sql`SELECT count(*)::int AS n FROM campus.onboarding_documents WHERE onboarding_id=${id}
          AND status IN ('Rejected','Correction requested')`)
      ).rows
      if (!Number(asked.n) && !a.note)
        throw invalid('Mark a document for correction or write what the family should change.')
      await setFacts(tx, instance, { correctionNote: a.note })
      await recordHistory(
        tx,
        instance,
        'Decision',
        'Corrections requested' + (a.note ? ': ' + a.note : ''),
      )
      await decided(tx, instance, 'review.corrections')
      return { ok: true }
    }
    case 'reject':
    case 'cancel': {
      if (a.action === 'reject' && !manager) throw denied()
      if (!beforeStudent)
        throw new Problem(
          409,
          'This case can no longer be stopped. The student exists or the case ended.',
        )
      return end(a.action === 'reject' ? 'Rejected' : 'Cancelled', a.reason)
    }
    case 'answer_match': {
      inReview()
      const done = await answerMatch(tx, c, a, manager)
      await recordHistory(tx, instance, 'Decision', done.summary)
      return done.end ? end('Cancelled', done.end.slice(0, 200)) : { ok: true }
    }
    case 'reopen': {
      // Moved to Admitted by hand, which made no student. The case goes on from where it can.
      if (c.state === 'Completed' && !(await studentMade(tx, c))) {
        if (!manager) throw denied()
        const to = !c.submitted ? 'Collecting' : c.receipt_id ? 'CreatingStudent' : 'Review'
        await moveTo(tx, instance, definition, to, {
          summary: 'Opened again, because no student was created',
          kind: 'Manual',
        })
        await tx.execute(
          sql`UPDATE campus.onboardings SET completed=NULL,version=version+1 WHERE id=${id}`,
        )
        return { ok: true }
      }
      if (!['Cancelled', 'Rejected'].includes(c.state))
        throw new Problem(409, 'This admission case is open already.')
      if (c.state === 'Rejected' && !manager) throw denied()
      await bringBack(tx, id)
      return { ok: true }
    }
    case 'concession': {
      if (!beforeStudent) throw new Problem(409, 'The fee is already settled for this case.')
      const s = await settingsOf(tx)
      if (a.amount > s.concessionLimit && !manager)
        throw new Problem(
          403,
          `Concessions above ${rupees(s.concessionLimit)} need a CRM Manager or Admin.`,
        )
      if (a.amount && !a.reason) throw invalid('Give a reason for the concession.')
      if (c.fee_quote && a.amount > c.fee_quote.total)
        throw invalid('The concession is more than the fee.')
      // The quote stays as the automation made it; staff without finance access cannot read fee plans.
      const net = c.fee_quote ? Math.max(0, c.fee_quote.total - a.amount) : null
      await tx.execute(sql`UPDATE campus.onboardings SET concession=${a.amount},concession_reason=${a.amount ? a.reason : ''},
        fee_net=${net},version=version+1,updated=now() WHERE id=${id}`)
      if (net !== null) await setFacts(tx, instance, { feeNet: net })
      await recordHistory(
        tx,
        instance,
        'Decision',
        a.amount ? `Concession of ${rupees(a.amount)}: ${a.reason}` : 'Concession removed',
      )
      if (c.state === 'AwaitingPayment')
        await tx.execute(sql`INSERT INTO campus.workflow_jobs(school_id,instance_id,key,action,args,state,entry)
          VALUES(campus.school_ctx(),${instance.id},${'concession:' + (c.version + 1)},'onboarding.requestPayment','{}'::jsonb,
            ${instance.state},${instance.entry}) ON CONFLICT DO NOTHING`)
      return { ok: true }
    }
    case 'resolve': {
      const [check] = (
        await tx.execute(
          sql`SELECT kind,result,resolved_by FROM campus.onboarding_checks WHERE id=${a.check} AND onboarding_id=${id}`,
        )
      ).rows
      if (!check) throw missing()
      if (check.result === 'Pass' || check.resolved_by)
        throw new Problem(409, 'This check needs nothing more.')
      await tx.execute(
        sql`UPDATE campus.onboarding_checks SET resolved_by=campus.user_ctx(),resolution=${a.note} WHERE id=${a.check}`,
      )
      await recordHistory(tx, instance, 'Decision', `${check.kind} check resolved: ${a.note}`)
      return { ok: true }
    }
    case 'resend': {
      if (!['Invited', 'Collecting', 'Corrections', 'AwaitingPayment'].includes(c.state))
        throw new Problem(409, 'The family has nothing to do on this case now.')
      const s = await settingsOf(tx)
      const [next] = (
        await tx.execute(sql`UPDATE campus.onboardings SET link_version=link_version+1,
          link_expires=now()+make_interval(days=>${s.linkDays}),code_hash=NULL,code_attempts=0,codes_sent=0,
          version=version+1,updated=now() WHERE id=${id} RETURNING link_version`)
      ).rows
      const sent = await queueMessage(
        tx,
        await caseOf(tx, id),
        'Invitation',
        'invite:' + next.link_version,
      )
      if (!sent)
        throw new Problem(
          409,
          'No channel can send the link now. Use Copy link and send it to the family yourself.',
        )
      await recordHistory(tx, instance, 'Manual', 'New link sent. Earlier links no longer work.')
      return { ok: true }
    }
    case 'fill_in': {
      const formMissing = !c.submitted && c.state !== 'Completed' && needsForm(c.state)
      if (!['Invited', 'Collecting', 'Corrections'].includes(c.state) && !formMissing)
        throw new Problem(409, 'The form cannot be changed now.')
      if (formMissing) {
        await moveManually(tx, instance, 'Collecting', 'the form was not filled in yet')
        // Such a case may have waited for long, and Send a new link was not offered on it.
        if (new Date(c.link_expires) <= new Date()) {
          const { linkDays } = await settingsOf(tx)
          await tx.execute(sql`UPDATE campus.onboardings SET link_version=link_version+1,
            link_expires=now()+make_interval(days=>${linkDays}) WHERE id=${id}`)
        }
        c = await caseOf(tx, id, true)
      }
      if (new Date(c.link_expires) <= new Date())
        throw new Problem(409, 'The link has expired. Send a new link first.')
      // The guardian is at the office, so staff check who they are instead of a code by SMS.
      await tx.execute(sql`UPDATE campus.onboardings SET verified_link=link_version,opened=coalesce(opened,now()),
        link_shared=coalesce(link_shared,now()),code_hash=NULL,code_expires=NULL,code_attempts=0 WHERE id=${id}`)
      if (c.state === 'Invited')
        await raise(tx, instance, 'link.opened', `opened:${id}:${c.link_version}`)
      await recordHistory(
        tx,
        instance,
        'Manual',
        'Form opened by staff to fill in with the family at the office',
      )
      return {
        link: linkUrl(r.school, c) + '#s=' + familySession(r.school, id, c.link_version),
        office: true,
      }
    }
    case 'place': {
      if (
        ![
          'Invited',
          'Collecting',
          'Verifying',
          'Review',
          'Corrections',
          'AwaitingPayment',
        ].includes(c.state)
      )
        throw new Problem(409, 'The student is already being created.')
      await chooseSection(tx, id, a.section)
      const [s] = (
        await tx.execute(
          sql`SELECT campus.section_label(name,branch_id) AS name FROM campus.sections WHERE id=${a.section ?? null}::uuid`,
        )
      ).rows
      await recordHistory(
        tx,
        instance,
        'Manual',
        s
          ? `Section ${String(s.name)} chosen for the student`
          : 'Section left for the system to pick',
      )
      return { ok: true }
    }
    case 'branch': {
      if (!beforeStudent) throw new Problem(409, 'The student is already being created.')
      const branch = await changeLeadBranch(tx, c.lead_id, a.branch)
      await tx.execute(
        sql`UPDATE campus.onboardings SET version=version+1,updated=now() WHERE id=${id} AND version=${c.version}`,
      )
      await recordHistory(tx, instance, 'Manual', `${branch.name} chosen for the student`)
      return { ok: true }
    }
    case 'share': {
      if (!['Invited', 'Collecting', 'Corrections', 'AwaitingPayment'].includes(c.state))
        throw new Problem(409, 'The family has nothing to do on this case now.')
      if (new Date(c.link_expires) <= new Date())
        throw new Problem(409, 'The link has expired. Send a new link.')
      await tx.execute(sql`UPDATE campus.onboardings SET link_shared=now() WHERE id=${id}`)
      await tx.execute(sql`UPDATE campus.lead_messages SET status='Sent by hand',sent_by=campus.user_ctx(),updated=now()
        WHERE onboarding_id=${id} AND purpose='Invitation' AND status='Needs sending'`)
      await recordHistory(tx, instance, 'Manual', 'Link copied by staff to send by hand')
      return { link: linkUrl(r.school, c) }
    }
    case 'give_code': {
      if (!['Invited', 'Collecting', 'Corrections', 'AwaitingPayment'].includes(c.state))
        throw new Problem(409, 'The family has nothing to do on this case now.')
      if (new Date(c.link_expires) <= new Date())
        throw new Problem(409, 'The link has expired. Send a new link first.')
      // When a code can be sent, only the family's own phone or mailbox gets it.
      if (!(await settingsOf(tx)).identityCode || (await canSendCode(tx, r.school, c)))
        throw new Problem(409, 'The family gets the code by SMS or email when they open the link.')
      const code = await newCode(tx, r.school, c, 'Staff')
      await tx.execute(sql`UPDATE campus.onboardings SET code_attempts=0 WHERE id=${id}`)
      await recordHistory(tx, instance, 'Manual', 'One-time code given to the family by staff')
      return { code }
    }
    case 'activation': {
      if (c.state !== 'Completed' || !c.student_number)
        throw new Problem(409, 'The student has no sign-in yet.')
      const login = c.student_number.toLowerCase()
      const created = Math.floor(Date.now() / 1000)
      const renewed =
        await tx.execute(sql`UPDATE campus.account_activations SET token_hash=${activationToken(r.school, login, created).hash},
        created=to_timestamp(${created}),expires=now()+interval '14 days' WHERE login=${login} AND used IS NULL`)
      if (!renewed.rowCount) throw new Problem(409, 'The student has already chosen a password.')
      await recordHistory(
        tx,
        instance,
        'Manual',
        'New activation link issued by staff. Earlier ones no longer work.',
      )
      return { link: activationUrl(r.school, activationToken(r.school, login, created).token) }
    }
    case 'retry':
      await retryInstance(tx, instance)
      return { ok: true }
    case 'pause':
    case 'resume':
      if (!manager) throw denied()
      await pauseInstance(tx, instance, a.action === 'pause')
      return { ok: true }
    case 'move':
      if (!manager) throw denied()
      if (needsForm(a.to) && !c.submitted) throw noForm()
      if (needsStudent(a.to) && !(await studentMade(tx, c)))
        throw new Problem(
          409,
          'No student has been created yet. Approve the case, and the student is created by itself.',
        )
      await moveManually(tx, instance, a.to, a.reason)
      return { ok: true }
  }
}

export async function decideDocument(tx: Tx, key: string, documentKey: string, input: unknown) {
  await need(tx, 'staff')
  const id = validId.parse(key).toLowerCase()
  const doc = validId.parse(documentKey).toLowerCase()
  const d = documentDecision.parse(input)
  const c = await caseOf(tx, id, true)
  const instance = await instanceOf(tx, id)
  await openToDocuments(tx, c, instance)
  if (d.decision !== 'Verified' && !d.reason) throw invalid('Give the family a reason.')
  const [found] = (
    await tx.execute(sql`SELECT d.version,d.status,q.name FROM campus.onboarding_documents d
      JOIN campus.document_requirements q ON (q.school_id,q.id)=(d.school_id,d.requirement_id)
      WHERE d.id=${doc} AND d.onboarding_id=${id} FOR UPDATE OF d`)
  ).rows
  if (!found) throw missing()
  if (found.status === 'Superseded') throw new Problem(409, 'The family has uploaded a newer file.')
  if (Number(found.version) !== d.version) throw conflict()
  await tx.execute(sql`UPDATE campus.onboarding_documents SET status=${d.decision},reason=${d.decision === 'Verified' ? '' : d.reason},
    reviewer=campus.user_ctx(),reviewed=now(),version=version+1 WHERE id=${doc}`)
  await recordHistory(
    tx,
    instance,
    'Decision',
    `${found.name}: ${d.decision.toLowerCase()}${d.reason && d.decision !== 'Verified' ? ' (' + d.reason + ')' : ''}`,
  )
  return { ok: true }
}

// A file the family handed in at the office or sent by email. Staff still check it like any other.
export async function addCaseDocument(tx: Tx, key: string, query: unknown, bytes: unknown) {
  const r = await need(tx, 'staff')
  const c = await caseOf(tx, validId.parse(key).toLowerCase(), true)
  const instance = await instanceOf(tx, c.id)
  await openToDocuments(tx, c, instance)
  const saved = await saveDocument(tx, r.school, c, query, bytes)
  if (saved.added)
    await recordHistory(tx, instance, 'Action', `${saved.requirement} added by the school`)
  return { id: saved.id }
}

// The decrypted file for staff. Each view is written to the audit log.
export async function documentFile(tx: Tx, key: string, documentKey: string) {
  const r = await need(tx, 'staff')
  const id = validId.parse(key).toLowerCase()
  const doc = validId.parse(documentKey).toLowerCase()
  const [d] = (
    await tx.execute(
      sql`SELECT name,kind,payload,object_key FROM campus.onboarding_documents WHERE id=${doc} AND onboarding_id=${id}`,
    )
  ).rows
  if (!d) throw missing()
  if (!d.payload && !d.object_key)
    throw new Problem(410, 'This file was removed after the retention period.')
  await tx.execute(sql`SELECT campus.audit_document_view(${doc}::uuid)`)
  return {
    name: String(d.name),
    kind: String(d.kind),
    bytes: await readObject(d, `${r.school}:onboarding-document:${doc}`),
  }
}

export async function onboardingSettings(tx: Tx): Promise<{
  settings: OnboardingSettings
  requirements: import('@campus/contracts').DocumentRequirement[]
}> {
  await need(tx, 'reader')
  const s = await settingsOf(tx)
  const year = Number(
    (await tx.execute(sql`SELECT extract(year FROM now())::int + 1 AS y`)).rows[0].y,
  )
  const [next] = (
    await tx.execute(sql`SELECT campus.peek_number('student',${s.idPrefix},${year}) AS n`)
  ).rows
  const { rows } =
    await tx.execute(sql`SELECT id,name,description,mandatory,formats,max_bytes AS "maxBytes",
    needs_expiry AS "needsExpiry",verification,year,grades,admission_type AS "admissionType",position,active,version
    FROM campus.document_requirements ORDER BY active DESC,position,lower(name)`)
  const { consentVersion, version, ...rest } = s
  return {
    settings: {
      ...rest,
      version,
      consentVersion,
      nextStudentId: `${s.idPrefix}-${year}-${pad(Number(next?.n ?? 1), s.idDigits)}`,
    },
    requirements: rows as never,
  }
}
export async function saveOnboardingSettings(tx: Tx, input: unknown) {
  await need(tx, 'admin')
  const c = onboardingSettingsCommand.parse(input)
  const s = await settingsOf(tx)
  if (c.version !== s.version) throw conflict()
  const consent = c.consentText === s.consentText ? s.consentVersion : s.consentVersion + 1
  const values = sql`${c.idPrefix},${c.idDigits},${c.referencePrefix},${c.linkDays},${sql.param(c.reminderDays)}::int[],
    ${c.paymentDays},${c.identityCode},${c.alwaysReview},${c.concessionLimit},${c.retentionDays},${c.documentRetentionDays},
    ${c.consentText},${consent},${c.autoInvite}`
  const saved = c.version
    ? await tx.execute(sql`UPDATE campus.onboarding_settings SET (id_prefix,id_digits,reference_prefix,link_days,reminder_days,
        payment_days,identity_code,always_review,concession_limit,retention_days,document_retention_days,consent_text,
        consent_version,auto_invite)=(${values}),version=version+1,actor=campus.user_ctx() WHERE version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.onboarding_settings(school_id,id_prefix,id_digits,reference_prefix,link_days,
        reminder_days,payment_days,identity_code,always_review,concession_limit,retention_days,document_retention_days,
        consent_text,consent_version,auto_invite,actor) VALUES(campus.school_ctx(),${values},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return { version: c.version + 1 }
}
export async function saveRequirement(tx: Tx, input: unknown) {
  await need(tx, 'admin')
  const q = requirementCommand.parse(input)
  const maxBytes = Math.round(q.maxMegabytes * 1_000_000)
  if (q.active) {
    const { rows } = await tx.execute(sql`SELECT 1 FROM campus.document_requirements
      WHERE active AND lower(name)=lower(${q.name}) AND id<>${q.id}`)
    if (rows.length) throw new Problem(409, `A document called ${q.name} already exists.`)
  }
  const values = sql`${q.name},${q.description},${q.mandatory},${sql.param(q.formats)}::text[],${maxBytes},${q.needsExpiry},
    ${q.verification},${q.year},${sql.param(q.grades)}::int[],${q.admissionType},${q.position},${q.active}`
  const saved = q.version
    ? await tx.execute(sql`UPDATE campus.document_requirements SET (name,description,mandatory,formats,max_bytes,needs_expiry,
        verification,year,grades,admission_type,position,active)=(${values}),version=version+1
        WHERE id=${q.id} AND version=${q.version}`)
    : await tx.execute(sql`INSERT INTO campus.document_requirements(school_id,id,name,description,mandatory,formats,max_bytes,
        needs_expiry,verification,year,grades,admission_type,position,active)
        VALUES(campus.school_ctx(),${q.id},${values}) ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return { id: q.id, version: q.version + 1 }
}
