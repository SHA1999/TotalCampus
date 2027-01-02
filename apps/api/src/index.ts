import 'reflect-metadata'
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify'
import { connectStorage } from '@campus/domain'
import { log, startLogging } from '@campus/monitoring'
import { serveMetrics } from '@campus/monitoring/metrics'
import { db } from './session'
import { checkIdentity, installGate } from './gate'
import { frameworkLog, installWatch } from './watch'
import { installBodyLimits, installLimits, trustedProxies } from './limits'
import { AppController } from './app.controller'
import { OidcController } from './oidc.controller'
import { FamilyController } from './family.controller'
import { AuthController } from './auth.controller'
import { CRMController } from './crm.controller'
import { IntegrationsController } from './integrations.controller'
import { AdmissionsController } from './admissions.controller'
import { SchoolController } from './school.controller'
import { FeePapersController } from './feePapers.controller'
import { FinanceController } from './finance.controller'
import { PaymentsController } from './payments.controller'
import { SchoolDayController } from './schoolDay.controller'
import { ExamsController } from './exams.controller'
import { PayrollAccountsController, StaffController } from './staff.controller'
import { SuppliesController } from './supplies.controller'
import { ShopController } from './shop.controller'
import { BusesController } from './buses.controller'
import { ServicesController } from './services.controller'
import { PortalController } from './portal.controller'
import { LearningController } from './learning.controller'
import { LearningFilesController } from './files.controller'
import { LibraryController } from './library.controller'
import { OnlineLearningController } from './onlineLearning.controller'
import { NotificationsController } from './notifications.controller'
import { OnlineAdmissionsController } from './onlineAdmissions.controller'
import { OnboardingController } from './onboarding.controller'
import { CaptureController } from './capture.controller'
import { LeadImportController } from './leadImport.controller'
import { PhotosController } from './photos.controller'
import { AiController } from './ai.controller'
import { PlatformController } from './platform.controller'
import { AgentsController, DeploymentsController } from './fleet.controller'

@Module({
  controllers: [
    AuthController,
    FamilyController,
    OidcController,
    AppController,
    CRMController,
    IntegrationsController,
    AdmissionsController,
    SchoolController,
    FeePapersController,
    FinanceController,
    PaymentsController,
    SchoolDayController,
    ExamsController,
    StaffController,
    PayrollAccountsController,
    SuppliesController,
    ShopController,
    ServicesController,
    BusesController,
    PortalController,
    LearningController,
    OnlineLearningController,
    LearningFilesController,
    LibraryController,
    NotificationsController,
    OnlineAdmissionsController,
    OnboardingController,
    CaptureController,
    LeadImportController,
    PhotosController,
    AiController,
    PlatformController,
    DeploymentsController,
    AgentsController,
  ],
})
class ApiModule {}
export async function start(port = Number(process.env.TC_API_PORT || 4010)) {
  startLogging('api')
  checkIdentity()
  await connectStorage()
  const server = await NestFactory.create<NestFastifyApplication>(
    ApiModule,
    // A signed file address is longer than the usual limit on one part of a path.
    new FastifyAdapter({
      bodyLimit: 1000000,
      routerOptions: { maxParamLength: 300 },
      trustProxy: trustedProxies(),
    }),
    { rawBody: true, logger: frameworkLog },
  )
  // Uploaded files arrive in parts as plain bytes. Nest's own method would replace its JSON parser,
  // which keeps the raw body that provider signatures need.
  server
    .getHttpAdapter()
    .getInstance()
    .addContentTypeParser(
      'application/octet-stream',
      { parseAs: 'buffer', bodyLimit: 5000000 },
      (_req, body, done) => done(null, body),
    )
  installWatch(server.getHttpAdapter().getInstance())
  installBodyLimits(server.getHttpAdapter().getInstance())
  installLimits(server.getHttpAdapter().getInstance())
  installGate(server.getHttpAdapter().getInstance())
  server.use(
    (
      req: { url?: string; originalUrl?: string },
      res: { setHeader: (key: string, val: string) => void },
      next: () => void,
    ) => {
      res.setHeader('Cache-Control', 'private, no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      // The phone app shows videos and pictures from its own origin. Their addresses are signed.
      // Keycloak's sign-in page shows the school's logo.
      const media = /^\/(learning\/media\/|public\/logo(\?|$))/.test(
        req.originalUrl ?? req.url ?? '',
      )
      res.setHeader('Cross-Origin-Resource-Policy', media ? 'cross-origin' : 'same-origin')
      next()
    },
  )
  // Loopback unless a container or a Linux Docker host needs to reach it.
  await server.listen(port, process.env.TC_API_HOST || '127.0.0.1')
  serveMetrics(process.env.TC_API_METRICS_PORT)
  log.info('Started')
  return { server, db }
}
if (require.main === module)
  start().catch((err) => {
    // A fault at the start is about settings, so the person at the server needs the whole message.
    console.error(err instanceof Error ? err.message : err)
    log.error('Could not start', { err })
    process.exit(1)
  })
