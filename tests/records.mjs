import assert from 'node:assert/strict'

// Everything a member can see, collected from the paged lists. The app never asks for this much at once.
export async function readAll(call, token) {
  const get = async (path) => {
    const { status, data } = await call(path, token)
    assert.equal(status, 200, path.slice(0, 80) + ' ' + JSON.stringify(data))
    return data
  }
  // A list can ask for a page at a time. Every page has to add up to the total.
  const pages = async (path, size, read) => {
    const rows = []
    for (let page = 0; ; page++) {
      const answer = await get(
        path + (path.includes('?') ? '&' : '?') + `page=${page}&size=${size}`,
      )
      const part = read(answer)
      rows.push(...part)
      if (!part.length || rows.length >= answer.total) {
        assert.equal(rows.length, answer.total, path)
        return rows
      }
    }
  }
  const { status, data: workspace } = await call('workspace', token)
  if (status !== 200) return workspace
  const { permissions: p } = workspace
  const all = { ...workspace, enquiries: [], students: [], crm: { ...workspace.crm } }
  const lists = ['deals', 'tasks', 'log', 'media', 'visits', 'runs', 'assignments']
  for (const key of ['contacts', 'duplicates', ...lists]) all.crm[key] = []
  if (p.roster || p.fees || p.lessons) all.students = await pages('students', 200, (x) => x.rows)
  if (!p.crmRead) return all
  all.enquiries = await pages('leads', 200, (x) => x.rows)
  all.crm.contacts = await pages('crm/records?view=people', 500, (x) => x.contacts)
  all.crm.duplicates = (await get('crm/records?view=duplicates')).duplicates
  for (let i = 0; i < all.enquiries.length; i += 100) {
    const ids = all.enquiries.slice(i, i + 100).map((e) => e.id)
    const part = await get('crm/records?view=leads&leads=' + ids.join(','))
    for (const key of lists)
      all.crm[key].push(...part[key].filter((row) => !row.lead || ids.includes(row.lead)))
  }
  const newest = (a, b) => b.created.localeCompare(a.created)
  all.crm.log.sort(newest)
  all.crm.media.sort(newest)
  all.crm.assignments.sort(newest)
  return all
}
