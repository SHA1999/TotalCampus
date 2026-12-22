import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { epubOf, pdfOf } from '../tools/learning-demo.mjs'

const mib = 1024 * 1024
const jpeg = Buffer.concat([Buffer.from('ffd8ffe000104a464946', 'hex'), Buffer.alloc(40)])

// Books, documents, videos and articles that students open outside a course.
export async function libraryTests({ t, call, ok, fails, db, scoped, sql, url, schools, clean }) {
  const upload = async (token, name, bytes) => {
    const id = randomUUID()
    const { parts } = await ok(call('learning/files', token, { id, name, bytes: bytes.length }))
    for (let i = 0; i < parts; i++) {
      const res = await fetch(`${url}/learning/files/${id}/parts/${i}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', Authorization: 'Bearer ' + token },
        body: bytes.subarray(i * 4 * mib, (i + 1) * 4 * mib),
      })
      await ok(res.json().then((data) => ({ status: res.status, data })))
    }
    return id
  }
  const [maple] = schools
  const id = randomUUID()
  const book = (s, fields = {}) => ({
    id,
    kind: 'Book',
    title: 'The Shadow Team',
    creator: 'Leela Menon',
    summary: 'A story about light.',
    subjectId: s.subject,
    firstGrade: s.section.grade,
    lastGrade: s.section.grade,
    fileId: s.epub,
    link: '',
    body: '',
    coverId: null,
    published: false,
    version: 0,
    ...fields,
  })
  const article = (fields = {}) =>
    book(maple, {
      id: randomUUID(),
      kind: 'Article',
      subjectId: null,
      fileId: null,
      body: 'Read one section at a time.',
      published: true,
      ...fields,
    })
  const titles = async (token, query = '') =>
    (await ok(call('library' + query, token))).rows.map((x) => x.title)

  await t.test('Teachers add library items and families see the published ones', async () => {
    for (const s of schools) {
      const text = epubOf('The Shadow Team', 'Leela Menon', [['One', '<p>Dark.</p>']])
      s.epub = await upload(s.teacher, 'Shadow.epub', text)
      s.cover = await upload(s.teacher, 'Cover.jpg', jpeg)
      for (const token of [s.pupil, s.parent, s.evaluator])
        await fails(403, call('library', token, article()))
      await fails(400, call('library', s.teacher, book(s, { link: 'https://example.com/a' })))
      await fails(400, call('library', s.teacher, book(s, { fileId: null })), /Add a file/)
      await fails(400, call('library', s.teacher, book(s, { fileId: null, link: 'http://a.com' })))
      await fails(400, call('library', s.teacher, book(s, { firstGrade: 12, lastGrade: 1 })))
      await fails(400, call('library', s.teacher, book(s, { school: 'cedar' })))
      await fails(400, call('library', s.teacher, book(s, { kind: 'Video' })), /MP4/)
      await fails(400, call('library', s.teacher, book(s, { coverId: s.epub })), /JPEG/)
      await fails(404, call('library', s.teacher, book(s, { subjectId: randomUUID() })))
      // The same request twice adds one item, and somebody else's file cannot be used.
      await fails(400, call('library', s.creator, book(s)), /did not finish/)
      for (let i = 0; i < 2; i++) await ok(call('library', s.teacher, book(s)))
      await fails(409, call('library', s.teacher, book(s, { title: 'Another' })))

      // A draft is for the people who can edit it.
      assert.deepEqual(await titles(s.teacher), ['The Shadow Team'])
      assert.deepEqual(await titles(s.creator), ['The Shadow Team'])
      for (const token of [s.outsider, s.evaluator, s.pupil, s.parent]) {
        assert.deepEqual(await titles(token), [])
        await fails(404, call('library/' + id, token))
        await fails(404, call('learning/files/' + s.epub, token))
        await fails(404, call(`library/${id}/saved`, token, { saved: true }))
      }
      const open = book(s, { published: true, coverId: s.cover, version: 1 })
      await fails(403, call('library', s.pupil, open))
      await ok(call('library', s.teacher, open))
      await fails(403, call('library', s.outsider, { ...open, title: 'Mine', version: 2 }))
      // A colleague who may edit keeps the file without owning it.
      await ok(call('library', s.creator, { ...open, summary: 'About light.', version: 2 }))
      await fails(409, call('library', s.teacher, { ...open, title: 'Old copy', version: 2 }))

      for (const token of [s.pupil, s.parent, s.outsider]) {
        const item = await ok(call('library/' + id, token))
        assert.deepEqual(
          [item.subject, item.edits, item.addedBy, item.file.kind],
          ['Learning Science', false, s.login + ' name', 'application/epub+zip'],
        )
        const cover = await fetch(`${url}/${item.cover}`)
        assert.equal(cover.headers.get('content-type'), 'image/jpeg')
        const { path } = await ok(call('learning/files/' + s.epub, token))
        const file = await fetch(`${url}/${path}`)
        assert.match(file.headers.get('content-disposition'), /^attachment/)
        assert.ok(text.equals(Buffer.from(await file.arrayBuffer())))
        // Attachment access must not leak the owner's sign-in name.
        assert.ok(!JSON.stringify(item).includes('"' + s.login + '"'))
      }
      // A family filters by its own child only.
      assert.deepEqual(await titles(s.parent, '?student=' + s.child.studentId), ['The Shadow Team'])
      await fails(404, call('library?student=' + s.other.studentId, s.parent))
    }
  })

  await t.test('The library filters, sorts and pages', async () => {
    const s = maple
    const { grade } = s.section
    const later = grade === 12 ? 11 : 12
    const added = [
      article({ title: 'Algebra 100% explained', firstGrade: 1, lastGrade: 12 }),
      article({ title: 'zebra facts', creator: 'Farhan' }),
      article({ title: 'Other class', firstGrade: later, lastGrade: later }),
      book(s, {
        id: randomUUID(),
        kind: 'Video',
        title: 'Light film',
        fileId: null,
        link: 'https://youtu.be/dQw4w9WgXcQ',
        published: true,
      }),
    ]
    for (const x of added) await ok(call('library', s.teacher, x))
    assert.deepEqual(await titles(s.pupil), [
      'Light film',
      'zebra facts',
      'Algebra 100% explained',
      'The Shadow Team',
    ])
    assert.deepEqual(await titles(s.pupil, '?sort=title&size=2&page=1'), [
      'The Shadow Team',
      'zebra facts',
    ])
    assert.equal((await ok(call('library?size=1', s.pupil))).total, 4)
    assert.deepEqual(await titles(s.pupil, '?kind=Video'), ['Light film'])
    assert.deepEqual(await titles(s.pupil, '?q=farhan'), ['zebra facts'])
    assert.deepEqual(await titles(s.pupil, '?q=0%25'), ['Algebra 100% explained'])
    assert.equal((await titles(s.pupil, '?subject=' + s.subject)).length, 2)
    assert.ok((await titles(s.teacher, '?grade=' + later)).includes('Other class'))
    await fails(404, call('library/' + added[2].id, s.pupil))
    await fails(400, call('library?size=500', s.pupil))
    await fails(400, call('library?kind=Poster', s.pupil))
    const { subjects } = await ok(call('library', s.pupil))
    assert.deepEqual(subjects, [{ id: s.subject, name: 'Learning Science' }])

    // Each person has their own place and their own saved items.
    await ok(call(`library/${id}/place`, s.pupil, { place: '0:400', percent: 40 }))
    await ok(call(`library/${id}/saved`, s.pupil, { saved: true }))
    await fails(400, call(`library/${id}/place`, s.pupil, { place: '', percent: 101 }))
    assert.deepEqual(await titles(s.pupil, '?shelf=started'), ['The Shadow Team'])
    assert.deepEqual(await titles(s.pupil, '?shelf=saved'), ['The Shadow Team'])
    const mine = await ok(call('library/' + id, s.pupil))
    assert.deepEqual([mine.place, mine.percent, mine.saved], ['0:400', 40, true])
    const theirs = await ok(call('library/' + id, s.parent))
    assert.deepEqual([theirs.place, theirs.percent, theirs.saved], ['', 0, false])
    assert.deepEqual(await titles(schools[1].pupil), ['The Shadow Team'])
  })

  await t.test('A PDF reader gets a whole range that crosses two stored parts', async () => {
    const s = maple
    const start = pdfOf([['Long book']])
    const long = Buffer.concat([start, Buffer.alloc(5 * mib, 37)])
    const file = await upload(s.teacher, 'Long.pdf', long)
    const { path } = await ok(call('learning/files/' + file, s.teacher))
    const [from, to] = [4 * mib - 100, 4 * mib + 99]
    const part = await fetch(`${url}/${path}`, { headers: { Range: `bytes=${from}-${to}` } })
    assert.equal(part.status, 206)
    assert.equal(part.headers.get('content-range'), `bytes ${from}-${to}/${long.length}`)
    assert.ok(long.subarray(from, to + 1).equals(Buffer.from(await part.arrayBuffer())))
  })

  await t.test('Library files outlive the daily cleaning until the item is deleted', async () => {
    const owner = new pg.Client({
      host: '127.0.0.1',
      port: Number(process.env.TC_DB_PORT),
      database: JSON.parse(readFileSync(join(process.env.TC_HOME, 'api.json'))).database,
      user: 'tc_owner',
      password: readFileSync(join(process.env.TC_HOME, 'owner.key'), 'utf8').trim(),
    })
    await owner.connect()
    try {
      const files = [schools.flatMap((s) => [s.epub, s.cover])]
      const { rowCount } = await owner.query(
        `UPDATE campus.learning_files SET created=now()-interval '2 days' WHERE id=ANY($1)`,
        files,
      )
      assert.equal(rowCount, 4)
    } finally {
      await owner.end()
    }
    for (const s of schools) {
      await clean(s.school)
      await ok(call('learning/files/' + s.epub, s.pupil))
      const raw = (user, query) => scoped(db, { school: s.school, user }, (tx) => tx.execute(query))
      const hidden = sql`SELECT * FROM campus.library_reads WHERE item_id=${id}`
      assert.equal((await raw('lmsparent', hidden)).rows.length, 0)
      const forged = sql`INSERT INTO campus.library_reads(school_id,item_id,login)
        VALUES(${s.school},${id},'lmspupil')`
      await assert.rejects(raw('lmsparent', forged))

      await fails(403, call(`library/${id}/remove`, s.pupil, { version: 3 }))
      await fails(403, call(`library/${id}/remove`, s.outsider, { version: 3 }))
      await fails(409, call(`library/${id}/remove`, s.teacher, { version: 1 }))
      await ok(call(`library/${id}/remove`, s.teacher, { version: 3 }))
      await fails(404, call('library/' + id, s.pupil))
      await fails(404, call('learning/files/' + s.epub, s.pupil))
      await clean(s.school)
      await fails(404, call('learning/files/' + s.epub, s.teacher))
    }
  })
}
