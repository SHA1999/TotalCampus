import { Body, Controller, Get, Headers, HttpException, Param, Post } from '@nestjs/common'
import {
  adviseClass,
  aiModels,
  aiSettings,
  aiStatus,
  connectAi,
  disconnectAi,
  saveAiSettings,
  tryAi,
  writeLesson,
  writeQuiz,
  type Run,
} from '@campus/domain'
import { Budget } from './limits'
import { actor, failure, run } from './session'

// Each request costs the school money, so one person cannot use up the daily limit in a few minutes.
const asked = new Budget(600)
type Ask<T> = (run: Run, school: string, input: unknown) => Promise<T>
async function ask<T>(auth: string, fn: Ask<T>, body?: unknown) {
  const { school, user } = actor(auth)
  if (!asked.take(school + '.' + user, 30))
    throw new HttpException('Too many AI requests. Wait ten minutes and try again.', 429)
  try {
    return await fn((step) => run(auth, step), school, body)
  } catch (err) {
    failure(err)
  }
}

@Controller('ai')
export class AiController {
  @Get('status') status(@Headers('authorization') auth: string) {
    return run(auth, (tx) => aiStatus(tx, actor(auth).school))
  }
  @Get('settings') settings(@Headers('authorization') auth: string) {
    return run(auth, (tx) => aiSettings(tx, actor(auth).school))
  }
  @Post('settings') save(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => saveAiSettings(tx, actor(auth).school, body))
  }
  @Post('connect') connect(@Headers('authorization') auth: string, @Body() body: unknown) {
    return ask(auth, connectAi, body)
  }
  @Post('models') models(@Headers('authorization') auth: string, @Body() body: unknown) {
    return ask(auth, aiModels, body)
  }
  @Post('try') try(@Headers('authorization') auth: string, @Body() body: unknown) {
    return ask(auth, tryAi, body)
  }
  @Post('disconnect') disconnect(@Headers('authorization') auth: string, @Body() body: unknown) {
    return run(auth, (tx) => disconnectAi(tx, actor(auth).school, body))
  }
  @Post('quiz') quiz(@Headers('authorization') auth: string, @Body() body: unknown) {
    return ask(auth, writeQuiz, body)
  }
  @Post('lesson') lesson(@Headers('authorization') auth: string, @Body() body: unknown) {
    return ask(auth, writeLesson, body)
  }
  @Post('work/:id/advice') advice(
    @Headers('authorization') auth: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return ask(auth, (run, school) => adviseClass(run, school, id, body))
  }
}
