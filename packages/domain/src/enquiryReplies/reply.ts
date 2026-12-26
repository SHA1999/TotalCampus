// Prepares, previews and sends the reply to an enquiry. The screen says what to include; the amounts,
// the documents and the link always come from here.
import {
  classTitle,
  replyDraftQuery,
  replyPreview,
  replyTitle,
  id as validId,
  type Command,
  type Interaction,
  type ReplyDraft,
  type ReplyPreview,
} from '@campus/contracts'
import { sql, type DB, type Tx } from '@campus/database'
import type { MailFile, MailPage } from '@campus/integrations'
import { asStaff } from '../access'
import { event, invalid, missing, Problem, writable } from '../base'
import { communicate } from '../communicate'
import { design, emailBrand, replyEmail } from '../emails'
import { openCase } from '../leadCase'
import { saveFile } from '../media'
import { pad, requirementsFor, rupees, settingsOf } from '../onboarding/common'
import { publicBase } from '../onboarding/family'
import { replyToken } from '../onboarding/links'
import { automation } from '../workflow'
import { admissionWindow, classFees, dueOnAdmission } from './answers'
import {
  linkMark,
  quotationFile,
  replyPage,
  replyText,
  type Quotation,
  type ReplyContent,
} from './content'
import { quotationPdf } from './quotationPdf'

type Reply = Extract<Command, { action: 'answerEnquiry' }>
const unnamed = (student: string) => /^(child of |name not given)/i.test(student)

async function leadOf(tx: Tx, id: string, lock = false) {
  const [lead] = (
    await tx.execute(sql`SELECT e.student,e.guardian,e.phone,e.grade,e.stage,e.branch_id AS branch,e.profile,c.email
      FROM campus.enquiries e JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id)
      WHERE e.id=${id} ${lock ? sql`FOR UPDATE OF e` : sql``}`)
  ).rows
  if (!lead) throw missing()
  return lead as {
    student: string
    guardian: string
    phone: string
    grade: number | null
    stage: string
    branch: string | null
    profile: Record<string, string> | null
    email: string
  }
}

export async function replyDraft(tx: Tx, input: unknown): Promise<ReplyDraft> {
  const me = await writable(tx)
  const f = replyDraftQuery.parse(input)
  const lead = await leadOf(tx, f.lead)
  const window = await admissionWindow(tx)
  const typed = /(20\d\d)/.exec(lead.profile?.academicYear ?? '')
  const grade = f.grade ?? lead.grade
  const year = f.year ?? (typed ? Number(typed[1]) : window.year)
  const running = (await openCase(tx, f.lead)) !== null
  const open = !!grade && window.open && window.year === year && window.grades.includes(grade)
  const closed = ['Admitted', 'Lost'].includes(lead.stage)
  const plans = grade ? await classFees(tx, year, grade, lead.branch) : []
  const { concessionLimit } = await settingsOf(tx)
  const manager = me.permissions.crmAdmin || me.permissions.profiles.includes('CRM Manager')
  const [{ branches }] = (
    await tx.execute(sql`SELECT count(*)::int AS branches FROM campus.branches WHERE active`)
  ).rows
  return {
    grade,
    year,
    years: [...new Set([window.now, window.now + 1, window.year, year])].sort(),
    open,
    apply: open && !running && !closed,
    noApply: running
      ? 'The family already has an admission form.'
      : closed
        ? 'This lead is closed.'
        : grade && !open
          ? `Applications for ${classTitle(grade)} are not open, so the email asks the family to reply instead.`
          : '',
    documents: grade
      ? (await requirementsFor(tx, { year, grade, admission_type: 'New' })).map(
          (r) => r.name + (r.mandatory ? '' : ' (optional)'),
        )
      : [],
    plans,
    admission: dueOnAdmission(plans),
    limit: manager ? null : concessionLimit,
    branchMissing: !lead.branch && Number(branches) > 1,
  }
}

type Parts = Pick<
  Reply,
  'lead' | 'grade' | 'year' | 'opening' | 'answers' | 'documents' | 'quotation' | 'visit' | 'apply'
