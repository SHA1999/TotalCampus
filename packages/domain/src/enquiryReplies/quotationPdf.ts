import { join } from 'node:path'
import PDFDocument from 'pdfkit'
import { classTitle, yearTitle } from '@campus/contracts'
import type { EmailBrand } from '../emails'
import { rupees } from '../onboarding/common'
import { concessionLabel, longDate, minus, parts, type Quotation } from './content'

const green = '#0F6B4D'
const tint = '#E2F5EB'
const ink = '#0F1B33'
const soft = '#55607A'
const line = '#E4E9F0'
const ground = '#F3F5FA'
// Both src/enquiryReplies and dist/enquiryReplies sit two folders below the package.
const font = (name: string) => join(__dirname, '..', '..', 'fonts', name + '.ttf')
const left = 48
const right = 547
const bottom = 780

// The quotation on the school's letterhead, one A4 page for most schools.
export function quotationPdf(brand: EmailBrand, q: Quotation): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 48, left, right: 48, bottom: 40 },
    info: { Title: `Fee quotation ${q.number}`, Author: brand.school },
    font: font('Inter-Regular'),
  })
  doc.registerFont('text', font('Inter-Regular')).registerFont('bold', font('Inter-Semibold'))
  const chunks: Buffer[] = []
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  let y = 0
  const room = (height: number) => {
    if (y + height <= bottom) return
    doc.addPage()
    y = 48
  }
  type Style = { x?: number; width?: number; align?: 'right'; size?: number; color?: string }
  const write = (face: 'text' | 'bold', value: string, at: number, s: Style = {}) => {
    const { x = left, width = right - x, align, size = 10, color = ink } = s
    doc.font(face).fontSize(size).fillColor(color)
    doc.text(value, x, at, { width, align, lineGap: 2 })
    return doc.heightOfString(value, { width, lineGap: 2 })
  }
  const measure = (face: 'text' | 'bold', value: string, width: number, size = 10) =>
    doc.font(face).fontSize(size).heightOfString(value, { width, lineGap: 2 })

  // Letterhead.
  const contacts = [
    brand.address.replace(/\s*\n\s*/g, ', '),
    [brand.phone, brand.email].filter(Boolean).join(' · '),
  ].filter(Boolean)
  const nameHeight = measure('bold', brand.school, right - 108, 17)
  const height =
    56 + nameHeight + contacts.reduce((sum, c) => sum + measure('text', c, right - 108, 9) + 2, 0)
  doc.rect(0, 0, doc.page.width, Math.max(98, height)).fill(green)
  const middle = Math.max(98, height) / 2
  doc.roundedRect(left, middle - 23, 46, 46, 9).fill('#FFFFFF')
  let logo = false
  if (brand.logo)
    try {
      doc.image(brand.logo, left + 4, middle - 19, {
        fit: [38, 38],
        align: 'center',
        valign: 'center',
      })
      logo = true
    } catch {
      // A picture that cannot be read is no reason to have no quotation.
    }
  if (!logo) {
    doc.font('bold').fontSize(20).fillColor(green)
    doc.text([...brand.school][0] ?? '', left, middle - 12, { width: 46, align: 'center' })
  }
  y = middle - (height - 56) / 2
  y += write('bold', brand.school, y, { x: 108, size: 17, color: '#FFFFFF' })
  for (const c of contacts) y += write('text', c, y + 2, { x: 108, size: 9, color: '#FFFFFF' }) + 2

  // Who it is for.
  y = Math.max(98, height) + 30
  write('bold', 'Fee quotation', y, { size: 21 })
  write('bold', q.number, y + 10, { size: 11, align: 'right' })
  y += 46
  const facts: [string, string][] = [
    ['Prepared for', q.guardian + (q.student ? `, for ${q.student}` : '')],
    ['Class', classTitle(q.grade)],
    ['Academic year', yearTitle(q.year)],
    ['Date', longDate(q.date)],
    ['Valid until', longDate(q.validUntil)],
    ['Prepared by', q.staff],
  ]
  const third = (right - left) / 3
  for (let row = 0; row < facts.length; row += 3) {
    const three = facts.slice(row, row + 3)
    three.forEach(([label], i) =>
      write('text', label, y, { x: left + i * third, width: third - 12, size: 9, color: soft }),
    )
    const tall = three.map(([, value], i) =>
      write('bold', value, y + 14, { x: left + i * third, width: third - 12, size: 11 }),
    )
    y += 14 + Math.max(...tall) + 12
  }

  // The fees.
  type Column = { x: number; width: number; align?: 'right' }
  const table = (columns: Column[]) => ({
    head(...titles: string[]) {
      room(60)
      doc.rect(left, y, right - left, 26).fill(ground)
      titles.forEach((t, i) => write('bold', t, y + 7, { ...columns[i], size: 9, color: soft }))
      y += 26
    },
    row(cells: string[], strong = false) {
      const tall = Math.max(
        ...cells.map((c, i) => measure(strong ? 'bold' : 'text', c, columns[i].width)),
      )
      room(tall + 18)
      cells.forEach((c, i) =>
        write(strong || columns[i].align ? 'bold' : 'text', c, y + 9, columns[i]),
      )
      y += tall + 18
      doc.moveTo(left, y).lineTo(right, y).lineWidth(0.7).stroke(line)
    },
  })
  const pad = 9
  y += 8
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
  room(70)
  y += 14
  doc.roundedRect(left, y, right - left, 50, 8).fill(tint)
  write('bold', 'Total for the first year', y + 18, { x: left + 14, size: 11 })
  write('bold', rupees(q.total), y + 13, {
    size: 18,
    color: green,
    align: 'right',
    width: right - left - 14,
  })
  y += 50 + 20

  const split = q.plans.filter((p) => p.instalments.length > 1)
  for (const p of split) {
    room(90)
    y += write(
      'bold',
      split.length === 1
        ? p.admission
          ? 'Paying the admission fee'
          : 'Paying the yearly fees'
        : p.name,
      y,
      { size: 11 },
    )
    y += 6
    const dues = table([
      { x: left + pad, width: 130 },
      { x: left + 150, width: 200 },
      { x: right - 110, width: 110 - pad, align: 'right' },
    ])
    dues.head('Instalment', 'Due', 'Amount')
    p.instalments.forEach((i) => dues.row([i.label, longDate(i.due), rupees(i.amount)]))
    y += 16
  }
  if (q.concession && split.some((p) => p.admission)) {
    room(30)
    y += write('text', 'The concession is taken off the first instalment.', y, {
      size: 9,
      color: soft,
    })
    y += 6
  }
  room(40)
  write(
    'text',
    'This is a quotation, not a bill, and it does not reserve a place. Anything that is not listed here is not included.',
    y,
    { size: 9, color: soft },
  )
  doc.end()
  return done
}
