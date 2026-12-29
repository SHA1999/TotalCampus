import { join } from 'node:path'
import PDFDocument from 'pdfkit'
import type { EmailBrand } from '../emails'

const green = '#0F6B4D'
const tint = '#E2F5EB'
const ink = '#0F1B33'
export const soft = '#55607A'
const line = '#E4E9F0'
const ground = '#F3F5FA'
// Both src/papers and dist/papers sit two folders below the package.
const font = (name: string) => join(__dirname, '..', '..', 'fonts', name + '.ttf')
export const left = 48
export const right = 547
const bottom = 780

export const pad = 9

// An A4 paper on the school's letterhead: fee quotations, bills and receipts.
export function sheet(brand: EmailBrand, title: string) {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 48, left, right: 48, bottom: 40 },
    info: { Title: title, Author: brand.school },
    font: font('Inter-Regular'),
  })
  doc.registerFont('text', font('Inter-Regular')).registerFont('bold', font('Inter-Semibold'))
  const chunks: Buffer[] = []
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  const at = { y: 0 }
  const room = (height: number) => {
    if (at.y + height <= bottom) return
    doc.addPage()
    at.y = 48
  }
  type Style = { x?: number; width?: number; align?: 'right'; size?: number; color?: string }
  const write = (face: 'text' | 'bold', value: string, top: number, s: Style = {}) => {
    const { x = left, width = right - x, align, size = 10, color = ink } = s
    doc.font(face).fontSize(size).fillColor(color)
    doc.text(value, x, top, { width, align, lineGap: 2 })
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
      // A picture that cannot be read is no reason to have no paper.
    }
  if (!logo) {
    doc.font('bold').fontSize(20).fillColor(green)
    doc.text([...brand.school][0] ?? '', left, middle - 12, { width: 46, align: 'center' })
  }
  at.y = middle - (height - 56) / 2
  at.y += write('bold', brand.school, at.y, { x: 108, size: 17, color: '#FFFFFF' })
  for (const c of contacts)
    at.y += write('text', c, at.y + 2, { x: 108, size: 9, color: '#FFFFFF' }) + 2

  at.y = Math.max(98, height) + 30

  // The name of the paper with its number, and what it is about in three columns.
  const heading = (name: string, number: string, facts: [string, string][]) => {
    write('bold', name, at.y, { size: 21 })
    write('bold', number, at.y + 10, { size: 11, align: 'right' })
    at.y += 46
    const third = (right - left) / 3
    for (let row = 0; row < facts.length; row += 3) {
      const three = facts.slice(row, row + 3)
      three.forEach(([label], i) =>
        write('text', label, at.y, {
          x: left + i * third,
          width: third - 12,
          size: 9,
          color: soft,
        }),
      )
      const tall = three.map(([, value], i) =>
        write('bold', value, at.y + 14, { x: left + i * third, width: third - 12, size: 11 }),
      )
      at.y += 14 + Math.max(...tall) + 12
    }
  }
  type Column = { x: number; width: number; align?: 'right' }
  const table = (columns: Column[]) => ({
    head(...titles: string[]) {
      room(60)
      doc.rect(left, at.y, right - left, 26).fill(ground)
      titles.forEach((t, i) => write('bold', t, at.y + 7, { ...columns[i], size: 9, color: soft }))
      at.y += 26
    },
    row(cells: string[], strong = false) {
      const tall = Math.max(
        ...cells.map((c, i) => measure(strong ? 'bold' : 'text', c, columns[i].width)),
      )
      room(tall + 18)
      cells.forEach((c, i) =>
        write(strong || columns[i].align ? 'bold' : 'text', c, at.y + 9, columns[i]),
      )
      at.y += tall + 18
      doc.moveTo(left, at.y).lineTo(right, at.y).lineWidth(0.7).stroke(line)
    },
  })
  // The one amount that matters, on a tinted ground.
  const amountBox = (label: string, amount: string) => {
    room(70)
    at.y += 14
    doc.roundedRect(left, at.y, right - left, 50, 8).fill(tint)
    write('bold', label, at.y + 18, { x: left + 14, size: 11 })
    write('bold', amount, at.y + 13, {
      size: 18,
      color: green,
      align: 'right',
      width: right - left - 14,
    })
    at.y += 50 + 20
  }
  const finish = () => {
    doc.end()
    return done
  }
  return { at, room, write, heading, table, amountBox, finish }
}