>
// Checks what the screen sent against the school's own records.
async function compose(
  tx: Tx,
  c: Parts,
  number: (year: string) => Promise<string>,
): Promise<ReplyContent> {
  const lead = await leadOf(tx, c.lead)
  const draft = await replyDraft(tx, { lead: c.lead, grade: c.grade, year: c.year })
  const [me] = (
    await tx.execute(
      sql`SELECT display_name AS name FROM campus.memberships WHERE user_id=campus.user_ctx()`,
    )
  ).rows
  const staff = String(me.name)
  if (c.apply && !draft.apply) throw new Problem(409, draft.noApply)
  if (c.documents && !draft.documents.length)
    throw new Problem(409, `The school asks for no documents for ${classTitle(c.grade)}.`)
  let quotation: Quotation | null = null
  if (c.quotation) {
    const q = c.quotation
    const plans = draft.plans.filter((p) => q.plans.includes(p.id))
    if (plans.length !== new Set(q.plans).size)
      throw new Problem(409, 'The fee plans changed. Close this and prepare the reply again.')
    const { today } = await admissionWindow(tx)
    const last = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`
    if (q.validUntil < today) throw invalid('Choose a day from today for Valid until.')
    if (q.validUntil > last) throw invalid('A quotation can be valid for one year at most.')
    const admission = dueOnAdmission(plans)
    if (q.concession) {
      if (!q.reason) throw invalid('Give a reason for the concession.')
      if (!admission)
        throw invalid('A concession is taken off the admission fee. Add the admission fee first.')
      if (q.concession > admission)
        throw invalid(`The concession is more than the admission fee of ${rupees(admission)}.`)
      if (draft.limit !== null && q.concession > draft.limit)
        throw new Problem(
          403,
          `Concessions above ${rupees(draft.limit)} need a CRM Manager or Admin.`,
        )
    }
    quotation = {
      number: await number(today.slice(0, 4)),
      date: today,
      validUntil: q.validUntil,
      guardian: lead.guardian,
      student: unnamed(lead.student) ? '' : lead.student,
      grade: c.grade,
      year: c.year,
      plans,
      admission,
      concession: q.concession,
      reason: q.concession ? q.reason : '',
      total: plans.reduce((sum, p) => sum + p.total, 0) - q.concession,
      staff,
    }
  }
  return {
    title: replyTitle(c.grade, c.year),
    guardian: lead.guardian,
    opening: c.opening,
    answers: c.answers,
    documents: c.documents ? draft.documents : [],
    quotation,
    visit: c.visit,
    apply: c.apply,
    staff,
  }
}

export async function previewReply(tx: Tx, input: unknown): Promise<ReplyPreview> {
  const { pdf, ...c } = replyPreview.parse(input)
  const content = await compose(tx, c, async (year) => `QT-${year}-…`)
  const brand = await emailBrand(tx)
  const page = replyPage(content, '#')
  const mail = replyEmail(brand, page)
  return {
    // In the email its pictures are attachments. A page on screen needs them inside it.
    html: mail.images.reduce(
      (all, { name, png }) =>
        all.replaceAll(`"cid:${name}"`, `"data:image/png;base64,${png.toString('base64')}"`),
      mail.html,
    ),
    text: replyText(brand.school, page),
    total: content.quotation?.total ?? null,
    pdf:
      pdf && content.quotation
        ? (await quotationPdf(brand, content.quotation)).toString('base64')
        : undefined,
  }
}

export async function answerEnquiry(tx: Tx, c: Reply, school: string) {
  const lead = await leadOf(tx, c.lead, true)
  if (c.followUp && ['Admitted', 'Lost'].includes(lead.stage))
    throw new Problem(409, 'This lead is closed. Send the reply without a reminder.')
  // A reply that was sent already is refused before it takes a number.
  if ((await tx.execute(sql`SELECT FROM campus.interactions WHERE id=${c.id}`)).rowCount)
    throw new Problem(409, 'This reply was sent already.')
  const content = await compose(tx, c, async (year) => {
    const [{ n }] = (
      await tx.execute(sql`SELECT campus.next_number('reference','QT',${Number(year)}) AS n`)
    ).rows
    return `QT-${year}-${pad(Number(n), 6)}`
  })
  const brand = await emailBrand(tx)
  const body = replyText(brand.school, replyPage(content, linkMark))
  if (body.length > 4000)
    throw invalid('This reply is too long for one email. Shorten an answer, or leave one out.')
  await communicate(
    tx,
    {
      action: 'interact',
      id: c.id,
      lead: c.lead,
      channel: 'Email',
      direction: 'Outbound',
      provider: c.provider,
      subject: c.subject,
      body,
      record: false,
      live: c.live,
    },
    school,
  )
  const q = content.quotation
  const { linkDays } = await settingsOf(tx)
  await tx.execute(sql`INSERT INTO campus.enquiry_replies(school_id,id,lead,grade,year,content,number,admission,concession,
      concession_reason,total,valid_until,link_until,actor)
    VALUES(campus.school_ctx(),${c.id},${c.lead},${c.grade},${c.year},${JSON.stringify(content)}::jsonb,${q?.number ?? null},
      ${q?.admission ?? null},${q?.concession ?? 0},${q?.reason ?? ''},${q?.total ?? null},${q?.validUntil ?? null}::date,
      CASE WHEN ${c.apply} THEN greatest(now()+make_interval(days=>${linkDays}),
        (coalesce(${q?.validUntil ?? null}::date,'2000-01-01')+1)::timestamp AT TIME ZONE 'Asia/Kolkata') END,campus.user_ctx())`)
  if (q) {
    await saveFile(
      tx,
      c.lead,
      null,
      quotationFile(q),
      'application/pdf',
      await quotationPdf(brand, q),
    )
    await event(tx, c.lead, `Fee quotation ${q.number} · ${rupees(q.total)}`)
  }
  // What the reply settled goes on the lead, unless its admission case holds the answer already.
  if ((await openCase(tx, c.lead)) === null && !['Admitted', 'Lost'].includes(lead.stage)) {
    const year = JSON.stringify({ academicYear: String(c.year) })
    await tx.execute(sql`UPDATE campus.enquiries SET grade=${c.grade},profile=coalesce(profile,'{}')||${year}::jsonb,
      version=version+1,updated=now() WHERE id=${c.lead}
      AND (grade IS DISTINCT FROM ${c.grade} OR coalesce(profile->>'academicYear','') NOT LIKE ${c.year + '%'})`)
  }
  if (c.followUp)
    await tx.execute(sql`UPDATE campus.enquiries SET follow_up=${c.followUp},version=version+1,updated=now()
      WHERE id=${c.lead} AND follow_up IS DISTINCT FROM ${c.followUp}::date`)
  return { id: c.id, number: q?.number ?? null }
}

const applyUrl = (school: string, id: string, until: string) =>
  `${publicBase()}/apply/${school}/start?t=${replyToken(school, id, new Date(until))}`

// The personal link again, for staff who want to send it another way.
export async function replyLink(tx: Tx, key: string) {
  await writable(tx)
  const id = validId.parse(key)
  const [r] = (
    await tx.execute(
      sql`SELECT school_id AS school,link_until::text AS until FROM campus.enquiry_replies WHERE id=${id}`,
    )
  ).rows
  if (!r?.until) throw missing()
  if (new Date(String(r.until)) <= new Date())
    throw new Problem(409, 'This link has expired. Send the family a new reply.')
  return { url: applyUrl(String(r.school), id, String(r.until)) }
}

// The designed email of a queued reply, with the family's own link and the PDF. Nothing for any other
// message. A fault in the design falls back to words; the quotation and the link are never left out.
export async function replyMail(
  api: DB,
  school: string,
  item: Interaction,
): Promise<{ body: string; page?: MailPage; files: MailFile[] } | undefined> {
  return asStaff(api, automation(school), async (tx) => {
    const [r] = (
      await tx.execute(
        sql`SELECT content,link_until::text AS until FROM campus.enquiry_replies WHERE id=${item.id}`,
      )
    ).rows
    if (!r) return
    const content = r.content as ReplyContent
    const brand = await emailBrand(tx)
    const page = replyPage(content, r.until ? applyUrl(school, item.id, String(r.until)) : null)
    const q = content.quotation
    return {
      body: replyText(brand.school, page),
      page: await design(async () => replyEmail(brand, page)),
      files: q
        ? [{ name: quotationFile(q), kind: 'application/pdf', bytes: await quotationPdf(brand, q) }]
        : [],
    }
  })
}
