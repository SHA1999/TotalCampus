// The parts of a release. Each app is one, and so are the database changes, the shared code, the tools and the
// libraries. The name of a part says what it was made from, so a part that did not change is found in the
// registry and is neither built nor stored again. See docs/releases.md.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const dockerfile = 'infra/fleet/image/Dockerfile'
const sha = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

// Reads one commit, never the files on the disk, so the same commit gives the same names everywhere.
export function parts(commit = 'HEAD', node = '') {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 50e6 })
  const files = git('ls-tree', '-r', '-z', commit)
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const [, object, path] = /^(\S+ \S+ \S+)\t(.*)$/s.exec(line)
      return { path, object }
    })
  const read = (path) => git('show', `${commit}:${path}`)
  const json = (path) => JSON.parse(read(path))
  const inside = (folder) => files.filter((f) => f.path.startsWith(folder + '/'))
  // Database changes have a part of their own. Without this, one would also rebuild the API and the worker.
  const isSql = (f) => /^packages\/database\/(.*\/)?[^/]+\.sql$/.test(f.path)
  const names = (list) => list.map((f) => [f.path, f.object])
  const exactly = (...paths) => names(files.filter((f) => paths.includes(f.path)))
  const stages = Object.fromEntries(
    read(dockerfile)
      .split(/^(?=FROM )/m)
      .slice(1)
      .map((text) => [
        / AS (\w+)/.exec(text.split('\n')[0])?.[1] ?? 'release',
        text.replace(/^#.*\n/gm, '').trim(),
      ]),
  )
  const recipe = (...list) => list.map((name) => stages[name] ?? missing(name))

  const packages = {}
  for (const { path } of files)
    if (/^(apps|packages)\/[^/]+\/package\.json$/.test(path)) {
      const said = json(path)
      packages[said.name] = { folder: path.replace('/package.json', ''), ...said }
    }
  // A package and everything of ours that it is made from.
  const closure = (name, seen = new Set()) => {
    if (seen.has(name) || !packages[name]) return seen
    seen.add(name)
    const { dependencies, devDependencies } = packages[name]
    for (const other of Object.keys({ ...dependencies, ...devDependencies })) closure(other, seen)
    return seen
  }
  const sources = (list) =>
    [...list]
      .sort()
      .flatMap((name) => names(inside(packages[name].folder).filter((f) => !isSql(f))))
  // The other commands in package.json change often and do not end up in any app.
  const { scripts, ...rest } = json('package.json')
  const root = { ...rest, build: scripts.build }
  const shared = [
    root,
    exactly('pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.base.json', 'turbo.json'),
    recipe('source', 'built', 'part'),
  ]
  const libraries = Object.values(packages)
    .map(({ name, dependencies, optionalDependencies }) => [
      name,
      dependencies,
      optionalDependencies,
    ])
    .sort()
  // The pages first, then what runs without them.
  const order = (p) => Number(['apps/api', 'apps/worker'].includes(p.folder))
  const apps = Object.values(packages)
    .filter((p) => p.folder.startsWith('apps/') && p.name !== '@campus/mobile')
    .sort((a, b) => order(a) - order(b) || (a.folder < b.folder ? -1 : 1))
  const ours = Object.keys(packages).filter((name) => packages[name].folder.startsWith('packages/'))

  // In the order in which they lie on each other. A server unpacks a part that changed and all above it again, and
  // an older Docker also fetches them again, so what changes least comes first.
  return [
    { part: 'base', from: [node, recipe('base')] },
    { part: 'copies', from: recipe('copies', 'backups') },
    {
      part: 'modules',
      from: [
        root,
        libraries,
        exactly('pnpm-lock.yaml', 'pnpm-workspace.yaml'),
        recipe('source', 'modules', 'libraries'),
      ],
    },
    {
      part: 'tools',
      from: [
        names([...inside('tools'), ...inside('infra')].filter((f) => f.path !== dockerfile)),
        exactly(
          'package.json',
          'pnpm-lock.yaml',
          'pnpm-workspace.yaml',
          'apps/mobile/package.json',
        ),
        recipe('source', 'built', 'part'),
      ],
    },
    ...apps.map(({ name, folder }) => ({
      part: folder.slice('apps/'.length),
      from: [shared, sources(closure(name))],
      build: [`--filter=${name}...`],
    })),
    {
      part: 'packages',
      from: [shared, sources(ours)],
      build: ours.map((name) => '--filter=' + name),
    },
    {
      part: 'database',
      from: [names(files.filter(isSql)), recipe('source', 'built', 'part')],
    },
  ].map(({ part, from, build = [] }) => ({ part, tag: `${part}-${sha(from).slice(0, 16)}`, build }))
}
const missing = (name) => {
  throw Error(`The Dockerfile has no stage ${name}.`)
}

// The owner portal is for the company that runs CampusWeave, so a school's image does not hold it.
export const forSchools = (list) => list.filter((p) => p.part !== 'platform')
export const companyTag = (version) => version + '-company'

// One image out of several that are in the registry: the settings of the first, and the files of all in this
// order. Nothing is built and no files are sent, and the same parts always give the same image.
export function joined(images, { env, labels, created }) {
  const [{ config: first }] = images
  return {
    layers: images.flatMap((i) => i.layers),
    config: {
      architecture: first.architecture,
      os: first.os,
      created,
      config: {
        ...first.config,
        Env: [...first.config.Env, ...Object.entries(env).map(([k, v]) => `${k}=${v}`)],
        Labels: labels,
      },
      rootfs: { type: 'layers', diff_ids: images.flatMap((i) => i.config.rootfs.diff_ids) },
    },
  }
}

// What a registry does not need any more. `versions` are its images with their tags and the time of their last
// change. Everything stays for a week, so that a build that is under way is never cut short. An image without a
// tag can belong to one that has a tag, so it stays too, like a tag that is neither a release nor a part.
export async function surplus(versions, { needed, partsOf, keep = 6, now = Date.now() }) {
  const semver = /^\d+\.\d+\.\d+$/
  const order = (tag) => tag.split('.').map(Number)
  const releases = versions
    .flatMap((x) => x.tags)
    .filter((tag) => semver.test(tag))
    .sort((a, b) => {
      const [x, y] = [order(a), order(b)]
      const at = x.findIndex((n, i) => n !== y[i])
      return at < 0 ? 0 : y[at] - x[at]
    })
    .slice(0, keep)
  const there = new Set(versions.flatMap((x) => x.tags))
  const images = [...releases, ...releases.map(companyTag).filter((tag) => there.has(tag))]
  const stay = new Set([...images, ...needed])
  for (const tag of images) for (const part of await partsOf(tag)) stay.add(part)
  const ours = (tag) => /^\d+\.\d+\.\d+(-company)?$/.test(tag) || /^[a-z]+-[0-9a-f]{16}$/.test(tag)
  return versions.filter(
    (x) =>
      now - x.changed > 7 * 86400000 &&
      x.tags.length > 0 &&
      x.tags.every((tag) => ours(tag) && !stay.has(tag)),
  )
}
