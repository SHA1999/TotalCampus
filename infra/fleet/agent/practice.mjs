// A driver that only pretends, for trying the owner portal and for tests. It installs nothing. A release
// whose notes say "fails its checks" does not start, and one that says "unwell later" goes wrong afterwards.
import { setTimeout as wait } from 'node:timers/promises'

export function practice({ pace = 0, log = [] } = {}) {
  const act = async (name, ...rest) => {
    log.push([name, ...rest])
    await wait(pace)
  }
  let open
  let backupAt = null
  let copies = { revision: null, last: null, until: null, tested: null, problem: '' }
  return {
    log,
    fetch: (r) => act('fetch', r.version),
    async backup() {
      await act('backup')
      backupAt = new Date().toISOString()
    },
    migrate: (r) => act('migrate', r.migration),
    signIn: () => act('signIn'),
    start: (slot, r, apps) => act('start', slot, r.version, apps ?? null),
    files: ({ bucket }) => act('files', bucket),
    async keep({ revision, settings }) {
      await act('keep', settings?.bucket ?? null)
      copies = { ...copies, revision, last: null, until: null, tested: null }
    },
    async tend() {
      if (!copies.revision || copies.last) return
      const now = new Date().toISOString()
      copies = { ...copies, last: now, until: now, tested: now }
    },
    async school({ id }) {
      await act('school', id)
      return { login: 'staff-' + id, password: 'made-up-for-practice' }
    },
    async check(slot, r) {
      await act('check', slot, r.version)
      if (/fails its checks/.test(r.notes))
        throw Error('The new release did not pass its checks. The old one stayed open.')
    },
    async route(state) {
      open = state.current
      await act('route', state.slot)
    },
    verify: (r) => act('verify', r.version),
    work: (r) => act('work', r.version),
    stop: (slot) => act('stop', slot),
    prune: (list) => act('prune', ...list.map((r) => r.version)),
    async health() {
      const ok = !/unwell later/.test(open?.notes ?? '')
      return {
        checks: [
          { name: 'Web pages', ok },
          { name: 'Database', ok: true },
          { name: 'Background work', ok: true },
        ],
        diskFree: 64,
        memoryFree: 3100,
        backupAt,
        copies,
      }
    },
  }
}
