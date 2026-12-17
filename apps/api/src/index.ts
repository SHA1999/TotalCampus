import 'reflect-metadata'
import {
  Body,
  Controller,
  Get,
  Headers,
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
import { sessionChoice } from '@campus/contracts'
import { home, connection, type Tx } from '@campus/database'
import {
  Problem,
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
function actor(header?: string) {
  const [school, expiry, sig, ...rest] = (
    header?.startsWith('Bearer ') ? header.slice(7) : ''
  ).split('.')
  const body = school + '.' + expiry
  if (
    rest.length ||
    !sessionChoice.safeParse({ school }).success ||
    !sig ||
    !/^[a-f0-9]{64}$/.test(sig) ||
    !timingSafeEqual(Buffer.from(sig), Buffer.from(sign(body))) ||
    Number(expiry) <= Date.now()
  )
    throw new HttpException('Open the demo again to renew your session.', 401)
  return { school, user: 'staff-' + school }
}
async function run<T>(header: string, fn: (tx: Tx) => Promise<T>) {
  try {
    return await asStaff(db, actor(header), fn)
  } catch (err) {
    if (err instanceof HttpException) throw err
    if (err instanceof Problem) throw new HttpException(err.message, err.status)
    if (err instanceof Error && err.name === 'ZodError')
      throw new HttpException('Check the submitted fields.', 400)
    console.error('Database operation failed', err instanceof Error ? err.name : 'Unknown error')
    throw new HttpException('Could not save or load records. Try again.', 500)
  }
}
@Controller()
class Api {
  @Get('health') health() {
    return { service: 'campus-api', mode: 'demo' }
  }
  // Two explicitly fictional accounts. This loopback-only demo must not be deployed as production authentication.
  @Post('demo') login(@Body() body: unknown) {
    const result = sessionChoice.safeParse(body)
    if (!result.success) throw new HttpException('Unknown demo school.', 400)
    const ticket = result.data.school + '.' + (Date.now() + 43200000)
    return { token: ticket + '.' + sign(ticket) }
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
    new FastifyAdapter({ bodyLimit: 16000 }),
    { logger: ['error', 'warn'] },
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
