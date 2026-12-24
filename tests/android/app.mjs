// Installs the test build on a connected Android phone or emulator and uses it as a family does.
// Build it first, as docs/mobile-app.md shows. Needs adb and, for the demo server, free ports.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { addLearningDemo, logins } from '../../tools/learning-demo.mjs'
import { origin, password, startCampus } from '../e2e/harness.mjs'
import { adb, back, gone, quiet, see, shot, tap, tapMenu, type } from './phone.mjs'

const pkg = 'app.campusweave.family'
const apk = 'apps/mobile/android/app/build/outputs/apk/release/app-release.apk'
const shots = '.local/android'
const picture = (name) => shot(`${shots}/${name}.png`)

mkdirSync(shots, { recursive: true })
const campus = await startCampus()
process.env.TC_MAP_STYLE = 'https://tiles.openfreemap.org/styles/positron'
try {
  await addLearningDemo(campus.call)
  console.log('Android', adb('shell', 'getprop', 'ro.build.version.release').trim())
  quiet('uninstall', pkg)
  adb('install', '-r', apk)
  quiet('logcat', '-c')
  const open = () => adb('shell', 'am', 'start', '-W', '-n', pkg + '/.MainActivity')
  // The app's usual test address, 127.0.0.1:3000, reaches the demo on this computer.
  const plug = () => adb('reverse', 'tcp:3000', 'tcp:' + new URL(origin).port)
  const unplug = () => quiet('reverse', '--remove', 'tcp:3000')
  const step = (name) => console.log('✔', name)
  const signIn = async (login) => {
    await type('Username', login)
    await type('Password', password)
    adb('shell', 'input', 'keyevent', 'KEYCODE_ENTER')
  }
  // Home is ready once the opening screen is gone, because that one covers it.
  const home = async (name) => {
    await see('Hello ' + name)
    await gone(/^Opening/)
  }

  unplug()
  open()
  await see('Find your school', { seconds: 90 })
  await picture('01-school-code')
  await type('School code', 'maple')
  adb('shell', 'input', 'keyevent', 'KEYCODE_ENTER')
  await see(/cannot be reached/)
  plug()
  await tap('Continue')
  await see('Maple Grove School')
  await picture('02-sign-in')
  step('Finds the school with its code, also after a lost connection')

  await signIn(logins.parent)
  await home('Suresh')
  await picture('03-home')
  await tapMenu('Fees')
  await see('Bills to pay')
  await picture('04-fees')
  await tap(/^Pay ₹/)
  await tap('Pay (test)')
  await see(/₹.* paid$/)
  await picture('05-paid')
  await tap('Done')
  await see(/^Paid online on/)
  step('Pays a bill in the sandbox')

  // Android's back button goes one screen back.
  back()
  await home('Suresh')
  await tapMenu('Attendance')
  await picture('06-attendance')
  await tap('Ask for leave')
  await tap('Not well')
  await picture('07-leave')
  await tap('Send request')
  await see('Leave asked for')
  // The back button closes the sheet and stays on the page.
  back()
  await gone('Leave asked for')
  await see('Attendance')
  step('Asks for leave')

  // Closed by the phone and opened again without a connection, then with one.
  adb('shell', 'am', 'force-stop', pkg)
  unplug()
  open()
  await see(/cannot be reached/, { seconds: 60 })
  plug()
  await tap('Try again')
  await home('Suresh')
  step('Stays signed in')

  // The address that the sign-in page returns to opens this app, and a made-up one does nothing.
  const link = 'campusweave://signed-in?state=unknown'
  const started = adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', link)
  assert.match(started, new RegExp(pkg.replaceAll('.', '\\.')))
  await home('Suresh')
  step('Ignores a sign-in that it did not start')

  await tap(/^Profile/)
  await tap('Sign out')
  await see('Username')
  await signIn(logins.student)
  await home('Tanvi')
  await picture('08-student')
  await tapMenu('Timetable')
  await see(/^Week of/)
  await picture('09-timetable')
  step('Signs out, and in as someone else')

  writeFileSync(shots + '/torch.txt', 'A torch, a ruler and thick card.')
  adb('push', shots + '/torch.txt', '/sdcard/Download/torch.txt')
  await tapMenu('Classwork')
  await tap('Draw a shadow experiment')
  await tap('Add a photo or file')
  // The phone's own list of files opens at Recent.
  await tap('Show roots')
  await delay(1000)
  await tap(/^Downloads?$/)
  await picture('10-files')
  await tap(/^torch(\.txt)?$/)
  await see('torch.txt')
  await see('1 KB')
  await picture('11-answer')
  await tap('Hand in')
  await see('Handed in')
  await picture('12-handed-in')
  step('Hands in a file')

  // A driver shares the bus, also while the app is not on the screen.
  back()
  await gone('Handed in')
  await tapMenu('Home')
  await home('Tanvi')
  await tap(/^Profile/)
  await tap('Sign out')
  await see('Username')
  for (const name of ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'POST_NOTIFICATIONS'])
    quiet('shell', 'pm', 'grant', pkg, 'android.permission.' + name)
  // Only an emulator can be told where it is.
  const drive = (lat, lng) => quiet('emu', 'geo', 'fix', String(lng), String(lat))
  const { data } = await campus.call('login', null, {
    school: 'maple',
    login: logins.teacher,
    password,
  })
  const trip = async () =>
    (await campus.call('transport/buses', data.token)).data.buses.find((x) => x.trip)?.trip
  drive(17.4319, 78.4073)
  await signIn(logins.driver)
  await home('Raju')
  await picture('13-driver')
  await tap('Start afternoon trip')
  await see('Film Nagar', { seconds: 30 })
  await see('Sharing', { seconds: 60 })
  await delay(8000)
  await gone(/map pictures cannot load/)
  await picture('14-trip')
  adb('shell', 'input', 'keyevent', 'KEYCODE_HOME')
  await delay(10_000)
  drive(17.4146, 78.4029)
  await delay(20_000)
  const { position, passed } = await trip()
  console.log('In the background', JSON.stringify({ position, passed }))
  assert.ok(position?.age < 15, 'The place of the bus is old')
  open()
  await see('Darga Road', { seconds: 30 })
  await picture('15-next-stop')
  await tap('Reached Darga Road')
  await tap('Reached Khajaguda Lake')
  await see('All stops done')
  await tap('Finish trip')
  await see('Hello Raju')
  assert.equal(await trip(), undefined)
  step('Shares the bus from the background')
  console.log('Android app passed')
} catch (err) {
  await shot(shots + '/failure.png').catch(() => undefined)
  console.error(quiet('logcat', '-d', '-t', '300', '*:W'))
  throw err
} finally {
  const { chromium } = await import('playwright')
  const { readFileSync } = await import('node:fs')
  const b = await chromium.launch()
  const pg = await b.newPage({ viewport: { width: 420, height: 933 } })
  const { readdirSync } = await import('node:fs')
  for (const f of readdirSync(shots).filter((x) => /^(13|14|15|failure).*png$/.test(x))) {
    await pg.setContent(`<body style="margin:0"><img width=420 src="data:image/png;base64,${readFileSync(shots + '/' + f).toString('base64')}">`)
    const jpg = await pg.screenshot({ type: 'jpeg', quality: 55 })
    console.log('PICTURE ' + f)
    for (const x of jpg.toString('base64').match(/.{1,1000}/g)) console.log('B64 ' + x)
  }
  await b.close()
  await campus.stop()
}
