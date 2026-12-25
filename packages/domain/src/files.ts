import {
  fileCommand,
  fileLimits,
  filePart,
  fileTypes,
  id as validId,
  partNumber,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, invalid, member, missing, Problem } from './base'
import { formatOf } from './media'
import { discardObject, readObject, saveObject } from './objects'

const megabytes = (bytes: number) => Math.round(bytes / 1024 / 1024) + ' MB'
const parts = (bytes: number) => Math.ceil(bytes / filePart)

// The type comes from the name ending and the first bytes together, never from the browser.
function kindOf(name: string, bytes: Buffer) {
  const kind = fileTypes[name.split('.').at(-1)!.toLowerCase() as keyof typeof fileTypes]
  if (!kind) return ''
  const matches =
    kind === 'video/mp4'
      ? bytes.toString('ascii', 4, 8) === 'ftyp'
      : kind === 'video/webm'
        ? bytes.toString('hex', 0, 4) === '1a45dfa3'
        : kind === 'text/plain'
          ? !bytes.includes(0)
          : kind.startsWith('application/vnd')
            ? bytes.toString('hex', 0, 4) === '504b0304'
            : kind === 'application/epub+zip'
              ? // An EPUB is a zip file that starts by naming its own type.
                bytes.toString('hex', 0, 4) === '504b0304' &&
                bytes.toString('latin1', 0, 200).includes(kind)
              : formatOf(bytes) === kind
  return matches ? kind : ''
}

export async function createFile(tx: Tx, input: unknown) {
  const { login, permissions: p } = await member(tx)
  // Students, and parents who may hand in homework for a small child.
  const family =
    p.profiles.includes('Student') ||
    (await tx.execute(sql`SELECT campus.helps_child() AS ok`)).rows[0].ok
  if (!p.teach && !family) throw denied()
  const c = fileCommand.parse(input)
  const limit = p.teach ? fileLimits.staff : fileLimits.student
  if (c.bytes > limit) throw invalid(`A file can be up to ${megabytes(limit)}.`)
  const [old] = (
    await tx.execute(
      sql`SELECT name,bytes,owner FROM campus.learning_files WHERE id=${c.id} AND owner=${login}`,
    )
  ).rows
  if (old && (old.name !== c.name || old.bytes !== c.bytes))
    throw new Problem(409, 'This request ID is already in use.')
  if (!old) {
    const [day] = (
      await tx.execute(sql`SELECT count(*)::int AS files,coalesce(sum(bytes),0)::float8 AS bytes
        FROM campus.learning_files WHERE owner=${login} AND created>now()-interval '1 day'`)
    ).rows
    if (Number(day.files) >= 100 || Number(day.bytes) + c.bytes > limit * 10)
      throw new Problem(429, 'You have uploaded a lot today. Try again tomorrow.')
    const added =
      await tx.execute(sql`INSERT INTO campus.learning_files(school_id,id,name,bytes,owner)
      VALUES(campus.school_ctx(),${c.id},${c.name},${c.bytes},campus.user_ctx()) ON CONFLICT DO NOTHING`)
    if (!added.rowCount) throw new Problem(409, 'This request ID is already in use.')
  }
  return { id: c.id, parts: parts(c.bytes), size: filePart }
}

