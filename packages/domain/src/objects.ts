import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { home, onRollback, sql, type Tx } from '@campus/database'
import {
  openStorage,
  readAll,
  storageConfig,
  StorageError,
  type ObjectStorage,
} from '@campus/storage'
import { log } from '@campus/monitoring'
import { Problem } from './base'
import { seal, unseal } from './cipher'

// The environment wins. Otherwise pnpm storage:start has written the local settings to TC_HOME, and the
// offline demo (TC_AUTH=local) keeps its files in TC_HOME so that it needs no Docker.
export function storageSettings() {
  if (process.env.STORAGE_PROVIDER || process.env.TC_ENV === 'production')
    return storageConfig(process.env)
  if (process.env.TC_AUTH === 'local')
    return storageConfig({ STORAGE_PROVIDER: 'filesystem', STORAGE_DIRECTORY: join(home, 'files') })
  let local
  try {
    local = parseEnv(readFileSync(join(home, 'storage.env'), 'utf8'))
  } catch {
    throw Error('Object storage is not set up. Run pnpm storage:start, or set STORAGE_PROVIDER.')
  }
  return storageConfig(local)
}

let store: ObjectStorage | undefined
// Called once when the API or the worker starts, so a wrong setting stops the start, not an upload.
export async function connectStorage() {
  const opened = await openStorage(storageSettings())
  await opened.check()
  store = opened
  return opened
}
function storage() {
  if (!store) throw Error('Call connectStorage before using files.')
  return store
}
async function attempt<T>(op: () => Promise<T>) {
  try {
    return await op()
  } catch (err) {
    if (!(err instanceof StorageError)) throw err
    log.error('File storage failed', { err, reason: err.reason })
    throw err.reason === 'missing'
      ? new Problem(404, 'This file is missing from storage. Contact the school office.')
      : new Problem(503, 'File storage is not available. Try again in a few minutes.')
  }
}

export type Area = 'crm' | 'learning' | 'onboarding' | 'photos' | 'logos' | 'staff'
// Encrypts bytes, stores them and returns the key for the metadata row. The key is new every time, so
// nothing is overwritten, and the object is removed again if the transaction fails.
export async function saveObject(
  tx: Tx,
  at: { school: string; area: Area; record: string; label: string },
  bytes: Buffer,
) {
  const key = [at.school, at.area, at.record, randomUUID()].join('/')
  onRollback(tx, () => storage().delete(key))
  // The real type and name stay in PostgreSQL. The store only ever sees encrypted bytes.
  await attempt(() =>
    storage().upload(key, seal(at.label, bytes), { contentType: 'application/octet-stream' }),
  )
  return key
}
// For an object whose row was not needed after all, such as a part that had already arrived.
export const discardObject = (key: string) => attempt(() => storage().delete(key))

// Rows written before object storage keep their bytes in the database until pnpm storage:move has run.
export async function readObject(row: Record<string, unknown>, label: string) {
  if (!row.object_key) return unseal(label, row.payload as Buffer)
  return unseal(
    label,
    await attempt(async () => readAll(await storage().download(String(row.object_key)))),
  )
}

// Triggers queue the objects of deleted rows in the same transaction. The worker removes them here and
// tries again later, less and less often, when the store does not answer.
export async function removeObjects(tx: Tx) {
  const { rows } = await tx.execute(sql`SELECT object_key FROM campus.object_deletions
    WHERE retry_at<=now() ORDER BY retry_at LIMIT 50 FOR UPDATE SKIP LOCKED`)
  for (const { object_key: key } of rows)
    try {
      await storage().delete(String(key))
      await tx.execute(sql`DELETE FROM campus.object_deletions WHERE object_key=${key}`)
    } catch (err) {
      if (!(err instanceof StorageError)) throw err
      await tx.execute(sql`UPDATE campus.object_deletions SET attempts=attempts+1,
        retry_at=now()+least(power(2,least(attempts,11)),1440)*interval '1 minute' WHERE object_key=${key}`)
    }
}
