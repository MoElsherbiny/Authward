import { createAuthClient } from '@authward/client'
import type { AnyEndpoint } from '@authward/core'
import { jwtClient } from '@authward/jwt/client'
import { memoryAdapter } from '@authward/memory'
import { passkeyClient } from '@authward/passkey/client'
import * as pluginClients from '@authward/plugins/client'
import { samlClient } from '@authward/saml/client'
import { describe, expect, it } from 'vitest'
import { authWith, BASE } from './setup'

/** Called by servers, protocols or a plain link or form, never through the typed client. */
const NOT_FOR_THE_CLIENT =
  /^\/(?:oidc|oauth2|callback|saml\/(?:acs|slo)|scim|maintenance)\/|^\/(?:change-email\/confirm|delete-user\/callback|verify-email|magic-link\/verify)$/

function acceptsNoBody(endpoint: AnyEndpoint): boolean {
  const { body } = endpoint.config
  if (!body) return true
  const result = body['~standard'].validate(undefined)
  return !(result instanceof Promise) && result.issues === undefined
}

const camel = (part: string): string =>
  part.replace(/-([a-z0-9])/g, (_, letter: string) => letter.toUpperCase())

/** Calls a route through the typed client with nothing passed, and returns the method it sent. */
async function methodSent(path: string): Promise<string> {
  let method = ''
  const plugins = Object.entries(pluginClients)
    .filter(([name]) => name.endsWith('Client'))
    .map(([, make]) => (make as () => pluginClients.AuthwardClientPlugin)())
  const client = createAuthClient({
    baseURL: BASE,
    plugins: [...plugins, passkeyClient(), jwtClient(), samlClient()],
    fetch: async (input, init) => {
      const sent = new Request(input, init)
      if (new URL(sent.url).pathname === `/api/auth${path}`) method ||= sent.method
      return Response.json(null)
    },
  })
  let target: unknown = client
  for (const part of path.slice(1).split('/'))
    target = (target as Record<string, unknown>)[camel(part)]
  await (target as () => Promise<unknown>)()
  return method
}

describe('the typed client', () => {
  it('knows every POST that can be called with nothing', async () => {
    const { resolved } = await authWith(memoryAdapter()).$context
    const routes = resolved.plugins
      .flatMap((plugin) => Object.values(plugin.endpoints ?? {}) as AnyEndpoint[])
      .filter(({ config }) => config.method === 'POST' && !config.serverOnly)
      .filter((endpoint) => !NOT_FOR_THE_CLIENT.test(endpoint.path) && acceptsNoBody(endpoint))
      .map(({ path }) => path)

    const wrong: string[] = []
    for (const path of routes) if ((await methodSent(path)) !== 'POST') wrong.push(path)

    expect(routes.length).toBeGreaterThan(5)
    expect(wrong).toEqual([])
  })
})
