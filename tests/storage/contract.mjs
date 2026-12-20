// What every storage provider must do. Each provider's tests run these same checks.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { Readable } from 'node:stream'

const text = async (stream) => {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks).toString()
}
export async function providerContract(t, store, { signed = true } = {}) {
  const missing = (err) => err.name === 'StorageError' && err.reason === 'missing'
  await store.check()
  await t.test('uploads, reads, describes and deletes an object', async () => {
    const key = 'maple/crm/one/file.1'
    assert.equal(await store.exists(key), false)
    await assert.rejects(store.download(key), missing)
    await assert.rejects(store.info(key), missing)
    await store.upload(key, Buffer.from('hello campus'), {
      contentType: 'text/plain',
      metadata: { kind: 'sample' },
    })
    assert.equal(await store.exists(key), true)
    assert.equal(await text(await store.download(key)), 'hello campus')
    assert.equal(await text(await store.download(key, { start: 6, end: 8 })), 'cam')
    const info = await store.info(key)
    assert.equal(info.bytes, 12)
    assert.equal(info.contentType, 'text/plain')
    assert.deepEqual(info.metadata, { kind: 'sample' })
    assert.ok(Math.abs(info.modified - Date.now()) < 120000)
    await store.delete(key)
    await store.delete(key)
    assert.equal(await store.exists(key), false)
  })
  await t.test('streams an upload of known size', async () => {
    await store.upload('maple/crm/two', Readable.from([Buffer.from('ab'), Buffer.from('cd')]), {
      bytes: 4,
    })
    assert.equal(await text(await store.download('maple/crm/two')), 'abcd')
  })
  await t.test('lists by prefix and refuses unsafe keys', async () => {
    await store.upload('cedar/crm/two', Buffer.from('x'))
    const keys = []
    for await (const item of store.list('maple/')) keys.push(item.key)
    assert.deepEqual(keys, ['maple/crm/two'])
    for (const key of ['', '/a', 'a//b', '../a', 'a/../b', 'a/./b', 'a b', 'a\\b', 'a/'])
      await assert.rejects(async () => store.upload(key, Buffer.from('x')), /Invalid object key/)
  })
  await t.test('joins a multipart upload in order and can cancel one', async () => {
    const key = 'maple/learning/large'
    const first = randomBytes(5 * 1024 * 1024)
    const last = randomBytes(1000)
    const upload = await store.startMultipart(key, { contentType: 'video/mp4' })
    const two = await store.uploadPart(key, upload, 2, last)
    const one = await store.uploadPart(key, upload, 1, first)
    await store.finishMultipart(key, upload, [two, one])
    const info = await store.info(key)
    assert.equal(info.bytes, first.length + last.length)
    assert.equal(info.contentType, 'video/mp4')
    const chunks = []
    for await (const chunk of await store.download(key)) chunks.push(chunk)
    assert.ok(Buffer.concat(chunks).equals(Buffer.concat([first, last])))
    const dropped = await store.startMultipart('maple/learning/dropped')
    await store.uploadPart('maple/learning/dropped', dropped, 1, last)
    await store.cancelMultipart('maple/learning/dropped', dropped)
    assert.equal(await store.exists('maple/learning/dropped'), false)
  })
  if (signed)
    await t.test('signs addresses for one object and a limited time', async () => {
      const key = 'maple/crm/signed'
      const up = await store.signedUploadUrl(key, { seconds: 60, contentType: 'text/plain' })
      const put = await fetch(up.url, { method: up.method, headers: up.headers, body: 'signed' })
      assert.ok(put.ok, await put.text())
      const down = await store.signedDownloadUrl(key, { seconds: 60 })
      assert.equal(await (await fetch(down.url)).text(), 'signed')
      assert.ok(down.expires > new Date() && down.expires < new Date(Date.now() + 61000))
      // An address to read is not an address to write.
      assert.ok(!(await fetch(down.url, { method: 'PUT', body: 'changed' })).ok)
      await assert.rejects(store.signedDownloadUrl(key, { seconds: 0 }), /between one second/)
    })
}
