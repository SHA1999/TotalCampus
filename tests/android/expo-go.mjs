// Opens the app in Expo Go on a connected Android emulator, against a server that signs in with Keycloak
// as the deployed one does. A mother of two children signs in, sees both and pays for both.
// Needs Docker, adb and free ports 3000, 3005, 3999, 8081 and those of tests/keycloak.
// Build the API, the website and the portal first.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { addFamily, signInAdmin } from '../keycloak/api-checks.mjs'
import { shell, startStack } from '../keycloak/stack.mjs'
import {
  adb,
  back,
  find,
  fits,
  gone,
  quiet,
  read,
  see,
  shot,
  tap,
  tapMenu,
  type,
} from './phone.mjs'

const shots = '.local/expo-go'
mkdirSync(shots, { recursive: true })
const picture = (name) => shot(`${shots}/${name}.png`)
const step = (name) => console.log('✔', name)
// GitHub shows these beside the run, so a failure can be read without opening the whole log.
function note(kind, text) {
  console.log(text)
  if (process.env.GITHUB_ACTIONS)
    console.log('::' + kind + '::' + text.replaceAll('%', '%25').replaceAll('\n', '%0A'))
}
// The fields of a web page have no names on the phone, only an order.
const fields = () => read().filter((x) => x.kind === 'EditText' && x.height > 0)
// Says where the fields and the keyboard are, to see whether the keyboard covers a field.
function places(when) {
  const screen = read()
  const inputs = screen.filter((x) => x.kind === 'EditText')
  const list = inputs.map((x) => x.top + '+' + x.height + (x.focused ? ' in use' : ''))
  const keyboard = quiet('shell', 'dumpsys', 'window')
    .split('\n')
    .filter((x) => /InsetsSource.*ime/i.test(x))
  const field = list.join(', ') || 'none'
  const words = screen.flatMap((x) => x.words).join(' | ')
  const place = keyboard[0]?.match(/frame=\S+ .*visible=\w+/)?.[0] ?? 'none'
  note('notice', `${when} Fields: ${field}. Keyboard: ${place}. On the screen: ${words}`)
}
async function fillSignIn(who, password) {
  const [first] = fields()
  assert.ok(first, 'The page has no field')
  adb('shell', 'input', 'tap', first.x, first.y)
  await delay(2500)
  places('Field tapped.')
  adb('shell', 'input', 'text', who)
  await see(who, { seconds: 10 })
  await picture('03-name-typed')
  // Next field, as the keyboard's own key does. A tap could land on the keyboard.
  adb('shell', 'input', 'keyevent', 'KEYCODE_TAB')
  await delay(1200)
  adb('shell', 'input', 'text', password)
  await delay(800)
  places('Password typed.')
}
const saved = async (answer) => {
  const { status, data } = await answer
  assert.ok([200, 201].includes(status), JSON.stringify(data))
  return data
}

