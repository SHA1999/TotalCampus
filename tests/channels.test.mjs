import test from 'node:test'
import assert from 'node:assert/strict'
import { callProviders, firstReply, openChannels } from '../apps/crm/src/features/crm/format.ts'

const crm = (staffOnly, live = [], off = []) => ({
  staffOnly,
  connections: ['Gmail', 'WhatsApp', 'Twilio', 'Exotel', 'Outlook'].map((provider) => ({
    provider,
    enabled: !off.includes(provider),
    live: live.includes(provider),
  })),
})

test('Demo mode offers every channel that is not switched off', () => {
  assert.deepEqual(openChannels(crm(false)), ['Email', 'WhatsApp', 'Call', 'Note'])
  assert.deepEqual(openChannels(crm(false, [], ['WhatsApp'])), ['Email', 'Call', 'Note'])
})

test('A staff server offers only channels with a live account', () => {
  assert.deepEqual(openChannels(crm(true)), ['Note'])
  assert.deepEqual(openChannels(crm(true, ['Outlook'])), ['Email', 'Note'])
  assert.deepEqual(openChannels(crm(true, ['Gmail', 'WhatsApp'], ['Gmail'])), ['WhatsApp', 'Note'])
  assert.deepEqual(callProviders(crm(true, ['Twilio'])), ['Twilio'])
})

test('The first reply is only due while a lead is open', () => {
  const late = { deadline: '2020-01-01T10:00:00Z', responded: null }
  assert.match(firstReply(late, 'New'), /^First reply overdue since 1 Jan/)
  assert.equal(firstReply(late, 'Admitted'), '')
  assert.equal(
    firstReply({ ...late, responded: '2020-01-01T09:00:00Z' }),
    'First reply sent on time',
  )
  assert.equal(firstReply({ deadline: null, responded: null }), '')
})
