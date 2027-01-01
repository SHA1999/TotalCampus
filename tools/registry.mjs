// What `pnpm fleet` needs from an image registry: look, and put a release together from parts that are there
// already. It speaks the protocol that every registry has in common, see
// https://github.com/opencontainers/distribution-spec. Docker builds and stores the parts themselves.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const manifestType = 'application/vnd.oci.image.manifest.v1+json'
const configType = 'application/vnd.oci.image.config.v1+json'
const layerType = 'application/vnd.oci.image.layer.v1.tar+gzip'
const readable = [
  manifestType,
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
].join(', ')
const sha = (bytes) => 'sha256:' + createHash('sha256').update(bytes).digest('hex')

// The sign-in that `docker login` left on this computer, or nothing for a public image.
function savedLogin(host) {
  const file = join(process.env.DOCKER_CONFIG || join(homedir(), '.docker'), 'config.json')
  const { auths, credHelpers, credsStore } = existsSync(file)
    ? JSON.parse(readFileSync(file, 'utf8'))
    : {}
  if (auths?.[host]?.auth) return auths[host].auth
  const helper = credHelpers?.[host] ?? credsStore
  if (!helper) return null
  try {
    const said = execFileSync('docker-credential-' + helper, ['get'], {
      input: host,
      stdio: 'pipe',
    })
    const { Username, Secret } = JSON.parse(said)
    return Buffer.from(Username + ':' + Secret).toString('base64')
  } catch {
    return null
  }
}

// `target` is a registry and an image, such as ghcr.io/you/campusweave.
export function registry(target) {
  const [first, ...rest] = target.split('/')
  const named = rest.length && /[.:]|^localhost$/.test(first)
  const host = named ? first : 'registry-1.docker.io'
  const name = named ? rest.join('/') : rest.length ? target : 'library/' + target
  const near = /^(localhost|127\.0\.0\.1)(:|$)/.test(host)
  const base = `${near ? 'http' : 'https'}://${host}`
  const login = savedLogin(host)
  let permission = login ? 'Basic ' + login : null

  // The registry says where to get a pass the first time it refuses.
  async function pass(answer) {
    const said = answer.headers.get('www-authenticate') ?? ''
    if (!/^bearer /i.test(said)) return false
    const part = Object.fromEntries([...said.matchAll(/(\w+)="([^"]*)"/g)].map((m) => m.slice(1)))
    const url = new URL(part.realm)
    if (part.service) url.searchParams.set('service', part.service)
    url.searchParams.set('scope', `repository:${name}:${login ? 'pull,push' : 'pull'}`)
    const given = await fetch(url, login ? { headers: { Authorization: 'Basic ' + login } } : {})
    if (!given.ok) return false
    const { token, access_token } = await given.json()
    permission = 'Bearer ' + (token ?? access_token)
    return true
  }
  async function call(path, { allow = [], ...options } = {}) {
    const url = new URL(path, `${base}/v2/${name}/`)
    for (let attempt = 1; ; attempt++) {
      const answer = await fetch(url, {
        ...options,
        headers: { ...options.headers, ...(permission ? { Authorization: permission } : {}) },
        signal: AbortSignal.timeout(60000),
      }).catch((err) => err)
      if (answer.ok || allow.includes(answer.status)) return answer
      const busy = answer instanceof Error || answer.status === 429 || answer.status >= 500
      if (attempt < 4) {
        if (answer.status === 401 && (await pass(answer))) continue
        if (busy) {
          await new Promise((done) => setTimeout(done, attempt * 2000))
          continue
        }
      }
      const why = answer instanceof Error ? answer.message : answer.status
      throw Error(`The registry refused ${options.method ?? 'GET'} ${url.pathname}: ${why}`)
    }
  }
  const json = async (path) => JSON.parse(await (await call(path)).text())

  return {
    // The digest of a tag, or null when there is none.
    async find(tag) {
      const answer = await call('manifests/' + tag, {
        method: 'HEAD',
        headers: { Accept: readable },
        allow: [404],
      })
      return answer.status === 404 ? null : answer.headers.get('docker-content-digest')
    },
    // The layers and the settings of an image for Intel and AMD.
    async read(reference) {
      const look = async (ref) =>
        JSON.parse(await (await call('manifests/' + ref, { headers: { Accept: readable } })).text())
      let manifest = await look(reference)
      if (manifest.manifests) {
        const fits = manifest.manifests.find(
          ({ platform: p }) => p?.os === 'linux' && p.architecture === 'amd64',
        )
        if (!fits) throw Error(`${reference} is not for Intel and AMD.`)
        manifest = await look(fits.digest)
      }
      const config = await json('blobs/' + manifest.config.digest)
      if (config.rootfs.diff_ids.length !== manifest.layers.length)
        throw Error(`${reference} is damaged.`)
      return { layers: manifest.layers, config }
    },
    // Stores an image made of layers that are all in this registry. Only two small texts are sent.
    async store(tag, { layers, config }) {
      const text = Buffer.from(JSON.stringify(config))
      const digest = sha(text)
      const known = await call('blobs/' + digest, { method: 'HEAD', allow: [404] })
      if (known.status === 404) {
        const begun = await call('blobs/uploads/', { method: 'POST' })
        const to = new URL(begun.headers.get('location'), begun.url)
        to.searchParams.set('digest', digest)
        await call(to, {
          method: 'PUT',
          body: text,
          headers: { 'Content-Type': 'application/octet-stream' },
        })
      }
      const manifest = Buffer.from(
        JSON.stringify({
          schemaVersion: 2,
          mediaType: manifestType,
          config: { mediaType: configType, digest, size: text.length },
          layers: layers.map((l) => ({
            // Docker has its own name for the same kind of file.
            mediaType: /docker/.test(l.mediaType) ? layerType : l.mediaType,
            digest: l.digest,
            size: l.size,
          })),
        }),
      )
      await call('manifests/' + tag, {
        method: 'PUT',
        body: manifest,
        headers: { 'Content-Type': manifestType },
      })
      return sha(manifest)
    },
  }
}
