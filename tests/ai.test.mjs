import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AiFailed,
  aiAdapters,
  customUrl,
  customWith,
  publicAddress,
  retryPauses,
} from '../packages/integrations/dist/index.js'
import { toQuestions } from '../packages/domain/dist/ai/index.js'

const ask = {
  model: 'model-1',
  system: 'Rules',
  prompt: 'Write one question.',
  name: 'quiz',
  schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
}
retryPauses.splice(0, retryPauses.length, 1, 1)
const trouble = (name) => (err) => err instanceof AiFailed && err.trouble === name

// Answers one request and returns what was sent.
async function answering(reply, step) {
  const native = globalThis.fetch
  let sent
  globalThis.fetch = async (url, init) => {
    sent = { url: String(url), headers: init.headers, body: init.body && JSON.parse(init.body) }
    if (reply instanceof Error) throw reply
    return reply instanceof Response ? reply : Response.json(reply)
  }
  try {
    return { result: await step(), sent }
  } finally {
    globalThis.fetch = native
  }
}

test('ChatGPT requests follow the schema and are not stored', async () => {
  const reply = {
    status: 'completed',
    output: [
      { type: 'reasoning' },
      { type: 'message', content: [{ type: 'output_text', text: '{"questions":[]}' }] },
    ],
    usage: { input_tokens: 12, output_tokens: 3 },
  }
  const go = () => aiAdapters.ChatGPT.ask({ key: 'k' }, ask)
  const { result, sent } = await answering(reply, go)
  assert.deepEqual(result, { answer: { questions: [] }, tokensIn: 12, tokensOut: 3 })
  assert.equal(sent.url, 'https://api.openai.com/v1/responses')
  assert.equal(sent.headers.authorization, 'Bearer k')
  assert.equal(sent.body.store, false)
  assert.deepEqual(sent.body.text.format, {
    type: 'json_schema',
    name: 'quiz',
    schema: ask.schema,
    strict: true,
  })
  const cut = { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }
  await assert.rejects(answering(cut, go), trouble('Long'))
  const refused = { ...reply, output: [{ type: 'message', content: [{ type: 'refusal' }] }] }
  await assert.rejects(answering(refused, go), trouble('Declined'))
  const list = {
    data: [
      { id: 'gpt-older', created: 1 },
      { id: 'gpt-newer', created: 2 },
      { id: 'gpt-image-1', created: 3 },
      { id: 'text-embedding-3', created: 4 },
    ],
  }
  const models = await answering(list, () => aiAdapters.ChatGPT.models({ key: 'k' }))
  assert.deepEqual(
    models.result.map((x) => x.id),
    ['gpt-newer', 'gpt-older'],
  )
})

test('Gemini requests follow the schema and skip its reasoning', async () => {
  const go = () => aiAdapters.Gemini.ask({ key: 'k' }, ask)
  const reply = {
    candidates: [
      {
        finishReason: 'STOP',
        content: {
          parts: [
            { thought: true, text: 'Let me see' },
            { text: '{"questions":' },
            { text: '[]}' },
          ],
        },
      },
    ],
    usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 2, thoughtsTokenCount: 5 },
  }
  const { result, sent } = await answering(reply, go)
  assert.deepEqual(result, { answer: { questions: [] }, tokensIn: 9, tokensOut: 7 })
  assert.match(sent.url, /\/v1beta\/models\/model-1:generateContent$/)
  assert.ok(!sent.url.includes('key='), 'the key stays out of the address')
  assert.deepEqual(sent.body.generationConfig.responseFormat.text.schema, ask.schema)
  for (const [finishReason, name] of [
    ['MAX_TOKENS', 'Long'],
    ['SAFETY', 'Declined'],
    ['OTHER', 'Unreadable'],
  ])
    await assert.rejects(answering({ candidates: [{ finishReason }] }, go), trouble(name))
  await assert.rejects(
    answering({ promptFeedback: { blockReason: 'SAFETY' } }, go),
    trouble('Declined'),
  )
})

test('A provider that fails gives a reason without its own text', async () => {
  for (const provider of ['Claude', 'ChatGPT', 'Gemini']) {
    const go = () => aiAdapters[provider].ask({ key: 'k' }, ask)
    for (const [status, name] of [
      [401, 'Key'],
      [429, 'Busy'],
      [404, 'Model'],
      [500, 'Down'],
      [503, 'Crowded'],
    ]) {
      const refused = Response.json({ error: { message: 'private' } }, { status })
      await assert.rejects(
        answering(refused, go),
        (err) => trouble(name)(err) && !/private/.test(err.message),
      )
    }
    await assert.rejects(answering(Error('timeout'), go), trouble('Down'))
  }
})

test('A crowded provider is asked again before the teacher sees a message', async () => {
  const native = globalThis.fetch
  let asked = 0
  globalThis.fetch = async () => {
    asked += 1
    if (asked < 3) return Response.json({}, { status: 503 })
    return Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"a":1}' }] } }],
    })
  }
  try {
    const { answer } = await aiAdapters.Gemini.ask({ key: 'k' }, ask)
    assert.deepEqual(answer, { a: 1 })
    assert.equal(asked, 3)
    // A limit on the account does not pass in seconds, so it is reported at once.
    asked = 0
    globalThis.fetch = async () => ((asked += 1), Response.json({}, { status: 429 }))
    await assert.rejects(aiAdapters.Gemini.ask({ key: 'k' }, ask), trouble('Busy'))
    assert.equal(asked, 1)
  } finally {
    globalThis.fetch = native
  }
})

