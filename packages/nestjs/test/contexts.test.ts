import 'reflect-metadata'
import { UnauthorizedException } from '@nestjs/common'
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host'
import { describe, expect, it } from 'vitest'
import { createSessionGuard } from '../src'
import { makeServer, PASSWORD } from './server'

/** Nest's own context object, with the arguments each transport passes. */
function contextFor(type: string, args: unknown[]) {
  const context = new ExecutionContextHost(args as never, class {} as never, () => undefined)
  context.setType(type)
  return context
}

async function setup() {
  const auth = makeServer()
  const { headers } = await auth.api.signUpEmail({
    body: { email: 'ada@example.com', password: PASSWORD, name: 'Ada' },
    returnHeaders: true,
  })
  const cookie = headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  const guard = new (createSessionGuard(auth))()
  return {
    cookie,
    check: (type: string, args: unknown[]) => guard.canActivate(contextFor(type, args)),
  }
}

it('gives the guard class a name, since many Nest 11 releases skip one without', () => {
  expect(createSessionGuard(makeServer()).name).not.toBe('')
})

describe('the guard outside HTTP controllers', () => {
  it('reads the request from the GraphQL context', async () => {
    const { cookie, check } = await setup()
    const req: { headers: object; user?: unknown } = { headers: { cookie } }

    await check('graphql', [{}, {}, { req }, {}])

    expect(req.user).toMatchObject({ name: 'Ada' })
    await expect(check('graphql', [{}, {}, { req: { headers: {} } }, {}])).rejects.toThrow(
      UnauthorizedException,
    )
  })

  it('reads the opening request of a Socket.IO client', async () => {
    const { cookie, check } = await setup()
    const client: { handshake: object; user?: unknown } = { handshake: { headers: { cookie } } }

    await check('ws', [client, {}])

    expect(client.user).toMatchObject({ name: 'Ada' })
  })

  it.each(['graphql', 'ws', 'rpc'])('refuses a %s call that carries no request', async (type) => {
    const { check } = await setup()
    await expect(check(type, [{}, {}, undefined, {}])).rejects.toThrow(UnauthorizedException)
  })
})
