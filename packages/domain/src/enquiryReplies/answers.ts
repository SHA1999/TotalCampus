import {
  type AnswersOverview,
  type Command,
  type EnquiryAnswer,
  type QuotedPlan,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid } from '../base'
import { instalmentShare } from '../billing'
import { conflict } from '../conflict'
import { schoolToday } from '../ledger'

export async function enquiryAnswers(tx: Tx): Promise<EnquiryAnswer[]> {
  return (
    await tx.execute(sql`SELECT id,topic,words,body,grades,position,version FROM campus.enquiry_answers
      ORDER BY position,lower(topic),cardinality(grades)=0 DESC,grades`)
  ).rows as unknown as EnquiryAnswer[]
}

// The year that new families apply for: the one in Application settings, or the current school year.
export async function admissionWindow(tx: Tx) {
  const [w] = (await tx.execute(sql`SELECT open,year,grades FROM campus.admission_settings`)).rows
  const today = await schoolToday(tx)
  const now = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)
  return {
    today,
    now,
    year: Number(w?.year ?? now),
    open: !!w?.open,
    grades: (w?.grades ?? []) as number[],
  }
}
export async function answersOverview(tx: Tx): Promise<AnswersOverview> {
  const w = await admissionWindow(tx)
  const [{ priced }] = (await tx.execute(sql`SELECT campus.priced_grades(${w.year}) AS priced`))
    .rows
  return {
    year: w.year,
    unpriced: w.open ? w.grades.filter((g) => !(priced as number[]).includes(g)) : [],
  }
}

type Of<A> = Extract<Command, { action: A }>
export async function manageAnswers(tx: Tx, c: Of<'enquiryAnswer'> | Of<'removeEnquiryAnswer'>) {
  if (c.action === 'removeEnquiryAnswer') {
    await tx.execute(sql`DELETE FROM campus.enquiry_answers WHERE id=${c.id}`)
    return { ok: true }
  }
  if (['open for admission', 'documents', 'fee quotation'].includes(c.topic.toLowerCase()))
    throw invalid('This topic is answered automatically. Choose another name.')
  const grades = [...new Set(c.grades)].sort((a, b) => a - b)
  // Two answers to one topic for the same class would leave it to chance which one a family reads.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(88,hashtext(campus.school_ctx()))`)
  const others = (await enquiryAnswers(tx)).filter(
    (a) => a.id !== c.id && a.topic.toLowerCase() === c.topic.toLowerCase(),
  )
  if (
    others.some((a) =>
      grades.length ? a.grades.some((g) => grades.includes(g)) : !a.grades.length,
    )
  )
    throw invalid(
      grades.length
        ? `“${c.topic}” already has an answer for one of these classes. Edit that one, or choose other classes.`
        : `“${c.topic}” already has an answer for all classes. Edit that one, or choose classes for this one.`,
    )
  const words = sql`${sql.param([...new Set(c.words.map((w) => w.toLowerCase()))])}::text[]`
  const done = c.version
    ? await tx.execute(sql`UPDATE campus.enquiry_answers SET topic=${c.topic},words=${words},body=${c.body},
        grades=${sql.param(grades)}::int[],position=${c.position},version=version+1,actor=campus.user_ctx()
        WHERE id=${c.id} AND version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.enquiry_answers(school_id,id,topic,words,body,grades,position,actor)
        VALUES(campus.school_ctx(),${c.id},${c.topic},${words},${c.body},${sql.param(grades)}::int[],${c.position},
          campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (!done.rowCount) throw conflict()
  return { id: c.id }
}

// The fee plans that a new family pays, with every instalment in rupees and paise.
export async function classFees(
  tx: Tx,
  year: number,
  grade: number,
  branch: string | null,
): Promise<QuotedPlan[]> {
  const [{ plans }] = (
    await tx.execute(sql`SELECT campus.enquiry_fees(${year},${grade},${branch}::uuid) AS plans`)
  ).rows
  type Raw = {
    id: string
    name: string
    items: { name: string; amount: number }[]
    instalments: { label: string; due: string; share: number }[]
  }
  // The admission case bills the first plan with this name, so only that one counts as the admission fee.
  const first = (plans as Raw[]).find((p) => /admission/i.test(p.name))
  return (plans as Raw[]).map((p) => {
    const shares = p.instalments.map((i) => i.share)
    return {
      id: p.id,
      name: p.name,
      admission: p === first,
      items: p.items,
      instalments: p.instalments.map(({ label, due }, n) => ({
        label,
        due,
        amount: p.items.reduce((sum, i) => sum + instalmentShare(i.amount, shares, n), 0),
      })),
      total: p.items.reduce((sum, i) => sum + i.amount, 0),
    }
  })
}
// What is due on the day of admission.
export const dueOnAdmission = (plans: QuotedPlan[]) => {
  const plan = plans.find((p) => p.admission)
  return plan ? (plan.instalments[0]?.amount ?? plan.total) : 0
}
