import { classTitle, yearTitle } from '@campus/contracts'
import type { EmailBrand } from '../emails'
import { rupees } from '../onboarding/common'
import { left, pad, right, sheet, soft } from '../papers/sheet'
import { concessionLabel, longDate, minus, parts, type Quotation } from './content'

// The quotation on the school's letterhead, one A4 page for most schools.
export function quotationPdf(brand: EmailBrand, q: Quotation): Promise<Buffer> {
  const { at, room, write, heading, table, amountBox, finish } = sheet(
    brand,
    `Fee quotation ${q.number}`,
  )
  heading('Fee quotation', q.number, [
    ['Prepared for', q.guardian + (q.student ? `, for ${q.student}` : '')],
    ['Class', classTitle(q.grade)],
    ['Academic year', yearTitle(q.year)],
    ['Date', longDate(q.date)],
    ['Valid until', longDate(q.validUntil)],
    ['Prepared by', q.staff],
  ])

  // The fees.
  at.y += 8
  const fees = table([
    { x: left + pad, width: 250 },
    { x: left + 270, width: 110 },
    { x: right - 110, width: 110 - pad, align: 'right' },
  ])
  fees.head('Fee', 'When', 'Amount')
  const once = q.plans.filter((p) => p.admission)
  const yearly = q.plans.filter((p) => !p.admission)
  const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
  if (once.length) {
    room(70)
    fees.row(['Paid once', '', ''], true)
    for (const p of once)
      for (const i of p.items)
        fees.row([i.name, capital(parts(p)) || 'On admission', rupees(i.amount)])
    if (q.concession) fees.row([concessionLabel(q.reason), '', minus(q.concession)])
  }
  if (yearly.length) {
    room(70)
    fees.row(['For the year', '', ''], true)
    for (const p of yearly)
      for (const i of p.items) fees.row([i.name, capital(parts(p)) || 'Yearly', rupees(i.amount)])
  }
  amountBox('Total for the first year', rupees(q.total))

  const split = q.plans.filter((p) => p.instalments.length > 1)
  for (const p of split) {
    room(90)
    at.y += write(
      'bold',
      split.length === 1
        ? p.admission
          ? 'Paying the admission fee'
          : 'Paying the yearly fees'
        : p.name,
      at.y,
      { size: 11 },
    )
    at.y += 6
    const dues = table([
      { x: left + pad, width: 130 },
      { x: left + 150, width: 200 },
      { x: right - 110, width: 110 - pad, align: 'right' },
    ])
    dues.head('Instalment', 'Due', 'Amount')
    p.instalments.forEach((i) => dues.row([i.label, longDate(i.due), rupees(i.amount)]))
    at.y += 16
  }
  if (q.concession && split.some((p) => p.admission)) {
    room(30)
    at.y += write('text', 'The concession is taken off the first instalment.', at.y, {
      size: 9,
      color: soft,
    })
    at.y += 6
  }
  room(40)
  write(
    'text',
    'This is a quotation, not a bill, and it does not reserve a place. Anything that is not listed here is not included.',
    at.y,
    { size: 9, color: soft },
  )
  return finish()
}
