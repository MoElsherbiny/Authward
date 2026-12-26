import 'reflect-metadata'
import type { AddressInfo } from 'node:net'
import {
  Controller,
  Get,
  type INestApplication,
  Inject,
  Module,
  Req,
  UseGuards,
} from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { afterEach, describe, expect, it } from 'vitest'
import { AUTHWARD, AuthwardModule, createSessionGuard, type GuardedRequest } from '../src'
import { makeServer, PASSWORD } from './server'

const apps: INestApplication[] = []
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close()
})

// Decorators applied by hand, so the test needs no decorator compiler settings.
async function start() {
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
  class InjectedController {
    constructor(readonly instance: unknown) {}
    check() {
      return { same: this.instance === auth }
    }
  }
  Inject(AUTHWARD)(InjectedController, undefined, 0)
  const check = Object.getOwnPropertyDescriptor(
    InjectedController.prototype,
    'check',
  ) as PropertyDescriptor
  Get('injected')(InjectedController.prototype, 'check', check)
  Controller()(InjectedController)
  class AppModule {}
  Module({
    imports: [AuthwardModule.forRoot({ auth })],
    controllers: [MeController, InjectedController],
  })(AppModule)
  const app = await NestFactory.create(AppModule, { logger: false })
  apps.push(app)
  await app.listen(0, '127.0.0.1')
  return `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`
}

describe('@authward/nestjs', () => {
  it('serves auth routes and guards a controller', async () => {
    // Arrange
    const base = await start()
    const headers = { origin: 'http://app.test', 'content-type': 'application/json' }
    const body = JSON.stringify({ email: 'ada@example.com', password: PASSWORD, name: 'Ada' })

    // Act
    const anonymous = await fetch(`${base}/me`)
    const created = await fetch(`${base}/api/auth/sign-up/email`, { method: 'POST', headers, body })
    const cookie = created.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ')
    const me = await fetch(`${base}/me`, { headers: { cookie } })
    const injected = await fetch(`${base}/injected`)

    // Assert
    expect(anonymous.status).toBe(401)
    expect(created.status).toBe(200)
    expect(await me.json()).toEqual({ email: 'ada@example.com' })
    expect(await injected.json()).toEqual({ same: true })
  })
})
