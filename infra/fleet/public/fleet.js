const $ = (id) => document.getElementById(id)
const dialog = document.querySelector('dialog')
const escapeHtml = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icons = [
  'M3 21h18M5 21V8l7-5 7 5v13M10 21v-6h4v6M12 9v1',
  'M4 16h5v5H4zM15 16h5v5h-5zM10 3h4v5h-4zM12 8v4M6 16v-4h12v4',
  'M2 12h5l4-9 4 18 3-9h4',
  'M12 3v13m-6-7 6-6 6 6M4 16v5h16v-5',
]
let state,
  target,
  action,
  busy = false

function notice(message, error = false) {
  $('notice').textContent = message
  $('notice').classList.toggle('error', error)
}

function render() {
  document.querySelector('.demo').textContent = 'Local demo · ' + state.backend
  const { schools, events, releases } = state
  const totals = [
    ['Schools', schools.length],
    ['Branches', schools.reduce((n, s) => n + s.branches, 0)],
    ['Online', schools.filter((s) => s.health === 'Online').length],
    ['Latest release', 'v' + releases.at(-1)],
  ]
  $('summary').innerHTML = totals
    .map(
      ([label, value], i) =>
        `<div class="metric"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${icons[i]}"/></svg><div>${label}<b>${escapeHtml(value)}</b></div></div>`,
    )
    .join('')
  $('events').innerHTML =
    events
      .map((e) => {
        const date = new Date(e.time)
        const school = schools.find((s) => s.id === e.school)?.name || e.school
        return `<details><summary><strong>${escapeHtml(school)}</strong> ${escapeHtml(e.action)} ${e.version ? 'v' + escapeHtml(e.version) : ''} · ${escapeHtml(e.status)}<time>${escapeHtml(isNaN(date) ? e.time : date.toLocaleString())}</time></summary><ol>${e.steps.map((step) => '<li>' + escapeHtml(step) + '</li>').join('')}</ol></details>`
      })
      .join('') || '<p class="empty">No activity yet. Deploy a release to see its steps here.</p>'
  renderSchools()
}

function renderSchools() {
  if (!state) return
  const query = $('search').value.trim().toLowerCase()
  const filter = $('filter').value
  const visible = state.schools.filter(
    (s) =>
      (!filter || s.health === filter) &&
      [s.name, s.domain, s.id].some((x) => x.toLowerCase().includes(query)),
  )
  $('empty').hidden = visible.length > 0
  $('rows').innerHTML = visible
    .map((s) => {
      const initials = s.name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0])
        .join('')
        .toUpperCase()
      const name = escapeHtml(s.name)
      return `<tr>
<td><div class="school"><span class="initials" aria-hidden="true">${escapeHtml(initials)}</span><div><strong>${name}</strong><div class="sub">${escapeHtml(s.domain)}</div></div></div></td>
<td data-label="Branches">${escapeHtml(s.branches)}</td>
<td data-label="Health"><span class="status ${escapeHtml(s.health.toLowerCase())}">${escapeHtml(s.health)}</span></td>
<td data-label="Release">${s.version ? 'v' + escapeHtml(s.version) : '—'}</td>
<td data-label="Active slot">${s.active ? '<span class="slot ' + escapeHtml(s.active) + '">' + escapeHtml(s.active) + '</span>' : '—'}</td>
<td><div class="actions"><button data-id="${escapeHtml(s.id)}" data-action="deploy" aria-label="Deploy to ${name}">Deploy</button>
<button data-id="${escapeHtml(s.id)}" data-action="rollback" aria-label="Roll back ${name}" ${s.previous ? '' : 'disabled title="No previous release"'}>Roll back</button></div></td></tr>`
    })
    .join('')
}

async function api(url, options) {
  const response = await fetch(url, options)
  const data = await response.json()
  if (!response.ok || data.error) throw new Error(data.error || 'Request failed')
  return data
}
async function refresh(message = '') {
  $('refresh').disabled = true
  try {
    state = await api('/api/state')
    render()
    $('add').disabled = false
    notice(message)
  } catch (error) {
    notice([message, 'Could not refresh fleet.', error.message].join(' '), true)
  } finally {
    $('refresh').disabled = false
  }
}

function show(kind, school) {
  target = school
  action = kind
  $('failure').textContent = ''
  $('apply').textContent = { add: 'Add school', deploy: 'Deploy', rollback: 'Roll back' }[action]
  $('title').textContent = {
    add: 'Add school',
    deploy: 'Deploy release',
    rollback: 'Roll back release',
  }[action]
  if (action === 'add') {
    $('fields').innerHTML = `
<label>School name<input name="name" required maxlength="80" placeholder="West Hill School"></label>
<label>School ID<input name="id" required maxlength="32" pattern="[a-z0-9]+(?:-+[a-z0-9]+)*" title="Use lowercase letters and numbers with optional hyphens between them." placeholder="west-hill"></label>
<label>Demo domain (.test)<input name="domain" required maxlength="253" pattern=".+[.]test" placeholder="west-hill.test"></label>
<label>Branches<input name="branches" type="number" required min="1" max="10000" value="1"></label>`
  } else {
    const current = school.version ? 'v' + escapeHtml(school.version) : 'No release'
    $('fields').innerHTML =
      `<p><strong>${escapeHtml(school.name)}</strong> · ${current}</p>` +
      (action === 'deploy'
        ? `<label>Target release<select required name="version">${school.health === 'Online' && school.version === state.releases.at(-1) ? '<option value="">Choose an earlier release</option>' : ''}${[
            ...state.releases,
          ]
            .reverse()
            .map(
              (v) =>
                `<option value="${escapeHtml(v)}" ${v === school.version && school.health === 'Online' ? 'disabled' : ''}>v${escapeHtml(v)}</option>`,
            )
            .join(
              '',
            )}</select></label><p>Traffic will switch after the new release passes its health check.</p>`
        : `<p>Switch local traffic back to v${escapeHtml(school.previous)}? This affects only this school.</p>`)
  }
  dialog.showModal()
}

$('rows').onclick = (e) => {
  const button = e.target.closest('button')
  if (button && !busy)
    show(
      button.dataset.action,
      state.schools.find((s) => s.id === button.dataset.id),
    )
}
$('add').onclick = () => show('add')
$('filter').onchange = renderSchools
$('search').oninput = renderSchools
$('refresh').onclick = () => refresh()
$('cancel').onclick = () => dialog.close()
dialog.oncancel = (e) => {
  if (busy) e.preventDefault()
}
$('operation').onsubmit = async (e) => {
  e.preventDefault()
  if (busy) return
  busy = true
  $('apply').disabled = $('cancel').disabled = true
  const title = $('apply').textContent
  $('apply').textContent = 'Working…'
  $('failure').textContent = ''
  const data = Object.fromEntries(new FormData(e.currentTarget))
  let url = '/api/schools'
  if (action === 'add') data.branches = Number(data.branches)
  else {
    url += '/' + encodeURIComponent(target.id) + '/' + action
    data.expected = target.version
  }
  try {
    await api(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': state.csrf },
      body: JSON.stringify(data),
    })
    dialog.close()
    $('search').value = $('filter').value = ''
    await refresh(
      { add: 'School added.', deploy: 'Release deployed.', rollback: 'Rollback complete.' }[action],
    )
  } catch (error) {
    $('failure').textContent = error.message
    await refresh()
  } finally {
    busy = false
    $('apply').textContent = title
    $('apply').disabled = $('cancel').disabled = false
  }
}
refresh()
