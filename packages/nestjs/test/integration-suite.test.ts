import 'reflect-metadata'
import type { AddressInfo } from 'node:net'
import { forwardTo, runIntegrationSuite } from '@authward/test-utils'
import { Controller, Get, type INestApplication, Module, Req, UseGuards } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import { AuthwardModule, createSessionGuard, type GuardedRequest } from '../src'
import { makeServer } from './server'

// Decorators applied by hand, so the test needs no decorator compiler settings.
function appModule() {
  const auth = makeServer()
  class MeController {
    me(request: GuardedRequest) {
      return { email: (request.user as { email: string }).email }
    }
  }
  const proto = MeController.prototype
  const me = Object.getOwnPropertyDescriptor(proto, 'me') as PropertyDescriptor
  Get('me')(proto, 'me', me)
  UseGuards(createSessionGuard(auth))(proto, 'me', me)
  Req()(proto, 'me', 0)
  Controller()(MeController)
  class AppModule {}
  Module({ imports: [AuthwardModule.forRoot({ auth })], controllers: [MeController] })(AppModule)
  return AppModule
}

const platforms = {
  nestjs: () => NestFactory.create(appModule(), { logger: false }),
  'nestjs on Fastify': () =>
    NestFactory.create(appModule(), new FastifyAdapter(), { logger: false }),
}

for (const [name, create] of Object.entries(platforms))
  runIntegrationSuite({
    name,
    protectedPath: '/me',
    make: async () => {
      const app: INestApplication = await create()
      await app.listen(0, '127.0.0.1')
      const port = (app.getHttpServer().address() as AddressInfo).port
      return { fetch: forwardTo(`http://127.0.0.1:${port}`), close: () => app.close() }
    },
  })
