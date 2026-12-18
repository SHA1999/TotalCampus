import { Body, Controller, Get, Post, HttpException } from '@nestjs/common'
import { sessionChoice, credentials } from '@campus/contracts'
import { scoped } from '@campus/database'
import { loginCheck, staffOnly } from '@campus/domain'
import { db, ticket } from './session'

const attempts = new Map<string, { count: number; until: number }>()

@Controller()
export class AuthController {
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
}