// Saves one part. Sending a part again is safe, so an interrupted upload can continue.
export async function saveFilePart(tx: Tx, key: string, number: string, bytes: unknown) {
  const { login } = await member(tx)
  const id = validId.parse(key).toLowerCase()
  const part = partNumber.parse(number)
  const [file] = (
    await tx.execute(sql`SELECT campus.school_ctx() AS school,name,bytes,ready FROM campus.learning_files
      WHERE id=${id} AND owner=${login}`)
  ).rows
  if (!file) throw missing()
  if (file.ready) return { ready: true }
  const total = parts(Number(file.bytes))
  const size = part === total - 1 ? Number(file.bytes) - part * filePart : filePart
  if (!Buffer.isBuffer(bytes) || part >= total || bytes.length !== size)
    throw invalid('This part of the file is incomplete. Upload the file again.')
  if (!part) {
    const kind = kindOf(String(file.name), bytes)
    if (!kind)
      throw invalid(
        'Upload a PDF, EPUB, image, video, audio, text, Word, PowerPoint or Excel file. The name ending must match the contents.',
      )
    await tx.execute(sql`UPDATE campus.learning_files SET kind=${kind} WHERE id=${id}`)
  }
  const object = await saveObject(
    tx,
    {
      school: String(file.school),
      area: 'learning',
      record: id,
      label: `${file.school}:${id}:${part}`,
    },
    bytes,
  )
  const added =
    await tx.execute(sql`INSERT INTO campus.learning_file_parts(school_id,file_id,part,object_key)
    VALUES(campus.school_ctx(),${id},${part},${object}) ON CONFLICT DO NOTHING`)
  if (!added.rowCount) await discardObject(object)
  const done =
    await tx.execute(sql`UPDATE campus.learning_files f SET ready=true WHERE f.id=${id} AND f.kind<>''
    AND (SELECT count(*) FROM campus.learning_file_parts p WHERE p.file_id=f.id)=${total}`)
  return { ready: !!done.rowCount }
}

// Row security decides who can open a file, so this also works for a student or parent.
export async function fileInfo(tx: Tx, key: string) {
  const id = validId.parse(key).toLowerCase()
  const [file] = (
    await tx.execute(
      sql`SELECT id,name,kind,bytes FROM campus.learning_files WHERE id=${id} AND ready`,
    )
  ).rows
  if (!file) throw missing()
  return { id, name: String(file.name), kind: String(file.kind), bytes: Number(file.bytes) }
}
export async function readFilePart(tx: Tx, id: string, part: number) {
  const [row] = (
    await tx.execute(sql`SELECT campus.school_ctx() AS school,payload,object_key FROM campus.learning_file_parts
      WHERE file_id=${id} AND part=${part}`)
  ).rows
  if (!row) throw missing()
  return readObject(row, `${row.school}:${id}:${part}`)
}

type Place =
  { lesson: string } | { work: string } | { section: string; day: string; period: number }
const placeOf = (at: Place) =>
  'lesson' in at
    ? sql`lesson_id=${at.lesson}`
    : 'work' in at
      ? sql`work_id=${at.work} AND enrolment_id IS NULL`
      : sql`section_id=${at.section} AND day=${at.day} AND period=${at.period}`

async function held(tx: Tx, at: Place) {
  const { rows } = await tx.execute(sql`SELECT file_id AS id FROM campus.learning_attachments
    WHERE ${placeOf(at)} ORDER BY position,id`)
  return rows.map((x) => String(x.id))
}
export const sameFiles = async (tx: Tx, at: Place, ids: string[]) =>
  (await held(tx, at)).join() === ids.join()

// Shows exactly these files in one place. A new file must be one this person uploaded.
export async function attach(tx: Tx, at: Place, ids: string[]) {
  const old = await held(tx, at)
  if (old.join() === ids.join()) return
  const { login } = await member(tx)
  for (const id of ids.filter((x) => !old.includes(x))) {
    const own = await tx.execute(
      sql`SELECT 1 FROM campus.learning_files WHERE id=${id} AND owner=${login} AND ready`,
    )
    if (!own.rowCount) throw invalid('A file did not finish uploading. Remove it and add it again.')
  }
  // Kept files are only moved. A colleague's file can be out of reach once it is detached.
  await tx.execute(sql`DELETE FROM campus.learning_attachments WHERE ${placeOf(at)}
    AND file_id<>ALL(${`{${ids.join()}}`}::uuid[])`)
  const lecture = 'section' in at ? at : { section: null, day: null, period: null }
  for (const [position, id] of ids.entries())
    if (old.includes(id))
      await tx.execute(
        sql`UPDATE campus.learning_attachments SET position=${position} WHERE ${placeOf(at)} AND file_id=${id}`,
      )
    else
      await tx.execute(sql`INSERT INTO campus.learning_attachments(school_id,file_id,lesson_id,work_id,section_id,day,period,position)
      VALUES(campus.school_ctx(),${id},${'lesson' in at ? at.lesson : null},${'work' in at ? at.work : null},
        ${lecture.section},${lecture.day},${lecture.period},${position})`)
}
