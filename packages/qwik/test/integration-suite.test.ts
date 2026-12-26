import { runIntegrationSuite } from '@authward/test-utils'
import { _deserializeData, _serializeData, _verifySerializable } from '@builder.io/qwik'
import type { QwikCityPlan, RequestEvent } from '@builder.io/qwik-city'
import {
  mergeHeadersCookies,
  requestHandler,
} from '@builder.io/qwik-city/middleware/request-handler'
import { authEndpoint, authPlugin, sessionFrom } from '../src'
import { makeServer } from './server'

/**
 * Qwik City's own router and request events, called the way its server adapters call them. The
 * plan is what its Vite plugin makes from `src/routes`.
 */
function serve(plan: QwikCityPlan) {
  return async (request: Request): Promise<Response> => {
    const handled = await requestHandler<Response>(
      {
        mode: 'server',
        url: new URL(request.url),
        locale: undefined,
        platform: {},
        request,
        env: { get: () => undefined },
        getClientConn: () => ({}),
        getWritableStream: (status, headers, cookies, resolve) => {
          const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
          const bodyless = status === 204 || status === 304
          const init = { status, headers: mergeHeadersCookies(headers, cookies) }
          resolve(new Response(bodyless ? null : readable, init))
          return writable
        },
      },
      { qwikCityPlan: plan, render: async () => ({}) } as never,
      { _deserializeData, _serializeData, _verifySerializable },
    )
    return (await handled?.response) ?? new Response(null, { status: 404 })
  }
}

runIntegrationSuite({
  name: 'qwik',
  protectedPath: '/me',
  make: () => {
    const auth = makeServer()
    function me(event: RequestEvent): void {
      const session = sessionFrom<typeof auth.options>(event)
      event.json(session ? 200 : 401, session && { email: session.user.email })
    }
    return {
      fetch: serve({
        serverPlugins: [{ onRequest: authPlugin(auth) }] as never,
        trailingSlash: false,
        routes: [
          ['api/auth/[...auth]', [() => ({ onRequest: authEndpoint(auth) }) as never]],
          ['me', [() => ({ onGet: me }) as never]],
        ],
      }),
    }
  },
})
