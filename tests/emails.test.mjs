import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import {
  fillMessage,
  messageCatalogue,
  notificationEvents,
} from '../packages/contracts/dist/index.js'
import { sendNotification } from '../packages/integrations/dist/index.js'
import {
  alertLooks,
  codeEmail,
  designedEmail,
  letterEmail,
  messageLooks,
} from '../packages/domain/dist/emails/index.js'

const brand = {
  school: 'Maple <Grove>',
  address: '14 Lake Road',
  phone: '020 5555 0142',
  email: 'office@example.test',
  website: 'maple.example.test',
}
const link = 'https://campus.example.test/apply/maple/onboard?t=abc.def'
const facts = {
  guardian: 'S. Kumar',
  student: 'Asha <b>Kumar',
  first_name: 'Asha',
  class: '5',
  school: 'St. Mary',
  link,
  password_link: link,
  details_link: link,
  students: 'Asha <b>Kumar',
  review_link: link,
  until: '9 January 2027',
  reference: 'ADM-2026-000042',
  items: 'Birth certificate (blurred. Scan again); Address proof',
  amount: '₹25,000',
  due: '2 January 2027',
  student_id: 'MGS-1',
  admission_number: 'TC-0142',
  receipt: '',
  sign_in: 'Parents sign in with their mobile number.',
  reason: '',
  apply_online: '',
}
const written = (kind, given = facts, body = messageCatalogue[kind].body) => ({
  subject: fillMessage(messageCatalogue[kind].subject, given),
  body: fillMessage(body, given),
})
const words = (html) =>
  html
    .replace(/<style>.*?<\/style>|<title>.*?<\/title>/gs, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')

test('Every admission message has a button, its facts and no raw link or unsafe text', () => {
  for (const kind of Object.keys(messageCatalogue)) {
    const { html, images } = designedEmail(brand, messageLooks[kind], written(kind), facts)
    const needsLink = messageCatalogue[kind].needs.length > 0
    assert.equal(html.split(`href="${link}"`).length - 1, needsLink ? 1 : 0, kind)
    assert.ok(!words(html).includes('https://'), kind + ' shows the address')
    assert.ok(!html.includes('<b>Kumar') && !html.includes('Maple <Grove>'), kind)
    assert.doesNotMatch(words(html), /\{\w+\}| \.|\.\./, kind)
    for (const [, name] of html.matchAll(/src="cid:(\w+)"/g))
      assert.ok(
        images.some((i) => i.name === name && i.png.length > 1000),
        kind,
      )
  }
})

test('Sentences are split for reading, but never inside a name', () => {
  const text = words(
    designedEmail(brand, messageLooks.Invitation, written('Invitation'), facts).html,
  )
  assert.match(text, /Dear S\. Kumar, Asha/)
  assert.match(text, /upload the documents with the button below\. /)
  assert.equal(text.split('ADM-2026-000042').length, 2, 'the reference is shown once')
  const list = designedEmail(brand, messageLooks.Corrections, written('Corrections'), facts).html
  assert.match(
    list,
    /<li[^>]*>Birth certificate \(blurred\. Scan again\)<\/li><li[^>]*>Address proof<\/li>/,
  )
})

test("A school's own wording is kept, wherever it puts the link", () => {
  const say = (body, given = facts) =>
    words(
      designedEmail(brand, messageLooks.Invitation, written('Invitation', given, body), given).html,
    )
  assert.match(say('Hello!\n\nForm: {link}\n\nThank you'), /Hello! Form\. +Thank you/)
  assert.match(say('Open {link}, then sign.'), /Open the button below, then sign\./)
  // An expired link is replaced by words, so there is no button.
  const closed = { ...facts, link: 'the school office' }
  const html = designedEmail(
    brand,
    messageLooks.Invitation,
    written('Invitation', closed),
    closed,
  ).html
  assert.match(words(html), /documents at the school office/)
  assert.ok(!html.includes('Open the admission form'))
})

test('Every school alert has a look, and links to the portal only when the server is public', () => {
  for (const event of notificationEvents) {
    const look = alertLooks[event]
    assert.ok(existsSync(`packages/domain/email-art/${look.art}.png`), event)
    const make = (b) =>
      designedEmail(b, look, { subject: event, body: 'See example' }, { student: 'Asha' }).html
    assert.ok(!make(brand).includes('Open the parent portal'))
    assert.ok(
      make({ ...brand, portal: 'https://campus.example.test/portal' }).includes(
        'Open the parent portal',
      ),
    )
  }
})

test('Letters and codes', () => {
  const letter = letterEmail(brand, {
    subject: 'x',
    body: 'Hi <script>\n\nSee https://a.example.test/x?a=1&b=2.',
  })
  assert.ok(!letter.html.includes('<script>'))
  assert.ok(letter.html.includes('href="https://a.example.test/x?a=1&amp;b=2"'))
  assert.ok(
    codeEmail(brand, { subject: 'Code', body: 'Use it.' }, '482913').html.includes('482913'),
  )
})

test('Gmail and Outlook get the page with its pictures inside, or plain text without one', async () => {
  const native = globalThis.fetch
  let sent
  globalThis.fetch = async (url, init) => {
    if (/oauth2/.test(String(url))) return Response.json({ access_token: 'test' })
    sent = JSON.parse(init.body)
    return Response.json({ id: 'mail1' })
  }
  try {
    const page = designedEmail(
      { ...brand, logo: Buffer.from('logo') },
      messageLooks.Payment,
      written('Payment'),
      facts,
    )
    const item = {
      id: 'x',
      channel: 'Email',
      destination: 'a@example.test',
      subject: 'Fee',
      body: 'Plain',
    }
    const account = { clientId: 'a', clientSecret: 'b', refreshToken: 'c', tenant: 'common' }
    await sendNotification({ ...item, page }, 'Gmail', account)
    const raw = Buffer.from(sent.raw, 'base64url').toString()
    assert.match(
      raw,
      /multipart\/alternative[^]*text\/plain[^]*multipart\/related[^]*text\/html[^]*Content-ID: <logo>[^]*Content-ID: <fees>/,
    )
    assert.ok(raw.split('\r\n').every((l) => l.length < 200))
    await sendNotification(item, 'Gmail', account)
    assert.ok(!Buffer.from(sent.raw, 'base64url').toString().includes('multipart'))
    await sendNotification({ ...item, page }, 'Outlook', account)
    assert.equal(sent.message.body.contentType, 'HTML')
    assert.deepEqual(
      sent.message.attachments.map((x) => [x.contentId, x.isInline]),
      [
        ['logo', true],
        ['fees', true],
      ],
    )
    await sendNotification(item, 'Outlook', account)
    assert.deepEqual([sent.message.body.contentType, sent.message.attachments], ['Text', undefined])
  } finally {
    globalThis.fetch = native
  }
})
