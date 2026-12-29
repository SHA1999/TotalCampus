import { classTitle, feePaperKinds, id as validId, type FeePaperKind } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { missing } from './base'
import { emailBrand, type EmailBrand } from './emails'
import { longDate, minus } from './enquiryReplies/content'
import { rupees } from './onboarding/common'
import { left, pad, right, sheet, soft } from './papers/sheet'
import { schoolProfile } from './schoolProfile'

type BillPaper = {
  voucher: string
  student: string
  admissionNo: string
  grade: number
  label: string
  issued: string
  due: string
  amount: number
  paid: number
  conceded: number
  outstanding: number
  items: { name: string; amount: number; gst: number; tax: number }[]
}
type ReceiptPaper = {
  voucher: string
  posted: string
  method: string
  reference: string
  amount: number
  bills: {
    student: string
    admissionNo: string
    grade: number
    label: string
    voucher: string
    amount: number
    balance: number
    tax: number
  }[]
}
type Paper = { kind: 'bill'; about: BillPaper } | { kind: 'receipt'; about: ReceiptPaper }

// What a bill or receipt says. The database gives it only to the accounts office and the student's family.
export async function feePaper(tx: Tx, kind: string, key: string) {
  const id = validId.parse(key).toLowerCase()
  const known = feePaperKinds.find((x) => x === kind)
  if (!known) throw missing()
  const [row] = (await tx.execute(sql`SELECT campus.fee_paper(${known},${id}) AS about`)).rows
  if (!row?.about) throw missing()
  const paper = { kind: known, about: row.about } as Paper
  return { paper, brand: await emailBrand(tx), gstin: (await schoolProfile(tx)).gstin }
}

export const feePaperName = (kind: FeePaperKind, voucher: string) =>
  `${kind === 'bill' ? 'Fee bill' : 'Fee receipt'} ${voucher.replaceAll('/', '-')}.pdf`

export function drawFeePaper({
  paper,
  brand,
  gstin,
}: Awaited<ReturnType<typeof feePaper>>): Promise<Buffer> {
  return paper.kind === 'bill'
    ? billPdf(brand, gstin, paper.about)
    : receiptPdf(brand, gstin, paper.about)
}

function billPdf(brand: EmailBrand, gstin: string, b: BillPaper) {
  const tax = b.items.reduce((sum, x) => sum + x.tax, 0)
  const title = tax ? 'Tax invoice' : 'Fee bill'
  const { at, write, heading, table, amountBox, finish, room } = sheet(
    brand,
    `${title} ${b.voucher}`,
  )
  heading(title, b.voucher, [
    ['Student', b.student],
    ['Admission number', b.admissionNo],
    ['Class', classTitle(b.grade)],
    ['For', b.label],
    ['Bill date', longDate(b.issued)],
    ['Due', longDate(b.due)],
    ...(gstin ? ([['GST number', gstin]] as [string, string][]) : []),
  ])
  at.y += 8
  const money = (x: number, width = 80) => ({ x, width, align: 'right' as const })
  const last = money(right - 90, 90 - pad)
  const columns = tax
    ? [
        { x: left + pad, width: 140 },
        money(left + 150),
        money(left + 232, 40),
        money(left + 275, 65),
        money(left + 343, 65),
        last,
      ]
    : [{ x: left + pad, width: 360 }, last]
  const rows = table(columns)
  // A line that fills only the first and the last column.
  const line = (name: string, amount: string, strong = false) =>
    rows.row([name, ...columns.slice(2).map(() => ''), amount], strong)
  if (tax) rows.head('Charge', 'Before tax', 'GST', 'CGST', 'SGST', 'Amount')
  else rows.head('Charge', 'Amount')
  for (const x of b.items)
    rows.row(
      tax
        ? [
            x.name,
            rupees(x.amount - x.tax),
            x.gst + '%',
            rupees(x.tax / 2),
            rupees(x.tax / 2),
            rupees(x.amount),
          ]
        : [x.name, rupees(x.amount)],
    )
  if (b.items.length > 1 || b.paid || b.conceded) line('Total', rupees(b.amount), true)
  if (b.conceded) line('Concession', minus(b.conceded))
  if (b.paid) line('Paid', minus(b.paid))
  amountBox(b.outstanding ? 'To pay' : 'Paid in full', rupees(b.outstanding || b.paid))
  room(30)
  write('text', 'The balance is as on the day this bill was downloaded.', at.y, {
    size: 9,
    color: soft,
  })
  return finish()
}

function receiptPdf(brand: EmailBrand, gstin: string, r: ReceiptPaper) {
  const { at, room, write, heading, table, amountBox, finish } = sheet(
    brand,
    `Fee receipt ${r.voucher}`,
  )
  const students = [...new Map(r.bills.map((b) => [b.admissionNo, b])).values()]
  const [one] = students
  heading('Fee receipt', r.voucher, [
    ...((students.length === 1
      ? [
          ['Student', one.student],
          ['Admission number', one.admissionNo],
          ['Class', classTitle(one.grade)],
        ]
      : [['Students', students.map((x) => x.student).join(', ')]]) as [string, string][]),
    ['Date', longDate(r.posted)],
    ['Paid by', [r.method, r.reference].filter(Boolean).join(' · ')],
    ...(gstin ? ([['GST number', gstin]] as [string, string][]) : []),
  ])
  at.y += 8
  const rows = table([
    { x: left + pad, width: 200 },
    { x: left + 215, width: 120 },
    { x: left + 335, width: 80, align: 'right' },
    { x: right - 80, width: 80 - pad, align: 'right' },
  ])
  rows.head('For', 'Bill', 'Received', 'Balance')
  for (const b of r.bills)
    rows.row([
      students.length > 1 ? `${b.label}, ${b.student}` : b.label,
      b.voucher,
      rupees(b.amount),
      rupees(b.balance),
    ])
  amountBox('Amount received', rupees(r.amount))
  const tax = r.bills.reduce((sum, b) => sum + b.tax, 0)
  room(30)
  write(
    'text',
    'The balance is as on the day this receipt was downloaded.' +
      (tax ? ` The bills include ${rupees(tax)} GST.` : ''),
    at.y,
    { size: 9, color: soft },
  )
  return finish()
}
