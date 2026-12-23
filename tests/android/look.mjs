import { globSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const sharp = require(process.cwd() + '/' + globSync('node_modules/.pnpm/sharp@*/node_modules/sharp')[0])
for (const f of readdirSync('.local/android').filter((x) => x.endsWith('.png')).sort()) {
  const b = await sharp('.local/android/' + f).resize(360).jpeg({ quality: 60 }).toBuffer()
  console.log('LOOK ' + f + ' ' + b.toString('base64'))
}
