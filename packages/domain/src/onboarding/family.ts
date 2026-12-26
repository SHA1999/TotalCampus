// The family's side. The API verifies the signed link or session, then runs these as the automation
// member, limited to that one case. Nothing here trusts a case ID from the request body.
import { randomInt, randomUUID } from 'node:crypto'
import {
  draftCommand,
  familyApplication,
  linkOpen,
  linkVerify,
  familySubmitCommand,
  uploadQuery,
  type FamilyCase,
  type LinkOpened,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { razorpayEvent, sendCode } from '@campus/integrations'
import { staffOnly } from '../accounts'
import { invalid, Problem } from '../base'
import { byEmail, canSendCode, codeRoute } from '../messaging'
import { seal } from '../cipher'
import { designCode } from '../emails'
import { conflict } from '../conflict'
import { leadApplied } from '../leadCase'
import { formatOf } from '../media'
import { saveObject } from '../objects'
import { handleGatewayEvent } from '../onlineFees'
import { gatewayNamed, paymentGateway } from '../gateways'
import { recordHistory, instanceFor } from '../workflow'
import { sha256 } from './checks'
import {
  admissionNumber,
  caseOf,
  familyEditable,
  requirementsFor,
  settingsOf,
  type CaseRow,
} from './common'
import { onboardingWorkflow } from './definition'
import {
  codeHash,
  codeWays,
  familySession,
  linkToken,
  readLink,
  readSession,
  tokenHash,
  type CodeWay,
} from './links'

export const publicBase = () =>
  (process.env.TC_PUBLIC_URL || 'http://127.0.0.1:3000').replace(/\/$/, '')
export const linkUrl = (school: string, c: Pick<CaseRow, 'id' | 'link_version' | 'link_expires'>) =>
  `${publicBase()}/apply/${school}/onboard?t=${linkToken(school, c.id, c.link_version, new Date(c.link_expires))}`
export const detailsUrl = (school: string, token: string) =>
  `${publicBase()}/family/${school}/details?t=${encodeURIComponent(token)}`

export const familyAddress = (school: string) => `${publicBase()}/family/${school}`

const gone = () =>
  new Problem(410, 'This link no longer works. Ask the school office for a new link.')
const masked = (phone: string) => '••••••' + phone.slice(-4)
const maskedEmail = (email: string) =>
  email.slice(0, 1) + '•••' + email.slice(email.lastIndexOf('@'))

async function raise(
  tx: Tx,
  id: string,
  kind: string,
  dedupe: string,
  payload: Record<string, unknown> = {},
) {
  await tx.execute(sql`SELECT campus.raise_workflow_event(campus.school_ctx(),${onboardingWorkflow},${kind},${id}::uuid,
    ${JSON.stringify(payload)}::jsonb,${dedupe})`)
}
async function familyNote(tx: Tx, id: string, summary: string) {
  const instance = await instanceFor(tx, onboardingWorkflow, id, false)
  await recordHistory(tx, instance, 'Action', summary, {}, { actor: null })
}

// Works once, for ten minutes. Only its hash is kept.
export async function newCode(tx: Tx, school: string, c: CaseRow, way: CodeWay) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  await tx.execute(sql`UPDATE campus.onboardings SET code_hash=${codeHash(school, c.id, c.link_version, way, code)},
    code_expires=now()+interval '10 minutes' WHERE id=${c.id}`)
  return code
}

