import 'reflect-metadata'
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify'
import { db } from './session'
import { AuthController } from './auth.controller'
import { CRMController } from './crm.controller'
import { IntegrationsController } from './integrations.controller'
import { AdmissionsController } from './admissions.controller'
import { SchoolController } from './school.controller'
import { FinanceController } from './finance.controller'
import { SchoolDayController } from './schoolDay.controller'
import { ExamsController } from './exams.controller'
import { PayrollAccountsController, StaffController } from './staff.controller'
import { SuppliesController } from './supplies.controller'
import { ServicesController } from './services.controller'
import { PortalController } from './portal.controller'
import { LearningController } from './learning.controller'
import { OnlineAdmissionsController } from './onlineAdmissions.controller'

@Module({
  controllers: [
    AuthController,
    CRMController,
    IntegrationsController,
    AdmissionsController,
    SchoolController,
    FinanceController,
    SchoolDayController,
    ExamsController,
    StaffController,
    PayrollAccountsController,
    SuppliesController,
    ServicesController,
    PortalController,
    LearningController,
    OnlineAdmissionsController,
  ],
})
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
