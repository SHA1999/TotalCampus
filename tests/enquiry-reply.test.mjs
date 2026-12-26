import test from 'node:test'
import assert from 'node:assert/strict'
import { answersFor, readEnquiry, replyOpening } from '../packages/contracts/dist/index.js'
import { askedIn } from '../apps/crm/src/features/crm/replies/enquiry.ts'
import { deliver } from '../packages/integrations/dist/index.js'
import { replyEmail } from '../packages/domain/dist/emails/index.js'

const ravi = `Dear Admissions Team, I am writing to enquire about admission availability for Class 5 at your school. I would like to know whether admissions are currently open for Class 5 for the upcoming academic year.
Kindly share the admission process, eligibility criteria, required documents, fee structure, and any other relevant details.`

test('An email is read for its topics by the words families use', () => {
  assert.deepEqual(readEnquiry('Admission Enquiry for Class 5', ravi), {
    topics: [
      'Open for admission',
      'Admission process',
      'Eligibility',
      'Documents',
      'Fee quotation',
    ],
    grade: 5,
    year: undefined,
  })
  assert.deepEqual(readEnquiry('Hello', 'Thank you for your time.').topics, [])
  // "coffee" is not a fee, and "advantage" is not an age.
  assert.deepEqual(readEnquiry('', 'Coffee is an advantage.').topics, [])
  // The school can teach it a topic of its own.
  const hostel = { topic: 'Hostel', words: ['boarding'] }
  assert.deepEqual(readEnquiry('', 'Do you offer boarding?', [hostel]).topics, ['Hostel'])
  assert.equal(readEnquiry('UKG fees 2027-28?', '').year, 2027)
})

test('The class is read only when the email leaves no doubt', () => {
  for (const [body, grade] of [
    ['My son passed class 4. Need admission to class 5', 5],
    ['UKG fees?', -1],
    ['Std V admission', 5],
    ['5th standard', 5],
    ['third grade', 3],
    ['Class XI science', 11],
    ['I got 85% in class 10. seeking class 11', 11],
    ['In your class I would like to know the fees', undefined],
    ['class 11 or class 12', undefined],
    ['class 45', undefined],
  ])
    assert.equal(readEnquiry('', body).grade, grade, body)
})

test('The answer for a class comes before the one for all classes', () => {
  const row = (id, grades, topic = 'Eligibility') => ({
    id,
    topic,
    words: [],
    body: id,
    grades,
    position: 1,
    version: 1,
  })
  const answers = [row('all', []), row('five', [5]), row('bus', [1], 'School bus')]
  const ids = (grade) => answersFor(answers, grade).map((a) => a.id)
  assert.deepEqual(
    [ids(5), ids(6), ids(1), ids(null)],
    [['five'], ['all'], ['all', 'bus'], ['all']],
  )
  assert.match(replyOpening(5, 2027, false, false), /2027–28 are not open at the moment/)
  assert.doesNotMatch(replyOpening(5, 2027, null, false), /open/)
})

test('An email waits for a person to answer it, not for an automatic thank-you', () => {
  const row = (direction, actor, fields = {}) => ({
    lead: 'x',
    channel: 'Email',
    direction,
    actor,
    status: 'Sent',
    subject: 'Fees',
    body: 'What are the fees for class 5?',
    ...fields,
  })
  const asks = row('Inbound', 'automation')
  // Newest first, as the conversation is loaded.
  const answered = (...log) => askedIn({ log, answers: [] }, 'x')?.answered
  assert.equal(answered(asks), false)
  assert.equal(answered(row('Outbound', 'automation'), asks), false)
  assert.equal(answered(row('Outbound', 'meera', { channel: 'Note' }), asks), false)
  assert.equal(answered(row('Outbound', 'meera', { status: 'Failed' }), asks), false)
  assert.equal(answered(row('Outbound', 'meera'), row('Outbound', 'automation'), asks), true)
  assert.equal(answered(asks, row('Outbound', 'meera')), false)
  assert.equal(answered(row('Outbound', 'meera')), undefined)
})

const brand = {
  school: 'Maple <Grove>',
  address: '14 Lake Road',
  phone: '020 5555 0142',
  email: 'office@example.test',
  website: 'maple.example.test',
}
const reply = {
  title: 'Admission to Class 5, 2027–28',
  opening: ['Dear Ravi <b>Nandan,', 'Thank you.'],
  fees: {
    heading: 'Fees for Class 5',
    rows: [{ label: 'Admission <i>fee', amount: '₹25,000' }],
    total: '₹25,000',
    note: 'Quotation QT-2026-000001 is attached.',
  },
  sections: [{ heading: 'Admission process', text: '1. Fill in the <form>.\n2. Visit us.' }],
  button: {
    label: 'Start the application',
    url: 'https://campus.example.test/apply/maple/start?t=a.b',
  },
  closing: 'Reply with any question.',
  staff: 'Ananya Rao',
}

test('The reply carries safe words, one button and its PDF, through Gmail and Outlook', async () => {
  const page = replyEmail(brand, reply)
  for (const tag of ['<b>Nandan', '<i>fee', '<form>', 'Maple <Grove>'])
    assert.ok(!page.html.includes(tag), tag)
  assert.equal(page.html.split(reply.button.url).length - 1, 1)
  assert.ok(!replyEmail(brand, { ...reply, button: null }).html.includes('Start the application'))

  const native = globalThis.fetch
  let sent
  globalThis.fetch = async (url, init = {}) => {
    if (/token/.test(String(url))) return Response.json({ access_token: 't' })
    if (/profile/.test(String(url))) return Response.json({ emailAddress: 'office@example.test' })
    sent = JSON.parse(init.body)
    return String(url).endsWith('/sendMail')
      ? new Response(null, { status: 202 })
      : Response.json({ id: 'sent' })
  }
  try {
    const item = { id: 'x', destination: 'ravi@example.test', subject: 'Re: Fees', body: 'Words' }
    const account = { clientId: 'a', clientSecret: 'b', refreshToken: 'reply', tenant: 'common' }
    const files = [
      { name: 'Fee quotation Class 5.pdf', kind: 'application/pdf', bytes: Buffer.from('%PDF-1') },
    ]
    await deliver({ ...item, provider: 'Gmail' }, account, page, files)
    const raw = Buffer.from(sent.raw, 'base64url').toString()
    assert.match(
      raw,
      /multipart\/mixed[^]*multipart\/alternative[^]*text\/html[^]*application\/pdf[^]*attachment; filename="Fee quotation Class 5\.pdf"[^]*JVBERi0x/,
    )
    await deliver({ ...item, provider: 'Gmail' }, account, page)
    assert.ok(!Buffer.from(sent.raw, 'base64url').toString().includes('multipart/mixed'))
    await deliver({ ...item, provider: 'Outlook' }, account, page, files)
    const file = sent.message.attachments.at(-1)
    assert.deepEqual(
      [file.name, file.contentType, file.isInline, file.contentBytes],
      ['Fee quotation Class 5.pdf', 'application/pdf', false, 'JVBERi0x'],
    )
  } finally {
    globalThis.fetch = native
  }
})
