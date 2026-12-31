import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { openStorage, storageConfig } from '../packages/storage/dist/index.js'
import { providerContract } from './storage/contract.mjs'

mkdirSync('.local', { recursive: true })
const temp = mkdtempSync(resolve('.local/test-storage-'))
test.after(() => rmSync(temp, { recursive: true, force: true }))

const r2 = {
  STORAGE_PROVIDER: 'r2',
  STORAGE_ENDPOINT: 'http://localhost:9000',
  STORAGE_BUCKET: 'school-platform',
  STORAGE_ACCESS_KEY: 'app',
  STORAGE_SECRET_KEY: 'very-secret',
}
test('Settings are checked before anything starts', () => {
  assert.throws(() => storageConfig({}), /STORAGE_PROVIDER is not set/)
  assert.throws(
    () => storageConfig({ STORAGE_PROVIDER: 'ftp' }),
    /must be r2, s3, oci or filesystem/,
  )
  const config = storageConfig(r2)
  assert.equal(config.region, 'auto')
  assert.equal(config.forcePathStyle, true)
  // The name from the first servers still opens their files.
  const old = storageConfig({ ...r2, STORAGE_PROVIDER: 'minio' })
  assert.deepEqual([old.provider, old.region], ['s3', 'us-east-1'])
  // Every problem at once, by name, and never a secret.
  assert.throws(
    () => storageConfig({ ...r2, STORAGE_ENDPOINT: 'cloudflare', STORAGE_BUCKET: '' }),
    (err) =>
      /STORAGE_ENDPOINT must be/.test(err.message) &&
      /STORAGE_BUCKET is not set/.test(err.message) &&
      !err.message.includes('very-secret'),
  )
  assert.throws(() => storageConfig({ ...r2, TC_ENV: 'production' }), /must use https/)
  assert.throws(
    () =>
      storageConfig({
        STORAGE_PROVIDER: 'filesystem',
        STORAGE_DIRECTORY: temp,
        TC_ENV: 'production',
      }),
    /STORAGE_SINGLE_SERVER=1/,
  )
  const oci = {
    STORAGE_PROVIDER: 'oci',
    OCI_NAMESPACE: 'ns',
    OCI_REGION: 'ap-mumbai-1',
    OCI_BUCKET: 'school-platform',
    TC_ENV: 'production',
  }
  assert.throws(
    () => storageConfig({ ...oci, OCI_PRIVATE_KEY_PATH: resolve(temp, 'none.pem') }),
    /OCI_PRIVATE_KEY_PATH cannot be read; OCI_TENANCY_OCID is not set; OCI_USER_OCID is not set; OCI_FINGERPRINT is not set/,
  )
  for (const auth of ['instance_principal', 'resource_principal', 'workload_identity'])
    assert.equal(storageConfig({ ...oci, OCI_AUTH: auth }).auth, auth)
  assert.throws(() => storageConfig({ ...oci, OCI_AUTH: 'password' }), /OCI_AUTH must be one of/)
})

test('The offline provider keeps the storage contract', async (t) => {
  const store = await openStorage({ provider: 'filesystem', directory: resolve(temp, 'files') })
  await providerContract(t, store, { signed: false })
  await assert.rejects(store.signedDownloadUrl('a', { seconds: 5 }), /need R2, S3 or OCI/)
})

