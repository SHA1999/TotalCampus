import {
  id as validId,
  requestCommand,
  supportQuery,
  type FamilyRequest,
  type SupportItem,
  type SupportPage,
  type ThreadNote,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, member, missing, Problem } from './base'
import { postMessage } from './notifications'

const size = 50
const stored = { 'Waiting for family': 'Waiting' } as Record<string, string>

// Requests from families to the school office. The database decides which ones this person may open.
export async function supportRequests(tx: Tx, input: unknown): Promise<SupportPage> {
  const { permissions } = await member(tx)
  if (!permissions.crmWrite) throw denied()
  const { tab, q, scope, page } = supportQuery.parse(input)
  const mine = scope === 'mine'
  const { rows } = await tx.execute(
    sql`SELECT * FROM campus.support_requests(${stored[tab] ?? tab},${q},${mine},${size},${page * size})`,
  )
  const [counts] = (await tx.execute(sql`SELECT * FROM campus.support_counts(${mine})`)).rows
  return {
    items: rows.map(({ total, ...item }) => item) as unknown as SupportItem[],
    // A page past the end has no rows that carry the total.
    total: rows.length ? Number(rows[0].total) : page * size,
    size,
    counts: counts as SupportPage['counts'],
  }
}

// The part of a conversation that only staff get. Nothing for a family, or while the family asked nothing.
export async function requestOf(tx: Tx, thread: string): Promise<FamilyRequest | undefined> {
  const [request] = (await tx.execute(sql`SELECT * FROM campus.thread_request(${thread})`)).rows
  if (!request) return
  const notes = (await tx.execute(sql`SELECT * FROM campus.thread_notes(${thread})`))
    .rows as unknown as ThreadNote[]
  const owners = (await tx.execute(sql`SELECT * FROM campus.request_owners(${thread})`))
    .rows as unknown as FamilyRequest['owners']
  return { ...(request as unknown as Omit<FamilyRequest, 'notes' | 'owners'>), notes, owners }
}

export async function changeRequest(tx: Tx, key: string, input: unknown) {
  const thread = validId.parse(key)
  const c = requestCommand.parse(input)
  if ('message' in c && c.message) await postMessage(tx, thread, c.message)
  const seen = 'version' in c ? c.version : null
  const owner = c.action === 'assign' ? c.owner : null
  const [note, body] = c.action === 'note' ? [c.id, c.body] : [null, null]
  const [{ result }] = (
    await tx.execute(sql`SELECT campus.act_on_request(${thread},${c.action},${seen}::int,${owner}::text,
      ${note}::uuid,${body}::text) AS result`)
  ).rows
  if (result === 'denied') throw missing()
  if (result === 'person')
    throw new Problem(400, 'This colleague cannot handle the request. Choose somebody else.')
  if (result !== 'saved') {
    if (c.action === 'note') throw new Problem(409, 'This note ID is already in use.')
    const now = await requestOf(tx, thread)
    throw new Problem(
      409,
      now?.status === 'Resolved'
        ? `${now.resolvedBy ?? 'A colleague'} already marked this request as resolved.`
        : now?.status === 'Waiting'
          ? 'This request is already waiting for the family.'
          : 'This request changed while you had it open. Read the latest messages and try again.',
    )
  }
  return { ok: true }
}