// Opening a link sends a code to the email or mobile number on the lead, unless the school turned that off.
export async function openLink(tx: Tx, school: string, input: unknown): Promise<LinkOpened> {
  const { token } = linkOpen.parse(input)
  const link = readLink(school, token)
  if (!link) throw gone()
  const [found] = (await tx.execute(sql`SELECT id FROM campus.onboardings WHERE id=${link.id}`))
    .rows
  if (!found) throw gone()
  const c = await caseOf(tx, link.id, true)
  if (
    link.expired ||
    c.link_version !== link.version ||
    ['Completed', 'Cancelled', 'Rejected'].includes(c.state)
  )
    throw gone()
  const s = await settingsOf(tx)
  const [schoolRow] = (await tx.execute(sql`SELECT name FROM campus.schools`)).rows
  const route = await codeRoute(tx, school, c)
  const base = {
    school: String(schoolRow.name),
    maskedPhone: masked(c.phone),
    ...(byEmail(route) ? { maskedEmail: maskedEmail(c.email) } : {}),
  }
  if (!s.identityCode) {
    await opened(tx, c)
    return { ...base, needsCode: false, session: familySession(school, c.id, c.link_version) }
  }
  // Staff give the family a code from the case instead.
  if (!(await canSendCode(tx, school, c)))
    return { ...base, needsCode: true, codeUnavailable: true }
  if (c.code_attempts >= 5)
    throw new Problem(429, 'Too many wrong codes. Ask the school office for a new link.')
  // A fresh code at most once a minute and five times per link. A used code does not hold back the next.
  if (c.code_hash && c.code_expires && new Date(c.code_expires).getTime() - Date.now() > 540_000)
    return { ...base, needsCode: true }
  if (c.codes_sent >= 5)
    throw new Problem(429, 'Too many codes were sent. Ask the school office for a new link.')
  const code = await newCode(tx, school, c, byEmail(route) ? 'Email' : 'SMS')
  await tx.execute(sql`UPDATE campus.onboardings SET codes_sent=codes_sent+1 WHERE id=${c.id}`)
  const subject = 'Your code for the admission form'
  const sent = await sendCode(
    {
      to: c.phone,
      email: c.email,
      code,
      subject,
      text: `${code} is your code to open the admission form. It expires in 10 minutes.`,
      page: byEmail(route)
        ? await designCode(
            tx,
            subject,
            'Enter this code to open the admission form. It works for 10 minutes.',
            code,
          )
        : undefined,
    },
    route,
  ).catch(() => {
    throw new Problem(
      502,
      'The code could not be sent. Try again in a few minutes, or ask the school office for help.',
    )
  })
  await familyNote(
    tx,
    c.id,
    byEmail(route)
      ? 'Identity code sent to the email on file'
      : 'Identity code sent to the mobile on file',
  )
  return {
    ...base,
    needsCode: true,
    ...(staffOnly() || !sent.preview ? {} : { preview: sent.preview }),
  }
}

export async function opened(tx: Tx, c: CaseRow) {
  await tx.execute(sql`UPDATE campus.onboardings SET verified_link=link_version,opened=coalesce(opened,now()),
    code_hash=NULL,code_expires=NULL,code_attempts=0 WHERE id=${c.id}`)
  if (c.state === 'Invited')
    await raise(tx, c.id, 'link.opened', `opened:${c.id}:${c.link_version}`)
}

export async function verifyLink(tx: Tx, school: string, input: unknown) {
  const { token, code } = linkVerify.parse(input)
  const link = readLink(school, token)
  if (!link) throw gone()
  const [found] = (await tx.execute(sql`SELECT id FROM campus.onboardings WHERE id=${link.id}`))
    .rows
  if (!found) throw gone()
  const c = await caseOf(tx, link.id, true)
  if (link.expired || c.link_version !== link.version) throw gone()
  if (c.code_attempts >= 5)
    throw new Problem(429, 'Too many wrong codes. Ask the school office for a new link.')
  if (!c.code_hash || !c.code_expires || new Date(c.code_expires) <= new Date())
    throw new Problem(400, 'The code has expired. Ask for a new code.')
  const way = codeWays.find((w) => codeHash(school, c.id, c.link_version, w, code) === c.code_hash)
  if (!way) {
    await tx.execute(
      sql`UPDATE campus.onboardings SET code_attempts=code_attempts+1 WHERE id=${c.id}`,
    )
    return { wrong: true as const }
  }
  await opened(tx, c)
  // A code by email, or one that staff read out, proves the family but not whose phone it is.
  if (way === 'SMS')
    await tx.execute(sql`UPDATE campus.onboardings SET phone_proved=phone WHERE id=${c.id}`)
  await familyNote(
    tx,
    c.id,
    {
      SMS: 'Family confirmed the mobile number and opened the form',
      Email: 'Family confirmed the email address and opened the form',
      Staff: 'Family opened the form with the code from the school',
    }[way],
  )
  return { session: familySession(school, c.id, c.link_version) }
}

// Checks a family session and returns its case.
export async function sessionCase(tx: Tx, school: string, session: string, lock = false) {
  const s = readSession(school, session)
  if (!s) throw new Problem(401, 'Your session has ended. Open the link from your message again.')
  const [found] = (await tx.execute(sql`SELECT id FROM campus.onboardings WHERE id=${s.id}`)).rows
  if (!found) throw gone()
  const c = await caseOf(tx, s.id, lock)
  const settings = await settingsOf(tx)
  if (c.link_version !== s.version || (settings.identityCode && c.verified_link !== s.version))
    throw new Problem(401, 'Your session has ended. Open the link from your message again.')
  return c
}

