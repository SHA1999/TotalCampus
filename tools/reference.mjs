// Writes the API and database reference into .local/reference: openapi.json, database.json and one page
// that shows both. It is made from the code and stays out of Git, so it never disagrees with it.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describeApi } from './reference-api.mjs'
import { describeDatabase } from './reference-database.mjs'

const root = resolve(import.meta.dirname, '..')
const out = resolve(process.env.TC_REFERENCE || join(root, '.local/reference'))
const swagger = dirname(createRequire(import.meta.url).resolve('swagger-ui-dist/package.json'))

const [{ document }, database] = await Promise.all([describeApi(), describeDatabase()])
const commit = spawnSync('git', ['log', '-1', '--format=%h, %cs'], { cwd: root, encoding: 'utf8' })
const made = commit.status === 0 ? `Code of ${commit.stdout.trim()}` : ''

const parts = {
  '/*SWAGGER_CSS*/': readFileSync(join(swagger, 'swagger-ui.css'), 'utf8'),
  '/*SWAGGER_JS*/': readFileSync(join(swagger, 'swagger-ui-bundle.js'), 'utf8')
    .replace(/<\/script/gi, '<\\/script')
    .replace(/\n\/\/# sourceMappingURL=.*$/m, ''),
  // Nothing inside the data can close the script element that holds it.
  '/*OPENAPI*/': JSON.stringify(document).replace(/</g, '\\u003c'),
  '/*DATABASE*/': JSON.stringify(database).replace(/</g, '\\u003c'),
  "/*MADE*/''": JSON.stringify(made),
}
let page = readFileSync(join(root, 'tools/reference.html'), 'utf8')
for (const [mark, text] of Object.entries(parts)) page = page.replace(mark, () => text)

mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'openapi.json'), JSON.stringify(document, null, 2) + '\n')
writeFileSync(join(out, 'database.json'), JSON.stringify(database, null, 2) + '\n')
writeFileSync(join(out, 'index.html'), page)
console.log('Open ' + pathToFileURL(join(out, 'index.html')).href)
