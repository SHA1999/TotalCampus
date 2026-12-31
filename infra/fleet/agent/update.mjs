// Moves one server from one release to another without closing it. The driver does the work on the machine,
// see docker.mjs. The order of the steps is what keeps the school open, so it lives here, apart from Docker.
//
// The state is { slot, current, previous, schema: { migration, oldest }, retire, apps }, where `apps` are the
// ones that this school uses, or null for all. It is saved before traffic
// moves. After a crash the agent receives the same job again: if the state names the new release, only the
// rest is finished, and otherwise the slot that nobody uses is started afresh.

export const other = (slot) => (slot === 'blue' ? 'green' : 'blue')
export const empty = {
  slot: null,
  current: null,
  previous: null,
  schema: null,
  retire: null,
  apps: null,
}

const same = (a, b) => [...(a ?? [])].sort().join() === [...(b ?? [])].sort().join()

// Other apps for the school go the same way as an update, with the release that is there now.
export async function install({
  driver,
  store,
  release,
  kind,
  step,
  apps: wanted,
  registry,
  now = Date.now,
  linger = 900000,
}) {
  const before = store.read()
  const apps = wanted ?? before.apps ?? null
  // One rule for going forward and back. The portal checks it too, but it could be out of date.
  if (before.schema && release.migration < before.schema.oldest)
    throw Error(`${release.version} cannot work on the database as it is now.`)
  if (kind === 'Rollback' && !before.previous && before.current?.version !== release.version)
    throw Error('There is no earlier release on this server.')
  const already = before.current?.version === release.version
  if (already && same(apps, before.apps)) {
    await step('This release was already in place, so only the rest was finished')
    await turnTo(before, before)
    return before
  }
  const slot = other(before.slot)
  await step(`Fetching release ${release.version}`)
  await driver.fetch(release, registry)

  let { schema } = before
  if (!schema || release.migration > schema.migration) {
    if (before.current) {
      await step('Saving a copy of the database')
      await driver.backup()
    }
    await step('Changing the database')
    // All changes or none. The release that is open now goes on working on the database either way.
    await driver.migrate(release)
    schema = { migration: release.migration, oldest: release.oldest }
    store.write({ ...before, schema })
  }
  await driver.signIn(release)
  const kept = { ...before, schema }
  await step(`Starting the new release beside the old one, as ${slot}`)
  // An earlier update may have left a date to stop this slot. It is in use again.
  store.write({ ...kept, retire: null })
  try {
    await driver.start(slot, release, apps)
    await driver.check(slot, release)
  } catch (err) {
    await driver.stop(slot)
    throw err
  }
  const after = {
    slot,
    current: release,
    // With other apps the release stays, and so does the one to go back to.
    previous: already ? before.previous : before.current,
    apps,
    schema,
    retire: before.slot && { slot: before.slot, at: now() + linger },
  }
  await turnTo(after, kept)
  return after

  async function turnTo(next, old) {
    await step(`Sending everyone to ${next.slot}`)
    store.write(next)
    try {
      await driver.route(next)
      await driver.verify(release)
      await driver.work(release, next.apps)
    } catch (err) {
      // Finishing an interrupted update that turns out not to work: back to the release before it.
      const back = next === old ? { ...old, ...backFrom(old) } : { ...old, retire: null }
      if (back.current) {
        store.write(back)
        await driver.start(back.slot, back.current, back.apps, true)
        await driver.route(back)
        await driver.work(back.current, back.apps)
        await step(`Went back to ${back.current.version}`)
      }
      if (back.slot !== next.slot && (back.current || next !== old)) {
        store.write(back)
        await driver.stop(next.slot)
      }
      throw err
    }
  }
}
const backFrom = (state) =>
  state.previous && state.schema.oldest <= state.previous.migration
    ? { slot: other(state.slot), current: state.previous, previous: null, retire: null }
    : {}

// The old release stays for a while, for pages that people still have open, and then makes room.
export async function tidy({ driver, store, now = Date.now }) {
  const state = store.read()
  if (!state.retire || state.retire.at > now()) return
  const next = { ...state, retire: null }
  await driver.route(next)
  await driver.stop(state.retire.slot)
  store.write(next)
}