const stateMessage: Record<string, string> = {
  Invited: 'Check the details we already have, add the rest and upload the documents.',
  Collecting: 'Check the details we already have, add the rest and upload the documents.',
  Verifying: 'Thank you. The school has your form and is checking it.',
  Review: 'Thank you. The admissions team is reviewing your form.',
  Corrections:
    'Some details need attention. See the notes below, update them and send the form again.',
  AwaitingPayment:
    'Your form is approved. Pay the admission fee online below, or at the school office by cash, UPI, cheque or bank transfer.',
  CreatingStudent: 'We are creating the student record.',
  Activating: 'We are setting up the portal accounts.',
  Completed: 'Admission complete. Welcome to the school.',
  Cancelled: 'This admission was cancelled. Please contact the school office.',
  Rejected: 'This admission could not be completed. Please contact the school office.',
}

export async function familyCase(tx: Tx, school: string, session: string): Promise<FamilyCase> {
  const c = await sessionCase(tx, school, session)
  const s = await settingsOf(tx)
  const [schoolRow] = (await tx.execute(sql`SELECT name FROM campus.schools`)).rows
  const requirements = await requirementsFor(tx, c)
  const { rows: docs } =
    await tx.execute(sql`SELECT id,requirement_id,name,status,reason,expires_on::text
    FROM campus.onboarding_documents WHERE onboarding_id=${c.id} AND status<>'Superseded'`)
  let payment: FamilyCase['payment'] = null
  let online = false
  if (c.state === 'AwaitingPayment') {
    const [o] = (
      await tx.execute(sql`SELECT id,gateway,gateway_order,gateway_session,amount::float8 FROM campus.payment_orders
        WHERE onboarding_id=${c.id} AND status='Created' AND expires>now()`)
    ).rows
    const current = await paymentGateway(tx)
    online = !!current
    // An order made with a provider the school has left is replaced, not shown.
    const gateway =
      current && o?.gateway === current.name ? gatewayNamed(school, current.name) : undefined
    if (o && gateway)
      payment = {
        orderId: String(o.id),
        gateway: gateway.name,
        keyId: gateway.keyId,
        live: gateway.live,
        session: o.gateway_session ? String(o.gateway_session) : null,
        gatewayOrder: String(o.gateway_order),
        amount: Number(o.amount),
      }
  }
  const [paid] = (
    await tx.execute(
      sql`SELECT 1 FROM campus.payment_orders WHERE onboarding_id=${c.id} AND status='Paid'`,
    )
  ).rows
  return {
    school: String(schoolRow.name),
    reference: c.reference,
    state: c.state,
    student: c.student,
    grade: c.grade,
    year: c.year,
    editable: familyEditable(c.state),
    prefill: c.prefill as FamilyCase['prefill'],
    draft: c.draft,
    submitted: !!c.submitted,
    version: c.version,
    consentText: s.consentText,
    requirements: requirements.map((q) => {
      const d = docs.find((x) => x.requirement_id === q.id)
      return {
        ...q,
        document: d
          ? {
              id: String(d.id),
              name: String(d.name),
              status: d.status as never,
              reason: String(d.reason),
              expiresOn: (d.expires_on as string | null) ?? null,
            }
          : null,
      }
    }),
    fee: {
      quote: c.fee_quote
        ? { ...c.fee_quote, lines: c.fee_quote.lines.map(({ name, amount }) => ({ name, amount })) }
        : null,
      concession: Number(c.concession),
      net: c.fee_net === null ? null : Number(c.fee_net),
      paid: !!paid,
    },
    online,
    payment,
    result:
      c.student_number && c.admission_no
        ? {
            studentNumber: c.student_number,
            admissionNo: admissionNumber(c.admission_no),
            idCard: c.id_card as never,
            parentSignIn: `Sign in to the parent portal with the mobile number ending ${c.phone.slice(-4)} and a one-time code.`,
          }
        : null,
    message:
      requirements.length || !['Invited', 'Collecting'].includes(c.state)
        ? c.state === 'AwaitingPayment' && !online
          ? 'Your form is approved. Pay the admission fee at the school office to finish.'
          : (stateMessage[c.state] ?? '')
        : 'Check the details we already have and add the rest.',
  }
}

export async function saveFamilyDraft(tx: Tx, school: string, session: string, input: unknown) {
  const c = await sessionCase(tx, school, session, true)
  const d = draftCommand.parse(input)
  if (!familyEditable(c.state))
    throw new Problem(409, 'The form has been sent and cannot be changed now.')
  if (d.version !== c.version) throw conflict()
  const [saved] = (
    await tx.execute(sql`UPDATE campus.onboardings SET draft=${JSON.stringify(d.draft)}::jsonb,version=version+1,updated=now()
      WHERE id=${c.id} RETURNING version`)
  ).rows
  await raise(tx, c.id, 'application.saved', 'saved:' + c.id)
  return { version: Number(saved.version) }
}

