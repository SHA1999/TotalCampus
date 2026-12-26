// Draws the pictures used in emails from the phone app's art. Run it after changing that art:
//   CHROMIUM_PATH=/path/to/chrome node tools/email-art.mjs
// Mail apps do not show SVG, so each picture is saved as a PNG at twice its size.
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const drawing = (name) => readFileSync('apps/mobile/assets/art/' + name + '.svg', 'utf8')
// An absence is not something to tick off, so that picture carries an exclamation mark instead.
const absence = drawing('attendance').replace('M43.5 47.5l3.2 3.2 6-6.4', 'M48 41.5v6M48 52v.1')
const art = (name) => (name === 'absence' ? absence : drawing(name))
// Gradients share ids between files, so each drawing is loaded as its own image.
const image = (name, style) =>
  `<img src="data:image/svg+xml;base64,${Buffer.from(art(name)).toString('base64')}" style="${style}">`
const icons = {
  form: 'homework',
  fees: 'fees',
  absence: 'absence',
  leave: 'leave',
  results: 'results',
  notices: 'notices',
  messages: 'messages',
  bus: 'bus',
  arrival: 'arrival',
}
const cloud = (x, y, size) =>
  `<path transform="translate(${x} ${y}) scale(${size})" d="M0 14a8 8 0 0 1 8-8a11 11 0 0 1 20-2a8 8 0 0 1 10 10z" fill="#fff" opacity=".9"/>`
const tree = (x, y, r, fill) =>
  `<path d="M${x} ${y}v${r * 1.7}" stroke="#0A4532" stroke-width="3"/><circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`
const scene = `<div style="position:relative;width:600px;height:170px;background:#0F6B4D;overflow:hidden">
<svg width="600" height="170" style="position:absolute;inset:0">${cloud(70, 34, 1)}${cloud(250, 14, 0.75)}
<path d="M0 170V128C110 84 210 96 330 104S520 72 600 88V170z" fill="#AFE3CC"/>
${tree(52, 104, 15, '#6AC39C')}${tree(84, 100, 11, '#15875F')}${tree(300, 92, 12, '#6AC39C')}</svg>
<div style="position:absolute;right:0;top:0;width:210px;height:170px;overflow:hidden">${image('opening-school', 'width:210px;height:170px')}</div>
<svg width="600" height="170" style="position:absolute;inset:0"><path d="M0 170V146C150 128 300 156 600 134V170z" fill="#2F9A72"/></svg>
${image('opening-bus', 'position:absolute;left:150px;bottom:-6px;width:150px')}</div>`

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const page = await browser.newPage({ deviceScaleFactor: 2 })
async function save(name, html, width, height) {
  await page.setViewportSize({ width, height })
  await page.setContent(`<body style="margin:0">${html}</body>`)
  const png = await page.screenshot({ omitBackground: true })
  writeFileSync('packages/domain/email-art/' + name + '.png', png)
  console.log(name, png.length)
}
await save('school', scene, 600, 170)
for (const [name, file] of Object.entries(icons))
  await save(name, image(file, 'display:block;width:96px;height:96px'), 96, 96)
await browser.close()
