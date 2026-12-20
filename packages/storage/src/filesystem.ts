import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import {
  access,
  constants,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { FilesystemConfig } from './config'
import { checkKey, KeyError, StorageError, type ObjectStorage, type UploadOptions } from './types'

// Keeps objects in a folder, for the demo and tests that run without Docker. Refused in production.
export function filesystemStorage({ directory }: FilesystemConfig): ObjectStorage {
  const objects = join(directory, 'objects')
  const uploads = join(directory, 'uploads')
  const path = (key: string) => join(objects, checkKey(key))
  async function attempt<T>(op: () => Promise<T>) {
    try {
      return await op()
    } catch (err) {
      if (err instanceof KeyError) throw err
      if ((err as NodeJS.ErrnoException).code === 'ENOENT')
        throw new StorageError('missing', 'The object does not exist.', err)
      throw new StorageError('unavailable', 'The storage folder cannot be used.', err)
    }
  }
  // The details sit next to the object. Keys never end in this suffix because of the tilde.
  async function place(key: string, temporary: string, options: UploadOptions) {
    const target = path(key)
    await mkdir(dirname(target), { recursive: true })
    const { contentType = 'application/octet-stream', metadata = {} } = options
    await writeFile(target + '~', JSON.stringify({ contentType, metadata }), { mode: 0o600 })
    await rename(temporary, target)
  }
  const temporary = async () => {
    await mkdir(uploads, { recursive: true, mode: 0o700 })
    return join(uploads, randomUUID())
  }
  const folder = (upload: string) => {
    if (!/^[0-9a-f-]{36}$/.test(upload)) throw Error('Invalid upload.')
    return join(uploads, upload)
  }
  const unsigned = () => {
    throw Error('Signed addresses need MinIO or OCI. The filesystem provider has none.')
  }
  return {
    provider: 'filesystem',
    async check() {
      await attempt(async () => {
        await mkdir(objects, { recursive: true, mode: 0o700 })
        await access(objects, constants.W_OK)
      })
    },
    async upload(key, body, options = {}) {
      checkKey(key)
      await attempt(async () => {
        const file = await temporary()
        try {
          if (Buffer.isBuffer(body)) await writeFile(file, body, { mode: 0o600 })
          else await pipeline(body, createWriteStream(file, { mode: 0o600 }))
          await place(key, file, options)
        } finally {
          await rm(file, { force: true })
        }
      })
    },
    download: (key, range) =>
      attempt(async () => {
        await access(path(key))
        return createReadStream(path(key), range)
      }),
    async delete(key) {
      await rm(path(key), { force: true })
      await rm(path(key) + '~', { force: true })
    },
    exists: (key) =>
      access(path(key)).then(
        () => true,
        () => false,
      ),
    info: (key) =>
      attempt(async () => {
        const found = await stat(path(key))
        const details = JSON.parse(await readFile(path(key) + '~', 'utf8'))
        return { ...details, bytes: found.size, modified: found.mtime }
      }),
    async *list(prefix) {
      const found = await readdir(objects, { recursive: true, withFileTypes: true }).catch(() => [])
      for (const entry of found) {
        if (!entry.isFile() || entry.name.endsWith('~')) continue
        const file = join(entry.parentPath, entry.name)
        const key = relative(objects, file).replaceAll('\\', '/')
        if (!key.startsWith(prefix)) continue
        const { size, mtime } = await stat(file)
        yield { key, bytes: size, modified: mtime }
      }
    },
    signedUploadUrl: async () => unsigned(),
    signedDownloadUrl: async () => unsigned(),
    async startMultipart(key, options = {}) {
      checkKey(key)
      const upload = randomUUID()
      await mkdir(folder(upload), { recursive: true, mode: 0o700 })
      await writeFile(join(folder(upload), 'options'), JSON.stringify(options))
      return upload
    },
    async uploadPart(_key, upload, part, body) {
      await writeFile(join(folder(upload), String(part)), body, { mode: 0o600 })
      return { part, etag: createHash('md5').update(body).digest('hex') }
    },
    async finishMultipart(key, upload, parts) {
      const from = folder(upload)
      await attempt(async () => {
        async function* joined() {
          for (const { part } of [...parts].sort((a, b) => a.part - b.part))
            yield* createReadStream(join(from, String(part)))
        }
        const file = await temporary()
        await pipeline(Readable.from(joined()), createWriteStream(file, { mode: 0o600 }))
        await place(key, file, JSON.parse(await readFile(join(from, 'options'), 'utf8')))
        await rm(from, { recursive: true })
      })
    },
    async cancelMultipart(_key, upload) {
      await rm(folder(upload), { recursive: true, force: true })
    },
  }
}