const formatsOf: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
}
export async function uploadFamilyDocument(
  tx: Tx,
  school: string,
  session: string,
  query: unknown,
  bytes: unknown,
) {
  const c = await sessionCase(tx, school, session, true)
  if (!familyEditable(c.state))
    throw new Problem(409, 'The form has been sent and cannot be changed now.')
  const saved = await saveDocument(tx, school, c, query, bytes)
  if (saved.added) await familyNote(tx, c.id, `Family uploaded ${saved.requirement}`)
  return { id: saved.id }
}

// One file for one requirement, from the family or from staff. The caller has locked the case and
// checked that it still takes documents.
export async function saveDocument(
  tx: Tx,
  school: string,
  c: CaseRow,
  query: unknown,
  bytes: unknown,
) {
  const q = uploadQuery.parse(query)
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw invalid('Choose a file to upload.')
  const requirement = (await requirementsFor(tx, c)).find((r) => r.id === q.requirement)
  if (!requirement) throw invalid('This document is not needed for this admission.')
  const kind = formatOf(bytes)
  const ending = q.name.split('.').at(-1)?.toLowerCase() ?? ''
  const format = formatsOf[kind]
  if (
    !format ||
    !(requirement.formats as string[]).includes(format) ||
    ![format, format === 'jpg' ? 'jpeg' : format].includes(ending)
  )
    throw invalid(
      `Upload ${requirement.formats.map((f) => f.toUpperCase()).join(', ')} files only. The file's contents must match its name.`,
    )
  if (bytes.length > requirement.maxBytes)
    throw invalid(
      `This file is too large. The limit is ${Math.round(requirement.maxBytes / 100_000) / 10} MB.`,
    )
  if (requirement.needsExpiry && !q.expires) throw invalid('Enter the date this document expires.')
  const [count] = (
    await tx.execute(
      sql`SELECT count(*)::int AS n FROM campus.onboarding_documents WHERE onboarding_id=${c.id}`,
    )
  ).rows
  if (Number(count.n) >= 40)
    throw new Problem(429, 'Too many uploads on this form. Contact the school office.')
  const digest = sha256(bytes)
  const [same] = (
    await tx.execute(sql`SELECT id FROM campus.onboarding_documents WHERE onboarding_id=${c.id}
      AND requirement_id=${requirement.id} AND status IN ('Submitted','Verified') AND sha256=${digest}
      AND expires_on IS NOT DISTINCT FROM ${q.expires || null}::date`)
  ).rows
  if (same) return { id: String(same.id), requirement: requirement.name, added: false }
  const id = randomUUID()
  const key = await saveObject(
    tx,
    { school, area: 'onboarding', record: id, label: `${school}:onboarding-document:${id}` },
    bytes,
  )
  await tx.execute(sql`UPDATE campus.onboarding_documents SET status='Superseded',version=version+1
    WHERE onboarding_id=${c.id} AND requirement_id=${requirement.id} AND status<>'Superseded'`)
  await tx.execute(sql`INSERT INTO campus.onboarding_documents(school_id,id,onboarding_id,requirement_id,name,kind,bytes,sha256,
      object_key,expires_on,round)
    VALUES(campus.school_ctx(),${id},${c.id},${requirement.id},${q.name},${kind},${bytes.length},${digest},
      ${key},${q.expires || null},${familyEditable(c.state) ? c.round + 1 : c.round})`)
  if (familyEditable(c.state)) await raise(tx, c.id, 'application.saved', 'saved:' + c.id)
  return { id, requirement: requirement.name, added: true }
}