// A small stand-in for the OCI Object Storage API. It checks the request shape and that every call is
// signed. It does not prove that a real tenancy accepts the credentials or the IAM policy.
async function fakeOci() {
  const objects = new Map()
  const uploads = new Map()
  const links = new Map()
  const calls = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    const url = new URL(req.url, 'http://oci')
    const reply = (status, data, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
      res.end(
        req.method === 'HEAD'
          ? undefined
          : Buffer.isBuffer(data)
            ? data
            : JSON.stringify(data ?? ''),
      )
    }
    const absent = () => reply(404, { code: 'ObjectNotFound', message: 'Not found' })
    const meta = (item) => ({
      'Content-Type': item.type,
      'Last-Modified': item.modified.toUTCString(),
      ETag: 'etag',
      ...Object.fromEntries(Object.entries(item.meta).map(([k, v]) => ['opc-meta-' + k, v])),
    })
    const send = (item) => {
      const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '')
      const part = range ? item.body.subarray(Number(range[1]), Number(range[2]) + 1) : item.body
      reply(range ? 206 : 200, part, { ...meta(item), 'Content-Length': part.length })
    }
    const save = (name, data, type, metadata = {}) =>
      objects.set(name, {
        body: data,
        type: type || 'application/octet-stream',
        meta: metadata,
        modified: new Date(),
      })
    if (url.pathname.startsWith('/p/')) {
      const link = links.get(url.pathname)
      if (!link || link.access !== { GET: 'ObjectRead', PUT: 'ObjectWrite' }[req.method])
        return absent()
      if (req.method === 'GET') return send(objects.get(link.name))
      save(link.name, body, req.headers['content-type'])
      return reply(200)
    }
    if (!/^Signature .*keyId="tenancy\/user\/aa:bb"/.test(req.headers.authorization ?? ''))
      return reply(401, { code: 'NotAuthenticated', message: 'Unsigned' })
    calls.push(req.method + ' ' + url.pathname)
    const md5 = req.headers['content-md5']
    if (md5 && createHash('md5').update(body).digest('base64') !== md5)
      return reply(400, { code: 'UnmatchedContentMD5', message: 'Damaged' })
    const [, , space, , bucket, kind, ...rest] = url.pathname.split('/').map(decodeURIComponent)
    if (space !== 'ns' || bucket !== 'school-platform')
      return reply(404, { code: 'BucketNotFound', message: 'No bucket' })
    const name = rest.join('/')
    if (!kind) return reply(200)
    if (kind === 'p') {
      const { objectName, accessType, timeExpires } = JSON.parse(body)
      const life = Date.parse(timeExpires) - Date.now()
      assert.ok(life > 0 && life < 61000, timeExpires)
      const path = '/p/' + randomUUID() + '/o/' + objectName
      links.set(path, { name: objectName, access: accessType })
      return reply(200, {
        id: 'x',
        name: 'x',
        objectName,
        accessType,
        timeExpires,
        accessUri: path,
      })
    }
    if (kind === 'u' && !name) {
      const { object, contentType, metadata } = JSON.parse(body)
      const uploadId = randomUUID()
      uploads.set(uploadId, { object, contentType, metadata, parts: new Map() })
      return reply(200, { uploadId, object, namespace: space, bucket })
    }
    if (kind === 'u') {
      const id = url.searchParams.get('uploadId')
      const upload = uploads.get(id)
      if (!upload) return absent()
      if (req.method === 'PUT') {
        const part = Number(url.searchParams.get('uploadPartNum'))
        upload.parts.set(part, body)
        return reply(200, '', { ETag: 'part-' + part })
      }
      uploads.delete(id)
      if (req.method === 'DELETE') return reply(204)
      const { partsToCommit } = JSON.parse(body)
      assert.ok(partsToCommit.every((p) => p.etag === 'part-' + p.partNum))
      save(
        name,
        Buffer.concat(partsToCommit.map((p) => upload.parts.get(p.partNum))),
        upload.contentType,
        upload.metadata,
      )
      return reply(200)
    }
    if (!name) {
      // One name per page, so paging is covered.
      const names = [...objects.keys()]
        .sort()
        .filter(
          (x) =>
            x.startsWith(url.searchParams.get('prefix')) &&
            x >= (url.searchParams.get('start') ?? ''),
        )
      return reply(200, {
        objects: names.slice(0, 1).map((x) => ({
          name: x,
          size: objects.get(x).body.length,
          timeModified: objects.get(x).modified,
        })),
        nextStartWith: names[1],
      })
    }
    if (req.method === 'PUT') {
      const metadata = Object.entries(req.headers).filter(([k]) => k.startsWith('opc-meta-'))
      save(
        name,
        body,
        req.headers['content-type'],
        Object.fromEntries(metadata.map(([k, v]) => [k.slice(9), v])),
      )
      return reply(200)
    }
    const item = objects.get(name)
    if (!item) return absent()
    if (req.method === 'DELETE') {
      objects.delete(name)
      return reply(204)
    }
    if (req.method === 'HEAD')
      return reply(200, '', { ...meta(item), 'Content-Length': item.body.length })
    send(item)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { server, calls, endpoint: 'http://127.0.0.1:' + server.address().port }
}
test('The OCI provider keeps the storage contract with signed requests', async (t) => {
  const fake = await fakeOci()
  t.after(() => {
    fake.server.closeAllConnections()
    fake.server.close()
  })
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const privateKeyPath = resolve(temp, 'oci.pem')
  writeFileSync(privateKeyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), {
    mode: 0o600,
  })
  const settings = {
    ...storageConfig({
      STORAGE_PROVIDER: 'oci',
      OCI_NAMESPACE: 'ns',
      OCI_REGION: 'ap-mumbai-1',
      OCI_BUCKET: 'school-platform',
      OCI_TENANCY_OCID: 'tenancy',
      OCI_USER_OCID: 'user',
      OCI_FINGERPRINT: 'aa:bb',
      OCI_PRIVATE_KEY_PATH: privateKeyPath,
    }),
    endpoint: fake.endpoint,
  }
  await providerContract(t, await openStorage(settings))
  assert.ok(fake.calls.length > 15)
  const other = await openStorage({ ...settings, bucket: 'absent' })
  await assert.rejects(other.check(), /Cannot open the bucket absent in ap-mumbai-1/)
  await assert.rejects(other.info('a'), (err) => err.name === 'StorageError')
})
