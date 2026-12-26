import type { AddressInfo } from 'node:net'
import { cookiesOf } from '@authward/test-utils'
import { type INestApplication, Module, Req, type Type } from '@nestjs/common'
import { APP_GUARD, NestFactory } from '@nestjs/core'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AuthwardModule,
  CurrentSession,
  CurrentUser,
  type GuardedRequest,
  Public,
  SessionGuard,
} from '../src'
import { appModule, route } from './app'
import { makeServer, PASSWORD } from './server'

const apps: INestApplication[] = []
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close()
})

const platforms: [string, (module: Type) => Promise<INestApplication>][] = [
  ['Express', (module) => NestFactory.create(module, { logger: false })],
  ['Fastify', (module) => NestFactory.create(module, new FastifyAdapter(), { logger: false })],
]

async function listen(app: INestApplication): Promise<string> {
  apps.push(app)
  await app.listen(0, '127.0.0.1')
  return `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`
}

const signUp = (base: string) =>
  fetch(`${base}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { origin: 'http://app.test', 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'ada@example.com', password: PASSWORD, name: 'Ada' }),
  })

describe.each(platforms)('AuthwardModule on %s', (_name, create) => {
  it('serves the auth routes at the same path under a global prefix', async () => {
    const app = await create(appModule([AuthwardModule.forRoot({ auth: makeServer() })], []))
    app.setGlobalPrefix('api')
    const base = await listen(app)

    expect((await signUp(base)).status).toBe(200)
    expect((await fetch(`${base}/api/authx/ok`)).status).toBe(404)
  })

  it('takes its settings from other providers', async () => {
    const SETTINGS = Symbol('settings')
    class SettingsModule {}
    Module({
      providers: [{ provide: SETTINGS, useFactory: async () => ({ auth: makeServer() }) }],
      exports: [SETTINGS],
    })(SettingsModule)
    const module = AuthwardModule.forRootAsync({
      imports: [SettingsModule],
      inject: [SETTINGS],
      useFactory: (settings: { auth: ReturnType<typeof makeServer> }) => settings,
    })
    const base = await listen(await create(appModule([module], [])))

    expect((await signUp(base)).status).toBe(200)
  })

  it('guards the whole app except public routes, and hands the user to handlers', async () => {
    class MeController {
      me(user: unknown, email: unknown, session: { userId: string }, request: GuardedRequest) {
        const { id } = request.user as { id: string }
        return { user, email, same: session.userId === id }
      }
      home(user: unknown) {
        return { user }
      }
    }
    const params = [CurrentUser(), CurrentUser('email'), CurrentSession(), Req()]
    route(MeController, 'me', 'me', { params })
    route(MeController, 'home', 'home', { params: [CurrentUser()], marks: [Public()] })
    const guard = { provide: APP_GUARD, useClass: SessionGuard }
    const module = appModule(
      [AuthwardModule.forRoot({ auth: makeServer() })],
      [MeController],
      [guard],
    )
    const base = await listen(await create(module))
    const cookie = cookiesOf(await signUp(base))

    const anonymous = await fetch(`${base}/me`)
    const me = await fetch(`${base}/me`, { headers: { cookie } })
    const home = await fetch(`${base}/home`)
    const homeSignedIn = await fetch(`${base}/home`, { headers: { cookie } })

    expect(anonymous.status).toBe(401)
    expect(await me.json()).toMatchObject({
      user: { name: 'Ada' },
      email: 'ada@example.com',
      same: true,
    })
    expect([home.status, await home.json()]).toEqual([200, { user: null }])
    expect(await homeSignedIn.json()).toMatchObject({ user: { name: 'Ada' } })
  })
})
