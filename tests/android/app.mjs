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
  // The first key can get lost while a slow emulator is still starting.
  await see(/cannot be reached/, { seconds: 15 }).catch(async () => {
    adb('shell', 'input', 'keyevent', 'KEYCODE_ENTER')
    await see(/cannot be reached/)
  })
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
  console.log('Android app passed')
} catch (err) {
  await shot(shots + '/failure.png').catch(() => undefined)
  console.error(quiet('logcat', '-d', '-t', '300', '*:W'))
  throw err
} finally {
  await campus.stop()
}
