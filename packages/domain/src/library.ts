import {
  fileTypes,
  id as validId,
  libraryCommand,
  libraryFiles,
  libraryPlaceCommand,
  libraryQuery,
  libraryRemoveCommand,
  librarySaveCommand,
  type LibraryItem,
  type LibraryKind,
  type LibraryPage,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, invalid, member, missing } from './base'
import { conflict } from './conflict'
import { familyChildren } from './portal'

// Row security decides which items a person sees: staff see published items and their own drafts, and
// families see published items for the classes of their own children.
async function reader(tx: Tx) {
  const staff = await member(tx)
  if (!staff.permissions.teach && !staff.permissions.family) throw denied()
  return staff
}

const card = sql`i.id,i.kind,i.title,i.creator,left(i.summary,300) AS summary,u.name AS subject,
  i.first_grade AS "firstGrade",i.last_grade AS "lastGrade",f.kind AS "fileKind",i.cover_id AS cover,
  coalesce(r.percent,0)::int AS percent,coalesce(r.saved,false) AS saved,i.published,campus.edits_library(i.actor) AS edits`
const joins = sql`LEFT JOIN campus.library_subjects() u ON u.id=i.subject_id
  LEFT JOIN campus.learning_files f ON (f.school_id,f.id)=(i.school_id,i.file_id)
  LEFT JOIN campus.library_reads r ON (r.school_id,r.item_id)=(i.school_id,i.id)`

// `cover` is the ID of a file here. The API turns it into an address that a picture can load.
export async function library(tx: Tx, query: unknown): Promise<LibraryPage> {
  await reader(tx)
  const f = libraryQuery.parse(query)
  let grade = f.grade
  if (f.student) {
    const child = (await familyChildren(tx)).find((x) => x.id === f.student!.toLowerCase())
    if (!child) throw missing()
    if (!child.active) return { rows: [], total: 0, subjects: [] }
    grade = child.grade
  }
  const inGrade = grade ? sql`${grade} BETWEEN i.first_grade AND i.last_grade` : sql`true`
  const like = '%' + f.q.replace(/[\\%_]/g, '\\$&') + '%'
  const mine = sql`campus.library_reads m WHERE (m.school_id,m.item_id)=(i.school_id,i.id)`
  const where = sql`${inGrade}
    AND ${f.q ? sql`(i.title ILIKE ${like} OR i.creator ILIKE ${like} OR i.summary ILIKE ${like})` : sql`true`}
    AND ${f.kind ? sql`i.kind=${f.kind}` : sql`true`}
    AND ${f.subject ? sql`i.subject_id=${f.subject}` : sql`true`}
    AND ${f.shelf === 'saved' ? sql`EXISTS(SELECT FROM ${mine} AND m.saved)` : sql`true`}
    AND ${f.shelf === 'started' ? sql`EXISTS(SELECT FROM ${mine} AND m.percent BETWEEN 1 AND 99)` : sql`true`}`
  const order =
    f.shelf === 'started'
      ? sql`(SELECT m.opened FROM ${mine}) DESC,i.id`
      : f.sort === 'title'
        ? sql`lower(i.title),i.id`
        : sql`i.created DESC,i.id`
  const [{ total }] = (
    await tx.execute(sql`SELECT count(*)::int AS total FROM campus.library_items i WHERE ${where}`)
  ).rows
  // The page is picked first, so names and files are looked up for its rows only.
  const { rows } =
    await tx.execute(sql`WITH i AS MATERIALIZED (SELECT i.*,row_number() OVER (ORDER BY ${order}) AS at
      FROM campus.library_items i WHERE ${where} ORDER BY ${order} LIMIT ${f.size} OFFSET ${f.page * f.size})
    SELECT ${card} FROM i ${joins} ORDER BY i.at`)
  const { rows: subjects } =
    await tx.execute(sql`SELECT u.id,u.name FROM campus.library_subjects() u
      WHERE u.id IN (SELECT i.subject_id FROM campus.library_items i WHERE ${inGrade}) ORDER BY lower(u.name),u.id`)
  return { rows, total: Number(total), subjects } as unknown as LibraryPage
}

export async function librarySubjects(tx: Tx) {
  await reader(tx)
  const { rows } = await tx.execute(
    sql`SELECT id,name FROM campus.library_subjects() WHERE active ORDER BY lower(name),id`,
  )
  return rows as { id: string; name: string }[]
}

export async function libraryItem(tx: Tx, key: string): Promise<LibraryItem> {
  await reader(tx)
  const id = validId.parse(key).toLowerCase()
  const [row] = (
    await tx.execute(sql`SELECT ${card},i.summary,i.subject_id AS "subjectId",i.link,i.body,i.cover_id AS "coverId",
      CASE WHEN f.id IS NOT NULL THEN jsonb_build_object('id',f.id,'name',f.name,'kind',f.kind,'bytes',f.bytes) END AS file,
      coalesce(r.place,'') AS place,campus.library_adder(i.id) AS "addedBy",i.created,i.version
    FROM campus.library_items i ${joins} WHERE i.id=${id}`)
  ).rows
  if (!row) throw missing()
  return row as unknown as LibraryItem
}

