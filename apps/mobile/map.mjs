// Puts the map library next to the map page, so nothing is loaded from another company's server.
import { copyFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'

const from = dirname(createRequire(import.meta.url).resolve('maplibre-gl/dist/maplibre-gl.js'))
const to = new URL('public/map/lib/', import.meta.url)
mkdirSync(to, { recursive: true })
for (const file of ['maplibre-gl.js', 'maplibre-gl.css', 'LICENSE.txt'])
  copyFileSync(from + '/' + file, new URL(file, to))