export async function submitFamilyApplication(
  tx: Tx,
  school: string,
  session: string,
  input: unknown,
) {
  // The lead moves with its case. It is locked first, as it is when staff change it.
  const who = readSession(school, session)
  if (who) await tx.execute(sql`SELECT FROM campus.enquiries WHERE id=${who.id} FOR UPDATE`)
  const c = await sessionCase(tx, school, session, true)
  const s = familySubmitCommand.parse(input)
  if (!familyEditable(c.state)) throw new Problem(409, 'The form has already been sent.')
  if (s.version !== c.version) throw conflict()
  const data = familyApplication.parse(c.draft)
  // Between one and 25 years old, so a mistyped year is caught.
  const years = (n: number) =>
    String(new Date().getFullYear() - n) + new Date().toISOString().slice(4, 10)
  if (data.student.birthDate > years(1) || data.student.birthDate < years(25))
    throw invalid('Check the date of birth. The year looks wrong.')
  const requirements = await requirementsFor(tx, { ...c, admission_type: data.admissionType })
  const { rows: docs } =
    await tx.execute(sql`SELECT requirement_id,status FROM campus.onboarding_documents
    WHERE onboarding_id=${c.id} AND status IN ('Submitted','Verified')`)
  const missing = requirements.filter(
    (r) => r.mandatory && !docs.some((d) => d.requirement_id === r.id),
  )
  if (missing.length) throw invalid('Upload: ' + missing.map((r) => r.name).join(', ') + '.')
  const settings = await settingsOf(tx)
  const identity = data.student.identityNumber
  const round = c.round + 1
  await tx.execute(sql`UPDATE campus.onboardings SET submitted=${JSON.stringify({
    ...data,
    student: { ...data.student, identityNumber: '' },
  })}::jsonb,
    round=${round},admission_type=${data.admissionType},
    identity_sealed=${identity ? seal(`${school}:onboarding:${c.id}:identity`, Buffer.from(identity)) : null},
    identity_last4=${identity ? identity.slice(-4) : null},
    consent_version=${settings.consentVersion},consented=now(),consent_by=${data.guardians[0].name},
    state='Verifying',version=version+1,updated=now() WHERE id=${c.id}`)
  // The state is shown as Checking at once, so the form locks before the worker picks the event up.
  await raise(tx, c.id, 'application.submitted', `submitted:${c.id}:${round}`, { round })
  await familyNote(
    tx,
    c.id,
    `Family sent the form (round ${round}) and gave consent version ${settings.consentVersion}`,
  )
  // A family that came from the reply to its enquiry has applied now. The school wins the lead later,
  // when it approves the case.
  if (c.origin === 'Enquiry') await leadApplied(tx, c.lead_id, 'application sent')
  return { ok: true }
}

// The checkout for the open order. A failed or expired order gets a fresh one.
export async function familyPayment(tx: Tx, school: string, session: string) {
  const c = await sessionCase(tx, school, session, true)
  if (c.state !== 'AwaitingPayment' || c.receipt_id)
    throw new Problem(409, 'There is nothing to pay now.')
  const view = await familyCase(tx, school, session)
  if (view.payment) return view.payment
  if (!view.online) throw new Problem(409, 'Pay this fee at the school office.')
  // Queue a job to make a new order, as the payment step does, and ask the family to wait a moment.
  // At most one such job waits at a time.
  const instance = await instanceFor(tx, onboardingWorkflow, c.id)
  await tx.execute(sql`INSERT INTO campus.workflow_jobs(school_id,instance_id,key,action,args,state,entry)
    SELECT campus.school_ctx(),${instance.id},${'family-pay:' + Date.now()},'onboarding.requestPayment','{}'::jsonb,
      ${instance.state},${instance.entry}
    WHERE NOT EXISTS(SELECT FROM campus.workflow_jobs WHERE instance_id=${instance.id} AND action='onboarding.requestPayment'
      AND status='Queued')`)
  return { preparing: true as const }
}

// The open order that the family says it has paid. The provider then confirms it, or does not.
export async function paidOrder(tx: Tx, school: string, session: string) {
  const { payment } = await familyCase(tx, school, session)
  if (!payment) throw new Problem(409, 'There is nothing to pay now.')
  return { school, gateway: payment.gateway, gatewayOrder: payment.gatewayOrder }
}

// Sandbox only: stands in for the gateway calling the webhook after a test payment.
// The workflow moves on only because of this server-side event, never because of the browser.
export async function sandboxPayment(
  tx: Tx,
  school: string,
  session: string,
  outcome: 'success' | 'failure',
) {
  const pay = await familyPayment(tx, school, session)
  if ('preparing' in pay)
    throw new Problem(409, 'A new payment link is being prepared. Try again in a few seconds.')
  if (pay.gateway !== 'Sandbox') throw new Problem(409, 'This school uses the live gateway.')
  const event = 'evt_sbx' + randomUUID().replaceAll('-', '').slice(0, 16)
  const payment = 'pay_sbx' + randomUUID().replaceAll('-', '').slice(0, 18)
  const body =
    outcome === 'success'
      ? {
          event: 'payment.captured',
          payload: {
            payment: {
              entity: {
                id: payment,
                order_id: pay.gatewayOrder,
                amount: pay.amount,
                currency: 'INR',
              },
            },
          },
        }
      : {
          event: 'payment.failed',
          payload: {
            payment: {
              entity: {
                id: payment,
                order_id: pay.gatewayOrder,
                error_description: 'The test card was declined',
              },
            },
          },
        }
  return handleGatewayEvent(tx, 'Sandbox', event, razorpayEvent(body))
}