const wrongFile: Partial<Record<LibraryKind, string>> = {
  Book: 'A book is a PDF or EPUB file.',
  Document: 'A document is a PDF, image, text, Word, PowerPoint or Excel file.',
  Video: 'A video is an MP4 or WebM file.',
  Audio: 'Audio is an MP3 or WAV file.',
}
// A new file must be one this person uploaded. A kept file can belong to a colleague.
async function checkFile(
  tx: Tx,
  login: string,
  id: string,
  kept: boolean,
  kinds: string[],
  message: string,
) {
  const [file] = (
    await tx.execute(sql`SELECT kind,owner FROM campus.learning_files WHERE id=${id} AND ready`)
  ).rows
  if (!file || (!kept && file.owner !== login))
    throw invalid('A file did not finish uploading. Remove it and add it again.')
  if (!kinds.includes(String(file.kind))) throw invalid(message)
}

export async function saveLibraryItem(tx: Tx, input: unknown) {
  const { login, permissions: p } = await member(tx)
  if (!p.teach) throw denied()
  const c = libraryCommand.parse(input)
  const [old] = (
    await tx.execute(sql`SELECT version,file_id AS "fileId",cover_id AS "coverId",campus.edits_library(actor) AS edits,
      (kind,title,creator,summary,subject_id,first_grade,last_grade,file_id,link,body,cover_id,published)
       IS NOT DISTINCT FROM (${c.kind}::text,${c.title}::text,${c.creator}::text,${c.summary}::text,${c.subjectId}::uuid,
        ${c.firstGrade}::int,${c.lastGrade}::int,${c.fileId}::uuid,${c.link}::text,${c.body}::text,${c.coverId}::uuid,
        ${c.published}::boolean) AS same
      FROM campus.library_items WHERE id=${c.id}`)
  ).rows
  if (old && !old.edits) throw denied()
  // A repeated request that already went through.
  if (old?.same && [c.version, c.version + 1].includes(Number(old.version))) return { id: c.id }
  if (Number(old?.version ?? 0) !== c.version) throw conflict()
  if (c.fileId) {
    const kinds = libraryFiles[c.kind].map((x) => fileTypes[x as keyof typeof fileTypes])
    await checkFile(tx, login, c.fileId, old?.fileId === c.fileId, kinds, wrongFile[c.kind]!)
  }
  if (c.coverId)
    await checkFile(
      tx,
      login,
      c.coverId,
      old?.coverId === c.coverId,
      ['image/jpeg', 'image/png'],
      'A cover is a JPEG or PNG picture.',
    )
  if (c.subjectId) {
    const known = await tx.execute(
      sql`SELECT 1 FROM campus.library_subjects() WHERE id=${c.subjectId}`,
    )
    if (!known.rowCount) throw missing()
  }
  if (old) {
    const saved =
      await tx.execute(sql`UPDATE campus.library_items SET kind=${c.kind},title=${c.title},creator=${c.creator},
      summary=${c.summary},subject_id=${c.subjectId},first_grade=${c.firstGrade},last_grade=${c.lastGrade},
      file_id=${c.fileId},link=${c.link},body=${c.body},cover_id=${c.coverId},published=${c.published},version=version+1
      WHERE id=${c.id} AND version=${c.version}`)
    if (!saved.rowCount) throw conflict()
    return { id: c.id }
  }
  const [role] = (
    await tx.execute(sql`SELECT campus.has_role(
      ARRAY['Admin','ERP Admin','Moderator','Course Creator','Education User']) AS ok`)
  ).rows
  if (!role.ok) throw denied()
  const added =
    await tx.execute(sql`INSERT INTO campus.library_items(school_id,id,kind,title,creator,summary,subject_id,
      first_grade,last_grade,file_id,link,body,cover_id,published,actor)
    VALUES(campus.school_ctx(),${c.id},${c.kind},${c.title},${c.creator},${c.summary},${c.subjectId},
      ${c.firstGrade},${c.lastGrade},${c.fileId},${c.link},${c.body},${c.coverId},${c.published},campus.user_ctx())
    ON CONFLICT DO NOTHING`)
  if (!added.rowCount) throw conflict()
  return { id: c.id }
}

// The file goes later, when the daily cleaning finds that nothing uses it.
export async function removeLibraryItem(tx: Tx, key: string, input: unknown) {
  const item = await libraryItem(tx, key)
  const { version } = libraryRemoveCommand.parse(input)
  if (!item.edits) throw denied()
  const gone = await tx.execute(
    sql`DELETE FROM campus.library_items WHERE id=${item.id} AND version=${version}`,
  )
  if (!gone.rowCount) throw conflict()
  return { ok: true }
}

async function visible(tx: Tx, key: string) {
  await reader(tx)
  const id = validId.parse(key).toLowerCase()
  const found = await tx.execute(sql`SELECT 1 FROM campus.library_items WHERE id=${id}`)
  if (!found.rowCount) throw missing()
  return id
}
export async function keepLibraryPlace(tx: Tx, key: string, input: unknown) {
  const c = libraryPlaceCommand.parse(input)
  const id = await visible(tx, key)
  await tx.execute(sql`INSERT INTO campus.library_reads(school_id,item_id,login,place,percent)
    VALUES(campus.school_ctx(),${id},campus.user_ctx(),${c.place},${c.percent})
    ON CONFLICT(school_id,login,item_id) DO UPDATE SET place=excluded.place,percent=excluded.percent,opened=now()`)
  return { ok: true }
}
export async function saveForLater(tx: Tx, key: string, input: unknown) {
  const { saved } = librarySaveCommand.parse(input)
  const id = await visible(tx, key)
  await tx.execute(sql`INSERT INTO campus.library_reads(school_id,item_id,login,saved)
    VALUES(campus.school_ctx(),${id},campus.user_ctx(),${saved})
    ON CONFLICT(school_id,login,item_id) DO UPDATE SET saved=excluded.saved`)
  return { ok: true }
}
