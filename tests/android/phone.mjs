// Uses an Android phone the way a person does: finds words on the screen, taps and types.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

// A phone that stopped answering must not hold the test for ever.
const limits = { maxBuffer: 64 * 1024 * 1024, timeout: 120_000 }
export const adb = (...args) =>
  execFileSync('adb', args, { ...limits, encoding: 'utf8', stdio: 'pipe' })
export const quiet = (...args) => {
  try {
    return adb(...args)
  } catch (err) {
    return String(err.stdout ?? '') + String(err.stderr ?? '')
  }
}

const plain = (text) =>
  text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replaceAll('&quot;', '"')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')

// Everything on the screen that has words, with its place.
export function read() {
  const said = quiet('shell', 'uiautomator', 'dump', '/data/local/tmp/screen.xml')
  if (!/dumped/i.test(said)) return []
  return [...quiet('shell', 'cat', '/data/local/tmp/screen.xml').matchAll(/<node [^>]*>/g)].map(
    ([node]) => {
      const get = (name) => plain(node.match(new RegExp(` ${name}="([^"]*)"`))?.[1] ?? '')
      const [left, top, right, bottom] = get('bounds').match(/\d+/g).map(Number)
      return {
        words: [get('text'), get('content-desc')].filter(Boolean),
        label: get('content-desc'),
        kind: get('class').split('.').pop(),
        checked: get('checked') === 'true',
        focused: get('focused') === 'true',
        x: Math.round((left + right) / 2),
        y: Math.round((top + bottom) / 2),
        top,
        height: bottom - top,
      }
    },
  )
}
export const fits = (node, wanted) =>
  node.height > 0 &&
  node.words.some((x) => (typeof wanted === 'string' ? x === wanted : wanted.test(x)))

export async function see(wanted, { seconds = 45, kind } = {}) {
  const end = Date.now() + seconds * 1000
  let screen = []
  while (Date.now() < end) {
    screen = read()
    // A slow emulator can say that its own launcher stopped answering. That is not the app.
    const wait = screen.find((x) => fits(x, 'Wait'))
    if (wait && screen.some((x) => fits(x, /^(Pixel Launcher|System UI) isn.t responding$/)))
      adb('shell', 'input', 'tap', wait.x, wait.y)
    const found = screen.find((x) => fits(x, wanted) && (!kind || x.kind === kind))
    if (found) return found
    await delay(400)
  }
  const words = screen.flatMap((x) => x.words).join(' | ')
  throw Error(`"${wanted}" did not appear. On the screen: ${words}`)
}
export async function gone(wanted, seconds = 20) {
  const end = Date.now() + seconds * 1000
  while (Date.now() < end) {
    const screen = read()
    if (screen.length && !screen.some((x) => fits(x, wanted))) return
    await delay(400)
  }
  throw Error(`"${wanted}" stayed on the screen`)
}

const [, width, height] = adb('shell', 'wm', 'size')
  .match(/(\d+)x(\d+)/)
  .map(Number)
const scroll = async () => {
  const middle = String(width / 2)
  adb('shell', 'input', 'swipe', middle, height * 0.6, middle, height * 0.35, '400')
  await delay(700)
}
// Moves down a long page until something is on the screen.
export async function find(wanted) {
  for (let turn = 0; turn < 8 && !read().some((x) => fits(x, wanted)); turn++) await scroll()
  return see(wanted, { seconds: 10 })
}
// Taps something. Scrolls first when it lies under the menu at the bottom.
export async function tap(wanted, options) {
  for (let turn = 0; ; turn++) {
    const { x, y } = await see(wanted, options)
    const menu = read().find((node) => fits(node, 'Main'))
    if (!menu || y < menu.top || turn === 4) return void adb('shell', 'input', 'tap', x, y)
    await scroll()
  }
}
// Taps an item of the menu itself. The dump also lists the menu's green copy, which has no labels.
export async function tapMenu(wanted) {
  const menu = await see('Main')
  const { x, y } = read().find((node) => node.label === wanted && node.y > menu.top)
  adb('shell', 'input', 'tap', x, y)
}
export async function type(label, text) {
  // A slow emulator can miss a tap, and then the words would go nowhere.
  for (let turn = 0; turn < 5; turn++) {
    await tap(label, { kind: 'EditText' })
    await delay(800)
    if (read().some((x) => x.kind === 'EditText' && x.focused && fits(x, label))) break
  }
  adb('shell', 'input', 'text', text)
  await delay(500)
}
export async function clear(label) {
  await tap(label, { kind: 'EditText' })
  await delay(800)
  adb('shell', 'input', 'keyevent', 'KEYCODE_MOVE_END', ...Array(20).fill('KEYCODE_DEL'))
}
export const back = () => adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
// A busy emulator can drop the connection for a moment. Then it takes the picture again.
export async function shot(path) {
  for (let turn = 1; ; turn++) {
    await delay(900)
    try {
      return writeFileSync(path, execFileSync('adb', ['exec-out', 'screencap', '-p'], limits))
    } catch (err) {
      if (turn === 3) throw err
      quiet('wait-for-device')
    }
  }
}