test('A provider with a backup is asked once and given less time', async () => {
  const native = globalThis.fetch
  let asked = 0
  globalThis.fetch = (url, { signal }) => {
    asked += 1
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  }
  // Timers behind an abort signal do not keep Node alive.
  const alive = setInterval(() => {}, 1000)
  try {
    for (const provider of ['Claude', 'ChatGPT', 'Gemini']) {
      asked = 0
      const go = aiAdapters[provider].ask({ key: 'k' }, { ...ask, patience: 20 })
      await assert.rejects(go, trouble('Down'))
      assert.equal(asked, 1)
    }
  } finally {
    clearInterval(alive)
    globalThis.fetch = native
  }
})

test('Only Gemini models that write text are offered', async () => {
  const names = ['gemini-3.8-flash', 'gemini-omni-1.2-flash', 'gemini-nano-banana-3']
  const models = [...names, 'gemini-transcribe-1', 'gemini-3.8-flash-tts'].map((x) => ({
    name: 'models/' + x,
    supportedGenerationMethods: ['generateContent'],
  }))
  const { result } = await answering({ models }, () => aiAdapters.Gemini.models({ key: 'k' }))
  assert.deepEqual(result, [{ id: 'gemini-3.8-flash', name: 'gemini-3.8-flash' }])
})

test('A custom provider works with or without support for a schema', async () => {
  const sent = []
  const good = {
    status: 200,
    data: { choices: [{ finish_reason: 'stop', message: { content: '```json\n{"a":1}\n```' } }] },
  }
  const replies = [{ status: 400, data: {} }, good]
  const adapter = customWith(async (url, key, body) => {
    sent.push({ url: String(url), key, body })
    return replies.shift()
  })
  const account = { key: 'k', address: 'https://ai.example.org/v1/' }
  assert.deepEqual((await adapter.ask(account, ask)).answer, { a: 1 })
  assert.equal(sent[0].url, 'https://ai.example.org/v1/chat/completions')
  assert.ok(sent[0].body.response_format && !sent[1].body.response_format)
  replies.push({ status: 404 })
  assert.deepEqual(await adapter.models(account), [])
  replies.push({ status: 302 })
  await assert.rejects(adapter.models(account), trouble('Down'))
})

test('A custom address cannot reach the server’s own network', async () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.2.3',
    '172.20.0.5',
    '192.168.1.1',
    '169.254.169.254',
    '100.100.100.200',
    '0.0.0.0',
    '255.255.255.255',
    '::1',
    '::ffff:10.0.0.1',
    'fd00::1',
    'fe80::1',
    '2002:a00:1::1',
    '64:ff9b::a00:1',
  ])
    assert.equal(publicAddress(ip), false, ip)
  for (const ip of ['8.8.8.8', '2606:4700::1111']) assert.equal(publicAddress(ip), true, ip)
  for (const address of [
    'http://ai.example.org',
    'https://127.0.0.1/v1',
    'https://2130706433/v1',
    'https://[::1]/v1',
    'https://user:pass@ai.example.org',
  ])
    assert.throws(() => customUrl(address, '/models'), trouble('Down'), address)
  // The name itself is allowed, but it leads back to this machine.
  await assert.rejects(
    aiAdapters.Custom.models({ key: 'k', address: 'https://localhost:4010' }),
    trouble('Down'),
  )
})

test('Only questions that a teacher could save are kept', () => {
  const good = {
    question: 'Two and two?',
    options: ['3', '4', '5', '6'],
    why: 'Count on.',
    right: 1,
  }
  const make = (more) => ({ ...good, ...more })
  const { questions } = toQuestions(
    {
      questions: [
        good,
        make({ question: 'two and TWO' }),
        make({ question: 'Position?', right: 4 }),
        make({ question: 'Same options?', options: ['4', '4 ', '5', '6'] }),
        make({ question: 'Too long?', options: ['x'.repeat(201), '4', '5', '6'] }),
        make({ question: 'No list?', options: 'abc' }),
        make({ question: 'Used before?' }),
        make({ question: 'Three and one?' }),
        make({ question: 'Beyond the count?' }),
        null,
      ],
    },
    2,
    ['Used before'],
  )
  assert.deepEqual(
    questions.map((q) => q.prompt),
    ['Two and two?', 'Three and one?'],
  )
  for (const q of questions) assert.equal(q.options[q.answer], '4')
  for (const answer of [null, {}, { questions: 'x' }, { questions: [] }])
    assert.equal(toQuestions(answer, 5), null)
  // Over many tries the right answer does not stay in one place.
  const places = new Set(
    Array.from({ length: 200 }, () => toQuestions({ questions: [good] }, 1).questions[0].answer),
  )
  assert.equal(places.size, 4)
})
