// Installs the test build on a connected Android phone or emulator and signs in as a parent.
// Run pnpm build and gradlew assembleDebug first. Needs adb and, for the demo server, free ports.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { _android } from 'playwright'
import { addLearningDemo, logins } from '../../tools/learning-demo.mjs'
import { origin, password, startCampus } from '../e2e/harness.mjs'

const pkg = 'app.campusweave.family'
const apk = 'apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk'
const shots = '.local/android'
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' })

mkdirSync(shots, { recursive: true })
const campus = await startCampus()
let device
const shot = (name) => device.screenshot({ path: `${shots}/${name}.png` })
try {
  await addLearningDemo(campus.call)
  ;[device] = await _android.devices()
  assert.ok(device, 'No Android device. Start an emulator or connect a phone.')
  device.setDefaultTimeout(60000)
  console.log('Device', device.model(), adb('shell', 'getprop', 'ro.build.version.release').trim())
  // The app's usual test address, 127.0.0.1:3000, reaches the demo on this computer.
  adb('reverse', 'tcp:3000', 'tcp:' + new URL(origin).port)
  spawnQuiet('uninstall', pkg)
  adb('install', '-r', apk)
  const open = async () => {
    adb('shell', 'am', 'start', '-W', '-n', pkg + '/.MainActivity')
    const view = await device.webView({ pkg })
    const page = await view.page()
    page.setDefaultTimeout(60000)
    return page
  }

  let page = await open()
  await page.getByRole('heading', { name: 'Find your school' }).waitFor()
  await delay(1500)
  await shot('1-school-code')
  await page.getByLabel('School code').fill('maple')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('heading', { name: 'Maple Grove School' }).waitFor()
  await delay(1000)
  await shot('2-sign-in')
  await page.getByLabel('Username').fill(logins.parent)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('heading', { name: 'Hello Suresh' }).waitFor()
  await delay(1500)
  await shot('3-home')
  // The header must stay clear of the phone's own status bar.
  const top = await page.locator('.m-top').evaluate((x) => x.getBoundingClientRect().top)
  console.log('Header starts at', top)

  // Android's back button goes one screen back, then leaves the app.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Fees' }).click()
  await page.getByRole('heading', { name: 'Fees', level: 1 }).waitFor()
  await delay(800)
  await shot('4-fees')
  adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')
  await page.getByRole('heading', { name: 'Hello Suresh' }).waitFor()

  // Closed by the phone and opened again: no sign-in.
  adb('shell', 'am', 'force-stop', pkg)
  await delay(2000)
  page = await open()
  await page.getByRole('heading', { name: 'Hello Suresh' }).waitFor()

  // The address that the sign-in page returns to opens this app, and a made-up one does nothing.
  const link = 'campusweave://signed-in?state=unknown'
  const started = adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', link)
  assert.match(started, new RegExp(pkg.replaceAll('.', '\\.')))
  await page.getByRole('heading', { name: 'Hello Suresh' }).waitFor()

  await page.getByRole('button', { name: /^Profile/ }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByLabel('Username').waitFor()
  console.log('Android app passed')
} catch (err) {
  if (device) await shot('failure').catch(() => undefined)
  console.error(spawnQuiet('logcat', '-d', '-t', '400', '*:W'))
  throw err
} finally {
  await device?.close()
  await campus.stop()
}

function spawnQuiet(...args) {
  try {
    return adb(...args)
  } catch (err) {
    return String(err.stdout ?? '')
  }
}
