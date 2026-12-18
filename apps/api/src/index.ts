import 'reflect-metadata'
import {
  Body,
  Controller,
  Get,
  Headers,
  Header,
  HttpCode,
  Query,
  Req,
  Param,
  Patch,
  Post,
  Module,
  HttpException,
} from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { sessionChoice, credentials, login } from '@campus/contracts'
import { home, scoped, connection, sql, type Tx } from '@campus/database'
import {
  Problem,
  member,
  loginCheck,
  readFile,
  command,
  staffOnly,
  account,
  verifyMeta,
  verifyCall,
  equal,
  handleCall,
  incomingVoice,
  handleMeta,
  pullGmail,
  receive,
  type Account,
  asStaff,
  create,
  edit,
  receipt,
  workspace,
  timeline,
  previewLesson,
  submitLesson,
} from '@campus/domain'

const key = readFileSync(join(home, 'session.key'))
const db = connection('api')
const sign = (body: string) => createHmac('sha256', key).update(body).digest('hex')
function ticket(school: string, user: string, revision: number) {
  const data = [school, user, revision, Date.now() + 43200000, staffOnly() ? 'staff' : 'demo'].join(
    '.',
  )
  return { token: data + '.' + sign(data) }
}
function actor(header?: string) {
  const [school, user, revision, expiry, mode, sig, ...extra] = (
    header?.startsWith('Bearer ') ? header.slice(7) : ''
  ).split('.')
  if (
    extra.length ||
    !sig ||
    !sessionChoice.safeParse({ school }).success ||
    !login.safeParse(user).success ||
    mode !== (staffOnly() ? 'staff' : 'demo') ||
    !equal(sig, sign([school, user, revision, expiry, mode].join('.'))) ||
    Number(expiry) <= Date.now()
  )
    throw new HttpException('Sign in again to renew your session.', 401)
  return { school, user, revision: Number(revision) }
}
const attempts = new Map<string, { count: number; until: number }>()
function config(school: string, provider: 'Gmail' | 'WhatsApp' | 'Exotel' | 'Twilio') {
  if (!sessionChoice.safeParse({ school }).success) throw new HttpException('Unknown school', 404)
  const c = account(school, provider)
  if (!c) throw new HttpException('No live connector configured', 404)
  return c
}
async function hook<T>(school: string, provider: string, fn: (tx: Tx) => Promise<T>) {
  return asStaff(db, { school, user: 'staff-' + school }, async (tx) => {
    if (
      (
        await tx.execute(
          sql`SELECT FROM campus.preferences WHERE provider=${provider} AND NOT enabled`,
        )
      ).rowCount
    )
      throw new HttpException('Disabled', 403)
    return fn(tx)
  })
}
async function run<T>(header: string, fn: (tx: Tx) => Promise<T>) {
  try {
    return await asStaff(db, actor(header), fn)
  } catch (err) {
    if (err instanceof HttpException) throw err
    if (err instanceof Problem) throw new HttpException(err.message, err.status)
    if (err instanceof Error && err.name === 'ZodError')
      throw new HttpException('Check the submitted fields.', 400)
    if ((err as { cause?: { code?: string } }).cause?.code === '23505')
      throw new HttpException('That entry already exists.', 409)
    console.error('Database operation failed', err instanceof Error ? err.name : 'Unknown error')
    throw new HttpException('Could not save or load records. Try again.', 500)
  }
}
@Controller()
class Api {
  @Get('health') health() {
    return { service: 'campus-api', mode: staffOnly() ? 'staff' : 'demo' }
  }
  @Post('demo') demo(@Body() body: unknown) {
    if (staffOnly()) throw new HttpException('Staff sign-in required.', 403)
    const result = sessionChoice.safeParse(body)
    if (!result.success) throw new HttpException('Unknown demo school.', 400)
    const school = result.data.school
    return ticket(school, 'staff-' + school, 1)
  }
  @Post('login') async signin(@Body() body: unknown) {
    const parsed = credentials.safeParse(body)
    const bad = () => new HttpException('Invalid login or password.', 401)
    if (!parsed.success) throw bad()
    const { school, login: user, password } = parsed.data
    const k = school + ':' + user
    const now = Date.now()
    for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key)
    const a = attempts.get(k) || { count: 0, until: now + 300000 }
    if (a.count >= 6 || attempts.size >= 1000)
      throw new HttpException('Wait five minutes before retrying.', 429)
    a.count++
    attempts.set(k, a)
    const revision = await scoped(db, { school, user }, (tx) => loginCheck(tx, password))
    if (!revision) throw bad()
    attempts.delete(k)
    return ticket(school, user, revision)
  }
  @Post('crm') mutate(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => command(tx, body))
  }
  @Get('media/:id') media(@Headers('authorization') auth: string, @Param('id') id: string) {
    return run(auth, (tx) => readFile(tx, id))
  }
  @Post('gmail/sync') sync(@Headers('authorization') auth: string) {
    return run(auth, async (tx) => {
      const { school } = actor(auth)
      if (
        (await member(tx)).role !== 'Admin' ||
        (
          await tx.execute(
            sql`SELECT FROM campus.preferences WHERE provider='Gmail' AND NOT enabled`,
          )
        ).rowCount
      )
        throw new HttpException('Access denied', 403)
      const mail = await pullGmail(config(school, 'Gmail'))
      let imported = 0
      for (const message of mail) if (await receive(tx, 'Gmail', message)) imported++
      return { imported, checked: mail.length }
    })
  }
  @Get('hooks/:school/WhatsApp') challenge(@Param('school') school: string, @Query() q: Account) {
    const c = config(school, 'WhatsApp')
    if (q['hub.mode'] !== 'subscribe' || !equal(q['hub.verify_token'] || '', c.verifyToken))
      throw new HttpException('Invalid token', 403)
    return q['hub.challenge']
  }
  @HttpCode(200) @Post('hooks/:school/WhatsApp') whatsApp(
    @Param('school') school: string,
    @Headers('x-hub-signature-256') signature: string,
    @Req() req: { rawBody: Buffer },
    @Body() body: unknown,
  ) {
    const c = config(school, 'WhatsApp')
    if (!req.rawBody || !verifyMeta(c, req.rawBody, signature || ''))
      throw new HttpException('Invalid signature', 403)
    return hook(school, 'WhatsApp', (tx) => handleMeta(tx, c, body))
  }
  @Post('hooks/:school/Twilio/incoming')
  @HttpCode(200)
  @Header('Content-Type', 'text/xml')
  incoming(
    @Param('school') school: string,
    @Headers('x-twilio-signature') signature: string,
    @Body() body: Account,
  ) {
    const c = config(school, 'Twilio')
    if (!verifyCall(c, 'Twilio', 'incoming', body, signature || ''))
      throw new HttpException('Invalid signature', 403)
    return hook(school, 'Twilio', (tx) => incomingVoice(tx, c, body))
  }
  @Post('hooks/:school/:provider/:id') @HttpCode(200) @Header('Content-Type', 'text/xml') call(
    @Param('school') school: string,
    @Param('provider') provider: string,
    @Param('id') id: string,
    @Headers('x-twilio-signature') sig: string,
    @Query('proof') proof: string,
    @Body() body: Account,
  ) {
    if (provider !== 'Twilio' && provider !== 'Exotel')
      throw new HttpException('Invalid provider', 404)
    const c = config(school, provider)
    if (!verifyCall(c, provider, id, body, (provider === 'Twilio' ? sig : proof) || ''))
      throw new HttpException('Invalid signature', 403)
    return hook(school, provider, (tx) => handleCall(tx, provider, c, id, body)).then(
      () => '<Response/>',
    )
  }
  @Get('workspace') get(@Headers('authorization') auth: string) {
    return run(auth, workspace)
  }
  @Post('enquiries') create(
    @Headers('authorization') auth: string,
    @Body() body: Parameters<typeof create>[1],
  ) {
    return run(auth, (tx) => create(tx, body))
  }
  @Patch('enquiries/:id') update(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: Parameters<typeof edit>[2],
  ) {
    return run(auth, (tx) => edit(tx, id, body))
  }
  @Get('enquiries/:id/activity') activity(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => timeline(tx, id))
  }
  @Get('students/:id/lesson') preview(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => previewLesson(tx, id))
  }
  @Post('students/:id/lesson') answer(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return run(auth, (tx) => submitLesson(tx, id, body))
  }
  @Post('students/:id/demo-receipt') paid(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
  ) {
    return run(auth, (tx) => receipt(tx, id))
  }
}
@Module({ controllers: [Api] })
class ApiModule {}
export async function start(port = Number(process.env.TC_API_PORT || 4010)) {
  const server = await NestFactory.create<NestFastifyApplication>(
    ApiModule,
    new FastifyAdapter({ bodyLimit: 7100000 }),
    { rawBody: true, logger: ['error', 'warn'] },
  )
  server.use(
    (_req: unknown, res: { setHeader: (key: string, val: string) => void }, next: () => void) => {
      res.setHeader('Cache-Control', 'private, no-store')
      next()
    },
  )
  await server.listen(port, '127.0.0.1')
  console.log('Demo API listening on ' + (await server.getUrl()))
  return { server, db }
}
if (require.main === module) void start()
