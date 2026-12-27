// Puts a .br and a .gz copy beside each built script, style and picture of the web apps, once after a
// build. Caddy sends these copies. See infra/caddy/static.caddy.
import { existsSync } from 'node:fs'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import zlib from 'node:zlib'

const [brotli, gzip] = [promisify(zlib.brotliCompress), promisify(zlib.gzip)]
const root = join(import.meta.dirname, '..', 'apps')
const files = []
for (const app of await readdir(root)) {
  const folder = join(root, app, '.next', 'static')
  if (!existsSync(folder)) continue
  for (const x of await readdir(folder, { recursive: true }))
    if (/\.(js|css|svg|json|txt|map)$/.test(x)) files.push(join(folder, x))
}
let [before, after] = [0, 0]
const work = async () => {
  for (let file = files.pop(); file; file = files.pop()) {
    const plain = await readFile(file)
    const [br, gz] = await Promise.all([brotli(plain), gzip(plain, { level: 9 })])
    await Promise.all([writeFile(file + '.br', br), writeFile(file + '.gz', gz)])
    before += plain.length
    after += br.length
  }
}
const mb = (bytes) => (bytes / 1e6).toFixed(1) + ' MB'
await Promise.all([work(), work()])
console.log(
  before ? `${mb(before)} of files, ${mb(after)} compressed` : 'Build the web apps first.',
)
