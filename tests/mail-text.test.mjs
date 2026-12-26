import test from 'node:test'
import assert from 'node:assert/strict'
import { mailParts, mailWords } from '../packages/contracts/dist/index.js'
import { returnedMail } from '../packages/integrations/dist/mail.js'

const quote = '> Maple Grove School\n>\n> Hello, when would you like to visit?\n>'
const outlook = (day) =>
  `From: Maple Grove School <school@example.test>\nSent: ${day}\nTo: Parent <parent@example.test>\nSubject: Plan a school visit\n\nHello, when would you like to visit?`

test('A reply shows only what the family wrote', () => {
  const replies = {
    'Gmail, wrapped': `Admission details please\r\n\r\nOn Sat, 26 Dec 2026 at 2:13 PM, school <\r\nschool@example.test> wrote:\r\n\r\n${quote.replace(/\n/g, '\r\n')}\r\n`,
    'Gmail, no blank line': `Admission details please\nOn Sat, 26 Dec 2026 at 2:13 PM, school <\nschool@example.test> wrote:\n${quote}`,
    'Gmail, wrapped after the weekday': `Admission details please\n\nOn Sat,\n26 Dec 2026 at 2:13 PM, school <school@example.test> wrote:\n\n${quote}`,
    'Apple Mail': `Admission details please\n\nSent from my iPhone\n\n> On 26 Dec 2026, at 2:13 PM, School <school@example.test> wrote:\n> \n> Hello, when would you like to visit?`,
    'French Gmail': `Admission details please\n\nLe sam. 26 déc. 2026 à 14:13, École <school@example.test> a écrit :\n\n${quote}`,
    Yahoo: `Admission details please\n\n    On Saturday, 26 December, 2026 at 02:13:33 pm IST, School <school@example.test> wrote:  \n \n Hello, when would you like to visit?`,
    Outlook: `Admission details please\n\n${outlook('26 December 2026 14:13')}`,
    'Outlook on a phone': `Admission details please\n\n________________________________\n${outlook('Saturday, December 26, 2026 2:13:33 PM')}`,
    'Old Outlook': `Admission details please\n\n-----Original Message-----\n${outlook('26 December 2026 14:13')}`,
    'Samsung Mail': `Admission details please\n\n-------- Original message --------\nFrom: School <school@example.test>\nDate: 26/12/2026 14:13 (GMT+05:30)\nTo: parent@example.test\nSubject: Plan a school visit\n\nHello, when would you like to visit?`,
  }
  for (const [app, body] of Object.entries(replies)) {
    const words = mailWords(body, 'Re: Plan a school visit').replace(/\n+Sent from my iPhone$/, '')
    assert.equal(words, 'Admission details please', app)
    const parts = mailParts(body, 'Re: Plan a school visit')
    assert.equal(parts.length, 2, app)
    assert.match(parts[1].text, /when would you like to visit/, app)
  }
})

test('Answers between, below or inside the quoted lines are never hidden', () => {
  const between = `Hello\n\nOn Sat, 26 Dec 2026 at 2:13 PM, School <s@example.test> wrote:\n\n> Which class?\n\nClass 3\n\n> Which day?\n\nMonday\n`
  assert.deepEqual(
    mailParts(between).map((p) => [p.quoted, p.text.split('\n').at(-1)]),
    [
      [false, 'Hello'],
      [true, '> Which class?'],
      [false, 'Class 3'],
      [true, '> Which day?'],
      [false, 'Monday'],
    ],
  )
  const under = `On Sat, 26 Dec 2026 at 2:13 PM, School <s@example.test> wrote:\n${quote}\n\nMonday suits us`
  assert.equal(mailWords(under), 'Monday suits us')
  const inside = `Please see my answers below\n\n${outlook('26 December 2026 14:13')} Monday`
  assert.equal(mailWords(inside), inside)
  // Every word is still somewhere.
  for (const body of [between, under, inside])
    assert.equal(
      mailParts(body)
        .map((p) => p.text)
        .join('')
        .replace(/\s/g, ''),
      body.replace(/\s/g, ''),
    )
})

test('Ordinary mail and forwarded mail are shown whole', () => {
  for (const body of [
    'Dear school,\n\nMy timings are:\n10:30 on Monday\n\nOn Monday my son wrote:\nI like this school',
    'Marks\n> 90 in every subject',
    'From: Pune\nTo: Hyderabad\nWe move in June',
    quote,
    '',
  ])
    assert.equal(mailWords(body), body)
  const forward = `See this\n\n---------- Forwarded message ---------\n${outlook('Sat')}`
  assert.equal(mailWords(forward, 'Fwd: Plan'), forward)
  assert.equal(mailWords(forward), forward)
  assert.equal(mailWords(`See this\n\n${outlook('Sat')}`, 'FW: Plan').split('\n').length, 8)
})

test('Only a final "not delivered" notice counts as returned mail', () => {
  const report = (action, code) =>
    `** Address not found **\nFinal-Recipient: rfc822; a@example.test\nAction: ${action}\nStatus: ${code}\n`
  const from = 'mailer-daemon@googlemail.com'
  const read = (action, code) =>
    returnedMail(from, 'Delivery Status Notification', 'A@example.test', report(action, code))
  assert.deepEqual(read('failed', '5.1.1'), {
    to: ['a@example.test'],
    subject: '',
    reason: 'This email address does not exist.',
  })
  assert.match(read('failed', '5.2.2').reason, /full/)
  assert.match(read('failed', '5.7.1').reason, /refused/)
  assert.equal(read('delayed', '4.4.1'), undefined)
  assert.equal(returnedMail('parent@example.test', 'Undeliverable: x', '', ''), undefined)
  assert.deepEqual(
    returnedMail(
      'postmaster@school.example.test',
      'Undeliverable: Plan a school visit',
      '',
      "Your message to b@example.test couldn't be delivered. 550 5.1.10 RecipientNotFound",
    ),
    {
      to: ['b@example.test'],
      subject: 'Plan a school visit',
      reason: 'This email address does not exist.',
    },
  )
})
