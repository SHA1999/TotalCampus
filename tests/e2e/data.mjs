// Fictional records that later use cases look up by name.
export const lead = {
  student: 'Tejas Fernandes',
  guardian: 'Lina Fernandes',
  email: 'lina.f@example.org',
  updatedEmail: 'lina.fernandes@example.org',
  school: 'Lakeside Primary',
}
// The ERP name after the record is corrected in STU-01.
export const student = 'Tejas A Fernandes'
export const sibling = 'Anaya Gupta'
export const section = 'Class 5 · A'
export const teacher = 'Ananya Rao'
export const schools = { maple: 'Maple Grove School', cedar: 'Cedar Heights School' }

// A photo as a phone would send it: a plain colour with a face in the middle.
export const portrait = async (page, colour) => ({
  name: 'portrait.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    await page.evaluate((fill) => {
      const canvas = document.createElement('canvas')
      canvas.width = 600
      canvas.height = 800
      const pen = canvas.getContext('2d')
      pen.fillStyle = fill
      pen.fillRect(0, 0, 600, 800)
      pen.fillStyle = '#e8b98f'
      pen.arc(300, 330, 150, 0, 7)
      pen.fill()
      return canvas.toDataURL('image/png').split(',')[1]
    }, colour),
    'base64',
  ),
})

// Fills in the names of the parents in a form, and who the school contacts. One left out is not available.
export async function nameParents({ choose }, form, { mother, father, contact }) {
  for (const [label, name] of [
    ['Mother’s name', mother],
    ['Father’s name', father],
  ]) {
    if (name) await form.getByLabel(label, { exact: true }).fill(name)
    else await form.getByLabel(label + ' is not available').check()
  }
  await choose(form, 'Main contact', contact ?? (mother ? 'Mother' : 'Father'))
}