// Parents sign in on a page of the portal.
const stack = await startStack({ web: ['portal'] })
// Stands in for a school that uses Razorpay, to see its window open. No payment is made in it.
let razorpay = false
// Stands before the website, which the phone reaches through it.
const frontPort = 3999
const front = createServer((req, res) => {
  const headers = { ...req.headers, 'x-forwarded-host': new URL(shell).host }
  const target = req.url.startsWith('/api/') ? stack.api + req.url.slice(4) : shell + req.url
  const call = request(target, { method: req.method, headers }, (answer) => {
    if (!razorpay || req.method !== 'POST' || req.url !== '/api/portal/payments') {
      res.writeHead(answer.statusCode, answer.headers)
      return answer.pipe(res)
    }
    const parts = []
    answer.on('data', (part) => parts.push(part))
    answer.on('end', () => {
      const order = JSON.parse(Buffer.concat(parts).toString())
      res.writeHead(answer.statusCode, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ...order, gateway: 'Razorpay', keyId: 'rzp_test_example' }))
    })
  })
  call.on('error', () => res.destroy())
  req.pipe(call)
})
let expo
try {
  const admin = await signInAdmin(stack)
  const kin = { guardian: 'Farah Example', phone: '9744411101', email: 'farah@example.test' }
  const mother = await addFamily(admin, { ...kin, student: 'Anaya Example', login: 'mgs-2027-1' })
  const brother = await addFamily(admin, { ...kin, student: 'Kabir Example', login: 'mgs-2027-2' })
  assert.equal(brother.login, mother.login, 'One mother has one sign-in for both children')
  const { people } = await saved(
    fetch(stack.api + '/public/family/maple/details', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: new URL(brother.link).searchParams.get('t'), digits: '1101' }),
    }).then(async (r) => ({ status: r.status, data: await r.json() })),
  )
  const parent = people.find((x) => x.login.startsWith(mother.login))
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
  const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)
  const [branch] = (await saved(admin.call('school/branches'))).filter((x) => x.active)
  const sectionId = randomUUID()
  const room = { id: sectionId, year, grade: 5, name: 'EXPO', capacity: 10, branchId: branch.id }
  await saved(admin.call('erp/sections', room))
  for (const [i, name] of ['Anaya', 'Kabir'].entries()) {
    const { rows } = await saved(admin.call(`students?q=${name}%20Example`))
    const place = { sectionId, roll: i + 1, version: 0 }
    await saved(admin.call(`students/${rows[0].id}/placement`, place))
  }
  const id = randomUUID()
  const items = [{ name: 'Tuition', account: '4000', amount: 70_000 }]
  await saved(admin.call('erp/fee-plans', { id, year, grade: 5, name: 'Tuition', items }))
  const issue = { requestId: randomUUID(), label: 'Term 3', posted: today, due: today }
  await saved(admin.call(`erp/fee-plans/${id}/issue`, issue))
  const { version } = await saved(admin.call('payments/settings'))
  await saved(admin.call('payments/settings', { provider: 'Sandbox', version }))

  await new Promise((done) => front.listen(frontPort, '127.0.0.1', done))
  const keycloakPort = new URL(stack.settings.issuer).port
  adb('reverse', 'tcp:' + new URL(shell).port, 'tcp:' + frontPort)
  adb('reverse', 'tcp:' + keycloakPort, 'tcp:' + keycloakPort)
  // An emulator hides the keyboard that a real phone shows.
  adb('shell', 'settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1')
  // Expo puts the right Expo Go on the phone and opens the app in it.
  const log = createWriteStream(shots + '/expo.log')
  expo = spawn('pnpm', ['exec', 'expo', 'start', '--go', '--android', '--localhost'], {
    cwd: 'apps/mobile',
    env: { ...process.env, CI: '1' },
    detached: true,
  })
  expo.stdout.pipe(log)
  expo.stderr.pipe(log)
  // Expo Go explains its own menu once.
  const started = Date.now()
  for (let turn = 0; ; turn++) {
    const screen = read()
    const words = screen.flatMap((x) => x.words).join(' | ')
    if (turn % 5 === 0)
      console.log(Math.round((Date.now() - started) / 1000) + ' s:', words || 'nothing to read')
    if (screen.some((x) => fits(x, 'Find your school'))) break
    const hint = screen.find((x) => fits(x, /^(Continue|Got it|Close)$/))
    if (hint) adb('shell', 'input', 'tap', hint.x, hint.y)
    if (Date.now() - started > 360_000) throw Error('The app did not open. On the screen: ' + words)
    await delay(2000)
  }
  await picture('01-school-code')
  await type('School code', 'maple')
  await tap('Continue')
  await see('Maple Grove School')
  await tap('Sign in', { kind: 'Button' })
  // Keycloak's page, shown over the app.
  await see(/^Password/, { seconds: 90 })
  await picture('02-sign-in-page')
  await tap('Sign in as a student or parent')
  await see(/^Mobile number, email or Student ID/, { seconds: 60 })
  await picture('02-family-page')
  await fillSignIn(kin.phone, parent.password)
  await picture('03-typed')
  adb('shell', 'input', 'keyevent', 'KEYCODE_ENTER')
  await see('Hello Farah', { seconds: 90 })
  await gone(/^Opening/)
  step('Signs in through Keycloak inside Expo Go')

  await see(/^Anaya/)
  await see(/^Kabir/)
  await picture('04-both-children')
  await tapMenu('Fees')
  await see(/2 bills to pay/)
  await picture('05-fees')
  step('One parent sees both children')

  razorpay = true
  await tap(/^Pay ₹/)
  await see('Pay fees')
  await delay(8000)
  await picture('06-razorpay')
  back()
  await gone('Pay fees')
  await see(/2 bills to pay/)
  razorpay = false
  step('Opens the window of the payment provider and comes back')

  // Another set of bills would be a new payment, and so is this one after the page has loaded again.
  await tap(/^Pay ₹/)
  await tap('Pay (test)')
  await see(/₹.*1,400.* paid$/)
  await picture('07-paid')
  await tap('Done')
  await see(/nothing to pay/)
  step('Pays the fees of both children at once')

  await tap(/^Profile/)
  await see('Menu')
  await find('Sign out')
  await tap('Sign out')
  await see('Find your school').catch(() => see('Sign in'))
  step('Signs out')
  console.log('Expo Go passed')
} catch (err) {
  await shot(shots + '/failure.png').catch(() => undefined)
  const words = read().flatMap((x) => x.words)
  note('error', String(err.stack).slice(0, 1500) + '\nOn the screen: ' + words.join(' | '))
  const memory = existsSync('/proc/meminfo') ? readFileSync('/proc/meminfo', 'utf8') : ''
  note('notice', 'Devices: ' + quiet('devices') + memory.split('\n').slice(0, 3).join(', '))
  if (existsSync(shots + '/expo.log'))
    console.error(readFileSync(shots + '/expo.log', 'utf8').slice(-4000))
  console.error(quiet('logcat', '-d', '-t', '200', '*:W'))
  throw err
} finally {
  if (expo) process.kill(-expo.pid)
  front.close()
  front.closeAllConnections()
  await stack.stop()
}
process.exit()
