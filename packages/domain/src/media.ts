import { randomUUID } from 'node:crypto'
import { sql, type Tx } from '@campus/database'
import { missing, invalid, event, writable, Problem } from './base'
import { id as validId } from '@campus/contracts'
import { discardObject, readObject, saveObject } from './objects'
export function sampleAudio() {
  const audio = Buffer.alloc(32044)
  audio.write('RIFF')
  audio.writeUInt32LE(audio.length - 8, 4)
  audio.write('WAVEfmt ', 8)
  audio.writeUInt32LE(16, 16)
  audio.writeUInt16LE(1, 20)
  audio.writeUInt16LE(1, 22)
  audio.writeUInt32LE(8000, 24)
  audio.writeUInt32LE(16000, 28)
  audio.writeUInt16LE(2, 32)
  audio.writeUInt16LE(16, 34)
  audio.write('data', 36)
  audio.writeUInt32LE(audio.length - 44, 40)
  for (let i = 0; i < 16000; i++)
    audio.writeInt16LE(
      Math.round(2400 * Math.sin(i * 0.35) * Math.sin((Math.PI * i) / 8000) ** 2),
      44 + 2 * i,
    )
  return audio
}
export function formatOf(bytes: Buffer) {
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE')
    return 'audio/wav'
  if (bytes.toString('ascii', 0, 3) === 'ID3' || (bytes[0] === 255 && (bytes[1] & 224) === 224))
    return 'audio/mpeg'
  if (bytes.toString('ascii', 0, 5) === '%PDF-') return 'application/pdf'
  if (bytes.toString('hex', 0, 8) === '89504e470d0a1a0a') return 'image/png'
  if (bytes.toString('hex', 0, 3) === 'ffd8ff') return 'image/jpeg'
  if (!bytes.includes(0) && Buffer.from(bytes.toString()).equals(bytes)) return 'text/plain'
  return ''
}
export async function saveFile(
  tx: Tx,
  lead: string,
  call: string | null,
  filename: string,
  kind: string,
  bytes: Buffer,
  providerFile = false,
) {
  await writable(tx)
  if (
    !bytes.length ||
    formatOf(bytes) !== kind ||
    !kind ||
    (!providerFile && bytes.length > 5000000) ||
    /[\\/]/.test(filename)
  )
    throw invalid('Invalid file contents, name or size.')
  const [c] = (
    await tx.execute(
      sql`SELECT school_id,consent FROM campus.contacts WHERE lead=${lead} FOR UPDATE`,
    )
  ).rows
  if (!c) throw missing()
  let retention: number | null = null
  if (call) {
    const [row] = (
      await tx.execute(
        sql`SELECT i.status,coalesce(p.retention,30) days FROM campus.interactions i LEFT JOIN campus.preferences p ON p.provider=i.provider WHERE i.id=${call} AND i.lead=${lead} AND i.channel='Call'`,
      )
    ).rows
    if (!row) throw missing()
    if (!c.consent || !kind.startsWith('audio/') || row.status !== 'Completed')
      throw invalid('A completed call and recording consent are required.')
    retention = Number(row.days)
  } else if (kind.startsWith('audio/'))
    throw invalid('Attach audio to a completed call with consent.')
  const id = randomUUID()
  const key = await saveObject(
    tx,
    { school: String(c.school_id), area: 'crm', record: id, label: c.school_id + ':' + id },
    bytes,
  )
  const result =
    await tx.execute(sql`INSERT INTO campus.media(school_id,id,lead,call_id,filename,kind,bytes,object_key,expires)
 VALUES(campus.school_ctx(),${id},${lead},${call},${filename},${kind},${bytes.length},${key},now()+${retention}::int*interval '1 day')
 ON CONFLICT(school_id,call_id) DO NOTHING`)
  if (!result.rowCount) {
    if (providerFile) return void (await discardObject(key))
    throw new Problem(409, 'This call already has a recording.')
  }
  await event(tx, lead, call ? 'Recording saved' : 'Attachment added')
  return { id }
}
export async function readFile(tx: Tx, key: string) {
  await writable(tx)
  const id = validId.parse(key)
  const [row] = (
    await tx.execute(
      sql`SELECT school_id,kind,payload,object_key FROM campus.media WHERE id=${id} AND (expires IS NULL OR expires>now())`,
    )
  ).rows
  if (!row) throw missing()
  return {
    kind: row.kind,
    base64: (await readObject(row, row.school_id + ':' + id)).toString('base64'),
  }
}
